"""OpenTutor 自有的 ORM 基座。

设计依据（design.md D2）：OpenTutor 拥有自己的 `MetaData` 与迁移历史，
不复用 AgentScope Storage 的基类，也不用它默认的 `alembic_version` 版本表。

后续所有业务模型都继承这里的 `Base`，迁移脚本据此生成 DDL。
"""

from __future__ import annotations

from sqlalchemy.orm import DeclarativeBase

__all__ = ["Base", "metadata"]


class Base(DeclarativeBase):
    """OpenTutor 业务模型的声明式基类。"""


metadata = Base.metadata
