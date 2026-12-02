"""业务表迁移：创建 `users`。

设计依据（openspec changes/authentication-foundation 的 design.md D10）：

* `id` 是 UUID4 字符串，与 `learning_projects.user_id` 的列型兼容；
* `username` 唯一约束由数据库保证，provisioning 命令的幂等性最终以它为准；
* `password_hash` 只存带盐的单向哈希，不存明文。

本迁移**不改动** `learning_projects` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_users"
down_revision: str | None = "0002_learning_projects"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "users"
USERNAME_UNIQUE = "uq_users_username"


def upgrade() -> None:
    """创建 `users` 表与用户名唯一约束。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("username", sa.String(100), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("username", name=USERNAME_UNIQUE),
    )


def downgrade() -> None:
    """删除 `users` 表（同时移除其唯一约束）。"""
    op.drop_table(TABLE_NAME)
