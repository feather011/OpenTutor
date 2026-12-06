"""Learning-path draft HTTP contracts (camelCase)."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "LearningPathApplyRequest",
    "LearningPathApplyResponse",
    "LearningPathCandidateCreateRequest",
    "LearningPathCandidateImportRequest",
    "LearningPathCandidateResponse",
    "LearningPathDraftCreateRequest",
    "LearningPathDraftResponse",
    "LearningPathDraftUpdateRequest",
    "LearningPathExecutionAssessmentResponse",
    "LearningPathExecutionEvidenceResponse",
    "LearningPathExecutionNodeResponse",
    "LearningPathExecutionPlanResponse",
    "LearningPathExecutionPracticeItemResponse",
    "LearningPathExecutionPracticeResponse",
    "LearningPathExecutionResourceResponse",
    "LearningPathExecutionResponse",
    "LearningPathExecutionStepResponse",
    "LearningPathExecutionSuggestionResponse",
    "LearningPathExecutionTaskResponse",
    "LearningPathGenerationRequest",
    "LearningPathSelectionRequest",
    "LearningPathStepInput",
    "LearningPathStepResponse",
    "LearningPathStepsUpdateRequest",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]

DraftStatusName = Literal["draft", "applying", "applied"]


class LearningPathApplyRequest(Schema):
    version: int = Field(ge=1)


class LearningPathApplyResponse(Schema):
    draft_id: str
    version: int
    chapter_id: str
    resource_ids: list[str]
    node_ids: dict[str, str]
    task_ids: dict[str, str]
    plan_entry_ids: dict[str, str]
    artifact_ids: list[str]


class LearningPathDraftCreateRequest(Schema):
    project_id: str
    goal: str
    timeframe: str = ""
    study_effort: str = ""


class LearningPathDraftUpdateRequest(Schema):
    goal: str | None = None
    timeframe: str | None = None
    study_effort: str | None = None
    #: Required: edits are bound to the version the learner reviewed.
    version: int


class LearningPathCandidateCreateRequest(Schema):
    url: str = Field(max_length=2048)
    title: str = Field(default="", max_length=200)
    version: int = Field(ge=1)


class LearningPathCandidateImportRequest(Schema):
    url: str = Field(max_length=2048)
    version: int = Field(ge=1)


class LearningPathCandidateResponse(Schema):
    id: str
    kind: Literal["link", "upload", "url_file"]
    title: str
    source_url: str | None
    resolved_url: str | None
    filename: str | None
    content_type: str | None
    size_bytes: int
    sha256: str | None
    status: Literal["link_pending", "validated"]
    created_at: IsoDatetime


class LearningPathSelectionRequest(Schema):
    resource_ids: list[str] = Field(default_factory=list)
    candidate_ids: list[str] = Field(default_factory=list)
    version: int = Field(ge=1)


class LearningPathGenerationRequest(Schema):
    version: int = Field(ge=1)


class LearningPathSourceResponse(Schema):
    kind: Literal["resource", "candidate"]
    id: str
    paragraph_id: str
    source_name: str
    page: int | None = None


class LearningPathStepInput(Schema):
    id: str
    title: str
    objective: str
    estimated_minutes: int
    planned_date: date | None = None
    prerequisite_ids: list[str] = Field(default_factory=list)


class LearningPathStepsUpdateRequest(Schema):
    version: int = Field(ge=1)
    steps: list[LearningPathStepInput]


class LearningPathStepResponse(Schema):
    id: str
    title: str
    objective: str
    estimated_minutes: int
    planned_date: date | None = None
    prerequisite_ids: list[str] = Field(default_factory=list)
    sources: list[LearningPathSourceResponse] = Field(default_factory=list)


class LearningPathDraftResponse(Schema):
    id: str
    project_id: str
    goal: str
    timeframe: str
    study_effort: str
    query_suggestions: list[str]
    selected_resource_ids: list[str]
    selected_candidate_ids: list[str]
    steps: list[LearningPathStepResponse]
    steps_stale: bool
    applied_version: int | None = None
    applied_at: IsoDatetime | None = None
    applied_result: LearningPathApplyResponse | None = None
    candidates: list[LearningPathCandidateResponse]
    status: DraftStatusName
    version: int
    created_at: IsoDatetime
    updated_at: IsoDatetime


class LearningPathExecutionNodeResponse(Schema):
    id: str
    state: Literal["available", "deleted", "moved"]
    title: str
    objective: str
    chapter_id: str | None = None
    chapter_title: str | None = None


class LearningPathExecutionTaskResponse(Schema):
    id: str
    state: Literal["available", "deleted"]
    title: str
    status: str | None = None
    completed_at: IsoDatetime | None = None


class LearningPathExecutionPlanResponse(Schema):
    id: str | None = None
    state: Literal["available", "removed"]
    planned_date: date | None = None


class LearningPathExecutionResourceResponse(Schema):
    id: str
    state: Literal["available", "deleted", "out-of-project"]
    title: str


class LearningPathExecutionAssessmentResponse(Schema):
    id: str
    title: str
    score: int
    max_score: int
    percent: int
    completed_at: IsoDatetime
    covered_node_count: int
    shared: bool


class LearningPathExecutionPracticeItemResponse(Schema):
    id: str
    prompt: str
    attempt_count: int
    correct_attempt_count: int
    last_answered_at: IsoDatetime
    last_correct: bool


class LearningPathExecutionPracticeResponse(Schema):
    item_count: int
    attempt_count: int
    correct_attempt_count: int
    last_answered_at: IsoDatetime | None = None
    last_correct: bool | None = None
    items: list[LearningPathExecutionPracticeItemResponse] = Field(default_factory=list)


class LearningPathExecutionMasteryResponse(Schema):
    level: Literal["learning", "familiar", "mastered"]
    percent: int
    basis: str
    display: Literal["node", "aggregate-with-shared"]


class LearningPathExecutionEvidenceResponse(Schema):
    state: Literal["recorded", "not-assessed", "node-missing"]
    mastery: LearningPathExecutionMasteryResponse | None = None
    assessments: list[LearningPathExecutionAssessmentResponse] = Field(default_factory=list)
    practice: LearningPathExecutionPracticeResponse


class LearningPathExecutionStepResponse(Schema):
    step_id: str
    position: int
    title: str
    objective: str
    estimated_minutes: int
    original_planned_date: date | None = None
    current_planned_date: date | None = None
    node: LearningPathExecutionNodeResponse | None = None
    task: LearningPathExecutionTaskResponse | None = None
    plan_entry: LearningPathExecutionPlanResponse | None = None
    resources: list[LearningPathExecutionResourceResponse] = Field(default_factory=list)
    evidence: LearningPathExecutionEvidenceResponse


class LearningPathExecutionSuggestionResponse(Schema):
    code: str
    step_id: str
    reason: str


class LearningPathExecutionResponse(Schema):
    draft_id: str
    project_id: str
    goal: str
    applied_version: int | None = None
    applied_at: IsoDatetime | None = None
    steps: list[LearningPathExecutionStepResponse]
    suggestions: list[LearningPathExecutionSuggestionResponse]
