"""Web import candidates, immutable snapshots and preview quota rows.

Revision ID: 0035_web_import
Revises: 0034_mentor_suggestions
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0035_web_import"
down_revision = "0034_mentor_suggestions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "web_import_candidates",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=True),
        sa.Column("requested_url", sa.Text(), nullable=False),
        sa.Column("resolved_url", sa.Text(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("source_name", sa.String(length=300), nullable=False),
        sa.Column("content_type", sa.String(length=100), nullable=False),
        sa.Column("charset", sa.String(length=50), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("excerpt", sa.Text(), nullable=False),
        sa.Column("text_bytes", sa.Integer(), nullable=False),
        sa.Column("html_sha256", sa.String(length=64), nullable=False),
        sa.Column("text_sha256", sa.String(length=64), nullable=False),
        sa.Column("extractor_version", sa.String(length=100), nullable=False),
        sa.Column("coverage", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("confirmed_resource_id", sa.String(length=36), nullable=True),
        sa.Column("confirm_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "confirmed_resource_id", name="uq_web_import_candidates_confirmed_resource"
        ),
    )
    op.create_index(
        "ix_web_import_candidates_user_status",
        "web_import_candidates",
        ["user_id", "status"],
    )
    op.create_index(
        "ix_web_import_candidates_user_expires",
        "web_import_candidates",
        ["user_id", "expires_at"],
    )
    op.create_index(
        "ix_web_import_candidates_project", "web_import_candidates", ["project_id"]
    )

    op.create_table(
        "resource_web_snapshots",
        sa.Column("resource_id", sa.String(length=36), primary_key=True),
        sa.Column("requested_url", sa.Text(), nullable=False),
        sa.Column("resolved_url", sa.Text(), nullable=False),
        sa.Column("content_type", sa.String(length=100), nullable=False),
        sa.Column("charset", sa.String(length=50), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("text_bytes", sa.Integer(), nullable=False),
        sa.Column("html_sha256", sa.String(length=64), nullable=False),
        sa.Column("text_sha256", sa.String(length=64), nullable=False),
        sa.Column("extractor_version", sa.String(length=100), nullable=False),
        sa.Column("coverage", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["resource_id"],
            ["resources.id"],
            name="fk_resource_web_snapshots_resource_id",
            ondelete="CASCADE",
        ),
    )

    op.create_table(
        "web_preview_quotas",
        sa.Column("user_id", sa.String(length=100), primary_key=True),
        sa.Column("touched_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    bind = op.get_bind()
    snapshots = bind.execute(sa.text("SELECT COUNT(*) FROM resource_web_snapshots")).scalar_one()
    candidates = bind.execute(
        sa.text("SELECT COUNT(*) FROM web_import_candidates WHERE status != 'cancelled'")
    ).scalar_one()
    if snapshots or candidates:
        raise RuntimeError(
            "无法降级：已有网页快照或未取消的预览候选；请先处理这些数据"
        )

    op.drop_table("web_preview_quotas")
    op.drop_table("resource_web_snapshots")
    op.drop_table("web_import_candidates")
