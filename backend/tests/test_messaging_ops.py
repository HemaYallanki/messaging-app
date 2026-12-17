import os
import sys
from datetime import timedelta
from pathlib import Path

# Ensure backend/ is importable and use an isolated test DB
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

TEST_DB_PATH = BACKEND_DIR / "test_messaging.db"
if TEST_DB_PATH.exists():
    TEST_DB_PATH.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH.as_posix()}"
os.environ["DISAPPEARING_CLEANUP_INTERVAL_SEC"] = "60"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from app.database import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Message, utcnow  # noqa: E402
from app.services import cleanup_expired_messages  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    engine.dispose()
    if TEST_DB_PATH.exists():
        TEST_DB_PATH.unlink()


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_all_18_messaging_operations(client: TestClient):
    # Register two fresh users (plus seeded alice/bob/charlie)
    r_u1 = client.post(
        "/api/auth/register",
        json={"username": "u1", "display_name": "User One", "password": "StrongPass@123"},
    )
    assert r_u1.status_code == 201, r_u1.text
    t1 = r_u1.json()["access_token"]

    r_u2 = client.post(
        "/api/auth/register",
        json={"username": "u2", "display_name": "User Two", "password": "StrongPass@123"},
    )
    assert r_u2.status_code == 201, r_u2.text
    t2 = r_u2.json()["access_token"]
    u2_id = r_u2.json()["user"]["id"]

    r_u3 = client.post(
        "/api/auth/register",
        json={"username": "u3", "display_name": "User Three", "password": "StrongPass@123"},
    )
    assert r_u3.status_code == 201
    t3 = r_u3.json()["access_token"]
    u3_id = r_u3.json()["user"]["id"]

    # Create 1:1 conversation u1 <-> u2 and second conversation u1 <-> u3
    conv12 = client.post(
        "/api/conversations",
        json={"participant_ids": [u2_id]},
        headers=_auth_headers(t1),
    ).json()
    conv12_id = conv12["id"]

    conv13 = client.post(
        "/api/conversations",
        json={"participant_ids": [u3_id]},
        headers=_auth_headers(t1),
    ).json()
    conv13_id = conv13["id"]

    # 1 & 2: Send message & Receive message (via WebSocket + REST)
    with client.websocket_connect(f"/ws?token={t2}") as ws2:
        # Drain initial presence event
        ws2.receive_json()

        send_res = client.post(
            f"/api/conversations/{conv12_id}/messages",
            json={"type": "text", "content": "Hello User Two!"},
            headers=_auth_headers(t1),
        )
        assert send_res.status_code == 201, send_res.text
        msg1 = send_res.json()
        assert msg1["content"] == "Hello User Two!"
        assert msg1["delivery_status"] == "delivered"

        received_events = []
        for _ in range(2):
            received_events.append(ws2.receive_json())
        event_names = {ev["event"] for ev in received_events}
        assert "message.created" in event_names

    # u2 fetches messages
    msgs_u2 = client.get(
        f"/api/conversations/{conv12_id}/messages", headers=_auth_headers(t2)
    ).json()
    assert len(msgs_u2) == 1
    assert msgs_u2[0]["id"] == msg1["id"]

    # 3: Edit message
    edit_res = client.patch(
        f"/api/messages/{msg1['id']}",
        json={"content": "Hello User Two (edited)!"},
        headers=_auth_headers(t1),
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["content"] == "Hello User Two (edited)!"
    assert edit_res.json()["edited_at"] is not None

    # 6: Reply to message
    reply_res = client.post(
        f"/api/conversations/{conv12_id}/messages",
        json={"type": "text", "content": "Got it, replying!", "reply_to_id": msg1["id"]},
        headers=_auth_headers(t2),
    )
    assert reply_res.status_code == 201
    msg2 = reply_res.json()
    assert msg2["reply_to"]["id"] == msg1["id"]
    assert msg2["reply_to"]["content"] == "Hello User Two (edited)!"

    # 7: Forward message to conv13
    fwd_res = client.post(
        f"/api/messages/{msg1['id']}/forward",
        json={"target_conversation_ids": [conv13_id]},
        headers=_auth_headers(t1),
    )
    assert fwd_res.status_code == 201 or fwd_res.status_code == 200
    fwd_msgs = fwd_res.json()
    assert len(fwd_msgs) == 1
    assert fwd_msgs[0]["forwarded_from_id"] == msg1["id"]
    assert fwd_msgs[0]["content"] == "Hello User Two (edited)!"

    # 9: React to message
    react_res = client.post(
        f"/api/messages/{msg1['id']}/reactions",
        json={"emoji": "👍"},
        headers=_auth_headers(t2),
    )
    assert react_res.status_code == 200
    assert react_res.json()["reactions"][0]["emoji"] == "👍"
    assert react_res.json()["reactions"][0]["count"] == 1

    # 10: Star message
    star_res = client.post(f"/api/messages/{msg1['id']}/star", headers=_auth_headers(t1))
    assert star_res.status_code == 200
    assert star_res.json()["is_starred"] is True
    starred_list = client.get("/api/messages/starred", headers=_auth_headers(t1)).json()
    assert any(m["id"] == msg1["id"] for m in starred_list)

    # 11: Pin message
    pin_res = client.post(f"/api/messages/{msg1['id']}/pin", headers=_auth_headers(t1))
    assert pin_res.status_code == 200
    assert pin_res.json()["is_pinned"] is True
    pinned_list = client.get(
        f"/api/conversations/{conv12_id}/pinned", headers=_auth_headers(t2)
    ).json()
    assert len(pinned_list) == 1

    # 12: Search message
    search_res = client.get(
        "/api/messages/search", params={"q": "replying"}, headers=_auth_headers(t1)
    )
    assert search_res.status_code == 200
    assert any(m["id"] == msg2["id"] for m in search_res.json())

    # 13: Mark message as unread & 18: Manage delivery/read status
    unread_res = client.post(f"/api/messages/{msg1['id']}/unread", headers=_auth_headers(t2))
    assert unread_res.status_code == 200
    assert unread_res.json()["unread_from_message_id"] == msg1["id"]
    assert unread_res.json()["unread_count"] >= 1

    read_res = client.post(f"/api/conversations/{conv12_id}/read", headers=_auth_headers(t2))
    assert read_res.status_code == 200

    # 14: View message information
    info_res = client.get(f"/api/messages/{msg1['id']}/info", headers=_auth_headers(t1))
    assert info_res.status_code == 200
    info_data = info_res.json()
    assert info_data["message"]["id"] == msg1["id"]
    assert len(info_data["receipts"]) == 1
    assert info_data["receipts"][0]["status"] == "read"
    assert info_data["receipts"][0]["read_at"] is not None

    # 18b: Disable read receipts privacy setting for u3 and verify read timestamp hidden
    client.patch(
        "/api/users/me/settings",
        json={"read_receipts_enabled": False},
        headers=_auth_headers(t3),
    )
    msg_to_u3 = client.post(
        f"/api/conversations/{conv13_id}/messages",
        json={"type": "text", "content": "Privacy check"},
        headers=_auth_headers(t1),
    ).json()
    client.post(f"/api/conversations/{conv13_id}/read", headers=_auth_headers(t3))
    info_u3 = client.get(
        f"/api/messages/{msg_to_u3['id']}/info", headers=_auth_headers(t1)
    ).json()
    assert info_u3["receipts"][0]["status"] == "delivered"
    assert info_u3["receipts"][0]["read_at"] is None

    # 15: Share media and documents
    upload_doc = client.post(
        "/api/uploads",
        files={"file": ("spec.pdf", b"%PDF-1.4 sample content", "application/pdf")},
        headers=_auth_headers(t1),
    )
    assert upload_doc.status_code == 201, upload_doc.text
    doc_meta = upload_doc.json()
    assert doc_meta["suggested_type"] == "document"

    doc_msg = client.post(
        f"/api/conversations/{conv12_id}/messages",
        json={
            "type": "document",
            "content": "Project Spec",
            "attachment_url": doc_meta["url"],
            "attachment_name": doc_meta["name"],
            "attachment_mime": doc_meta["mime"],
            "attachment_size": doc_meta["size"],
        },
        headers=_auth_headers(t1),
    )
    assert doc_msg.status_code == 201
    assert doc_msg.json()["attachment_name"] == "spec.pdf"

    # 16: Send voice message
    upload_voice = client.post(
        "/api/uploads",
        files={"file": ("voice.webm", b"OggS-fake-audio-bytes", "audio/webm")},
        headers=_auth_headers(t1),
    )
    assert upload_voice.status_code == 201
    v_meta = upload_voice.json()
    assert v_meta["suggested_type"] == "voice"

    voice_msg = client.post(
        f"/api/conversations/{conv12_id}/messages",
        json={
            "type": "voice",
            "attachment_url": v_meta["url"],
            "attachment_name": v_meta["name"],
            "attachment_mime": v_meta["mime"],
            "attachment_size": v_meta["size"],
            "voice_duration_ms": 4200,
        },
        headers=_auth_headers(t1),
    )
    assert voice_msg.status_code == 201
    assert voice_msg.json()["voice_duration_ms"] == 4200

    # 4: Delete message for me
    del_me = client.delete(f"/api/messages/{msg2['id']}/for-me", headers=_auth_headers(t1))
    assert del_me.status_code == 200
    u1_msgs = client.get(
        f"/api/conversations/{conv12_id}/messages", headers=_auth_headers(t1)
    ).json()
    assert all(m["id"] != msg2["id"] for m in u1_msgs)
    u2_msgs_after = client.get(
        f"/api/conversations/{conv12_id}/messages", headers=_auth_headers(t2)
    ).json()
    assert any(m["id"] == msg2["id"] for m in u2_msgs_after)

    # 5: Delete message for everyone
    del_all = client.delete(
        f"/api/messages/{msg1['id']}/for-everyone", headers=_auth_headers(t1)
    )
    assert del_all.status_code == 200
    assert del_all.json()["deleted_for_everyone"] is True
    assert del_all.json()["content"] is None

    # 17: Manage disappearing messages
    dis_res = client.patch(
        f"/api/conversations/{conv12_id}/disappearing",
        json={"disappearing_seconds": 30},
        headers=_auth_headers(t1),
    )
    assert dis_res.status_code == 200
    assert dis_res.json()["disappearing_seconds"] == 30

    exp_msg = client.post(
        f"/api/conversations/{conv12_id}/messages",
        json={"type": "text", "content": "Vanishing soon"},
        headers=_auth_headers(t1),
    ).json()
    assert exp_msg["expires_at"] is not None

    # Force expiry in DB and verify cleanup removes it
    with SessionLocal() as db:
        m_row = db.get(Message, exp_msg["id"])
        assert m_row is not None
        m_row.expires_at = utcnow() - timedelta(seconds=5)
        db.commit()
        removed = cleanup_expired_messages(db)
        assert any(mid == exp_msg["id"] for mid, _cid in removed)

    after_exp = client.get(
        f"/api/conversations/{conv12_id}/messages", headers=_auth_headers(t1)
    ).json()
    assert all(m["id"] != exp_msg["id"] for m in after_exp)


def test_password_security_and_rate_limiting(client: TestClient):
    # Weak passwords rejected
    for weak in ["short", "alllowercase1!", "NOLOWERCASE1!", "NoDigitsHere!", "NoSpecialChar1", "secuser@123"]:
        res = client.post(
            "/api/auth/register",
            json={"username": "secuser", "display_name": "Sec User", "password": weak},
        )
        assert res.status_code == 422, f"Expected 422 for weak password {weak!r}, got {res.status_code}"

    # Strong registration succeeds
    ok = client.post(
        "/api/auth/register",
        json={"username": "secuser", "display_name": "Sec User", "password": "VaultKey#2026"},
    )
    assert ok.status_code == 201, ok.text
    token = ok.json()["access_token"]

    # Change password enforces strength and rotates credentials
    bad_cp = client.post(
        "/api/auth/change-password",
        json={"current_password": "VaultKey#2026", "new_password": "weak"},
        headers=_auth_headers(token),
    )
    assert bad_cp.status_code == 422

    good_cp = client.post(
        "/api/auth/change-password",
        json={"current_password": "VaultKey#2026", "new_password": "VaultKey#2027!"},
        headers=_auth_headers(token),
    )
    assert good_cp.status_code == 200

    # Login with new password works
    new_login = client.post(
        "/api/auth/login",
        json={"username": "secuser", "password": "VaultKey#2027!"},
    )
    assert new_login.status_code == 200

    # 5 failed logins trigger 429 rate-limit lockout
    for _ in range(5):
        fail = client.post(
            "/api/auth/login",
            json={"username": "secuser", "password": "WrongPassword!1"},
        )
        assert fail.status_code == 401

    locked = client.post(
        "/api/auth/login",
        json={"username": "secuser", "password": "VaultKey#2027!"},
    )
    assert locked.status_code == 429
