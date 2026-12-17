import random
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User, utcnow
from app.schemas import (
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResponse,
    ChangePasswordRequest,
    UserOut,
    UserSettingsUpdate,
)
from app.security import (
    create_access_token,
    get_current_user,
    hash_password,
    login_rate_limiter,
    validate_password_strength,
    verify_password,
)
from app.services import serialize_user

router = APIRouter(prefix="/api", tags=["auth"])

AVATAR_COLORS = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#db2777", "#0891b2", "#4f46e5"]


def _ensure_strong_password(password: str, username: str) -> None:
    unmet = validate_password_strength(password, username)
    if unmet:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Password must include: {', '.join(unmet)}.",
        )


@router.post("/auth/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthRegisterRequest, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    if not username or " " in username:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Username cannot contain spaces",
        )
    _ensure_strong_password(payload.password, username)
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
def login(payload: AuthLoginRequest, request: Request, db: Session = Depends(get_db)):
    username = payload.username.strip().lower()
    client_host = request.client.host if request.client else "unknown"
    rate_key = f"{username}:{client_host}"
    login_rate_limiter.check_allowed(rate_key)

    user = db.scalar(select(User).where(User.username == username))
    if not user or not verify_password(payload.password, user.password_hash):
        login_rate_limiter.record_failure(rate_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    login_rate_limiter.reset(rate_key)
    user.last_seen_at = utcnow()
    db.commit()
    token = create_access_token(user.id, user.username)
    return AuthResponse(access_token=token, user=serialize_user(user))


@router.post("/auth/change-password")
def change_password(
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect",
        )
    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="New password must be different from current password",
        )
    _ensure_strong_password(payload.new_password, current_user.username)
    current_user.password_hash = hash_password(payload.new_password)
    db.commit()
    return {"status": "password_updated"}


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
