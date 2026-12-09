"""Mentor session persistence.

The mentor owns its conversation rows; it never reuses AgentScope's app
storage or OpenTutor's authentication `sessions` table.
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
    "MentorCredentialRow",
    "MentorExerciseDraftRow",
    "MentorMessageRow",
    "MentorSessionRow",
]


def _uuid() -> str:
    return str(uuid.uuid4())


class MentorSessionRow(Base):
    """A project-bound mentor conversation."""

    __tablename__ = "mentor_sessions"
    __table_args__ = (
        Index("ix_mentor_sessions_user_updated", "user_id", "updated_at"),
        Index("ix_mentor_sessions_user_project_updated", "user_id", "project_id", "updated_at"),
        Index(
            "ix_mentor_sessions_user_archived_updated",
            "user_id",
            "archived_at",
            "updated_at",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    #: No FK: history survives project deletion.
    project_id: Mapped[str] = mapped_column(String(36), nullable=False)
    #: Snapshot for history after the project is gone.
    project_name: Mapped[str] = mapped_column(String(200), nullable=False)
    #: Resources selected for the next mentor turn in this project session.
    selected_resource_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    #: NULL = active; non-null = archived and read-only until restored.
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MentorMessageRow(Base):
    """One persisted user/assistant/system message."""

    __tablename__ = "mentor_messages"
    __table_args__ = (
        UniqueConstraint(
            "session_id", "client_message_id", name="uq_mentor_messages_client_message"
        ),
        Index("ix_mentor_messages_session_created", "session_id", "created_at", "id"),
        Index("ix_mentor_messages_user_created", "user_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("mentor_sessions.id", name="fk_mentor_messages_session_id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    error_code: Mapped[str | None] = mapped_column(String(50), nullable=True)
    tool_calls: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    #: Verified resource citations from tool results in this assistant turn.
    citations: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, nullable=True)
    #: User turn: general | project | selected. Retry repeats this scope.
    answer_scope: Mapped[str | None] = mapped_column(String(20), nullable=True)
    #: User turn: auto | direct | hint | guided. NULL for messages before this
    #: field existed; retry keeps the recorded request or the pre-change behavior.
    teaching_mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    #: User turn: resource ids in force for selected scope (snapshot at send).
    answer_resource_ids: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    #: User turn: the focused paragraph for a reading selection question/retry.
    answer_focus_resource_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    answer_focus_paragraph_id: Mapped[str | None] = mapped_column(String(20), nullable=True)
    #: User turn: the model history for this turn contained resource material.
    answer_context_has_resource: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    #: User turn: resource ids whose text was actually present in this turn's history.
    answer_context_resource_ids: Mapped[list[str] | None] = mapped_column(JSON, nullable=True)
    #: Assistant turn: server-owned next-step suggestions, independent of model text.
    suggestions: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    #: Assistant turn: retrieval coverage for a resource-answering turn.
    retrieval: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    client_message_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MentorCredentialRow(Base):
    """Encrypted provider credential. One row per credential; one active per account."""

    __tablename__ = "mentor_credentials"
    __table_args__ = (Index("ix_mentor_credentials_user_active", "user_id", "is_active"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    #: User-facing label; defaults to the provider type when omitted.
    name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    model: Mapped[str] = mapped_column(String(100), nullable=False)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    #: Exactly one active credential per account is enforced by the service.
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    secret_ciphertext: Mapped[str] = mapped_column(Text, nullable=False)
    format_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    key_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MentorExerciseDraftRow(Base):
    """A validated exercise draft awaiting explicit confirmation."""

    __tablename__ = "mentor_exercise_drafts"
    __table_args__ = (
        UniqueConstraint("assessment_id", name="uq_mentor_exercise_drafts_assessment"),
        UniqueConstraint(
            "user_id",
            "client_request_id",
            name="uq_mentor_exercise_drafts_user_request",
        ),
        Index(
            "ix_mentor_exercise_drafts_user_project",
            "user_id",
            "project_id",
        ),
        Index(
            "ix_mentor_exercise_drafts_book_chapter",
            "book_chapter_id",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(String(36), nullable=False)
    session_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    #: Book-origin drafts belong to one chapter and stay isolated from mentor/reading.
    book_chapter_id: Mapped[str | None] = mapped_column(
        String(36),
        ForeignKey(
            "learning_book_chapters.id",
            name="fk_mentor_exercise_drafts_book_chapter_id",
            ondelete="CASCADE",
        ),
        nullable=True,
    )
    resource_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="pending")
    assessment_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    validation: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    #: ``mentor`` drafts stay inside the session management flow; ``reading``
    #: drafts are internal to quick practice and are never exposed by mentor APIs.
    origin: Mapped[str] = mapped_column(String(20), nullable=False, default="mentor")
    client_request_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    #: Set by the atomic confirmation claim; cleared on failure, kept on success.
    confirmation_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    #: Ownership token set by the atomic claim; checked again at commit.
    confirmation_token: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
