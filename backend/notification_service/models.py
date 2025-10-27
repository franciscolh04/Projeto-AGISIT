from pydantic import BaseModel
from datetime import datetime
from typing import List, Dict, Any

# =========================
# Pydantic Models
# =========================

class NotificationMessage(BaseModel):
    type: str
    data: dict
    timestamp: datetime = datetime.now()

class NewMessageNotification(BaseModel):
    message_data: Dict[str, Any]

    sender_id: str         # This will be the keycloak_user_id of the sender
    recipients: List[str]  # This will be a list of keycloak_user_ids