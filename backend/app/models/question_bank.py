"""Question bank, review scheduling and practice attempts.

Rows are owner-scoped and project-bound. The bank item keeps a snapshot of a
question the learner actually answered incorrectly, so it survives deletion of
the original assessment. SQLite runs without foreign-key enforcement in this
application, so deletion is handled explicitly by the domain services; the
foreign keys here document the intended shape.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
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
    "QuestionBankAttemptRow",
    "QuestionBankItemNodeRow",
    "QuestionBankItemRow",
    "ReviewItemRow",
]


def _uuid() -> str:
    return str(uuid.uuid4())


class QuestionBankItemRow(Base):
    """A saved wrong question, as a snapshot of the assessment question."""

    __tablename__ = "question_bank_items"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "assessment_question_id",
            name="uq_question_bank_items_source_question",
        ),
        UniqueConstraint(
            "user_id",
            "project_id",
            "import_fingerprint",
            name="uq_question_bank_items_import_fingerprint",
        ),
        Index("ix_question_bank_items_user_project", "user_id", "project_id", "created_at"),
        Index(
            "ix_question_bank_items_content",
            "user_id",
            "project_id",
            "content_fingerprint",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(String(36), nullable=False)
    #: Nullable: deleting the assessment clears the reference but keeps the snapshot.
    assessment_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    assessment_question_id: Mapped[str | None] = mapped_column(String(36), nullable=True)

    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    prompt: Mapped[str] = mapped_column(String(500), nullable=False)
    options: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    correct_index: Mapped[int] = mapped_column(Integer, nullable=False)
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    #: ``assessment`` for collected wrong answers, ``import`` for CSV rows.
    origin: Mapped[str] = mapped_column(
        String(20), nullable=False, default="assessment", server_default="assessment"
    )
    #: Content identity for import deduplication; backfilled for older items.
    content_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    #: Project-scoped unique key for imported rows (idempotent re-import).
    import_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    #: The assessed wrong answer at collection time; absent for imported items.
    original_selected_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    original_answered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ReviewItemRow(Base):
    """One bank item placed on a review date."""

    __tablename__ = "review_items"
    __table_args__ = (
        UniqueConstraint("user_id", "bank_item_id", name="uq_review_items_user_bank_item"),
        Index("ix_review_items_user_planned", "user_id", "planned_date"),
        Index("ix_review_items_user_project", "user_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(String(36), nullable=False)
    bank_item_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "question_bank_items.id",
            name="fk_review_items_bank_item_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    planned_date: Mapped[date] = mapped_column(Date, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class QuestionBankAttemptRow(Base):
    """One independent practice attempt for a bank item."""

    __tablename__ = "question_bank_attempts"
    __table_args__ = (
        Index("ix_question_bank_attempts_item", "bank_item_id", "answered_at", "id"),
        Index("ix_question_bank_attempts_user", "user_id", "answered_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    bank_item_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "question_bank_items.id",
            name="fk_question_bank_attempts_bank_item_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    selected_index: Mapped[int] = mapped_column(Integer, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class QuestionBankItemNodeRow(Base):
    """A bank item linked to one knowledge node of its project."""

    __tablename__ = "question_bank_item_nodes"
    __table_args__ = (Index("ix_question_bank_item_nodes_node", "node_id"),)

    bank_item_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "question_bank_items.id",
            name="fk_question_bank_item_nodes_item_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )
    node_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "knowledge_nodes.id",
            name="fk_question_bank_item_nodes_node_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
