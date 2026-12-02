"""业务表迁移：为 `sessions.expires_at` 建索引。

对应审计 A1：过期会话需要可清理的生命周期。清理按 `expires_at` 范围删除，
没有索引就会退化成全表扫；登录时顺带清理的成本必须足够低。

本迁移**不改动** `learning_projects` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0005_sessions_expires_at_index"
down_revision: str | None = "0004_sessions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "sessions"
EXPIRES_AT_INDEX = "ix_sessions_expires_at"


def upgrade() -> None:
    """为过期时间建索引，供过期会话清理使用。"""
    op.create_index(EXPIRES_AT_INDEX, TABLE_NAME, ["expires_at"], unique=False)


def downgrade() -> None:
    """删除该索引。"""
    op.drop_index(EXPIRES_AT_INDEX, table_name=TABLE_NAME)
