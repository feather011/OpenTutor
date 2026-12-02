"""导师凭据支持一账号多行与 active 标记。

对应 openspec/changes/mentor-credentials-multi 的 design：

* `mentor_credentials` 去掉 `uq_mentor_credentials_user`；
* 新增 `name`（默认取 provider）与 `is_active`（既有行回填为 1）；
* “每账号至多一个 active”由服务层事务保证，数据库只建查询索引。

SQLite 没有可用的 `ALTER TABLE ... DROP CONSTRAINT`，这里显式重建表：
建新表 → 复制 → 删旧表 → 重命名。复制使用参数绑定，避免布尔值在
SQLite/PostgreSQL 上的字面量差异。

PostgreSQL 的主键约束会创建同名索引，而索引名在 schema 内唯一，因此新旧临时表
必须使用不同的主键名（`..._multi` / `..._single`）；升级后表本身仍叫
`mentor_credentials`，没有外键引用这个约束名。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014_multi_credentials"
down_revision: str | None = "0013_mentor"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "mentor_credentials"
OLD_TABLE = "mentor_credentials_single"
NEW_TABLE = "mentor_credentials_multi"


def _columns(*, with_name_and_active: bool) -> list[sa.Column]:  # type: ignore[type-arg]
    columns = [
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
    ]
    if with_name_and_active:
        columns.extend(
            [
                sa.Column("name", sa.String(100), nullable=False, server_default=""),
                sa.Column(
                    "is_active",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            ]
        )
    columns.extend(
        [
            sa.Column("provider", sa.String(50), nullable=False),
            sa.Column("model", sa.String(100), nullable=False),
            sa.Column("parameters", sa.JSON(), nullable=False),
            sa.Column("secret_ciphertext", sa.Text(), nullable=False),
            sa.Column("format_version", sa.Integer(), nullable=False),
            sa.Column("key_version", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        ]
    )
    return columns


def upgrade() -> None:
    """重建凭据表并回填 name / is_active。"""
    op.create_table(
        NEW_TABLE,
        *_columns(with_name_and_active=True),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_credentials_multi"),
    )
    bind = op.get_bind()
    bind.execute(
        sa.text(
            f"""
            INSERT INTO {NEW_TABLE} (
                id, user_id, name, provider, model, parameters, is_active,
                secret_ciphertext, format_version, key_version, created_at, updated_at
            )
            SELECT id, user_id, provider, provider, model, parameters, :active,
                   secret_ciphertext, format_version, key_version, created_at, updated_at
            FROM {TABLE}
            """
        ),
        {"active": True},
    )
    op.drop_table(TABLE)
    op.rename_table(NEW_TABLE, TABLE)
    op.create_index("ix_mentor_credentials_user_active", TABLE, ["user_id", "is_active"])


def downgrade() -> None:
    """恢复单账号单凭据表；多行账号保留 active/最新的那一行。"""
    op.create_table(
        OLD_TABLE,
        *_columns(with_name_and_active=False),
        sa.PrimaryKeyConstraint("id", name="pk_mentor_credentials_single"),
        sa.UniqueConstraint("user_id", name="uq_mentor_credentials_user"),
    )
    bind = op.get_bind()
    user_ids = bind.execute(sa.text(f"SELECT DISTINCT user_id FROM {TABLE}")).scalars().all()
    for user_id in user_ids:
        bind.execute(
            sa.text(
                f"""
                INSERT INTO {OLD_TABLE} (
                    id, user_id, provider, model, parameters, secret_ciphertext,
                    format_version, key_version, created_at, updated_at
                )
                SELECT id, user_id, provider, model, parameters, secret_ciphertext,
                       format_version, key_version, created_at, updated_at
                FROM {TABLE}
                WHERE user_id = :user_id
                ORDER BY is_active DESC, updated_at DESC
                LIMIT 1
                """
            ),
            {"user_id": user_id},
        )
    op.drop_table(TABLE)
    op.rename_table(OLD_TABLE, TABLE)
