"""学习知识结构的持久化模型。

对应 openspec/changes/knowledge-domain 的 design.md D1 / D3：

* 章节是知识结构的顶层容器，**必须**归属一个学习项目（`project_id` 非空 + 外键），
  归属账号与既有业务表同构（服务端填充的 `user_id`）；
* 节点只存 `chapter_id`：章节已经带项目和账号，节点再存一份就是同一份归属的
  第二处写法。节点的项目归属经章节派生；
* 资源关联与前置关系各自一张关联表，权威侧在**节点**；
* 排序只用 `position`，相等时按创建时间与 id 兜底（顺序确定，不依赖写入顺序）。
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = [
    "KnowledgeChapterRow",
    "KnowledgeNodePrerequisiteRow",
    "KnowledgeNodeResourceRow",
    "KnowledgeNodeRow",
]


def _new_id() -> str:
    return str(uuid.uuid4())


class KnowledgeChapterRow(Base):
    """`knowledge_chapters` 表的一行。"""

    __tablename__ = "knowledge_chapters"
    __table_args__ = (
        Index("ix_knowledge_chapters_user_id", "user_id"),
        Index("ix_knowledge_chapters_project_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)
    #: 归属用户，由服务端从身份解析填充；客户端提交的同名字段一律忽略。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "learning_projects.id", name="fk_knowledge_chapters_project_id", ondelete="CASCADE"
        ),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    #: 章节排序位置；相等时按创建时间与 id 兜底，顺序仍然确定。
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class KnowledgeNodeRow(Base):
    """`knowledge_nodes` 表的一行。

    节点**不**存 `project_id` / `user_id`：归属经 `chapter_id` 派生，避免同一份
    归属出现两处写法。节点的访问控制一律先校验章节归属。
    """

    __tablename__ = "knowledge_nodes"
    __table_args__ = (Index("ix_knowledge_nodes_chapter_id", "chapter_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)
    chapter_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "knowledge_chapters.id", name="fk_knowledge_nodes_chapter_id", ondelete="CASCADE"
        ),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    #: 学习目标：这个知识点要掌握什么。
    objective: Mapped[str] = mapped_column(Text, nullable=False, default="")
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class KnowledgeNodeResourceRow(Base):
    """节点 ↔ 资源的多对多关联。

    关系的权威侧在**节点**：节点的 `resourceIds` 与资源详情里的「关联知识点」
    都从这张表读取。删除节点或资源都会清理这里的行，**资源本身保留**。
    """

    __tablename__ = "knowledge_node_resources"
    __table_args__ = (
        Index("ix_knowledge_node_resources_node_id", "node_id"),
        Index("ix_knowledge_node_resources_resource_id", "resource_id"),
    )

    node_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "knowledge_nodes.id", name="fk_knowledge_node_resources_node_id", ondelete="CASCADE"
        ),
        primary_key=True,
    )
    resource_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "resources.id", name="fk_knowledge_node_resources_resource_id", ondelete="CASCADE"
        ),
        primary_key=True,
    )


class KnowledgeNodePrerequisiteRow(Base):
    """节点 → 前置节点的自关联。

    只允许同一项目内的节点互为前置；删除节点会清掉所有指向它的引用。
    """

    __tablename__ = "knowledge_node_prerequisites"
    __table_args__ = (
        Index("ix_knowledge_node_prerequisites_node_id", "node_id"),
        Index("ix_knowledge_node_prerequisites_prerequisite_id", "prerequisite_id"),
    )

    node_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "knowledge_nodes.id",
            name="fk_knowledge_node_prerequisites_node_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )
    prerequisite_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "knowledge_nodes.id",
            name="fk_knowledge_node_prerequisites_prerequisite_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )
