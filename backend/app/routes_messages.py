from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Conversation,
    ConversationParticipant,
    Message,
    MessageHiddenForUser,
    MessageReaction,
    MessageReceipt,
    StarredMessage,
    User,
    utcnow,
)
from app.schemas import (
    EditMessageRequest,
    ForwardMessageRequest,
    MessageInfoOut,
    MessageOut,
    ReactionToggleRequest,
    SendMessageRequest,
)
from app.security import get_current_user
from app.services import (
    active_messages_filter,
    build_receipts_info,
    create_message_receipts_and_expiry,
    get_conversation_participant_ids,
    get_participant,
    serialize_conversation,
    serialize_messages,
)
from app.ws import ws_manager

router = APIRouter(prefix="/api", tags=["messages"])


async def _broadcast_message_event(
    db: Session,
    conversation_id: str,
    event: str,
    message: Message,
    participant_ids: list[str],
) -> None:
    for uid in participant_ids:
        serialized = serialize_messages(db, [message], uid)[0].model_dump(mode="json")
        await ws_manager.send_to_user(uid, event, serialized)


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageOut])
async def list_messages(
    conversation_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")

    # Mark any pending 'sent' receipts for this user in this conversation as 'delivered'
    now = utcnow()
    pending_receipts = db.execute(
        select(MessageReceipt, Message.sender_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            Message.conversation_id == conversation_id,
            MessageReceipt.user_id == current_user.id,
            MessageReceipt.status == "sent",
        )
    ).all()
    if pending_receipts:
        pids = get_conversation_participant_ids(db, conversation_id)
        for rec, sender_id in pending_receipts:
            rec.status = "delivered"
            rec.delivered_at = now
            await ws_manager.broadcast_to_users(
                pids,
                "receipt.updated",
                {
                    "message_id": rec.message_id,
                    "conversation_id": conversation_id,
                    "sender_id": sender_id,
                    "reader_id": current_user.id,
                    "status": "delivered",
                    "delivered_at": now.isoformat(),
                    "read_at": None,
                },
            )
        db.commit()

    msgs = list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id, active_messages_filter(current_user.id))
            .order_by(Message.created_at.desc())
            .limit(limit)
        ).all()
    )
    msgs.reverse()
    return serialize_messages(db, msgs, current_user.id)


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageOut,
    status_code=status.HTTP_201_CREATED,
)
async def send_message(
    conversation_id: str,
    payload: SendMessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")

    if payload.type == "text" and (not payload.content or not payload.content.strip()):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Message content required")
    if payload.type != "text" and not payload.attachment_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="attachment_url required for media, document, and voice messages",
        )

    if payload.reply_to_id:
        reply_target = db.get(Message, payload.reply_to_id)
        if not reply_target or reply_target.conversation_id != conversation_id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reply target not found")

    msg = Message(
        conversation_id=conversation_id,
        sender_id=current_user.id,
        type=payload.type,
        content=payload.content.strip() if payload.content else None,
        attachment_url=payload.attachment_url,
        attachment_name=payload.attachment_name,
        attachment_mime=payload.attachment_mime,
        attachment_size=payload.attachment_size,
        voice_duration_ms=payload.voice_duration_ms,
        reply_to_id=payload.reply_to_id,
    )
    db.add(msg)
    db.flush()

    create_message_receipts_and_expiry(db, conv, msg, current_user.id)
    db.commit()
    db.refresh(msg)

    pids = get_conversation_participant_ids(db, conversation_id)
    await _broadcast_message_event(db, conversation_id, "message.created", msg, pids)
    for uid in pids:
        await ws_manager.send_to_user(
            uid,
            "conversation.updated",
            serialize_conversation(db, conv, uid).model_dump(mode="json"),
        )

    return serialize_messages(db, [msg], current_user.id)[0]


@router.get("/messages/search", response_model=list[MessageOut])
def search_messages(
    q: str = Query(min_length=1, max_length=200),
    conversation_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    my_conv_ids = list(
        db.scalars(
            select(ConversationParticipant.conversation_id).where(
                ConversationParticipant.user_id == current_user.id
            )
        ).all()
    )
    if not my_conv_ids:
        return []

    if conversation_id:
        if conversation_id not in my_conv_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
        target_convs = [conversation_id]
    else:
        target_convs = my_conv_ids

    term = f"%{q.strip()}%"
    msgs = list(
        db.scalars(
            select(Message)
            .where(
                Message.conversation_id.in_(target_convs),
                Message.deleted_for_everyone.is_(False),
                active_messages_filter(current_user.id),
                (Message.content.ilike(term)) | (Message.attachment_name.ilike(term)),
            )
            .order_by(Message.created_at.desc())
            .limit(100)
        ).all()
    )
    return serialize_messages(db, msgs, current_user.id)


@router.get("/messages/starred", response_model=list[MessageOut])
def list_starred_messages(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    starred_msg_ids = list(
        db.scalars(
            select(StarredMessage.message_id)
            .where(StarredMessage.user_id == current_user.id)
            .order_by(StarredMessage.starred_at.desc())
        ).all()
    )
    if not starred_msg_ids:
        return []

    msgs = list(
        db.scalars(
            select(Message)
            .where(
                Message.id.in_(starred_msg_ids),
                Message.deleted_for_everyone.is_(False),
                active_messages_filter(current_user.id),
            )
            .order_by(Message.created_at.desc())
        ).all()
    )
    return serialize_messages(db, msgs, current_user.id)


def _get_accessible_message(db: Session, message_id: str, user_id: str) -> Message:
    msg = db.get(Message, message_id)
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found")
    if not get_participant(db, msg.conversation_id, user_id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
    return msg


@router.patch("/messages/{message_id}", response_model=MessageOut)
async def edit_message(
    message_id: str,
    payload: EditMessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    if msg.sender_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the sender can edit")
    if msg.deleted_for_everyone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot edit deleted message")

    msg.content = payload.content.strip()
    msg.edited_at = utcnow()
    db.commit()
    db.refresh(msg)

    pids = get_conversation_participant_ids(db, msg.conversation_id)
    await _broadcast_message_event(db, msg.conversation_id, "message.updated", msg, pids)
    return serialize_messages(db, [msg], current_user.id)[0]


@router.delete("/messages/{message_id}/for-me")
async def delete_message_for_me(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    existing = db.get(MessageHiddenForUser, (msg.id, current_user.id))
    if not existing:
        db.add(MessageHiddenForUser(message_id=msg.id, user_id=current_user.id))
        db.commit()

    await ws_manager.send_to_user(
        current_user.id,
        "message.deleted_for_me",
        {"message_id": msg.id, "conversation_id": msg.conversation_id},
    )
    return {"status": "deleted_for_me", "message_id": msg.id}


@router.delete("/messages/{message_id}/for-everyone", response_model=MessageOut)
async def delete_message_for_everyone(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    if msg.sender_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the sender can delete for everyone",
        )
    msg.deleted_for_everyone = True
    msg.deleted_for_everyone_at = utcnow()
    msg.content = None
    msg.attachment_url = None
    msg.attachment_name = None
    msg.attachment_mime = None
    msg.attachment_size = None
    msg.voice_duration_ms = None
    msg.is_pinned = False
    msg.pinned_by = None
    msg.pinned_at = None
    db.commit()
    db.refresh(msg)

    pids = get_conversation_participant_ids(db, msg.conversation_id)
    await _broadcast_message_event(db, msg.conversation_id, "message.deleted_everyone", msg, pids)
    return serialize_messages(db, [msg], current_user.id)[0]


@router.post("/messages/{message_id}/forward", response_model=list[MessageOut])
async def forward_message(
    message_id: str,
    payload: ForwardMessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    source = _get_accessible_message(db, message_id, current_user.id)
    if source.deleted_for_everyone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot forward deleted message")

    source_sender = db.get(User, source.sender_id)
    forwarded_from_name = source.forwarded_from_name or (
        source_sender.display_name if source_sender else "Unknown"
    )

    created_messages: list[Message] = []
    for target_conv_id in dict.fromkeys(payload.target_conversation_ids):
        if not get_participant(db, target_conv_id, current_user.id):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Not a participant in target conversation {target_conv_id}",
            )
        target_conv = db.get(Conversation, target_conv_id)
        if not target_conv:
            continue

        new_msg = Message(
            conversation_id=target_conv_id,
            sender_id=current_user.id,
            type=source.type,
            content=source.content,
            attachment_url=source.attachment_url,
            attachment_name=source.attachment_name,
            attachment_mime=source.attachment_mime,
            attachment_size=source.attachment_size,
            voice_duration_ms=source.voice_duration_ms,
            forwarded_from_id=source.id,
            forwarded_from_name=forwarded_from_name,
        )
        db.add(new_msg)
        db.flush()
        create_message_receipts_and_expiry(db, target_conv, new_msg, current_user.id)
        created_messages.append(new_msg)

    db.commit()
    for m in created_messages:
        db.refresh(m)
        pids = get_conversation_participant_ids(db, m.conversation_id)
        await _broadcast_message_event(db, m.conversation_id, "message.created", m, pids)
        conv = db.get(Conversation, m.conversation_id)
        if conv:
            for uid in pids:
                await ws_manager.send_to_user(
                    uid,
                    "conversation.updated",
                    serialize_conversation(db, conv, uid).model_dump(mode="json"),
                )

    return serialize_messages(db, created_messages, current_user.id)


@router.post("/messages/{message_id}/reactions", response_model=MessageOut)
async def toggle_reaction(
    message_id: str,
    payload: ReactionToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    if msg.deleted_for_everyone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot react to deleted message")

    emoji = payload.emoji.strip()
    existing = db.scalar(
        select(MessageReaction).where(
            MessageReaction.message_id == msg.id,
            MessageReaction.user_id == current_user.id,
            MessageReaction.emoji == emoji,
        )
    )
    if existing:
        db.delete(existing)
    else:
        db.add(MessageReaction(message_id=msg.id, user_id=current_user.id, emoji=emoji))
    db.commit()
    db.refresh(msg)

    pids = get_conversation_participant_ids(db, msg.conversation_id)
    await _broadcast_message_event(db, msg.conversation_id, "message.updated", msg, pids)
    return serialize_messages(db, [msg], current_user.id)[0]


@router.post("/messages/{message_id}/star", response_model=MessageOut)
def toggle_star(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    existing = db.get(StarredMessage, (msg.id, current_user.id))
    if existing:
        db.delete(existing)
    else:
        db.add(StarredMessage(message_id=msg.id, user_id=current_user.id))
    db.commit()
    return serialize_messages(db, [msg], current_user.id)[0]


@router.post("/messages/{message_id}/pin", response_model=MessageOut)
async def toggle_pin(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    if msg.deleted_for_everyone:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot pin deleted message")

    if msg.is_pinned:
        msg.is_pinned = False
        msg.pinned_by = None
        msg.pinned_at = None
    else:
        msg.is_pinned = True
        msg.pinned_by = current_user.id
        msg.pinned_at = utcnow()
    db.commit()
    db.refresh(msg)

    pids = get_conversation_participant_ids(db, msg.conversation_id)
    await _broadcast_message_event(db, msg.conversation_id, "message.updated", msg, pids)
    conv = db.get(Conversation, msg.conversation_id)
    if conv:
        for uid in pids:
            await ws_manager.send_to_user(
                uid,
                "conversation.updated",
                serialize_conversation(db, conv, uid).model_dump(mode="json"),
            )
    return serialize_messages(db, [msg], current_user.id)[0]


@router.post("/messages/{message_id}/unread")
async def mark_message_as_unread(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    part = get_participant(db, msg.conversation_id, current_user.id)
    if not part:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")

    # Count visible messages from this message onward (inclusive)
    subsequent_msgs = list(
        db.scalars(
            select(Message.id).where(
                Message.conversation_id == msg.conversation_id,
                Message.created_at >= msg.created_at,
                active_messages_filter(current_user.id),
            )
        ).all()
    )
    part.unread_from_message_id = msg.id
    part.unread_count = max(1, len(subsequent_msgs))
    db.commit()

    conv = db.get(Conversation, msg.conversation_id)
    if conv:
        await ws_manager.send_to_user(
            current_user.id,
            "conversation.updated",
            serialize_conversation(db, conv, current_user.id).model_dump(mode="json"),
        )
    return {
        "conversation_id": msg.conversation_id,
        "unread_from_message_id": part.unread_from_message_id,
        "unread_count": part.unread_count,
    }


@router.get("/messages/{message_id}/info", response_model=MessageInfoOut)
def view_message_info(
    message_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    msg = _get_accessible_message(db, message_id, current_user.id)
    msg_out = serialize_messages(db, [msg], current_user.id)[0]
    receipts, restricted = build_receipts_info(db, msg, current_user)
    return MessageInfoOut(
        message=msg_out,
        receipts=receipts,
        read_receipts_restricted=restricted,
    )
