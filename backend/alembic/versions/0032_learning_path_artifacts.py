"""Artifact mappings for applied learning-path steps.

Revision ID: 0032_learning_path_artifacts
Revises: 0031_learning_path_steps_stale

Only mappings are introduced here. The application transaction itself is an
internal service primitive in this increment; the public apply endpoint and
idempotent draft state transition remain later work.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0032_learning_path_artifacts"
down_revision = "0031_learning_path_steps_stale"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "learning_path_artifacts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("draft_id", sa.String(length=36), nullable=False),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("step_id", sa.String(length=64), nullable=False),
        sa.Column("entity_kind", sa.String(length=30), nullable=False),
        sa.Column("entity_id", sa.String(length=36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["draft_id"],
            ["learning_path_drafts.id"],
            name="fk_learning_path_artifacts_draft_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "draft_id",
            "step_id",
            "entity_kind",
            "entity_id",
            name="uq_learning_path_artifact_step_entity",
        ),
    )
    op.create_index(
        "ix_learning_path_artifacts_user_draft",
        "learning_path_artifacts",
        ["user_id", "draft_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    count = bind.execute(sa.text("SELECT COUNT(*) FROM learning_path_artifacts")).scalar_one()
    if count:
        raise RuntimeError("无法降级：仍有学习路径 artifact 映射；请先清理已应用记录")
    op.drop_index("ix_learning_path_artifacts_user_draft", table_name="learning_path_artifacts")
    op.drop_table("learning_path_artifacts")
