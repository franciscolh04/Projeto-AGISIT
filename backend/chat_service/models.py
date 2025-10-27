from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
from datetime import datetime
# =========================
# Pydantic Models
# =========================

class ChatCreate(BaseModel):
    type: str = Field(..., pattern="^(dm|group)$")
    title: Optional[str] = None
    avatar_url: Optional[str] = None
    member_ids: List[str] = Field(..., min_items=1)

class MessageCreate(BaseModel):
    body: str
    content_type: str = Field(default="text", pattern="^(text|system)$")

class MessageResponse(BaseModel):
    id: str
    chat_id: str
    sender_id: Optional[str]
    sender_username: Optional[str]
    body: Optional[str]
    content_type: str
    created_at: datetime

class ChatResponse(BaseModel):
    id: str
    type: str
    title: Optional[str]
    avatar_url: Optional[str]
    created_by: Optional[str]
    created_at: datetime
    members: List[Dict[str, Any]]
    last_message: Optional[MessageResponse]
    unread_count: int
