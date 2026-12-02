"""业务表迁移：创建 mentor 会话、消息与加密凭据表。

对应 openspec/changes/mentor-session 的 design.md：

* 会话绑定一个学习项目，项目删除时保留历史（无外键）；
* 消息归属会话，服务层显式删除（SQLite 不启用外键级联）；
* 凭据只存认证加密后的完整凭据对象，一个账号一行。

本迁移**不改动**任何既有表。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_mentor"
down_revision: str | None = "0012_plan_entries"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SESSIONS = "mentor_sessions"
MESSAGES = "mentor_messages"
CREDENTIALS = "mentor_credentials"


def upgrade() -> None:
    """创建三张表、索引与唯一约束。"""
    op.create_table(
        SESSIONS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("project_id", sa.String(36), nullable=False),
        sa.Column("project_name", sa.String(200), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_sessions"),
    )
    op.create_index(
        "ix_mentor_sessions_user_updated", SESSIONS, ["user_id", "updated_at"], unique=False
    )
    op.create_index(
        "ix_mentor_sessions_user_project_updated",
        SESSIONS,
        ["user_id", "project_id", "updated_at"],
        unique=False,
    )

    op.create_table(
        MESSAGES,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("session_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("error_code", sa.String(50), nullable=True),
        sa.Column("tool_calls", sa.JSON(), nullable=True),
        sa.Column("client_message_id", sa.String(100), nullable=True),
        sa.Column("heartbeat_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_messages"),
        sa.ForeignKeyConstraint(
            ["session_id"],
            [f"{SESSIONS}.id"],
            name="fk_mentor_messages_session_id",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "session_id", "client_message_id", name="uq_mentor_messages_client_message"
        ),
    )
    op.create_index(
        "ix_mentor_messages_session_created",
        MESSAGES,
        ["session_id", "created_at", "id"],
        unique=False,
    )
    op.create_index(
        "ix_mentor_messages_user_created", MESSAGES, ["user_id", "created_at"], unique=False
    )

    op.create_table(
        CREDENTIALS,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("provider", sa.String(50), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("parameters", sa.JSON(), nullable=False),
        sa.Column("secret_ciphertext", sa.Text(), nullable=False),
        sa.Column("format_version", sa.Integer(), nullable=False),
        sa.Column("key_version", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_credentials"),
        sa.UniqueConstraint("user_id", name="uq_mentor_credentials_user"),
    )


def downgrade() -> None:
    """删除三张 mentor 表。"""
    op.drop_table(CREDENTIALS)
    op.drop_index("ix_mentor_messages_user_created", table_name=MESSAGES)
    op.drop_index("ix_mentor_messages_session_created", table_name=MESSAGES)
    op.drop_table(MESSAGES)
    op.drop_index("ix_mentor_sessions_user_project_updated", table_name=SESSIONS)
    op.drop_index("ix_mentor_sessions_user_updated", table_name=SESSIONS)
    op.drop_table(SESSIONS)
