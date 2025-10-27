from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.responses import Response
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Dict
import psycopg2
import psycopg2.extras
import os
import jwt
import requests
import asyncio
import httpx
from dotenv import load_dotenv
import uuid
from models import ChatCreate, MessageCreate, MessageResponse, ChatResponse
from prometheus_client import Counter, Histogram, Gauge, generate_latest, CONTENT_TYPE_LATEST

# Load environment variables
load_dotenv()
DB_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/database")
NOTIFICATION_SERVICE_URL = os.getenv("NOTIFICATION_SERVICE_URL", "http://localhost:8002")
USER_SERVICE_URL = os.getenv("USER_SERVICE_URL", "http://user-sync-service:8000")

# Create a global asynchronous HTTP client
client = httpx.AsyncClient(base_url=USER_SERVICE_URL)

app = FastAPI(title="Chat Service", version="1.0.0")
security = HTTPBearer()

# -------------------------
# Prometheus metrics
# -------------------------
# HTTP metrics
REQUEST_COUNT = Counter(
    'http_requests_total',
    'Total HTTP requests',
    ['method', 'endpoint', 'http_status']
)
REQUEST_LATENCY = Histogram(
    'http_request_duration_seconds',
    'HTTP request latency in seconds',
    ['method', 'endpoint']
)
IN_PROGRESS = Gauge('inprogress_requests', 'In-progress HTTP requests')
ERROR_COUNT = Counter('http_errors_total', 'HTTP errors', ['method', 'endpoint', 'exception'])

# Business metrics
MESSAGES_SENT = Counter('messages_sent_total', 'Number of messages sent')


@app.middleware("http")
async def metrics_middleware(request, call_next):
    # Skip instrumentation for internal endpoints
    path = request.url.path
    if path in ("/metrics", "/health"):
        return await call_next(request)

    # Basic request metrics middleware
    IN_PROGRESS.inc()
    method = request.method
    route = request.scope.get("route")
    endpoint = route.path if route is not None and hasattr(route, "path") else request.url.path

    # observe latency for the request
    with REQUEST_LATENCY.labels(method, endpoint).time():
        try:
            response = await call_next(request)
            status = str(response.status_code)
            REQUEST_COUNT.labels(method, endpoint, status).inc()
            return response
        except Exception as e:
            # Count exceptions as errors
            ERROR_COUNT.labels(method, endpoint, type(e).__name__).inc()
            REQUEST_COUNT.labels(method, endpoint, '500').inc()
            raise
        finally:
            IN_PROGRESS.dec()


@app.get("/metrics")
def metrics():
    # Expose Prometheus metrics
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =========================
# Database Helpers
# =========================

def get_db_connection():
    return psycopg2.connect(DB_URL, cursor_factory=psycopg2.extras.RealDictCursor)

def extract_user_from_token(token: str) -> dict:
    """Extract user info from JWT token"""
    try:
        payload = jwt.decode(token, options={"verify_signature": False})
        return {
            "keycloak_user_id": payload["sub"],
            "username": payload.get("preferred_username") or payload.get("username"),
            "display_name": payload.get("name") or payload.get("preferred_username"),
        }
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    return extract_user_from_token(credentials.credentials)

# =========================
# API Client Helpers (User Service)
# =========================

async def fetch_users_from_sync(user_ids: List[str]) -> Dict[str, dict]:
    """
    Calls user-sync (POST /users/details) to get data
    from a list of keycloak_user_ids.
    Returns a dictionary: {keycloak_user_id -> user_data}
    """
    if not user_ids:
        return {}
        
    try:
        response = await client.post("/users/details", json={"user_ids": user_ids}, timeout=5.0)
        
        if response.status_code == 200:
            users_list = response.json()
            # Convert list to dictionary for easy access
            return {user["keycloak_user_id"]: user for user in users_list}
        else:
            # Log error
            print(f"Erro ao obter utilizadores: {response.status_code} - {response.text}")
            return {}
    except Exception as e:
        print(f"Exceção ao chamar user-sync: {e}")
        return {}

async def validate_users_from_sync(user_ids: List[str]) -> bool:
    """
    Calls user-sync to validate if all IDs exist.
    """
    users_data = await fetch_users_from_sync(user_ids)
    # If the number of returned users equals the number requested,
    # all are valid.
    return len(users_data) == len(set(user_ids))

# =========================
# Utility Functions
# =========================

# Helper function to send notifications asynchronously
async def send_notification(endpoint: str, data: dict):
    """Send notification to notification service"""
    try:
        response = requests.post(f"{NOTIFICATION_SERVICE_URL}/{endpoint}", json=data, timeout=5)
        if response.status_code != 200:
            print(f"Failed to send notification: {response.status_code} - {response.text}")
        else:
            print(f"Notification sent successfully")
    except Exception as e:
        print(f"Error sending notification: {e}")

# Helper Function
# Get chat details by ID
# Verifies user is member of the chat
async def get_chat_by_id(chat_id: str, current_user_keycloak_id: str):
    """Get chat details by ID"""
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            
            user_keycloak_id = current_user_keycloak_id # Logged-in user ID

            # Verify user is member of this chat
            cur.execute("""
                SELECT 1 FROM chat_member 
                WHERE chat_id = %s AND user_id = %s AND left_at IS NULL
            """, (chat_id, user_keycloak_id))
            
            if not cur.fetchone():
                raise HTTPException(status_code=403, detail="Access denied to this chat")
            
            # Get chat info
            cur.execute("SELECT * FROM chat WHERE id = %s", (chat_id,))
            chat = cur.fetchone()
            if not chat:
                raise HTTPException(status_code=404, detail="Chat not found")
            
            # --- Get chat members ---
            cur.execute("""
                SELECT user_id, joined_at, left_at
                FROM chat_member
                WHERE chat_id = %s
                ORDER BY joined_at
            """, (chat_id,))
            
            member_rows = cur.fetchall()
            member_ids = [row["user_id"] for row in member_rows] # List of keycloak_user_ids
            
            # Call User-Sync to fetch details
            users_data_map = await fetch_users_from_sync(member_ids)
            
            members_list = []
            for row in member_rows:
                user_detail = users_data_map.get(row["user_id"])
                if user_detail:
                    members_list.append({
                        "keycloak_user_id": user_detail["keycloak_user_id"],
                        "username": user_detail["username"],
                        "display_name": user_detail["display_name"],
                        "avatar_url": user_detail["avatar_url"],
                        "joined_at": row["joined_at"],
                        "left_at": row["left_at"]
                    })
            # --- End of Members Block ---

            # --- Get last message ---
            cur.execute("""
                SELECT * FROM message
                WHERE chat_id = %s
                ORDER BY created_at DESC
                LIMIT 1
            """, (chat_id,))
            
            last_message_row = cur.fetchone()
            last_message = None
            
            if last_message_row:
                sender_username = "Utilizador Desconhecido"
                sender_id = last_message_row["sender_id"]
                
                if sender_id:
                    # Fetch sender from user-sync
                    sender_data_map = await fetch_users_from_sync([sender_id])
                    sender_detail = sender_data_map.get(sender_id)
                    if sender_detail:
                        sender_username = sender_detail["username"]

                last_message = MessageResponse(
                    id=str(last_message_row["id"]),
                    chat_id=str(last_message_row["chat_id"]),
                    sender_id=str(sender_id) if sender_id else None,
                    sender_username=sender_username,
                    body=last_message_row["body"],
                    content_type=last_message_row["content_type"],
                    created_at=last_message_row["created_at"],
                )
            # --- End of Last Message Block ---
            
            # Get unread count for current user
            cur.execute("""
                SELECT COUNT(*)
                FROM message m
                LEFT JOIN message_status ms ON m.id = ms.message_id AND ms.receiver_id = %s
                WHERE m.chat_id = %s AND m.sender_id != %s
                AND (ms.read IS NULL OR ms.read = FALSE)
            """, (user_keycloak_id, chat_id, user_keycloak_id))
            
            unread_count = cur.fetchone()["count"]
            
            return ChatResponse(
                id=str(chat["id"]),
                type=chat["type"],
                title=chat["title"],
                avatar_url=chat["avatar_url"],
                created_by=str(chat["created_by"]) if chat["created_by"] else None,
                created_at=chat["created_at"],
                members=members_list,
                last_message=last_message,
                unread_count=unread_count
            )

# =========================
# Chat Endpoints
# =========================

# API POST /chats
# Create a new chat (DM or group) with members
# Fetches details of chat members
# Verifies that users exist and that DM chats are unique
@app.post("/chats", response_model=ChatResponse)
async def create_chat(chat_data: ChatCreate, current_user: dict = Depends(get_current_user)):
    """Create a new chat (DM or group)"""
    
    creator_keycloak_id = current_user["keycloak_user_id"]
    
    # Ensure creator is in the members list (if not already)
    if creator_keycloak_id not in chat_data.member_ids:
        chat_data.member_ids.append(creator_keycloak_id)
    
    # Remove duplicates
    member_keycloak_ids = sorted(list(set(chat_data.member_ids)))

    with get_db_connection() as conn:
        with conn.cursor() as cur:
            
            # --- Validate Members (via API) ---
            # We'll fetch the data now, so we validate and have the names
            users_data_map = await fetch_users_from_sync(member_keycloak_ids)
            if len(users_data_map) != len(member_keycloak_ids):
                # Find who failed
                missing_ids = [uid for uid in member_keycloak_ids if uid not in users_data_map]
                raise HTTPException(status_code=404, detail=f"Utilizadores não encontrados: {missing_ids}")
            # --- End of Validation ---

            # For DM chats, ensure only 2 members and check if chat already exists
            if chat_data.type == "dm":
                if len(member_keycloak_ids) != 2:
                    raise HTTPException(status_code=400, detail="DM chats must have exactly 2 members")
                
                # Check if DM already exists
                cur.execute("""
                    SELECT c.id FROM chat c
                    JOIN chat_member cm1 ON c.id = cm1.chat_id
                    JOIN chat_member cm2 ON c.id = cm2.chat_id
                    WHERE c.type = 'dm' 
                    AND cm1.user_id = %s AND cm1.left_at IS NULL
                    AND cm2.user_id = %s AND cm2.left_at IS NULL
                """, (member_keycloak_ids[0], member_keycloak_ids[1]))
                
                existing_dm = cur.fetchone()
                if existing_dm:
                    # Ideally would return the existing chat, but a 400 error also works
                    # chat_response = await get_chat_by_id(str(existing_dm["id"]), creator_keycloak_id)
                    # return chat_response
                    raise HTTPException(status_code=400, detail="DM chat already exists between these users")
            
            # Create chat
            chat_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO chat (id, type, title, avatar_url, created_by)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
            """, (chat_id, chat_data.type, chat_data.title, chat_data.avatar_url, creator_keycloak_id))
            chat = cur.fetchone()

            # Add members to chat
            for member_id in member_keycloak_ids:
                cur.execute("""
                    INSERT INTO chat_member (chat_id, user_id)
                    VALUES (%s, %s)
                """, (chat_id, member_id))

            conn.commit()

            # --- Fetch Members for Response ---
            # We already have the data from 'users_data_map', we just need to
            # fetch the 'joined_at' that we just inserted.
            cur.execute("SELECT user_id, joined_at FROM chat_member WHERE chat_id = %s", (chat_id,))
            member_rows = cur.fetchall()
            joined_at_map = {row['user_id']: row['joined_at'] for row in member_rows}
            
            members_list = []
            for user_id, user_detail in users_data_map.items():
                members_list.append({
                    "keycloak_user_id": user_id,
                    "username": user_detail["username"],
                    "display_name": user_detail["display_name"],
                    "avatar_url": user_detail["avatar_url"],
                    "joined_at": joined_at_map.get(user_id), # Get timestamp from DB
                    "left_at": None
                })
            # --- End of Members Block ---

            return ChatResponse(
                id=str(chat["id"]),
                type=chat["type"],
                title=chat["title"],
                avatar_url=chat["avatar_url"],
                created_by=str(chat["created_by"]) if chat["created_by"] else None,
                created_at=chat["created_at"],
                members=members_list,
                last_message=None, # New chat
                unread_count=0
            )

# API GET /chats
# Get all chats for the current user
# Fetches details of each chat including members and last message
@app.get("/chats", response_model=List[ChatResponse])
async def get_user_chats(current_user: dict = Depends(get_current_user)):
    """Get all chats for the current user"""
    
    user_keycloak_id = current_user["keycloak_user_id"]
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            
            # Get user's chats
            cur.execute("""
                SELECT DISTINCT c.*
                FROM chat c
                JOIN chat_member cm ON c.id = cm.chat_id
                WHERE cm.user_id = %s AND cm.left_at IS NULL
                ORDER BY c.updated_at DESC
            """, (user_keycloak_id,))
            
            chats = cur.fetchall()
            result = []
            
            for chat in chats:
                # Pass keycloak_id to helper function
                chat_response = await get_chat_by_id(str(chat["id"]), user_keycloak_id)
                result.append(chat_response)
            
            return result

# =========================
# Message Endpoints
# =========================

# API POST /chats/{chat_id}/messages
# Send a message to a chat
# Sends real-time notification to other chat members
@app.post("/chats/{chat_id}/messages", response_model=MessageResponse)
async def send_message(
    chat_id: str, 
    message_data: MessageCreate, 
    current_user: dict = Depends(get_current_user)
):
    """Send a message to a chat"""
    
    user_keycloak_id = current_user["keycloak_user_id"]
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:

            # Verify user is member of this chat
            cur.execute("""
                SELECT 1 FROM chat_member 
                WHERE chat_id = %s AND user_id = %s AND left_at IS NULL
            """, (chat_id, user_keycloak_id))
            
            if not cur.fetchone():
                raise HTTPException(status_code=403, detail="Access denied to this chat")

            # Create message
            message_id = str(uuid.uuid4())
            cur.execute("""
                INSERT INTO message (id, chat_id, sender_id, body, content_type)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
            """, (message_id, chat_id, user_keycloak_id, message_data.body, message_data.content_type))
            
            message = cur.fetchone()
            
            # Update chat timestamp
            cur.execute(
                "UPDATE chat SET updated_at = now() WHERE id = %s",
                (chat_id,)
            )

            # Create message status entries
            cur.execute("""
                INSERT INTO message_status (message_id, receiver_id, read)
                SELECT %s, cm.user_id, FALSE
                FROM chat_member cm
                WHERE cm.chat_id = %s AND cm.user_id != %s AND cm.left_at IS NULL
            """, (message_id, chat_id, user_keycloak_id))
            
            # Get chat members for notification (only IDs)
            cur.execute("""
                SELECT user_id FROM chat_member
                WHERE chat_id = %s AND left_at IS NULL
            """, (chat_id,))

            # List of user_ids
            recipient_ids = [row["user_id"] for row in cur.fetchall()]
            
            conn.commit()
            
            # --- Prepare Response and Notification ---
            # Build the MessageResponse that will be returned AND sent
            message_response_data = MessageResponse(
                id=str(message["id"]),
                chat_id=str(message["chat_id"]),
                sender_id=str(message["sender_id"]),
                sender_username=current_user["username"], # We already have username from token
                body=message["body"],
                content_type=message["content_type"],
                created_at=message["created_at"],
                # edited_at=message["edited_at"]
            )

            # Send to notification_service
            notification_data = {
                "message_data": message_response_data.model_dump(mode='json'), # Send complete object
                "sender_id": user_keycloak_id,
                "recipients": recipient_ids
            }
            
            # Increment business metric
            try:
                MESSAGES_SENT.inc()
            except Exception:
                pass

            # Use asyncio to send notification
            asyncio.create_task(send_notification("notify/new-message", notification_data))
            
            return message_response_data # Return Pydantic object

# API GET /chats/{chat_id}/messages
# Get messages from a chat with pagination
@app.get("/chats/{chat_id}/messages", response_model=List[MessageResponse])
async def get_chat_messages(
    chat_id: str,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(get_current_user)
):
    """Get messages from a chat"""
    
    user_keycloak_id = current_user["keycloak_user_id"]
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            
            # Verify user is member
            cur.execute("""
                SELECT 1 FROM chat_member 
                WHERE chat_id = %s AND user_id = %s AND left_at IS NULL
            """, (chat_id, user_keycloak_id))
            
            if not cur.fetchone():
                raise HTTPException(status_code=403, detail="Access denied to this chat")
            
            # Get messages
            cur.execute("""
                SELECT * FROM message
                WHERE chat_id = %s
                ORDER BY created_at DESC
                LIMIT %s OFFSET %s
            """, (chat_id, limit, offset))
            
            messages = cur.fetchall()
            
            # --- Fetch Sender Details (via API) ---
            # 1. Get all unique sender_ids
            sender_ids = list(set(msg["sender_id"] for msg in messages if msg["sender_id"]))
            
            # 2. Call user-sync ONCE
            users_data_map = await fetch_users_from_sync(sender_ids)
            
            # 3. Build response
            response_list = []
            for msg in messages:
                sender_username = "Utilizador Desconhecido"
                sender_id = msg["sender_id"]
                
                if sender_id:
                    user_detail = users_data_map.get(sender_id)
                    if user_detail:
                        sender_username = user_detail["username"]
                        
                response_list.append(
                    MessageResponse(
                        id=str(msg["id"]),
                        chat_id=str(msg["chat_id"]),
                        sender_id=str(sender_id) if sender_id else None,
                        sender_username=sender_username,
                        body=msg["body"],
                        content_type=msg["content_type"],
                        created_at=msg["created_at"],
                        # edited_at=msg["edited_at"]
                    )
                )
            
            return response_list

# API POST /chats/{chat_id}/messages/read-all
# Mark all messages in a chat as read for the current user
@app.post("/chats/{chat_id}/messages/read-all")
async def mark_all_messages_read(
    chat_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Mark all messages in a chat as read for the current user"""
    
    user_keycloak_id = current_user["keycloak_user_id"]
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            
            # Mark all messages as read
            cur.execute("""
                INSERT INTO message_status (message_id, receiver_id, read, updated_at)
                SELECT m.id, %s, TRUE, now()
                FROM message m
                WHERE m.chat_id = %s AND m.sender_id != %s
                ON CONFLICT (message_id, receiver_id)
                DO UPDATE SET read = TRUE, updated_at = now()
            """, (user_keycloak_id, chat_id, user_keycloak_id))
            
            conn.commit()
            
            return {"status": "All messages marked as read"}

@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "Chat Service is running", "service": "chat-service"}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)