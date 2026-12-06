"""Learning-path draft storage for the source-handoff slice.

Revision ID: 0028_learning_path_drafts
Revises: 0027_session_archive

Drafts are intentionally separate from resources, knowledge, tasks and plan
entries. This migration creates no learning records and performs no backfill.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0028_learning_path_drafts"
down_revision = "0027_session_archive"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "learning_path_drafts",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("goal", sa.Text(), nullable=False),
        sa.Column("timeframe", sa.String(length=100), nullable=False),
        sa.Column("study_effort", sa.String(length=100), nullable=False),
        sa.Column("query_suggestions", sa.JSON(), nullable=False),
        sa.Column("candidates", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_learning_path_drafts_project_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_learning_path_drafts_user_project",
        "learning_path_drafts",
        ["user_id", "project_id"],
    )
    op.create_index(
        "ix_learning_path_drafts_user_updated",
        "learning_path_drafts",
        ["user_id", "updated_at"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    draft_count = bind.execute(sa.text("SELECT COUNT(*) FROM learning_path_drafts")).scalar_one()
    if draft_count:
        raise RuntimeError(
            "无法降级：仍有学习路径草稿。请先导出或清理 learning_path_drafts 后再降级。"
        )
    op.drop_index("ix_learning_path_drafts_user_updated", table_name="learning_path_drafts")
    op.drop_index("ix_learning_path_drafts_user_project", table_name="learning_path_drafts")
    op.drop_table("learning_path_drafts")
