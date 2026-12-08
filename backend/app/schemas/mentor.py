"""Mentor session/message/credential HTTP contracts."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "CredentialProvidersResponse",
    "CredentialSaveRequest",
    "CredentialTestResponse",
    "MentorCitationResponse",
    "MentorCredentialListResponse",
    "MentorCredentialResponse",
    "MentorExerciseCitationResponse",
    "MentorExerciseDraftResponse",
    "MentorExerciseQuestionResponse",
    "MentorExerciseUnreadableResponse",
    "MentorFocusRequest",
    "MentorMessageCreateRequest",
    "MentorMessageListResponse",
    "MentorMessageResponse",
    "MentorModelCardResponse",
    "MentorModelsResponse",
    "MentorRetryRequest",
    "MentorSessionCreateRequest",
    "MentorSessionListResponse",
    "MentorSessionResourcesRequest",
    "MentorSessionResponse",
    "MentorSuggestionBlockResponse",
    "MentorSuggestionItemResponse",
    "ToolCallResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]
PositivePage = Annotated[int, Field(gt=0, strict=True)]

MessageRoleName = Literal["user", "assistant", "system"]
MessageStatusName = Literal["complete", "streaming", "interrupted", "failed"]


class MentorModelCardResponse(Schema):
    """One model from AgentScope's curated catalog."""

    name: str
    label: str
    status: Literal["active", "deprecated", "sunset"]
    deprecated_at: IsoDatetime | None = None
    context_size: int
    output_size: int
    input_types: list[str] = Field(default_factory=list)
    output_types: list[str] = Field(default_factory=list)


class MentorModelsResponse(Schema):
    models: list[MentorModelCardResponse]


class MentorSessionCreateRequest(Schema):
    project_id: str = Field(min_length=1, max_length=36)
    title: str | None = Field(default=None, max_length=200)


class MentorSessionResourcesRequest(Schema):
    """Replace the session's selected resources (owned and project-linked)."""

    resource_ids: list[str] = Field(default_factory=list, max_length=20)


class MentorSessionResponse(Schema):
    id: str
    project_id: str
    project_name: str
    title: str
    project_available: bool = True
    archived_at: IsoDatetime | None = None
    selected_resource_ids: list[str] = Field(default_factory=list)
    created_at: IsoDatetime
    updated_at: IsoDatetime


class MentorSessionListResponse(Schema):
    items: list[MentorSessionResponse]


class ToolCallResponse(Schema):
    id: str
    name: str
    status: str
    input_summary: str = ""
    result_summary: str = ""
    duration_ms: int = 0


class MentorCitationResponse(Schema):
    """A paragraph a resource tool actually returned during that answer."""

    resource_id: str
    paragraph_id: str
    quote: str
    source_name: str = ""
    #: PDF physical page (1-based); omitted for TXT/Markdown and old citations.
    page: PositivePage | None = Field(default=None, exclude_if=lambda value: value is None)


class MentorExerciseCitationResponse(Schema):
    """A paragraph a question was validated against (served text, not model text)."""

    resource_id: str
    paragraph_id: str
    quote: str
    source_name: str = ""
    #: False when the source was deleted or detached after the draft was made.
    available: bool = True


class MentorExerciseQuestionResponse(Schema):
    prompt: str
    options: list[str]
    correct_index: int
    explanation: str
    citations: list[MentorExerciseCitationResponse] = Field(default_factory=list)


class MentorExerciseUnreadableResponse(Schema):
    resource_id: str
    reason: str
    message: str = ""


class MentorExerciseDraftResponse(Schema):
    """A pending draft. Nothing here is an assessment yet."""

    id: str
    session_id: str | None
    project_id: str
    status: Literal["pending", "confirmed", "invalid"]
    title: str
    resource_ids: list[str] = Field(default_factory=list)
    questions: list[MentorExerciseQuestionResponse] = Field(default_factory=list)
    unreadable: list[MentorExerciseUnreadableResponse] = Field(default_factory=list)
    #: Sources that were later deleted or detached; their text is withheld.
    unavailable_resource_ids: list[str] = Field(default_factory=list)
    assessment_id: str | None = None
    created_at: IsoDatetime
    updated_at: IsoDatetime


class MentorSuggestionItemResponse(Schema):
    code: str
    target_type: Literal["review", "task", "knowledge_node"]
    target_id: str
    title: str
    reason: str
    facts: dict[str, Any] = Field(default_factory=dict)


class MentorSuggestionBlockResponse(Schema):
    as_of: date
    date_basis: Literal["client", "server"]
    status: Literal["ok", "empty", "failed"]
    items: list[MentorSuggestionItemResponse] = Field(default_factory=list)
    truncated: bool = False
    empty_reason: str | None = None


class MentorMessageResponse(Schema):
    id: str
    role: MessageRoleName
    content: str
    status: MessageStatusName
    error_code: str | None = None
    tool_calls: list[ToolCallResponse] = Field(default_factory=list)
    citations: list[MentorCitationResponse] = Field(default_factory=list)
    #: User turn: which material the question was answered from.
    answer_scope: Literal["general", "project", "selected"] | None = None
    #: User turn: the teaching approach requested for this turn; null before this field existed.
    teaching_approach: Literal["auto", "direct", "hint", "guided"] | None = None
    #: User turn: selected resource ids recorded when the question was sent.
    answer_resource_ids: list[str] = Field(default_factory=list)
    #: User turn: focused reading paragraph, when this was a selection question.
    answer_focus_resource_id: str | None = None
    answer_focus_paragraph_id: str | None = None
    #: Assistant turn: server-owned next-step suggestions.
    suggestions: MentorSuggestionBlockResponse | None = None
    #: Assistant turn: how much of that scope was searched.
    retrieval: dict[str, Any] | None = None
    created_at: IsoDatetime
    completed_at: IsoDatetime | None = None


class MentorMessageListResponse(Schema):
    items: list[MentorMessageResponse]
    has_more: bool
    next_before: str | None = None
    running: bool


class MentorFocusRequest(Schema):
    """A single paragraph the learner selected in the reading page."""

    resource_id: str = Field(min_length=1, max_length=36)
    paragraph_id: str = Field(min_length=1, max_length=20)


class MentorMessageCreateRequest(Schema):
    content: str = Field(min_length=1, max_length=100_000)
    client_message_id: str | None = Field(default=None, max_length=100)
    #: general | project | selected. The server resolves account and project.
    answer_scope: Literal["general", "project", "selected"] = "general"
    #: auto | direct | hint | guided. Per message; the server records the request.
    teaching_approach: Literal["auto", "direct", "hint", "guided"] = "auto"
    #: IANA timezone for local-date suggestions; server derives the date.
    client_timezone: str | None = Field(default=None, max_length=100)
    #: Reading selection: server re-reads this paragraph and uses only it as evidence.
    focus: MentorFocusRequest | None = None


class MentorRetryRequest(Schema):
    client_timezone: str | None = Field(default=None, max_length=100)


class CredentialSaveRequest(Schema):
    credential: dict[str, Any]
    model: str = Field(min_length=1, max_length=100)
    parameters: dict[str, Any] = Field(default_factory=dict)
    name: str | None = Field(default=None, max_length=100)


class CredentialTestResponse(Schema):
    """Result of trying a credential against the provider (nothing is stored)."""

    ok: bool
    latency_ms: int


class MentorCredentialResponse(Schema):
    """One stored credential; the secret is never included."""

    id: str
    name: str
    provider: str
    model: str
    parameters: dict[str, Any]
    is_active: bool
    format_version: int
    key_version: int
    updated_at: IsoDatetime


class MentorCredentialListResponse(Schema):
    items: list[MentorCredentialResponse]
    active_id: str | None = None


class CredentialProvidersResponse(Schema):
    providers: list[dict[str, Any]]
