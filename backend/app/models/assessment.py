"""评估、题目、作答与知识点关联的持久化模型。

对应 openspec/changes/assessment-domain 的 design.md D1：

* 评估**必须**归属学习项目（`project_id` 非空 + 外键），归属账号与既有业务表同构；
* 题目与作答挂在评估下；`assessment_answers` 是"证据能追溯到具体作答"的落点；
* 评估与知识点是多对多（`assessment_nodes`），两侧同属一个项目由业务层校验；
* 只支持可客观判定的题型，选项与正确选项都存在题目行上。
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

__all__ = [
    "ASSESSMENT_KINDS",
    "ASSESSMENT_STATUSES",
    "QUESTION_KINDS",
    "TRUE_FALSE_OPTIONS",
    "AssessmentAnswerRow",
    "AssessmentNodeRow",
    "AssessmentQuestionRow",
    "AssessmentRow",
]

#: 评估的分类标签（只用于展示分组，不改变评分方式）。
ASSESSMENT_KINDS: tuple[str, ...] = ("quiz", "practice", "project")

#: 评估状态。草稿可编辑；提交后冻结。
ASSESSMENT_STATUSES: tuple[str, ...] = ("draft", "completed")

#: 可客观判定的题型。
QUESTION_KINDS: tuple[str, ...] = ("single-choice", "true-false")

#: 判断题的固定选项；由服务端填写，客户端不需要提供。
TRUE_FALSE_OPTIONS: tuple[str, ...] = ("正确", "错误")


def _new_id() -> str:
    return str(uuid.uuid4())


class AssessmentRow(Base):
    """`assessments` 表的一行。"""

    __tablename__ = "assessments"
    __table_args__ = (
        Index("ix_assessments_user_id", "user_id"),
        Index("ix_assessments_project_id", "project_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)
    #: 归属用户，由服务端从身份解析填充；客户端提交的同名字段一律忽略。
    user_id: Mapped[str] = mapped_column(String(100), nullable=False)
    project_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("learning_projects.id", name="fk_assessments_project_id", ondelete="CASCADE"),
        nullable=False,
    )

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="quiz")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    #: 提交时算出并落库；草稿阶段为空。结果一旦提交就稳定，不随读取重算。
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    max_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AssessmentQuestionRow(Base):
    """`assessment_questions` 表的一行。

    `options` 是 JSON 数组；`correct_index` 指向其中的正确项。判断题也走同一结构，
    选项固定为「正确 / 错误」——存储形态统一，评分只有一条规则。
    """

    __tablename__ = "assessment_questions"
    __table_args__ = (Index("ix_assessment_questions_assessment_id", "assessment_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)
    assessment_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "assessments.id", name="fk_assessment_questions_assessment_id", ondelete="CASCADE"
        ),
        nullable=False,
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    prompt: Mapped[str] = mapped_column(String(500), nullable=False)
    options: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    correct_index: Mapped[int] = mapped_column(Integer, nullable=False)
    points: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    #: Explanation shown after submission (AI-generated questions carry one).
    explanation: Mapped[str | None] = mapped_column(Text, nullable=True)
    #: Verified source references for AI-generated questions.
    source: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)


class AssessmentAnswerRow(Base):
    """`assessment_answers` 表的一行：一次提交里对某道题的实际作答。"""

    __tablename__ = "assessment_answers"
    __table_args__ = (
        UniqueConstraint("assessment_id", "question_id", name="uq_assessment_answers_question"),
        Index("ix_assessment_answers_assessment_id", "assessment_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_id)
    assessment_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "assessments.id", name="fk_assessment_answers_assessment_id", ondelete="CASCADE"
        ),
        nullable=False,
    )
    question_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey(
            "assessment_questions.id",
            name="fk_assessment_answers_question_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    selected_index: Mapped[int] = mapped_column(Integer, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    points_awarded: Mapped[int] = mapped_column(Integer, nullable=False)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class AssessmentNodeRow(Base):
    """`assessment_nodes` 表的一行：评估覆盖哪些知识点。"""

    __tablename__ = "assessment_nodes"
    __table_args__ = (
        Index("ix_assessment_nodes_assessment_id", "assessment_id"),
        Index("ix_assessment_nodes_node_id", "node_id"),
    )

    assessment_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("assessments.id", name="fk_assessment_nodes_assessment_id", ondelete="CASCADE"),
        primary_key=True,
    )
    node_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("knowledge_nodes.id", name="fk_assessment_nodes_node_id", ondelete="CASCADE"),
        primary_key=True,
    )
