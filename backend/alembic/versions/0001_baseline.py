"""基线迁移：只建立版本表，不创建任何业务表。

本组（第 2 组：Database Foundation）只交付数据库基础设施：引擎、会话、迁移环境。
业务表由后续分组各自的迁移脚本新增，不在基线里预先创建。
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """基线迁移：没有业务表需要创建。"""


def downgrade() -> None:
    """基线回滚：没有业务表需要删除。"""
