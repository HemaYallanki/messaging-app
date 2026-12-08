from collections import defaultdict
from datetime import datetime, timedelta, timezone
from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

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
    ConversationOut,
    ConversationParticipantOut,
    MessageOut,
    ReactionGroupOut,
    ReceiptOut,
    ReplySnippetOut,
    UserOut,
)
from app.ws import ws_manager


def as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def serialize_user(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        username=user.username,
        display_name=user.display_name,
        avatar_color=user.avatar_color,
        read_receipts_enabled=user.read_receipts_enabled,
        last_seen_at=as_utc(user.last_seen_at) or utcnow(),
        online=ws_manager.is_online(user.id),
    )


def get_participant(db: Session, conversation_id: str, user_id: str) -> ConversationParticipant | None:
    return db.scalar(
        select(ConversationParticipant).where(
            ConversationParticipant.conversation_id == conversation_id,
            ConversationParticipant.user_id == user_id,
        )
    )


def get_conversation_participant_ids(db: Session, conversation_id: str) -> list[str]:
    return list(
        db.scalars(
            select(ConversationParticipant.user_id).where(
                ConversationParticipant.conversation_id == conversation_id
            )
        ).all()
    )


def active_messages_filter(viewer_id: str):
    now = utcnow()
    hidden_subq = select(MessageHiddenForUser.message_id).where(
        MessageHiddenForUser.user_id == viewer_id
    )
    return and_(
        Message.id.not_in(hidden_subq),
        or_(Message.expires_at.is_(None), Message.expires_at > now),
    )


def compute_delivery_status(
    message: Message,
    receipts: list[MessageReceipt],
    viewer_id: str,
    sender_read_receipts_enabled: bool,
) -> str:
    if message.sender_id != viewer_id:
        # For incoming messages, return the viewer's own receipt status if present.
        for r in receipts:
            if r.user_id == viewer_id:
                return r.status
        return "delivered"

    if not receipts:
        return "sent"

    statuses = [r.status for r in receipts]
    # Read status is only shown when sender has read receipts enabled and at least one
    # recipient with read receipts enabled has read (tracked at write/query time).
    if sender_read_receipts_enabled and all(s == "read" for s in statuses):
        return "read"
    if sender_read_receipts_enabled and any(s == "read" for s in statuses):
        return "read"
    if any(s in ("delivered", "read") for s in statuses):
        return "delivered"
    return "sent"


def serialize_messages(db: Session, messages: list[Message], viewer_id: str) -> list[MessageOut]:
    if not messages:
        return []

    msg_ids = [m.id for m in messages]
    reply_ids = list({m.reply_to_id for m in messages if m.reply_to_id})

    starred_ids = set(
        db.scalars(
            select(StarredMessage.message_id).where(
                StarredMessage.user_id == viewer_id,
                StarredMessage.message_id.in_(msg_ids),
            )
        ).all()
    )

    reactions_by_msg: dict[str, list[MessageReaction]] = defaultdict(list)
    for r in db.scalars(select(MessageReaction).where(MessageReaction.message_id.in_(msg_ids))).all():
        reactions_by_msg[r.message_id].append(r)

    receipts_by_msg: dict[str, list[MessageReceipt]] = defaultdict(list)
    for rec in db.scalars(select(MessageReceipt).where(MessageReceipt.message_id.in_(msg_ids))).all():
        receipts_by_msg[rec.message_id].append(rec)

    reply_map: dict[str, Message] = {}
    if reply_ids:
        for rm in db.scalars(select(Message).where(Message.id.in_(reply_ids))).all():
            reply_map[rm.id] = rm

    user_ids = {m.sender_id for m in messages} | {rm.sender_id for rm in reply_map.values()}
    users_by_id: dict[str, User] = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
    }

    result: list[MessageOut] = []
    for m in messages:
        sender = users_by_id.get(m.sender_id)
        sender_name = sender.display_name if sender else "Unknown"
        sender_color = sender.avatar_color if sender else "#2563eb"
        sender_rr = sender.read_receipts_enabled if sender else True

        # Group reactions by emoji
        grouped: dict[str, list[str]] = defaultdict(list)
        for rx in reactions_by_msg.get(m.id, []):
            grouped[rx.emoji].append(rx.user_id)
        reaction_out = [
            ReactionGroupOut(
                emoji=emoji,
                count=len(uids),
                user_ids=uids,
                reacted_by_me=viewer_id in uids,
            )
            for emoji, uids in grouped.items()
        ]

        reply_out: ReplySnippetOut | None = None
        if m.reply_to_id and m.reply_to_id in reply_map:
            rm = reply_map[m.reply_to_id]
            rm_sender = users_by_id.get(rm.sender_id)
            reply_out = ReplySnippetOut(
                id=rm.id,
                sender_id=rm.sender_id,
                sender_name=rm_sender.display_name if rm_sender else "Unknown",
                type=rm.type,
                content=None if rm.deleted_for_everyone else rm.content,
                deleted_for_everyone=rm.deleted_for_everyone,
            )

        receipts = receipts_by_msg.get(m.id, [])
        delivery_status = compute_delivery_status(m, receipts, viewer_id, sender_rr)

        result.append(
            MessageOut(
                id=m.id,
                conversation_id=m.conversation_id,
                sender_id=m.sender_id,
                sender_name=sender_name,
                sender_avatar_color=sender_color,
                type=m.type,  # type: ignore[arg-type]
                content=None if m.deleted_for_everyone else m.content,
                attachment_url=None if m.deleted_for_everyone else m.attachment_url,
                attachment_name=None if m.deleted_for_everyone else m.attachment_name,
                attachment_mime=None if m.deleted_for_everyone else m.attachment_mime,
                attachment_size=None if m.deleted_for_everyone else m.attachment_size,
                voice_duration_ms=None if m.deleted_for_everyone else m.voice_duration_ms,
                reply_to_id=m.reply_to_id,
                reply_to=reply_out,
                forwarded_from_id=m.forwarded_from_id,
                forwarded_from_name=m.forwarded_from_name,
                edited_at=as_utc(m.edited_at),
                deleted_for_everyone=m.deleted_for_everyone,
                deleted_for_everyone_at=as_utc(m.deleted_for_everyone_at),
                is_pinned=m.is_pinned,
                pinned_by=m.pinned_by,
                pinned_at=as_utc(m.pinned_at),
                is_starred=m.id in starred_ids,
                expires_at=as_utc(m.expires_at),
                created_at=as_utc(m.created_at) or utcnow(),
                reactions=reaction_out,
                delivery_status=delivery_status,  # type: ignore[arg-type]
            )
        )
    return result


def serialize_conversation(db: Session, conv: Conversation, viewer_id: str) -> ConversationOut:
    participants = list(
        db.scalars(
            select(ConversationParticipant).where(
                ConversationParticipant.conversation_id == conv.id
            )
        ).all()
    )
    user_ids = [p.user_id for p in participants]
    users_by_id = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
    }

    part_out: list[ConversationParticipantOut] = []
    viewer_part: ConversationParticipant | None = None
    for p in participants:
        if p.user_id == viewer_id:
            viewer_part = p
        u = users_by_id.get(p.user_id)
        if u:
            part_out.append(
                ConversationParticipantOut(
                    user=serialize_user(u),
                    role=p.role,
                    unread_count=p.unread_count,
                    unread_from_message_id=p.unread_from_message_id,
                )
            )

    # Derive display title for 1:1 chats
    title = conv.title or ""
    if not conv.is_group:
        other = next((p.user for p in part_out if p.user.id != viewer_id), None)
        if other:
            title = other.display_name
        elif part_out:
            title = part_out[0].user.display_name
        else:
            title = "Direct Chat"
    elif not title:
        title = ", ".join(p.user.display_name for p in part_out[:3]) or "Group Chat"

    last_msg = db.scalar(
        select(Message)
        .where(Message.conversation_id == conv.id, active_messages_filter(viewer_id))
        .order_by(Message.created_at.desc())
        .limit(1)
    )
    pinned_msgs = list(
        db.scalars(
            select(Message)
            .where(
                Message.conversation_id == conv.id,
                Message.is_pinned.is_(True),
                Message.deleted_for_everyone.is_(False),
                active_messages_filter(viewer_id),
            )
            .order_by(Message.pinned_at.desc())
        ).all()
    )

    serialized_pool = serialize_messages(
        db,
        ([last_msg] if last_msg else []) + pinned_msgs,
        viewer_id,
    )
    last_msg_out = serialized_pool[0] if last_msg else None
    pinned_out = serialized_pool[1:] if last_msg else serialized_pool

    return ConversationOut(
        id=conv.id,
        title=title,
        is_group=conv.is_group,
        disappearing_seconds=conv.disappearing_seconds,
        unread_count=viewer_part.unread_count if viewer_part else 0,
        unread_from_message_id=viewer_part.unread_from_message_id if viewer_part else None,
        last_message=last_msg_out,
        pinned_messages=pinned_out,
        participants=part_out,
        updated_at=as_utc(conv.updated_at) or utcnow(),
    )


def create_message_receipts_and_expiry(
    db: Session, conv: Conversation, message: Message, sender_id: str
) -> list[str]:
    """Create initial receipts for all other participants and set disappearing expiry."""
    now = utcnow()
    if conv.disappearing_seconds and conv.disappearing_seconds > 0:
        message.expires_at = now + timedelta(seconds=conv.disappearing_seconds)

    participant_rows = list(
        db.scalars(
            select(ConversationParticipant).where(
                ConversationParticipant.conversation_id == conv.id
            )
        ).all()
    )
    recipient_ids: list[str] = []
    for p in participant_rows:
        if p.user_id == sender_id:
            continue
        recipient_ids.append(p.user_id)
        is_online = ws_manager.is_online(p.user_id)
        db.add(
            MessageReceipt(
                message_id=message.id,
                user_id=p.user_id,
                status="delivered" if is_online else "sent",
                delivered_at=now if is_online else None,
            )
        )
        p.unread_count += 1
        if not p.unread_from_message_id:
            p.unread_from_message_id = message.id

    conv.updated_at = now
    return recipient_ids


def mark_pending_delivered_for_user(db: Session, user_id: str) -> list[tuple[str, str]]:
    """Marks all 'sent' receipts for user_id as 'delivered'. Returns (message_id, sender_id)."""
    now = utcnow()
    rows = db.execute(
        select(MessageReceipt, Message.sender_id, Message.conversation_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            MessageReceipt.user_id == user_id,
            MessageReceipt.status == "sent",
        )
    ).all()
    updated: list[tuple[str, str]] = []
    for receipt, sender_id, _conv_id in rows:
        receipt.status = "delivered"
        receipt.delivered_at = now
        updated.append((receipt.message_id, sender_id))
    if updated:
        db.commit()
    return updated


def mark_conversation_read(db: Session, conversation_id: str, reader: User) -> list[dict]:
    """Marks conversation messages as read for reader, respecting read receipt privacy."""
    now = utcnow()
    part = get_participant(db, conversation_id, reader.id)
    if not part:
        return []

    part.unread_count = 0
    part.unread_from_message_id = None

    # Find latest visible message
    latest_msg = db.scalar(
        select(Message)
        .where(Message.conversation_id == conversation_id, active_messages_filter(reader.id))
        .order_by(Message.created_at.desc())
        .limit(1)
    )
    if latest_msg:
        part.last_read_message_id = latest_msg.id

    receipt_rows = db.execute(
        select(MessageReceipt, Message.sender_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            Message.conversation_id == conversation_id,
            MessageReceipt.user_id == reader.id,
            MessageReceipt.status != "read",
        )
    ).all()

    events: list[dict] = []
    sender_ids = {sender_id for _rec, sender_id in receipt_rows}
    senders_by_id = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(sender_ids))).all()
    }

    conv = db.get(Conversation, conversation_id)
    is_group = conv.is_group if conv else False

    for receipt, sender_id in receipt_rows:
        if not receipt.delivered_at:
            receipt.delivered_at = now
        sender = senders_by_id.get(sender_id)
        # Privacy rule: in 1:1 chats, if reader disabled read receipts or sender disabled them,
        # keep delivery status at 'delivered' instead of revealing read timestamp.
        allow_read_receipt = reader.read_receipts_enabled and (sender.read_receipts_enabled if sender else True)
        if is_group or allow_read_receipt:
            receipt.status = "read"
            receipt.read_at = now
        else:
            receipt.status = "delivered"

        events.append(
            {
                "message_id": receipt.message_id,
                "conversation_id": conversation_id,
                "sender_id": sender_id,
                "reader_id": reader.id,
                "status": receipt.status,
                "delivered_at": (as_utc(receipt.delivered_at) or now).isoformat(),
                "read_at": as_utc(receipt.read_at).isoformat() if receipt.read_at else None,
            }
        )

    db.commit()
    return events


def build_receipts_info(db: Session, message: Message, viewer: User) -> tuple[list[ReceiptOut], bool]:
    receipts = list(
        db.scalars(select(MessageReceipt).where(MessageReceipt.message_id == message.id)).all()
    )
    user_ids = [r.user_id for r in receipts]
    users_by_id = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()
    }
    restricted = not viewer.read_receipts_enabled
    out: list[ReceiptOut] = []
    for r in receipts:
        u = users_by_id.get(r.user_id)
        if not u:
            continue
        status = r.status
        read_at = as_utc(r.read_at)
        if restricted and status == "read":
            status = "delivered"
            read_at = None
        out.append(
            ReceiptOut(
                user_id=u.id,
                username=u.username,
                display_name=u.display_name,
                status=status,  # type: ignore[arg-type]
                delivered_at=as_utc(r.delivered_at),
                read_at=read_at,
            )
        )
    return out, restricted


def cleanup_expired_messages(db: Session) -> list[tuple[str, str]]:
    """Deletes expired disappearing messages and returns list of (message_id, conversation_id)."""
    now = utcnow()
    expired = list(
        db.scalars(
            select(Message).where(Message.expires_at.is_not(None), Message.expires_at <= now)
        ).all()
    )
    if not expired:
        return []
    removed: list[tuple[str, str]] = []
    for msg in expired:
        removed.append((msg.id, msg.conversation_id))
        db.delete(msg)
    db.commit()
    return removed
