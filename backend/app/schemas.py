from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class UserOut(BaseModel):
    id: str
    username: str
    display_name: str
    avatar_color: str
    read_receipts_enabled: bool
    last_seen_at: datetime
    online: bool = False


class AuthRegisterRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)


class AuthLoginRequest(BaseModel):
    username: str
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserSettingsUpdate(BaseModel):
    read_receipts_enabled: bool | None = None
    display_name: str | None = Field(default=None, min_length=1, max_length=120)


class ConversationCreateRequest(BaseModel):
    participant_ids: list[str] = Field(min_length=1)
    title: str | None = Field(default=None, max_length=160)
    is_group: bool = False
    disappearing_seconds: int | None = Field(default=None, ge=0)


class DisappearingUpdateRequest(BaseModel):
    disappearing_seconds: int | None = Field(default=None, ge=0)


class ReplySnippetOut(BaseModel):
    id: str
    sender_id: str
    sender_name: str
    type: str
    content: str | None = None
    deleted_for_everyone: bool = False


class ReactionGroupOut(BaseModel):
    emoji: str
    count: int
    user_ids: list[str]
    reacted_by_me: bool


class ReceiptOut(BaseModel):
    user_id: str
    username: str
    display_name: str
    status: Literal["sent", "delivered", "read"]
    delivered_at: datetime | None = None
    read_at: datetime | None = None


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    sender_id: str
    sender_name: str
    sender_avatar_color: str
    type: Literal["text", "image", "video", "document", "voice"]
    content: str | None = None
    attachment_url: str | None = None
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size: int | None = None
    voice_duration_ms: int | None = None
    reply_to_id: str | None = None
    reply_to: ReplySnippetOut | None = None
    forwarded_from_id: str | None = None
    forwarded_from_name: str | None = None
    edited_at: datetime | None = None
    deleted_for_everyone: bool = False
    deleted_for_everyone_at: datetime | None = None
    is_pinned: bool = False
    pinned_by: str | None = None
    pinned_at: datetime | None = None
    is_starred: bool = False
    expires_at: datetime | None = None
    created_at: datetime
    reactions: list[ReactionGroupOut] = []
    delivery_status: Literal["sent", "delivered", "read"] = "sent"


class MessageInfoOut(BaseModel):
    message: MessageOut
    receipts: list[ReceiptOut]
    read_receipts_restricted: bool = False


class SendMessageRequest(BaseModel):
    type: Literal["text", "image", "video", "document", "voice"] = "text"
    content: str | None = None
    attachment_url: str | None = None
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size: int | None = None
    voice_duration_ms: int | None = Field(default=None, ge=0)
    reply_to_id: str | None = None


class EditMessageRequest(BaseModel):
    content: str = Field(min_length=1)


class ForwardMessageRequest(BaseModel):
    target_conversation_ids: list[str] = Field(min_length=1)


class ReactionToggleRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=32)


class ConversationParticipantOut(BaseModel):
    user: UserOut
    role: str
    unread_count: int
    unread_from_message_id: str | None = None


class ConversationOut(BaseModel):
    id: str
    title: str
    is_group: bool
    disappearing_seconds: int | None = None
    unread_count: int = 0
    unread_from_message_id: str | None = None
    last_message: MessageOut | None = None
    pinned_messages: list[MessageOut] = []
    participants: list[ConversationParticipantOut] = []
    updated_at: datetime


class UploadOut(BaseModel):
    url: str
    name: str
    mime: str
    size: int
    suggested_type: Literal["image", "video", "document", "voice"]
