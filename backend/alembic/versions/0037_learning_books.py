"""Learning books, chapters, generation runs and pending previews.

Revision ID: 0037_learning_books
Revises: 0036_mentor_teaching_mode
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0037_learning_books"
down_revision = "0036_mentor_teaching_mode"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "learning_books",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("project_id", sa.String(length=36), nullable=False),
        sa.Column("goal", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("selected_resource_ids", sa.JSON(), nullable=False),
        sa.Column("outline_version", sa.Integer(), nullable=False),
        sa.Column("generation_epoch", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["learning_projects.id"],
            name="fk_learning_books_project_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("project_id", name="uq_learning_books_project"),
    )
    op.create_index(
        "ix_learning_books_user_project",
        "learning_books",
        ["user_id", "project_id"],
    )

    op.create_table(
        "learning_book_chapters",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("book_id", sa.String(length=36), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("citations", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["book_id"],
            ["learning_books.id"],
            name="fk_learning_book_chapters_book_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_learning_book_chapters_book_position",
        "learning_book_chapters",
        ["book_id", "position"],
    )
    op.create_index(
        "ix_learning_book_chapters_book_status",
        "learning_book_chapters",
        ["book_id", "status"],
    )

    op.create_table(
        "learning_book_generation_runs",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("book_id", sa.String(length=36), nullable=False),
        sa.Column("chapter_id", sa.String(length=36), nullable=True),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("claim_token", sa.String(length=36), nullable=False),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("request_fingerprint", sa.String(length=128), nullable=False),
        sa.Column("client_request_id", sa.String(length=100), nullable=False),
        sa.Column("base_outline_version", sa.Integer(), nullable=True),
        sa.Column("base_chapter_version", sa.Integer(), nullable=True),
        sa.Column("sources_snapshot", sa.JSON(), nullable=False),
        sa.Column("result", sa.JSON(), nullable=True),
        sa.Column("error_code", sa.String(length=50), nullable=True),
        sa.Column("active_outline_book_id", sa.String(length=36), nullable=True),
        sa.Column("active_chapter_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["book_id"],
            ["learning_books.id"],
            name="fk_learning_book_runs_book_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["chapter_id"],
            ["learning_book_chapters.id"],
            name="fk_learning_book_runs_chapter_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "user_id",
            "client_request_id",
            name="uq_learning_book_runs_user_request",
        ),
        sa.UniqueConstraint(
            "active_outline_book_id",
            name="uq_learning_book_runs_active_outline",
        ),
        sa.UniqueConstraint(
            "active_chapter_id",
            name="uq_learning_book_runs_active_chapter",
        ),
    )
    op.create_index(
        "ix_learning_book_runs_book_status",
        "learning_book_generation_runs",
        ["book_id", "status"],
    )
    op.create_index(
        "ix_learning_book_runs_chapter_status",
        "learning_book_generation_runs",
        ["chapter_id", "status"],
    )

    op.create_table(
        "learning_book_chapter_previews",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("user_id", sa.String(length=100), nullable=False),
        sa.Column("book_id", sa.String(length=36), nullable=False),
        sa.Column("chapter_id", sa.String(length=36), nullable=False),
        sa.Column("run_id", sa.String(length=36), nullable=False),
        sa.Column("base_chapter_version", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("citations", sa.JSON(), nullable=False),
        sa.Column("sources_digest", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("confirmed_chapter_version", sa.Integer(), nullable=True),
        sa.Column("result_digest", sa.String(length=64), nullable=True),
        sa.Column("active_chapter_id", sa.String(length=36), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["book_id"],
            ["learning_books.id"],
            name="fk_learning_book_previews_book_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["chapter_id"],
            ["learning_book_chapters.id"],
            name="fk_learning_book_previews_chapter_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["learning_book_generation_runs.id"],
            name="fk_learning_book_previews_run_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint("run_id", name="uq_learning_book_previews_run"),
        sa.UniqueConstraint(
            "active_chapter_id",
            name="uq_learning_book_previews_active_chapter",
        ),
    )
    op.create_index(
        "ix_learning_book_previews_chapter_status",
        "learning_book_chapter_previews",
        ["chapter_id", "status"],
    )

    _add_book_chapter_column()


def _add_book_chapter_column() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        with op.batch_alter_table("mentor_exercise_drafts") as batch:
            batch.add_column(
                sa.Column(
                    "book_chapter_id",
                    sa.String(length=36),
                    sa.ForeignKey(
                        "learning_book_chapters.id",
                        name="fk_mentor_exercise_drafts_book_chapter_id",
                        ondelete="CASCADE",
                    ),
                    nullable=True,
                )
            )
            batch.create_index(
                "ix_mentor_exercise_drafts_book_chapter",
                ["book_chapter_id"],
            )
        return
    op.add_column(
        "mentor_exercise_drafts",
        sa.Column("book_chapter_id", sa.String(length=36), nullable=True),
    )
    op.create_foreign_key(
        "fk_mentor_exercise_drafts_book_chapter_id",
        "mentor_exercise_drafts",
        "learning_book_chapters",
        ["book_chapter_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_mentor_exercise_drafts_book_chapter",
        "mentor_exercise_drafts",
        ["book_chapter_id"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    stored = sum(
        int(bind.execute(sa.text(f"SELECT COUNT(*) FROM {table}")).scalar_one())
        for table in (
            "learning_books",
            "learning_book_chapters",
            "learning_book_generation_runs",
            "learning_book_chapter_previews",
        )
    )
    stored += int(
        bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM mentor_exercise_drafts "
                "WHERE book_chapter_id IS NOT NULL OR origin = 'book'"
            )
        ).scalar_one()
    )
    if stored:
        raise RuntimeError(
            "无法降级：已有学习书/章节/运行/预览或书练习草稿；请先导出或显式清除这些数据"
        )

    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        with op.batch_alter_table("mentor_exercise_drafts") as batch:
            batch.drop_index("ix_mentor_exercise_drafts_book_chapter")
            batch.drop_column("book_chapter_id")
    else:
        op.drop_index(
            "ix_mentor_exercise_drafts_book_chapter",
            table_name="mentor_exercise_drafts",
        )
        op.drop_constraint(
            "fk_mentor_exercise_drafts_book_chapter_id",
            "mentor_exercise_drafts",
            type_="foreignkey",
        )
        op.drop_column("mentor_exercise_drafts", "book_chapter_id")

    op.drop_index(
        "ix_learning_book_previews_chapter_status",
        table_name="learning_book_chapter_previews",
    )
    op.drop_table("learning_book_chapter_previews")
    op.drop_index(
        "ix_learning_book_runs_chapter_status",
        table_name="learning_book_generation_runs",
    )
    op.drop_index(
        "ix_learning_book_runs_book_status",
        table_name="learning_book_generation_runs",
    )
    op.drop_table("learning_book_generation_runs")
    op.drop_index(
        "ix_learning_book_chapters_book_status",
        table_name="learning_book_chapters",
    )
    op.drop_index(
        "ix_learning_book_chapters_book_position",
        table_name="learning_book_chapters",
    )
    op.drop_table("learning_book_chapters")
    op.drop_index("ix_learning_books_user_project", table_name="learning_books")
    op.drop_table("learning_books")
