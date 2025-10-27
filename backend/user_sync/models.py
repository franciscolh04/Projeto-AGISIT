from pydantic import BaseModel
from typing import Optional, List
# =========================
# Pydantic Models
# =========================

class UserResponse(BaseModel):
    id: str
    keycloak_user_id: str
    username: str
    display_name: str
    email: Optional[str]
    avatar_url: Optional[str]
    about: Optional[str]
    last_seen: Optional[str]
    created_at: str

class UserUpdate(BaseModel):
    display_name: Optional[str] = None
    email: Optional[str] = None
    avatar_url: Optional[str] = None
    about: Optional[str] = None

class UserListRequest(BaseModel):
    user_ids: List[str]