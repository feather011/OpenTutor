"""Question-bank and review HTTP contracts."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "AttemptCreateRequest",
    "AttemptResponse",
    "BankItemListResponse",
    "BankItemResponse",
    "BankReviewResponse",
    "CollectQuestionRequest",
    "ImportPreviewResponse",
    "ImportResultResponse",
    "ImportRowResponse",
    "NodeUpdateRequest",
    "ReviewCreateRequest",
    "ReviewResponse",
    "ReviewUpdateRequest",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]


class CollectQuestionRequest(Schema):
    assessment_id: str = Field(min_length=1, max_length=36)
    question_id: str = Field(min_length=1, max_length=36)


class AttemptCreateRequest(Schema):
    selected_index: int = Field(ge=0)


class ReviewCreateRequest(Schema):
    bank_item_id: str = Field(min_length=1, max_length=36)
    planned_date: date | None = None


class ReviewUpdateRequest(Schema):
    planned_date: date


class NodeUpdateRequest(Schema):
    knowledge_node_ids: list[str] = Field(default_factory=list, max_length=20)


class ImportRowResponse(Schema):
    line: int
    status: str
    prompt: str
    options: list[str]
    correct_index: int | None = None
    reason: str | None = None
    message: str | None = None


class ImportPreviewResponse(Schema):
    total: int
    importable: int
    duplicate: int
    invalid: int
    rows: list[ImportRowResponse]


class ImportResultResponse(Schema):
    total: int
    imported: int
    duplicate: int
    invalid: int
    rows: list[ImportRowResponse]


class AttemptResponse(Schema):
    id: str
    selected_index: int
    is_correct: bool
    answered_at: IsoDatetime


class BankReviewResponse(Schema):
    id: str
    bank_item_id: str
    project_id: str
    title: str
    planned_date: date
    attempt_count: int
    last_correct: bool | None = None


class ReviewResponse(Schema):
    id: str
    bank_item_id: str
    project_id: str
    planned_date: date
    attempt_count: int
    last_correct: bool | None = None
    created_at: IsoDatetime
    updated_at: IsoDatetime


class BankItemResponse(Schema):
    id: str
    project_id: str
    assessment_id: str | None = None
    assessment_question_id: str | None = None
    prompt: str
    options: list[str]
    kind: str
    origin: str
    original_selected_index: int | None = None
    original_answered_at: IsoDatetime | None = None
    knowledge_node_ids: list[str] = Field(default_factory=list)
    revealed: bool
    correct_index: int | None = None
    explanation: str | None = None
    source: dict[str, Any] | None = None
    attempts: list[AttemptResponse] = Field(default_factory=list)
    review: BankReviewResponse | None = None
    created_at: IsoDatetime
    updated_at: IsoDatetime


class BankItemListResponse(Schema):
    items: list[BankItemResponse]
