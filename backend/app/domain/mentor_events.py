"""OpenTutor's runtime/SSE event contract.

The adapter maps AgentScope events into these dataclasses. No AgentScope type
appears here, so routes and the application service stay runtime-agnostic.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

__all__ = ["MentorEvent", "MentorEventType", "MentorTurnRequest", "ToolCallRecord"]

MentorEventType = Literal[
    "message_start",
    "suggestions",
    "text_delta",
    "tool_start",
    "tool_end",
    "message_end",
    "error",
]


@dataclass(frozen=True)
class MentorEvent:
    type: MentorEventType
    data: dict[str, Any]


@dataclass(frozen=True)
class ToolCallRecord:
    id: str
    name: str
    status: str
    input_summary: str
    result_summary: str
    duration_ms: int


@dataclass(frozen=True)
class MentorTurnRequest:
    user_id: str
    session_id: str
    project_id: str
    message_id: str
    user_message_id: str
    user_content: str
    history: tuple[tuple[str, str], ...]
    system_prompt: str
    credential: dict[str, Any]
    model: str
    parameters: dict[str, Any]
    tools: tuple[Any, ...]
    selected_resource_ids: tuple[str, ...] = ()
    #: general | project | selected. Resource modes answer from `evidence` only.
    answer_scope: str = "general"
    #: auto | direct | hint | guided; None for pre-change turns with no request.
    teaching_mode: str | None = None
    evidence: tuple[dict[str, Any], ...] = ()
    retrieval: dict[str, Any] | None = None
