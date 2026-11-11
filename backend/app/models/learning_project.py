"""LearningProject 的持久化模型。

对应 tasks.md 2.2 与 design.md D7 / D8：

* 业务库第一阶段**只有** `learning_projects` 一张表；资源、知识节点、任务、
  评估、证据的表都不在这一阶段建立。
* 表上**不保存任何关系 id 列表**。`resourceIds` 等关系是派生值
  （见 `app/domain/project_relations.py`），关系表落地后由查询得到。
  在表上留一列空数组，等于给同一份关系开第二处写法。
* `user_id` 非空，由服务端从身份解析结果填充（design.md D4），
  客户端提交的同名字段一律忽略。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = ["LearningProjectRow"]


class LearningProjectRow(Base):
    """`learning_projects` 表的一行。"""

    __tablename__ = "learning_projects"

    #: UUID4 字符串主键（design.md D5）：SQLite 与 PostgreSQL 共用同一份定义。
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    goal: Mapped[str] = mapped_column(Text, nullable=False, default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    subject: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active")
    #: 归属用户。非空、不可由客户端决定。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
