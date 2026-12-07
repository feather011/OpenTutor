"""Web import candidates and immutable text snapshots.

A candidate is a short-lived preview owned by one account; it is not a resource.
A snapshot is the readable source of a confirmed web resource and is never
updated in place. The quota row is only a per-account serialization point.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = [
    "ResourceWebSnapshotRow",
    "WebImportCandidateRow",
    "WebPreviewQuotaRow",
]

CANDIDATE_STATUSES = ("pending", "confirming", "confirmed", "cancelled")


class WebImportCandidateRow(Base):
    """A reviewed preview that may become one web resource."""

    __tablename__ = "web_import_candidates"
    __table_args__ = (
        Index("ix_web_import_candidates_user_status", "user_id", "status"),
        Index("ix_web_import_candidates_user_expires", "user_id", "expires_at"),
        Index("ix_web_import_candidates_project", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    requested_url: Mapped[str] = mapped_column(Text, nullable=False)
    resolved_url: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    source_name: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    content_type: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    charset: Mapped[str] = mapped_column(String(50), nullable=False, default="")
    text: Mapped[str] = mapped_column(Text, nullable=False, deferred=True)
    excerpt: Mapped[str] = mapped_column(Text, nullable=False, default="")
    text_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    html_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    text_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    extractor_version: Mapped[str] = mapped_column(String(100), nullable=False)
    coverage: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    confirmed_resource_id: Mapped[str | None] = mapped_column(
        String(36), nullable=True, unique=True
    )
    confirm_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ResourceWebSnapshotRow(Base):
    """The immutable extracted text and provenance of one web resource."""

    __tablename__ = "resource_web_snapshots"

    resource_id: Mapped[str] = mapped_column(
        ForeignKey(
            "resources.id", ondelete="CASCADE", name="fk_resource_web_snapshots_resource_id"
        ),
        primary_key=True,
    )
    requested_url: Mapped[str] = mapped_column(Text, nullable=False)
    resolved_url: Mapped[str] = mapped_column(Text, nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    charset: Mapped[str] = mapped_column(String(50), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False, deferred=True)
    text_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    html_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    text_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    extractor_version: Mapped[str] = mapped_column(String(100), nullable=False)
    coverage: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class WebPreviewQuotaRow(Base):
    """A per-account row used only to serialize pending-candidate checks."""

    __tablename__ = "web_preview_quotas"

    user_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    touched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
