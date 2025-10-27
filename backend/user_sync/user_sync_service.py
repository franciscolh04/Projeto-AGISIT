from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.middleware.cors import CORSMiddleware
from typing import List, Optional
import psycopg2
import psycopg2.extras
import os
import jwt
from dotenv import load_dotenv

from models import UserResponse, UserUpdate, UserListRequest
from prometheus_client import Counter, Histogram, Gauge, generate_latest, CONTENT_TYPE_LATEST
from fastapi.responses import Response

# Load environment variables from .env file
load_dotenv()
DB_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/database")

app = FastAPI(title="User Sync Service", version="1.0.0")
security = HTTPBearer()

# Prometheus metrics
REQUEST_COUNT = Counter('http_requests_total', 'Total HTTP requests', ['method', 'endpoint', 'http_status'])
REQUEST_LATENCY = Histogram('http_request_duration_seconds', 'HTTP request latency in seconds', ['method', 'endpoint'])
IN_PROGRESS = Gauge('inprogress_requests', 'In-progress HTTP requests')
ERROR_COUNT = Counter('http_errors_total', 'HTTP errors', ['method', 'endpoint', 'exception'])

# Business metric
USERS_SYNCED = Counter('users_synced_total', 'Number of users synced')


@app.middleware("http")
async def metrics_middleware(request, call_next):
    path = request.url.path
    if path in ("/metrics", "/health"):
        return await call_next(request)

    IN_PROGRESS.inc()
    method = request.method
    route = request.scope.get("route")
    endpoint = route.path if route is not None and hasattr(route, "path") else request.url.path

    with REQUEST_LATENCY.labels(method, endpoint).time():
        try:
            response = await call_next(request)
            status = str(response.status_code)
            REQUEST_COUNT.labels(method, endpoint, status).inc()
            return response
        except Exception as e:
            ERROR_COUNT.labels(method, endpoint, type(e).__name__).inc()
            REQUEST_COUNT.labels(method, endpoint, '500').inc()
            raise
        finally:
            IN_PROGRESS.dec()


@app.get("/metrics")
def metrics():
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
            "email": payload.get("email"),
        }
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    return extract_user_from_token(credentials.credentials)

def insert_user(user_data: dict) -> None:
    """Insert user or do nothing in database."""
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                INSERT INTO "user" (keycloak_user_id, username, display_name, email)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (keycloak_user_id) 
                DO NOTHING;
            """, (
                user_data['keycloak_user_id'], 
                user_data['username'], 
                user_data['display_name'], 
                user_data.get('email')
            ))
            # Increment business metric: best-effort count of users synced/inserted
            try:
                USERS_SYNCED.inc()
            except Exception:
                pass

# =========================
# User Endpoints
# =========================

# API GET /me
# Inserts the user in the db if not exists (bd and keycloak are synced)
# Gets the user information from the db and updates last_seen
@app.get("/me", response_model=UserResponse)
async def get_current_user_profile(current_user: dict = Depends(get_current_user)):
    """Get current user info from JWT token and sync with database."""
    
    # Sync user to database
    insert_user(current_user)
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            # Update last_seen
            cur.execute("""
                UPDATE "user" SET last_seen = now() 
                WHERE keycloak_user_id = %s
            """, (current_user["keycloak_user_id"],))
            
            # Get complete user profile
            cur.execute("""
                SELECT * FROM "user" WHERE keycloak_user_id = %s
            """, (current_user["keycloak_user_id"],))
            
            user = cur.fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="User not found")
            
            return UserResponse(
                id=str(user["id"]),
                keycloak_user_id=str(user["keycloak_user_id"]),
                username=user["username"],
                display_name=user["display_name"],
                email=user["email"],
                avatar_url=user["avatar_url"],
                about=user["about"],
                last_seen=user["last_seen"].isoformat() if user["last_seen"] else None,
                created_at=user["created_at"].isoformat()
            )

# API PUT /me
# Updates the user profile in the db
# Returns the updated user profile (after query in db)
# No false information is returned (if the user is not updated, the old info is returned)
@app.put("/me", response_model=UserResponse)
async def update_current_user_profile(
    user_update: UserUpdate, 
    current_user: dict = Depends(get_current_user)
):
    """Update current user profile."""
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            # Build dynamic update query
            update_fields = []
            values = []
            
            if user_update.display_name is not None:
                update_fields.append("display_name = %s")
                values.append(user_update.display_name)
            
            if user_update.email is not None:
                update_fields.append("email = %s")
                values.append(user_update.email)
            
            if user_update.avatar_url is not None:
                update_fields.append("avatar_url = %s")
                values.append(user_update.avatar_url)
            
            if user_update.about is not None:
                update_fields.append("about = %s")
                values.append(user_update.about)
            
            if not update_fields:
                raise HTTPException(status_code=400, detail="No fields to update")
            
            update_fields.append("updated_at = now()")
            values.append(current_user["keycloak_user_id"])
            
            query = f"""
                UPDATE "user" 
                SET {', '.join(update_fields)}
                WHERE keycloak_user_id = %s
            """
            
            cur.execute(query, values)
            
            # Get updated user
            cur.execute("""
                SELECT * FROM "user" WHERE keycloak_user_id = %s
            """, (current_user["keycloak_user_id"],))
            
            user = cur.fetchone()
            conn.commit()
            
            return UserResponse(
                id=str(user["id"]),
                keycloak_user_id=str(user["keycloak_user_id"]),
                username=user["username"],
                display_name=user["display_name"],
                email=user["email"],
                avatar_url=user["avatar_url"],
                about=user["about"],
                last_seen=user["last_seen"].isoformat() if user["last_seen"] else None,
                created_at=user["created_at"].isoformat()
            )

# API GET /users
# Get list of users (for chat creation), excluding current user
# Supports search by username or display name, with pagination
@app.get("/users", response_model=List[UserResponse])
async def get_users(
    search: Optional[str] = Query(None, description="Search by username or display name"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(get_current_user)
):
    """Get list of users (for chat creation)."""
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            query = """
                SELECT * FROM "user" 
                WHERE keycloak_user_id != %s
            """
            params = [current_user["keycloak_user_id"]]
            
            if search:
                query += " AND (username ILIKE %s OR display_name ILIKE %s)"
                search_pattern = f"%{search}%"
                params.extend([search_pattern, search_pattern])
            
            query += " ORDER BY display_name LIMIT %s OFFSET %s"
            params.extend([limit, offset])
            
            cur.execute(query, params)
            users = cur.fetchall()
            
            return [
                UserResponse(
                    id=str(user["id"]),
                    keycloak_user_id=str(user["keycloak_user_id"]),
                    username=user["username"],
                    display_name=user["display_name"],
                    email=user["email"],
                    avatar_url=user["avatar_url"],
                    about=user["about"],
                    last_seen=user["last_seen"].isoformat() if user["last_seen"] else None,
                    created_at=user["created_at"].isoformat()
                )
                for user in users
            ]

# API GET /users/{user_id}
# Get user profile by user ID
# Returns user profile if found, 404 if not found
@app.get("/users/{user_id}", response_model=UserResponse)
async def get_user_by_id(user_id: str):
    """Get user profile by user ID."""
    
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                SELECT * FROM "user" WHERE keycloak_user_id = %s
            """, (user_id,))
            
            user = cur.fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="User not found")
            
            return UserResponse(
                id=str(user["id"]),
                keycloak_user_id=str(user["keycloak_user_id"]),
                username=user["username"],
                display_name=user["display_name"],
                email=user["email"],
                avatar_url=user["avatar_url"],
                about=user["about"],
                last_seen=user["last_seen"].isoformat() if user["last_seen"] else None,
                created_at=user["created_at"].isoformat()
            )

# API POST /users/details
# Get user profiles for a list of user IDs
# Used by other microservices
@app.post("/users/details", response_model=List[UserResponse])
async def get_users_by_ids(request_data: UserListRequest):
    """Get user profiles for a specific list of user IDs (keycloak_user_ids)"""
    
    if not request_data.user_ids:
        return []

    with get_db_connection() as conn:
        with conn.cursor() as cur:
            # We use ANY(%s) to safely create a "WHERE id IN (list)" clause
            query = """
                SELECT * FROM "user" 
                WHERE keycloak_user_id = ANY(%s::uuid[])
            """

            # The list of IDs must be passed as a tuple or list
            cur.execute(query, (request_data.user_ids,))
            users = cur.fetchall()
            
            return [
                UserResponse(
                    id=str(user["id"]),
                    keycloak_user_id=str(user["keycloak_user_id"]),
                    username=user["username"],
                    display_name=user["display_name"],
                    email=user["email"],
                    avatar_url=user["avatar_url"],
                    about=user["about"],
                    last_seen=user["last_seen"].isoformat() if user["last_seen"] else None,
                    created_at=user["created_at"].isoformat()
                )
                for user in users
            ]

@app.get("/debug")
async def debug_headers(current_user: dict = Depends(get_current_user)):
    """Debug endpoint to check authentication."""
    return {"authenticated_user": current_user, "status": "Authentication working"}

@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "User Sync Service is running", "service": "user-sync"}
