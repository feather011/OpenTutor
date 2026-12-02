"""业务表迁移：创建 `resources`。

对应 openspec/changes/resource-domain 的 design.md D1 / D2 / D6：

* 资源是归属 `user_id` 的业务实体，与 `learning_projects` 的隔离方式同构；
* 来源章节/页码可空——没有可靠来源时就是空，绝不编造；
* `summary_basis` 允许 `none`，表示"没有生成摘要"。

本迁移**不改动** `learning_projects` 的任何列、类型或索引。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_resources"
down_revision: str | None = "0005_sessions_expires_at_index"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE_NAME = "resources"
USER_ID_INDEX = "ix_resources_user_id"
UPDATED_AT_INDEX = "ix_resources_updated_at"


def upgrade() -> None:
    """创建 `resources` 表与两条查询索引。"""
    op.create_table(
        TABLE_NAME,
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(100), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("type", sa.String(20), nullable=False),
        sa.Column("category", sa.String(100), nullable=False),
        sa.Column("source_name", sa.String(300), nullable=False),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column("source_chapter", sa.String(200), nullable=True),
        sa.Column("source_page", sa.Integer(), nullable=True),
        sa.Column("model_summary", sa.Text(), nullable=False),
        sa.Column("source_excerpt", sa.Text(), nullable=True),
        sa.Column("summary_basis", sa.String(20), nullable=False),
        sa.Column("keywords", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_resources"),
    )
    op.create_index(USER_ID_INDEX, TABLE_NAME, ["user_id"], unique=False)
    op.create_index(UPDATED_AT_INDEX, TABLE_NAME, ["updated_at"], unique=False)


def downgrade() -> None:
    """删除 `resources` 表与索引。"""
    op.drop_index(UPDATED_AT_INDEX, table_name=TABLE_NAME)
    op.drop_index(USER_ID_INDEX, table_name=TABLE_NAME)
    op.drop_table(TABLE_NAME)
