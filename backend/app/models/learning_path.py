"""Learning-path draft persistence.

A draft is not a learning record. It may hold the goal, query suggestions and
source candidates while the learner reviews them. Applying a draft is a later,
separate transaction; this row never creates resources, nodes, tasks or plan
entries by itself.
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
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["LearningPathArtifactRow", "LearningPathCandidateRow", "LearningPathDraftRow"]


class LearningPathDraftRow(Base):
    """`learning_path_drafts` 的一行。"""

    __tablename__ = "learning_path_drafts"
    __table_args__ = (
        Index("ix_learning_path_drafts_user_project", "user_id", "project_id"),
        Index("ix_learning_path_drafts_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_projects.id",
            name="fk_learning_path_drafts_project_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )

    goal: Mapped[str] = mapped_column(Text, nullable=False)
    timeframe: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    study_effort: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    query_suggestions: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    selected_resource_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    selected_candidate_ids: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    steps_stale: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    applied_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    applied_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    applied_result: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningPathCandidateRow(Base):
    """Candidate source bytes and provenance remain draft-owned until apply."""

    __tablename__ = "learning_path_candidates"
    __table_args__ = (
        UniqueConstraint("draft_id", "fingerprint", name="uq_learning_path_candidate_fingerprint"),
        Index("ix_learning_path_candidates_user_draft", "user_id", "draft_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    draft_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_path_drafts.id",
            name="fk_learning_path_candidates_draft_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolved_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    filename: Mapped[str | None] = mapped_column(String(120), nullable=True)
    content_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    fingerprint: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    content: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class LearningPathArtifactRow(Base):
    """A created formal entity linked back to one reviewed draft step."""

    __tablename__ = "learning_path_artifacts"
    __table_args__ = (
        UniqueConstraint(
            "draft_id",
            "step_id",
            "entity_kind",
            "entity_id",
            name="uq_learning_path_artifact_step_entity",
        ),
        Index("ix_learning_path_artifacts_user_draft", "user_id", "draft_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    draft_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_path_drafts.id",
            name="fk_learning_path_artifacts_draft_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    step_id: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_kind: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(36), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
