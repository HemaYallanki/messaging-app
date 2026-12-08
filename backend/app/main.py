import asyncio
import contextlib
from contextlib import asynccontextmanager
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.config import CORS_ORIGINS, DISAPPEARING_CLEANUP_INTERVAL_SEC, UPLOAD_DIR
from app.database import Base, SessionLocal, engine
from app.models import Conversation, ConversationParticipant, User, utcnow
from app.routes_auth import router as auth_router
from app.routes_conversations import router as conversations_router
from app.routes_messages import router as messages_router
from app.routes_uploads import router as uploads_router
from app.security import decode_access_token, hash_password
from app.services import (
    cleanup_expired_messages,
    get_conversation_participant_ids,
    mark_pending_delivered_for_user,
)
from app.ws import ws_manager


def seed_demo_data() -> None:
    db = SessionLocal()
    try:
        existing = db.scalar(select(User).limit(1))
        if existing:
            return
        alice = User(
            username="alice",
            display_name="Alice Carter",
            password_hash=hash_password("password123"),
            avatar_color="#2563eb",
        )
        bob = User(
            username="bob",
            display_name="Bob Rivera",
            password_hash=hash_password("password123"),
            avatar_color="#059669",
        )
        charlie = User(
            username="charlie",
            display_name="Charlie Kim",
            password_hash=hash_password("password123"),
            avatar_color="#7c3aed",
        )
        db.add_all([alice, bob, charlie])
        db.flush()

        direct_conv = Conversation(
            is_group=False,
            created_by=alice.id,
            updated_at=utcnow(),
        )
        group_conv = Conversation(
            title="Product Launch Team",
            is_group=True,
            created_by=alice.id,
            updated_at=utcnow(),
        )
        db.add_all([direct_conv, group_conv])
        db.flush()

        db.add_all(
            [
                ConversationParticipant(conversation_id=direct_conv.id, user_id=alice.id, role="admin"),
                ConversationParticipant(conversation_id=direct_conv.id, user_id=bob.id, role="member"),
                ConversationParticipant(conversation_id=group_conv.id, user_id=alice.id, role="admin"),
                ConversationParticipant(conversation_id=group_conv.id, user_id=bob.id, role="member"),
                ConversationParticipant(conversation_id=group_conv.id, user_id=charlie.id, role="member"),
            ]
        )
        db.commit()
    finally:
        db.close()


async def _disappearing_reaper_loop() -> None:
    while True:
        await asyncio.sleep(DISAPPEARING_CLEANUP_INTERVAL_SEC)
        db = SessionLocal()
        try:
            removed = cleanup_expired_messages(db)
            if removed:
                by_conv: dict[str, list[str]] = {}
                for msg_id, conv_id in removed:
                    by_conv.setdefault(conv_id, []).append(msg_id)
                for conv_id, msg_ids in by_conv.items():
                    pids = get_conversation_participant_ids(db, conv_id)
                    await ws_manager.broadcast_to_users(
                        pids,
                        "message.expired",
                        {"conversation_id": conv_id, "message_ids": msg_ids},
                    )
        except Exception:
            pass
        finally:
            db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    seed_demo_data()
    reaper_task = asyncio.create_task(_disappearing_reaper_loop())
    try:
        yield
    finally:
        reaper_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await reaper_task


app = FastAPI(title="PulseChat Messaging API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS if CORS_ORIGINS else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(conversations_router)
app.include_router(messages_router)
app.include_router(uploads_router)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "pulsechat-api"}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = Query(...)):
    try:
        payload = decode_access_token(token)
        user_id = payload["sub"]
    except Exception:
        await websocket.close(code=4401)
        return

    await ws_manager.connect(user_id, websocket)

    # Mark user online and deliver any pending 'sent' messages
    db = SessionLocal()
    try:
        user = db.get(User, user_id)
        if user:
            user.last_seen_at = utcnow()
            db.commit()
        delivered = mark_pending_delivered_for_user(db, user_id)
        for msg_id, sender_id in delivered:
            await ws_manager.send_to_user(
                sender_id,
                "receipt.updated",
                {
                    "message_id": msg_id,
                    "reader_id": user_id,
                    "status": "delivered",
                    "delivered_at": utcnow().isoformat(),
                },
            )
    finally:
        db.close()

    await ws_manager.broadcast_to_users(
        ws_manager.online_user_ids(),
        "presence.updated",
        {"user_id": user_id, "online": True},
    )

    try:
        while True:
            data = await websocket.receive_json()
            event_type = data.get("event")
            if event_type == "ping":
                await websocket.send_json({"event": "pong", "payload": {}})
            elif event_type == "typing":
                conv_id = data.get("conversation_id")
                is_typing = bool(data.get("is_typing", True))
                if conv_id:
                    db = SessionLocal()
                    try:
                        pids = [
                            uid
                            for uid in get_conversation_participant_ids(db, conv_id)
                            if uid != user_id
                        ]
                    finally:
                        db.close()
                    await ws_manager.broadcast_to_users(
                        pids,
                        "typing.updated",
                        {
                            "conversation_id": conv_id,
                            "user_id": user_id,
                            "is_typing": is_typing,
                        },
                    )
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect(user_id, websocket)
        db = SessionLocal()
        try:
            user = db.get(User, user_id)
            if user:
                user.last_seen_at = utcnow()
                db.commit()
        finally:
            db.close()
        await ws_manager.broadcast_to_users(
            ws_manager.online_user_ids(),
            "presence.updated",
            {"user_id": user_id, "online": False},
        )
