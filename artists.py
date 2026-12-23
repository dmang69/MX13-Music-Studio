"""Artist Forge CRUD endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Artist, User
from app.security import assert_tenant_access, get_current_user, record_audit

router = APIRouter(prefix="/artists", tags=["Artist Forge"])


class ArtistCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=160)
    persona_title: str = ""
    genre: str = "Electronic / Rock"
    subgenre: str = ""
    bio: str = ""
    visual_identity: str = ""
    vocal_profile_summary: str = ""
    avatar_url: str = ""
    banner_url: str = ""
    brand_colors: list[str] = Field(default_factory=lambda: ["#FF2A5F", "#0D0F18", "#00E5FF"])
    tags: list[str] = Field(default_factory=list)
    social_links: dict[str, Any] = Field(default_factory=dict)
    roster_status: str = "active"


class ArtistUpdate(BaseModel):
    name: str | None = None
    persona_title: str | None = None
    genre: str | None = None
    subgenre: str | None = None
    bio: str | None = None
    visual_identity: str | None = None
    vocal_profile_summary: str | None = None
    avatar_url: str | None = None
    banner_url: str | None = None
    brand_colors: list[str] | None = None
    tags: list[str] | None = None
    social_links: dict[str, Any] | None = None
    roster_status: str | None = None


@router.get("")
def list_artists(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(Artist)
        .filter(Artist.tenant_id == user.tenant_id)
        .order_by(Artist.created_at.desc())
        .all()
    )
    return {"artists": [a.to_dict() for a in rows]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_artist(
    payload: ArtistCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    artist = Artist(
        tenant_id=user.tenant_id,
        **payload.model_dump(),
    )
    db.add(artist)
    db.flush()
    record_audit(
        db,
        action="artist.create",
        resource_type="artist",
        resource_id=artist.id,
        user=user,
        details={"name": artist.name},
        request=request,
    )
    db.commit()
    db.refresh(artist)
    return {"artist": artist.to_dict()}


@router.put("/{artist_id}")
def update_artist(
    artist_id: str,
    payload: ArtistUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    artist = db.get(Artist, artist_id)
    if not artist:
        raise HTTPException(status_code=404, detail="Artist not found.")
    assert_tenant_access(artist.tenant_id, user)

    updates = payload.model_dump(exclude_none=True)
    for k, v in updates.items():
        setattr(artist, k, v)
    record_audit(
        db,
        action="artist.update",
        resource_type="artist",
        resource_id=artist.id,
        user=user,
        details={"fields": list(updates.keys())},
        request=request,
    )
    db.commit()
    db.refresh(artist)
    return {"artist": artist.to_dict()}


@router.delete("/{artist_id}")
def delete_artist(
    artist_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    artist = db.get(Artist, artist_id)
    if not artist:
        raise HTTPException(status_code=404, detail="Artist not found.")
    assert_tenant_access(artist.tenant_id, user)

    name = artist.name
    db.delete(artist)
    record_audit(
        db,
        action="artist.delete",
        resource_type="artist",
        resource_id=artist_id,
        user=user,
        details={"name": name},
        request=request,
    )
    db.commit()
    return {"deleted": True, "id": artist_id}
