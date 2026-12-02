"""业务表迁移：创建 `sessions`。

设计依据（openspec changes/authentication-foundation 的 design.md D4 / D5 / D10）：

* 只存令牌的 SHA-256 摘要（64 字符十六进制），不存令牌本身；
* `token_hash` 唯一索引让"按令牌查会话"成为一次索引命中，而不是全表扫；
* 会话带绝对过期时间；登出即删行，因此撤销不需要黑名单。

本迁移**不改动** `learning_projects` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_sessions"
down_revision: str | None = "0003_users"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "sessions"
TOKEN_HASH_INDEX = "ix_sessions_token_hash"
USER_ID_INDEX = "ix_sessions_user_id"


def upgrade() -> None:
    """创建 `sessions` 表、令牌摘要唯一索引与归属账号索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_sessions"),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_sessions_user_id_users",
            ondelete="CASCADE",
        ),
    )
    op.create_index(TOKEN_HASH_INDEX, TABLE_NAME, ["token_hash"], unique=True)
    op.create_index(USER_ID_INDEX, TABLE_NAME, ["user_id"], unique=False)


def downgrade() -> None:
    """删除 `sessions` 表与两条索引。"""
    op.drop_index(USER_ID_INDEX, table_name=TABLE_NAME)
    op.drop_index(TOKEN_HASH_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
