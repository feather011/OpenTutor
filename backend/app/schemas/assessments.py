"""评估与结果的 HTTP 契约。

字段名与前端 `Assessment` 系列类型一一对应（camelCase）。

三点约定：

1. **作答视图不下发正确答案**：`AssessmentQuestionResponse` 没有任何指向正确选项的字段，
   正确答案只出现在结果视图里。
2. **草稿没有分数**：`score` / `maxScore` / `completedAt` 在草稿阶段为 `null`。
3. **题型只接受可客观判定的两类**：`single-choice` / `true-false`；主观题不在本阶段，
   不给它一个假的评分状态。
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "AssessmentAnswerRequest",
    "AssessmentCreateRequest",
    "AssessmentDetailResponse",
    "AssessmentQuestionResponse",
    "AssessmentResponse",
    "AssessmentResultResponse",
    "AssessmentSubmitRequest",
    "AssessmentUpdateRequest",
    "QuestionRequest",
    "QuestionResultResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]

AssessmentStatusName = Literal["draft", "completed"]


class QuestionRequest(Schema):
    """题目入参。判断题的选项由服务端固定为「正确 / 错误」。"""

    kind: str
    prompt: str
    options: list[str] = Field(default_factory=list)
    #: 必填：每道题必须明确声明一个正确答案，不能靠默认值猜。
    correct_index: int
    points: int = 1


class AssessmentCreateRequest(Schema):
    """创建评估（草稿）。项目与标题必填，至少一道题。"""

    project_id: str
    title: str
    description: str = ""
    kind: str = "quiz"
    knowledge_node_ids: list[str] = Field(default_factory=list)
    questions: list[QuestionRequest] = Field(default_factory=list)


class AssessmentUpdateRequest(Schema):
    """更新评估。仅草稿可更新；`projectId` 不可修改（显式提供会被拒绝）。"""

    project_id: str | None = None
    title: str | None = None
    description: str | None = None
    kind: str | None = None
    knowledge_node_ids: list[str] | None = None
    questions: list[QuestionRequest] | None = None


class AssessmentAnswerRequest(Schema):
    """一道题的作答。"""

    question_id: str
    selected_index: int


class AssessmentSubmitRequest(Schema):
    """提交整份评估。必须覆盖全部题目。"""

    answers: list[AssessmentAnswerRequest] = Field(default_factory=list)


class AssessmentResponse(Schema):
    """评估摘要。草稿的分数字段为 `null`。"""

    id: str
    project_id: str
    title: str
    description: str
    kind: str
    status: AssessmentStatusName
    score: int | None = None
    max_score: int | None = None
    knowledge_node_ids: list[str]
    question_count: int
    created_at: IsoDatetime
    updated_at: IsoDatetime
    completed_at: IsoDatetime | None = None


class AssessmentQuestionResponse(Schema):
    """作答视图里的题目：**不含**正确选项。"""

    id: str
    position: int
    kind: str
    prompt: str
    options: list[str]
    points: int


class AssessmentDetailResponse(Schema):
    """评估详情（摘要 + 题目）。"""

    assessment: AssessmentResponse
    questions: list[AssessmentQuestionResponse]


class QuestionResultResponse(Schema):
    """结果视图里的题目：正确答案、本人选择与得分。"""

    question_id: str
    position: int
    kind: str
    prompt: str
    options: list[str]
    correct_index: int
    selected_index: int
    is_correct: bool
    points: int
    points_awarded: int
    #: 解析（导师出题时生成；普通评估为空）。
    explanation: str | None = None
    #: 题目的原文依据（仅来源于导师出题时验证过的段落）。
    source: dict[str, Any] | None = None


class AssessmentResultResponse(Schema):
    """评估结果。"""

    assessment: AssessmentResponse
    questions: list[QuestionResultResponse]
