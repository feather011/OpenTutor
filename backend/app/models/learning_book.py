"""Learning book persistence.

Book content is separate from knowledge chapters and learning-path steps. A
book belongs to one project; chapters carry ordered content; generation runs
hold claim/fencing state; previews hold generated replacements until the
learner confirms them.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = [
    "LearningBookChapterPreviewRow",
    "LearningBookChapterRow",
    "LearningBookGenerationRunRow",
    "LearningBookRow",
]


def _uuid() -> str:
    return str(uuid.uuid4())


class LearningBookRow(Base):
    """One book per project in v1; the id leaves room for future books."""

    __tablename__ = "learning_books"
    __table_args__ = (
        UniqueConstraint("project_id", name="uq_learning_books_project"),
        Index("ix_learning_books_user_project", "user_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_projects.id",
            name="fk_learning_books_project_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    goal: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="outline_draft")
    #: True when selected resources changed after the outline was generated.
    outline_stale: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    selected_resource_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    outline_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    generation_epoch: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningBookChapterRow(Base):
    """An outline entry and, after generation, a readable chapter."""

    __tablename__ = "learning_book_chapters"
    __table_args__ = (
        Index("ix_learning_book_chapters_book_position", "book_id", "position"),
        Index("ix_learning_book_chapters_book_status", "book_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    book_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_books.id",
            name="fk_learning_book_chapters_book_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    citations: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="outline")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningBookGenerationRunRow(Base):
    """Outline/chapter generation with claim, lease and fencing state."""

    __tablename__ = "learning_book_generation_runs"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "client_request_id",
            name="uq_learning_book_runs_user_request",
        ),
        UniqueConstraint(
            "active_outline_book_id",
            name="uq_learning_book_runs_active_outline",
        ),
        UniqueConstraint(
            "active_chapter_id",
            name="uq_learning_book_runs_active_chapter",
        ),
        Index("ix_learning_book_runs_book_status", "book_id", "status"),
        Index("ix_learning_book_runs_chapter_status", "chapter_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    book_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_books.id",
            name="fk_learning_book_runs_book_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    chapter_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey(
            "learning_book_chapters.id",
            name="fk_learning_book_runs_chapter_id",
            ondelete="CASCADE",
        ),
        nullable=True,
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="running")
    claim_token: Mapped[str] = mapped_column(String(36), nullable=False)
    lease_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    request_fingerprint: Mapped[str] = mapped_column(String(128), nullable=False)
    client_request_id: Mapped[str] = mapped_column(String(100), nullable=False)
    base_outline_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    base_chapter_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sources_snapshot: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    error_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    #: Non-null only while the run is active; unique prevents a second outline run.
    active_outline_book_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    #: Non-null only while the run is active; unique prevents a second chapter run.
    active_chapter_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningBookChapterPreviewRow(Base):
    """A generated replacement awaiting explicit confirmation."""

    __tablename__ = "learning_book_chapter_previews"
    __table_args__ = (
        UniqueConstraint("run_id", name="uq_learning_book_previews_run"),
        UniqueConstraint(
            "active_chapter_id",
            name="uq_learning_book_previews_active_chapter",
        ),
        Index("ix_learning_book_previews_chapter_status", "chapter_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    book_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_books.id",
            name="fk_learning_book_previews_book_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    chapter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_book_chapters.id",
            name="fk_learning_book_previews_chapter_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    run_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_book_generation_runs.id",
            name="fk_learning_book_previews_run_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    base_chapter_version: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    citations: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    sources_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    confirmed_chapter_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    result_digest: Mapped[str | None] = mapped_column(String(64), nullable=True)
    #: Non-null only while pending; unique allows one pending preview per chapter.
    active_chapter_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
