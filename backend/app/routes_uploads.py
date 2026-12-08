import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status

from app.config import MAX_UPLOAD_BYTES, UPLOAD_DIR
from app.models import User
from app.schemas import UploadOut
from app.security import get_current_user

router = APIRouter(prefix="/api", tags=["uploads"])


def _infer_type(mime: str) -> str:
    lower = mime.lower()
    if lower.startswith("image/"):
        return "image"
    if lower.startswith("video/"):
        return "video"
    if lower.startswith("audio/"):
        return "voice"
    return "document"


@router.post("/uploads", response_model=UploadOut, status_code=status.HTTP_201_CREATED)
async def upload_file(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
):
    _ = current_user
    data = await file.read()
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds {MAX_UPLOAD_BYTES // (1024 * 1024)} MB limit",
        )
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file")

    original_name = Path(file.filename or "attachment.bin").name
    ext = Path(original_name).suffix[:16]
    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest = UPLOAD_DIR / stored_name
    dest.write_bytes(data)

    mime = file.content_type or "application/octet-stream"
    return UploadOut(
        url=f"/uploads/{stored_name}",
        name=original_name,
        mime=mime,
        size=len(data),
        suggested_type=_infer_type(mime),  # type: ignore[arg-type]
    )
