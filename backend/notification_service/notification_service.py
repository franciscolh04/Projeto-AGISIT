from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, HTTPException
from fastapi.security import HTTPBearer
from fastapi.middleware.cors import CORSMiddleware
from typing import Dict, List, Set, Optional
import json
import jwt
from datetime import datetime
from models import NotificationMessage, NewMessageNotification
from prometheus_client import Counter, Histogram, Gauge, generate_latest, CONTENT_TYPE_LATEST
from fastapi.responses import Response

app = FastAPI(title="Notification Service", version="1.0.0")
security = HTTPBearer()

# Prometheus metrics
REQUEST_COUNT = Counter('http_requests_total', 'Total HTTP requests', ['method', 'endpoint', 'http_status'])
REQUEST_LATENCY = Histogram('http_request_duration_seconds', 'HTTP request latency in seconds', ['method', 'endpoint'])
IN_PROGRESS = Gauge('inprogress_requests', 'In-progress HTTP requests')
ERROR_COUNT = Counter('http_errors_total', 'HTTP errors', ['method', 'endpoint', 'exception'])

# Business metric
NOTIFICATIONS_SENT = Counter('notifications_sent_total', 'Number of notifications sent')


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
# WebSocket Connection Manager
# =========================

class ConnectionManager:
    def __init__(self):
        # user_id -> Set of WebSocket connections
        self.active_connections: Dict[str, Set[WebSocket]] = {}
        # websocket -> user_id mapping for cleanup
        self.connection_users: Dict[WebSocket, str] = {}

    # Connect a new WebSocket for a user
    async def connect(self, websocket: WebSocket, user_id: str):
        await websocket.accept()
        
        if user_id not in self.active_connections:
            self.active_connections[user_id] = set()
        
        self.active_connections[user_id].add(websocket)
        self.connection_users[websocket] = user_id

    # Disconnect a WebSocket for a user
    def disconnect(self, websocket: WebSocket):
        if websocket in self.connection_users:
            user_id = self.connection_users[websocket]
            
            if user_id in self.active_connections:
                self.active_connections[user_id].discard(websocket)
                
                # Remove user entry if no more connections
                if not self.active_connections[user_id]:
                    del self.active_connections[user_id]
            
            del self.connection_users[websocket]

    # Helper function to send message to a specific user
    async def send_personal_message(self, message: str, user_id: str):
        """Send message to a specific user (all their connections)"""

        if user_id in self.active_connections:
            connections = self.active_connections[user_id].copy()
            
            for connection in connections:
                try:
                    await connection.send_text(message)
                except Exception as e:
                    # Remove broken connection
                    self.active_connections[user_id].discard(connection)
                    if connection in self.connection_users:
                        del self.connection_users[connection]
        else:
            print(f"User {user_id} is not online - no active connections")

    # Sends message to multiple users (chat members)
    async def send_to_chat_members(self, message: str, user_ids: List[str], exclude_user: Optional[str] = None):
        """Send message to multiple users (chat members)"""

        for user_id in user_ids:
            if exclude_user and user_id == exclude_user:
                continue
            await self.send_personal_message(message, user_id)

manager = ConnectionManager()

# =========================
# Helper Functions
# =========================

def extract_user_from_token(token: str) -> dict:
    """Extract user info from JWT token"""
    try:
        payload = jwt.decode(token, options={"verify_signature": False})
        
        keycloak_user_id = payload["sub"]  # This is the ID we will use
        
        if not keycloak_user_id:
            raise HTTPException(status_code=401, detail="Invalid token: missing 'sub'")

        return {
            "keycloak_user_id": keycloak_user_id,
            "username": payload.get("preferred_username") or payload.get("username"),
        }
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")

# =========================
# WebSocket Endpoint
# =========================

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str):
    """WebSocket endpoint for real-time notifications"""

    try:
        # Validate token and extract user info
        user_info = extract_user_from_token(token)
        user_id = user_info["keycloak_user_id"]
        
        await manager.connect(websocket, user_id)
        
        try:
            while True:
                # Receive messages from client
                data = await websocket.receive_text()
                message_data = json.loads(data)
                
                if message_data["type"] == "ping":
                    # Respond to ping with pong
                    await websocket.send_text(json.dumps({
                        "type": "pong",
                        "timestamp": datetime.now().isoformat()
                    }))
                
        except WebSocketDisconnect:
            pass
        
    except Exception as e:
        try:
            await websocket.close()
        except:
            pass
    finally:
        manager.disconnect(websocket)

# =========================
# HTTP Endpoints for sending notifications
# =========================

# API POST /notify/new-message
# Sends new message notification to chat members except the sender
@app.post("/notify/new-message")
async def notify_new_message(notification: NewMessageNotification):
    """Send new message notification to chat members"""
    message = NotificationMessage(
        type="new_message",
        data=notification.message_data  # We pass the received data directly
    )
    
    await manager.send_to_chat_members(
        message.json(),
        notification.recipients,
        exclude_user=notification.sender_id
    )
    
    # Increment business metric
    try:
        sent_count = len([u for u in (notification.recipients or []) if u != notification.sender_id])
        if sent_count:
            NOTIFICATIONS_SENT.inc(sent_count)
    except Exception:
        pass

    return {"status": "Notification sent", "recipients": len(notification.recipients)}


@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {
        "status": "Notification Service is running", 
        "service": "notification-service",
        "active_connections": len(manager.active_connections),
        "total_connections": sum(len(connections) for connections in manager.active_connections.values())
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8002)