from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Conversation, ConversationParticipant, Message, User, utcnow
from app.schemas import (
    ConversationCreateRequest,
    ConversationOut,
    DisappearingUpdateRequest,
    MessageOut,
)
from app.security import get_current_user
from app.services import (
    active_messages_filter,
    get_conversation_participant_ids,
    get_participant,
    mark_conversation_read,
    serialize_conversation,
    serialize_messages,
)
from app.ws import ws_manager

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationOut])
def list_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conv_ids = list(
        db.scalars(
            select(ConversationParticipant.conversation_id).where(
                ConversationParticipant.user_id == current_user.id
            )
        ).all()
    )
    if not conv_ids:
        return []
    convs = list(
        db.scalars(
            select(Conversation)
            .where(Conversation.id.in_(conv_ids))
            .order_by(Conversation.updated_at.desc())
        ).all()
    )
    return [serialize_conversation(db, c, current_user.id) for c in convs]


@router.post("", response_model=ConversationOut, status_code=status.HTTP_201_CREATED)
async def create_conversation(
    payload: ConversationCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    unique_ids = list(dict.fromkeys([current_user.id, *payload.participant_ids]))
    users = list(db.scalars(select(User).where(User.id.in_(unique_ids))).all())
    if len(users) != len(unique_ids):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="One or more users not found")

    is_group = payload.is_group or len(unique_ids) > 2

    # Reuse existing 1:1 conversation if found
    if not is_group and len(unique_ids) == 2:
        my_convs = list(
            db.scalars(
                select(Conversation)
                .join(ConversationParticipant)
                .where(
                    ConversationParticipant.user_id == current_user.id,
                    Conversation.is_group.is_(False),
                )
            ).all()
        )
        other_id = [uid for uid in unique_ids if uid != current_user.id][0]
        for conv in my_convs:
            pids = set(get_conversation_participant_ids(db, conv.id))
            if pids == {current_user.id, other_id}:
                return serialize_conversation(db, conv, current_user.id)

    conv = Conversation(
        title=payload.title.strip() if payload.title else None,
        is_group=is_group,
        disappearing_seconds=payload.disappearing_seconds or None,
        created_by=current_user.id,
        updated_at=utcnow(),
    )
    db.add(conv)
    db.flush()

    for uid in unique_ids:
        db.add(
            ConversationParticipant(
                conversation_id=conv.id,
                user_id=uid,
                role="admin" if uid == current_user.id else "member",
            )
        )
    db.commit()
    db.refresh(conv)

    for uid in unique_ids:
        conv_data = serialize_conversation(db, conv, uid).model_dump(mode="json")
        await ws_manager.send_to_user(uid, "conversation.created", conv_data)

    return serialize_conversation(db, conv, current_user.id)


@router.get("/{conversation_id}", response_model=ConversationOut)
def get_conversation(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    return serialize_conversation(db, conv, current_user.id)


@router.patch("/{conversation_id}/disappearing", response_model=ConversationOut)
async def update_disappearing_messages(
    conversation_id: str,
    payload: DisappearingUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")

    conv.disappearing_seconds = payload.disappearing_seconds if payload.disappearing_seconds else None
    conv.updated_at = utcnow()
    db.commit()
    db.refresh(conv)

    pids = get_conversation_participant_ids(db, conversation_id)
    for uid in pids:
        await ws_manager.send_to_user(
            uid,
            "conversation.updated",
            serialize_conversation(db, conv, uid).model_dump(mode="json"),
        )
    return serialize_conversation(db, conv, current_user.id)


@router.post("/{conversation_id}/read")
async def mark_read(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")

    events = mark_conversation_read(db, conversation_id, current_user)
    pids = get_conversation_participant_ids(db, conversation_id)
    for ev in events:
        await ws_manager.broadcast_to_users(pids, "receipt.updated", ev)

    conv = db.get(Conversation, conversation_id)
    if conv:
        await ws_manager.send_to_user(
            current_user.id,
            "conversation.updated",
            serialize_conversation(db, conv, current_user.id).model_dump(mode="json"),
        )
    return {"marked": len(events), "events": events}


@router.get("/{conversation_id}/pinned", response_model=list[MessageOut])
def list_pinned_messages(
    conversation_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not get_participant(db, conversation_id, current_user.id):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a participant")
    msgs = list(
        db.scalars(
            select(Message)
            .where(
                Message.conversation_id == conversation_id,
                Message.is_pinned.is_(True),
                Message.deleted_for_everyone.is_(False),
                active_messages_filter(current_user.id),
            )
            .order_by(Message.pinned_at.desc())
        ).all()
    )
    return serialize_messages(db, msgs, current_user.id)
