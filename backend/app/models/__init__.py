"""业务模型包。

约定：所有模型继承 `app.db.base.Base`，由 Alembic 的 `Base.metadata` 统一收集，
DDL 只能通过迁移脚本产生，应用启动时不会隐式建表或改表。

在 `app.models` 被导入时导入各模型模块，模型才会注册进 `Base.metadata`——
Alembic 环境靠这一点拿到 `target_metadata`。
"""

from __future__ import annotations

from app.models.learning_project import LearningProjectRow

__all__ = ["LearningProjectRow"]
