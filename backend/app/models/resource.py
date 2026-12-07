"""学习资源的持久化模型。

对应 openspec/changes/resource-domain/design.md D1 / D2 / D6：

* 资源本身是**业务实体**，归属 `user_id`（与 `learning_projects` 同构，由服务端填充）；
* 与项目的多对多是**关联表**（见 `resource_project.py`），不在这里存 id 数组；
* `source_chapter` / `source_page` 只在确实有来源信息时填写，**绝不编造**；
* `summary_basis` 多一个 `none`：真实资源没有模型生成的摘要时，如实说"没有"，
  而不是把空摘要说成"估算"。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.web_import import ResourceWebSnapshotRow

__all__ = ["RESOURCE_SUMMARY_BASES", "RESOURCE_TYPES", "ResourceFileRow", "ResourceRow"]

#: 资源类型词表，与前端 `ResourceType` 一一对应。
RESOURCE_TYPES: tuple[str, ...] = ("document", "paper", "video", "web", "note")

#: 摘要来源词表；`none` 表示"没有生成摘要"，是资源的专用取值。
RESOURCE_SUMMARY_BASES: tuple[str, ...] = ("recorded", "estimated", "mock", "none")


class ResourceRow(Base):
    """`resources` 表的一行。"""

    __tablename__ = "resources"
    __table_args__ = (
        Index("ix_resources_user_id", "user_id"),
        Index("ix_resources_updated_at", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    #: 归属用户，由服务端从身份解析填充；客户端提交的同名字段一律忽略。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False, default="document")
    category: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    source_name: Mapped[str] = mapped_column(String(300), nullable=False, default="")
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)

    #: 来源位置：只有原始资料确实提供时才填写。为空表示"没有可靠来源信息"。
    source_chapter: Mapped[str | None] = mapped_column(String(200), nullable=True)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)

    #: 模型生成的摘要；没有时为空串，配合 `summary_basis == "none"` 如实表示"暂无摘要"。
    model_summary: Mapped[str] = mapped_column(Text, nullable=False, default="")
    #: 原文摘录（用户或解析器从原文复制的内容），与模型摘要分开存储。
    source_excerpt: Mapped[str | None] = mapped_column(Text, nullable=True)
    summary_basis: Mapped[str] = mapped_column(String(20), nullable=False, default="none")

    keywords: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    file: Mapped[ResourceFileRow | None] = relationship(lazy="raise", cascade="all, delete-orphan")
    snapshot: Mapped[ResourceWebSnapshotRow | None] = relationship(
        lazy="raise", uselist=False, cascade="all, delete-orphan"
    )


class ResourceFileRow(Base):
    """An uploaded original. Resource queries defer its binary content."""

    __tablename__ = "resource_files"

    resource_id: Mapped[str] = mapped_column(
        ForeignKey("resources.id", ondelete="CASCADE", name="fk_resource_files_resource_id"),
        primary_key=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[bytes] = mapped_column(LargeBinary, nullable=False, deferred=True)
