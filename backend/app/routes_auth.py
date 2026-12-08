import random
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, utcnow
from app.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    UserOut,
    UserSettingsUpdate,
)
from app.security import create_access_token, get_current_user, hash_password, verify_password
from app.services import serialize_user

router = APIRouter(prefix="/api", tags=["auth"])

AVATAR_COLORS = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#4f46e5"]


@router.post("/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthRegisterRequest, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    if db.scalar(select(User).where(User.username == username)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username already taken")

    user = User(
        username=username,
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        avatar_color=random.choice(AVATAR_COLORS),
        last_seen_at=utcnow(),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.username)
    return AuthResponse(access_token=token, user=serialize_user(user))


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: AuthLoginRequest, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    user = db.scalar(select(User).where(User.username == username))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )
    user.last_seen_at = utcnow()
    db.commit()
    token = create_access_token(user.id, user.username)
    return AuthResponse(access_token=token, user=serialize_user(user))


@router.get("/users/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return serialize_user(current_user)


@router.patch("/users/me/settings", response_model=UserOut)
def update_my_settings(
    payload: UserSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.read_receipts_enabled is not None:
        current_user.read_receipts_enabled = payload.read_receipts_enabled
    if payload.display_name is not None:
        current_user.display_name = payload.display_name.strip()
    db.commit()
    db.refresh(current_user)
    return serialize_user(current_user)


@router.get("/users", response_model=list[UserOut])
def list_users(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    users = list(db.scalars(select(User).order_by(User.display_name.asc())).all())
    return [serialize_user(u) for u in users if u.id != current_user.id]
