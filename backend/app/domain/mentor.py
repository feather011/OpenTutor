"""Mentor application service.

This module owns OpenTutor's mentor session/message persistence, run lifecycle,
SSE event production and project-deletion coordination. It does not import
AgentScope; the runtime adapter is injected.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, utc_now
from app.domain.assessments import (
    AssessmentDraft,
    AssessmentService,
    QuestionDraft,
)
from app.domain.mentor_context import build_base_context
from app.domain.mentor_credentials import (
    CredentialMetadata,
    MentorCredentialService,
)
from app.domain.mentor_events import MentorEvent, MentorTurnRequest
from app.domain.mentor_exercises import (
    EXERCISE_SYSTEM_PROMPT,
    ExerciseSourcesRequired,
    ExerciseSourcesUnreadable,
    build_exercise_source_message,
    collect_exercise_sources,
    exercise_title,
    validate_exercise_output,
)
from app.domain.mentor_suggestions import MentorSuggestionResult, MentorSuggestionService
from app.domain.mentor_tools import build_mentor_tools
from app.domain.projects import ProjectService
from app.domain.resource_search import ResourceSearchService, SearchOutcome
from app.domain.resource_text import ResourceSegment, ResourceTextService
from app.domain.resources import ResourceService
from app.models.learning_project import LearningProjectRow
from app.models.mentor import (
    MentorExerciseDraftRow,
    MentorMessageRow,
    MentorSessionRow,
)

__all__ = [
    "MentorExerciseDraft",
    "MentorMessage",
    "MentorRunHandle",
    "MentorRunRegistry",
    "MentorService",
    "MentorSession",
]

logger = logging.getLogger("opentutor.mentor")

_PARTIAL_FLUSH_SECONDS = 0.75
_PARTIAL_FLUSH_CHARS = 200
_MAX_SELECTED_RESOURCES = 20
_MAX_CITATION_QUOTE_CHARS = 2000
#: A claim older than this may be reclaimed (a crashed confirmation).
_CONFIRM_CLAIM_STALE_SECONDS = 60
#: How long a second instance waits for the winner before returning 409.
_CONFIRM_WAIT_SECONDS = 15.0
_CONFIRM_POLL_SECONDS = 0.2
#: How a mentor turn answers: plain chat, whole project material, or the session selection.
_ANSWER_SCOPES = {"general", "project", "selected"}
_TEACHING_APPROACHES = {"auto", "direct", "hint", "guided"}
#: Reading-page quick practice accepts text notes first; PDFs keep reading only.
_QUICK_PRACTICE_SUFFIXES = (".txt", ".md", ".markdown")


_SUGGESTION_ACTIONS = (
    "学什么",
    "学习什么",
    "该学",
    "复习什么",
    "复习哪",
    "学习安排",
    "学习计划",
    "今天做什么",
    "今天干什么",
    "今天学什么",
    "接下来学什么",
    "下一步学什么",
)
_PROOF_MARKERS = ("证明", "推导", "下一行", "上式", "这一步", "这段证明", "下一项")
_COMPOSITE_MARKERS = (
    "解释",
    "什么是",
    "为什么",
    "怎么",
    "如何",
    "区别",
    "举例",
    "总结",
    "原文",
    "这段",
    "第",
)


def _suggestion_kind(content: str) -> Literal["pure", "composite"] | None:
    normalized = content.casefold()
    if not any(action in normalized for action in _SUGGESTION_ACTIONS):
        return None
    if any(marker in normalized for marker in _PROOF_MARKERS):
        return None
    clauses = [
        part.strip(" ，。；;、")
        for part in normalized.replace("然后", "，")
        .replace("再", "，")
        .replace("并且", "，")
        .split("，")
    ]
    clauses = [part for part in clauses if part]
    if len(clauses) > 1:
        suggestion_clauses = [
            part for part in clauses if any(action in part for action in _SUGGESTION_ACTIONS)
        ]
        other_clauses = [part for part in clauses if part not in suggestion_clauses]
        if other_clauses:
            return "composite"
    if any(marker in normalized for marker in _COMPOSITE_MARKERS):
        return "composite"
    return "pure"


def _local_context(timezone_name: str | None) -> tuple[date, Literal["client", "server"]]:
    if timezone_name is None or timezone_name.strip() == "":
        return date.today(), "server"
    try:
        zone = ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError) as error:
        raise InvalidInput("clientTimezone 不合法") from error
    return datetime.now(UTC).astimezone(zone).date(), "client"


def _suggestion_payload(
    result: MentorSuggestionResult | None,
    *,
    as_of: date,
    date_basis: Literal["client", "server"],
    failed: bool = False,
) -> dict[str, Any]:
    if failed or result is None:
        return {
            "asOf": as_of.isoformat(),
            "dateBasis": date_basis,
            "status": "failed",
            "items": [],
            "truncated": False,
            "emptyReason": "建议读取失败，请稍后重试。",
        }
    return {
        "asOf": result.as_of.isoformat(),
        "dateBasis": result.date_basis,
        "status": "ok" if result.items else "empty",
        "items": [
            {
                "code": item.code,
                "targetType": item.target_type,
                "targetId": item.target_id,
                "title": item.title,
                "reason": item.reason,
                "facts": item.facts,
            }
            for item in result.items
        ],
        "truncated": result.truncated,
        "emptyReason": result.empty_reason,
    }


def _suggestion_text(block: dict[str, Any]) -> str:
    if block.get("status") == "failed":
        return str(block.get("emptyReason") or "建议读取失败，请稍后重试。")
    items = block.get("items") or []
    if not items:
        return str(block.get("emptyReason") or "当前没有可执行的下一步建议。")
    lines = ["根据项目当前记录，建议接下来："]
    for index, item in enumerate(items, start=1):
        lines.append(f"{index}. {item['title']}：{item['reason']}")
    return "\n".join(lines)


def _suggestion_intro_text(block: dict[str, Any]) -> str:
    """Short assistant prose; candidates belong to the server block only."""
    if block.get("status") == "failed":
        return "这次没能读取项目记录，建议块中已说明，请稍后重试。"
    return "我已根据项目当前记录整理了下一步建议，详见下方建议块。"


def _suggestion_context(block: dict[str, Any] | None) -> str:
    if block is None:
        return ""
    return (
        "\n\n服务端建议块（只读，不得新增、删除或重排）：\n"
        + _suggestion_text(block)
        + "\n请只解释或引导用户查看建议块，不要另列候选，也不要声称已执行任何操作。"
    )


_TEACHING_TEXT = {
    "auto": (
        "本轮教学方式：自动。请根据问题与已有上下文，自行选择直接解释、先给提示或"
        "引导思考；不要声称已识别学习者的掌握状态。"
    ),
    "direct": "本轮教学方式：直接解释。请直接、完整地解释问题。",
    "hint": (
        "本轮教学方式：先给提示。请先给一个可行动的提示或关键切入点，尽量不直接给出"
        "最终答案；学习者要求完整答案时再展开。"
    ),
    "guided": (
        "本轮教学方式：引导思考。请用问题或步骤引导学习者自己得出答案，避免一次性给出结论。"
    ),
}


def _teaching_context(mode: str | None) -> str:
    """Guidance for one turn; None means a pre-change turn with no request."""
    text = _TEACHING_TEXT.get(mode or "")
    if not text:
        return ""
    return "\n\n" + text


def _evidence_payload(outcome: SearchOutcome | None) -> tuple[dict[str, Any], ...]:
    if outcome is None:
        return ()
    return tuple(
        {
            "resourceId": hit.resource_id,
            "paragraphId": hit.paragraph_id,
            "quote": hit.quote,
            "sourceName": hit.source_name,
            **({"page": hit.page} if getattr(hit, "page", None) is not None else {}),
        }
        for hit in outcome.hits
    )


def _focus_payload(segment: ResourceSegment) -> dict[str, Any]:
    """The one verified paragraph a focus turn may send as evidence."""
    payload: dict[str, Any] = {
        "resourceId": segment.resource_id,
        "paragraphId": segment.paragraph_id,
        "quote": segment.text,
        "sourceName": segment.source_name,
    }
    if segment.page is not None:
        payload["page"] = segment.page
    return payload


def _focus_retrieval() -> dict[str, Any]:
    return {
        "scope": "selected",
        "searchedResources": 1,
        "searchedParagraphs": 1,
        "evidenceParagraphs": 1,
        "unreadable": [],
        "unavailableSelected": [],
        "partial": False,
        "reasons": [],
    }


def _retrieval_payload(outcome: SearchOutcome) -> dict[str, Any]:
    """Persisted coverage plus the number of paragraphs actually sent as evidence."""
    payload = outcome.coverage.as_dict()
    payload["evidenceParagraphs"] = len(outcome.hits)
    return payload


def _history_scope_allowed(
    turn_scope: str,
    turn_ids: tuple[str, ...],
    current_scope: str,
    current_ids: tuple[str, ...],
    *,
    turn_has_resource: bool,
    sources_valid: bool,
) -> bool:
    """Whether a past answer may be replayed into this turn's context.

    Resource answers are grounded in a scope *and* in files that are still
    linked to the project. Replaying a removed file's text would leak material
    the learner can no longer open. Ordinary dialogue carries no file context.
    """
    if not sources_valid:
        return False
    if current_scope == "general":
        return not turn_has_resource
    if current_scope == "project":
        if turn_scope == "general":
            return not turn_has_resource
        return turn_scope == "project"
    return (turn_scope == "general" and not turn_has_resource) or (
        turn_scope == "selected" and set(turn_ids) <= set(current_ids)
    )


_SMALL_TALK = {
    "你好",
    "您好",
    "hi",
    "hello",
    "嗨",
    "在吗",
    "在么",
    "早上好",
    "晚上好",
}


def _is_small_talk(question: str) -> bool:
    normalized = question.strip().strip("！!。.？? ").casefold()
    return normalized in _SMALL_TALK


def _small_talk_text(scope: str) -> str:
    where = "已选资料" if scope == "selected" else "项目资料"
    return (
        f"你好。当前回答范围是「{where}」，我会依据范围内的原文回答。"
        "可以直接问资料里的内容，或说「总结这些资料」先看概览。"
    )


def _no_evidence_text(scope: str, retrieval: dict[str, Any] | None) -> str:
    """Deterministic answer when the search found nothing to cite.

    No model call happens here: an answer without evidence must not be invented.
    """
    coverage = retrieval or {}
    searched = int(coverage.get("searchedResources", 0) or 0)
    paragraphs = int(coverage.get("searchedParagraphs", 0) or 0)
    unreadable = len(coverage.get("unreadable") or ())
    unavailable = len(coverage.get("unavailableSelected") or ())
    partial = bool(coverage.get("partial"))
    lines: list[str] = []
    if searched == 0:
        lines.append("当前范围内没有可阅读的资料，无法按资料回答。")
    else:
        lines.append(
            f"已搜索 {searched} 份资料、{paragraphs} 个段落，没有找到能回答这个问题的原文。"
        )
    if unreadable:
        lines.append(f"范围内有 {unreadable} 份资料无法阅读。")
    if unavailable:
        lines.append(f"有 {unavailable} 份已选资料已失效或被移出项目。")
    if partial:
        lines.append("这次检索只覆盖了部分资料，结论仅代表已搜索的部分。")
    if scope == "selected":
        lines.append("你可以换一份选中的资料，或改用「项目资料」再问。")
    else:
        lines.append("你可以换一种更具体的说法，或切换到「已选资料」缩小范围后再问。")
    return "\n\n".join(lines)


class _ClaimLost(Exception):
    """This request no longer owns the draft confirmation claim."""


def _run_conflict() -> ApiError:
    return ApiError("导师正在回答，请等待本轮结束。", code="mentor_run_conflict", status_code=409)


def _project_unavailable() -> ApiError:
    return ApiError("学习项目已删除，无法继续生成。", code="project_unavailable", status_code=409)


def _duplicate_message(message_id: str) -> ApiError:
    return ApiError(
        "这条消息已经发送过了。",
        code="mentor_duplicate_message",
        status_code=409,
        details={"messageId": message_id},
    )


@dataclass(frozen=True)
class MentorSession:
    id: str
    user_id: str
    project_id: str
    project_name: str
    title: str
    created_at: datetime
    updated_at: datetime
    project_available: bool = True
    archived_at: datetime | None = None
    selected_resource_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class MentorMessage:
    id: str
    session_id: str
    user_id: str
    role: str
    content: str
    status: str
    error_code: str | None
    tool_calls: tuple[dict[str, Any], ...]
    created_at: datetime
    completed_at: datetime | None
    citations: tuple[dict[str, Any], ...] = ()
    answer_scope: str | None = None
    teaching_mode: str | None = None
    answer_resource_ids: tuple[str, ...] = ()
    answer_focus_resource_id: str | None = None
    answer_focus_paragraph_id: str | None = None
    retrieval: dict[str, Any] | None = None
    suggestions: dict[str, Any] | None = None


@dataclass(frozen=True)
class MentorExerciseDraft:
    id: str
    session_id: str | None
    project_id: str
    status: str
    title: str
    resource_ids: tuple[str, ...]
    questions: tuple[dict[str, Any], ...]
    unreadable: tuple[dict[str, str], ...]
    unavailable_resource_ids: tuple[str, ...]
    assessment_id: str | None
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class HistoryReplay:
    messages: tuple[tuple[str, str], ...]
    has_resource: bool
    source_ids: tuple[str, ...] = ()


@dataclass
class MentorRunHandle:
    session_id: str
    project_id: str
    user_id: str
    assistant_id: str
    user_message_id: str
    queue: asyncio.Queue[MentorEvent] = field(default_factory=asyncio.Queue)
    task: asyncio.Task[None] | None = None
    content: str = ""
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    citations: list[dict[str, Any]] = field(default_factory=list)
    #: Written by the resource tools as they run; merged into `citations`.
    citation_sink: list[dict[str, Any]] = field(default_factory=list)
    terminal: bool = False
    last_flush_at: float = 0.0
    flushed_chars: int = 0
    suggestions: dict[str, Any] | None = None
    suggestion_only: bool = False
    teaching_mode: str | None = None


class MentorRunRegistry:
    """In-process run registry and project-deletion guard (single worker)."""

    def __init__(self) -> None:
        self.runs: dict[str, MentorRunHandle | None] = {}
        #: Serializes confirmations of the same draft in this single-worker app.
        self.draft_locks: dict[str, asyncio.Lock] = {}
        #: Serializes quick-practice starts for the same (user, request id).
        self.quick_locks: dict[tuple[str, str], asyncio.Lock] = {}
        self.reservation_projects: dict[str, str] = {}
        self.deleting_sessions: set[str] = set()
        self.deleting_projects: set[str] = set()
        self.lock = asyncio.Lock()


class MentorService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        settings: Settings,
        runtime: Any,
        credentials: MentorCredentialService,
        registry: MentorRunRegistry,
    ) -> None:
        self._session_factory = session_factory
        self._settings = settings
        self._runtime = runtime
        self._credentials = credentials
        self._registry = registry

    # ------------------------------------------------------------------ sessions

    async def create_session(
        self, user_id: str, project_id: str, title: str | None = None
    ) -> MentorSession:
        now = utc_now()
        async with self._session_factory() as session:
            project = await ProjectService(session).get_project(user_id, project_id)
            row = MentorSessionRow(
                id=str(uuid.uuid4()),
                user_id=user_id,
                project_id=project.id,
                project_name=project.name,
                title=(title or "新会话").strip()[:200] or "新会话",
                created_at=now,
                updated_at=now,
            )
            session.add(row)
            await session.commit()
            return self._session_dto(row, project_available=True)

    async def list_sessions(
        self,
        user_id: str,
        *,
        project_id: str | None = None,
        limit: int = 20,
        status: str = "active",
    ) -> list[MentorSession]:
        if not 1 <= limit <= 100:
            raise InvalidInput("limit 必须在 1..100")
        if status not in {"active", "archived"}:
            raise InvalidInput("会话状态不合法")
        async with self._session_factory() as session:
            statement = select(MentorSessionRow).where(MentorSessionRow.user_id == user_id)
            statement = statement.where(
                MentorSessionRow.archived_at.is_(None)
                if status == "active"
                else MentorSessionRow.archived_at.is_not(None)
            )
            if project_id:
                statement = statement.where(MentorSessionRow.project_id == project_id)
            statement = statement.order_by(
                MentorSessionRow.updated_at.desc(), MentorSessionRow.id.desc()
            ).limit(limit)
            rows = list((await session.scalars(statement)).all())
            project_ids = {row.project_id for row in rows}
            available_ids = (
                set(
                    (
                        await session.scalars(
                            select(LearningProjectRow.id).where(
                                LearningProjectRow.user_id == user_id,
                                LearningProjectRow.id.in_(project_ids),
                            )
                        )
                    ).all()
                )
                if project_ids
                else set()
            )
        return [
            self._session_dto(row, project_available=row.project_id in available_ids)
            for row in rows
        ]

    async def get_session(self, user_id: str, session_id: str) -> MentorSession:
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            project_available = await self._project_available(session, user_id, row.project_id)
        return self._session_dto(row, project_available=project_available)

    @staticmethod
    def _ensure_session_active(row: MentorSessionRow) -> None:
        if row.archived_at is not None:
            raise Conflict(
                "会话已归档，恢复后才能继续生成或修改。",
                code="mentor_session_archived",
            )

    async def archive_session(self, user_id: str, session_id: str) -> MentorSession:
        return await self._set_archived(user_id, session_id, archived=True)

    async def restore_session(self, user_id: str, session_id: str) -> MentorSession:
        return await self._set_archived(user_id, session_id, archived=False)

    async def _set_archived(
        self, user_id: str, session_id: str, *, archived: bool
    ) -> MentorSession:
        await self.recover_stale_runs()
        async with self._registry.lock:
            if session_id in self._registry.runs:
                raise _run_conflict()
            async with self._session_factory() as session:
                row = await self._session_row(session, user_id, session_id)
                if archived and row.archived_at is None:
                    row.archived_at = utc_now()
                elif not archived and row.archived_at is not None:
                    row.archived_at = None
                await session.commit()
                project_available = await self._project_available(session, user_id, row.project_id)
                return self._session_dto(row, project_available=project_available)

    async def delete_session(self, user_id: str, session_id: str) -> None:
        async with self._session_factory() as check_session:
            await self._session_row(check_session, user_id, session_id)
        async with self._registry.lock:
            if session_id in self._registry.runs:
                raise _run_conflict()
            self._registry.deleting_sessions.add(session_id)
        try:
            async with self._session_factory() as session:
                row = await self._session_row(session, user_id, session_id)
                await session.execute(
                    delete(MentorExerciseDraftRow).where(
                        MentorExerciseDraftRow.session_id == row.id
                    )
                )
                await session.execute(
                    delete(MentorMessageRow).where(MentorMessageRow.session_id == row.id)
                )
                await session.delete(row)
                await session.commit()
        finally:
            async with self._registry.lock:
                self._registry.deleting_sessions.discard(session_id)

    async def set_resources(
        self, user_id: str, session_id: str, resource_ids: Sequence[str]
    ) -> MentorSession:
        """Replace the session's selected resources (owned and project-linked)."""
        unique_ids = tuple(dict.fromkeys(resource_ids))
        if len(unique_ids) > _MAX_SELECTED_RESOURCES:
            raise InvalidInput(f"最多选择 {_MAX_SELECTED_RESOURCES} 个资料")
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row)
            if unique_ids:
                resources = ResourceService(session)
                for resource_id in unique_ids:
                    try:
                        resource = await resources.get(user_id, resource_id)
                    except ResourceNotFound:
                        raise ResourceNotFound("资料不存在") from None
                    if row.project_id not in resource.project_ids:
                        # Not linked to this session's project: same non-disclosure.
                        raise ResourceNotFound("资料不存在")
            row.selected_resource_ids = list(unique_ids)
            row.updated_at = utc_now()
            await session.commit()
            project_available = await self._project_available(session, user_id, row.project_id)
            return self._session_dto(row, project_available=project_available)

    # ------------------------------------------------------------------ messages

    async def list_messages(
        self,
        user_id: str,
        session_id: str,
        *,
        before: str | None = None,
        limit: int = 50,
    ) -> tuple[list[MentorMessage], bool, str | None, bool]:
        if not 1 <= limit <= 100:
            raise InvalidInput("limit 必须在 1..100")
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            await self._session_row(session, user_id, session_id)
            statement = select(MentorMessageRow).where(MentorMessageRow.session_id == session_id)
            if before:
                cursor = await session.scalar(
                    select(MentorMessageRow).where(
                        MentorMessageRow.id == before,
                        MentorMessageRow.session_id == session_id,
                    )
                )
                if cursor is None:
                    raise InvalidInput("消息游标不存在")
                statement = statement.where(
                    or_(
                        MentorMessageRow.created_at < cursor.created_at,
                        and_(
                            MentorMessageRow.created_at == cursor.created_at,
                            MentorMessageRow.id < cursor.id,
                        ),
                    )
                )
            statement = statement.order_by(
                MentorMessageRow.created_at.desc(), MentorMessageRow.id.desc()
            ).limit(limit + 1)
            rows = list((await session.scalars(statement)).all())
            has_more = len(rows) > limit
            page = list(reversed(rows[:limit]))
        next_before = page[0].id if has_more and page else None
        return (
            [self._message_dto(row) for row in page],
            has_more,
            next_before,
            self._active_run(session_id) is not None,
        )

    # ------------------------------------------------------------------ send / retry

    async def start_message(
        self,
        user_id: str,
        session_id: str,
        content: str,
        *,
        client_message_id: str | None = None,
        answer_scope: str = "general",
        teaching_approach: str = "auto",
        focus_resource_id: str | None = None,
        focus_paragraph_id: str | None = None,
        client_timezone: str | None = None,
    ) -> MentorRunHandle:
        content = content.strip()
        if not content:
            raise InvalidInput("消息内容不能为空")
        if len(content) > self._settings.mentor_max_message_chars:
            raise InvalidInput(f"消息不能超过 {self._settings.mentor_max_message_chars} 个字符")
        if answer_scope not in _ANSWER_SCOPES:
            raise InvalidInput("回答范围不合法")
        if teaching_approach not in _TEACHING_APPROACHES:
            raise InvalidInput("教学方式不合法")
        if (focus_resource_id is None) != (focus_paragraph_id is None):
            raise InvalidInput("选段提问缺少资料或段落标识")
        if focus_resource_id is not None and answer_scope != "selected":
            raise InvalidInput("选段提问只能使用已选资料范围", code="mentor_focus_scope_invalid")
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row)
            if row.project_id in self._registry.deleting_projects:
                raise _project_unavailable()
            if not await self._project_available(session, user_id, row.project_id):
                raise _project_unavailable()
            if not await self._reserve_run(session_id, row.project_id):
                raise _run_conflict()
            try:
                credential = await self._credentials.load(user_id)
                self._runtime.validate_credential(credential.credential)
                context = await build_base_context(self._session_factory, user_id, row.project_id)
                if not context.project_available:
                    raise _project_unavailable()
                local_today, date_basis = _local_context(client_timezone)
                suggestion_kind = (
                    None if focus_resource_id is not None else _suggestion_kind(content)
                )
                if client_message_id:
                    existing = await self._find_client_message(
                        session, session_id, client_message_id
                    )
                    if existing is not None:
                        raise _duplicate_message(existing)
                selected_snapshot: list[str] | None = None
                outcome: SearchOutcome | None = None
                if answer_scope == "selected":
                    selected_snapshot = list(row.selected_resource_ids or ())
                    if (
                        not selected_snapshot
                        and focus_resource_id is None
                        and suggestion_kind != "pure"
                    ):
                        raise InvalidInput(
                            "已选资料为空：请先选择资料，或改用「项目资料」。",
                            code="mentor_scope_empty",
                        )
                focus_segment: ResourceSegment | None = None
                if focus_resource_id is not None and focus_paragraph_id is not None:
                    focus_segment = await self._resolve_focus(
                        session,
                        user_id,
                        row.project_id,
                        tuple(selected_snapshot or ()),
                        focus_resource_id,
                        focus_paragraph_id,
                    )
                if answer_scope != "general" and focus_segment is None:
                    outcome = await ResourceSearchService(session).search(
                        user_id,
                        row.project_id,
                        content,
                        selected_ids=(
                            tuple(selected_snapshot) if selected_snapshot is not None else None
                        ),
                    )
                suggestion_block: dict[str, Any] | None = None
                if suggestion_kind is not None:
                    try:
                        suggestion_result = await MentorSuggestionService(session).suggest(
                            user_id,
                            row.project_id,
                            as_of=local_today,
                            date_basis=date_basis,
                            timezone_name=client_timezone,
                            limit=3,
                        )
                        suggestion_block = _suggestion_payload(
                            suggestion_result,
                            as_of=local_today,
                            date_basis=date_basis,
                        )
                    except Exception:
                        suggestion_block = _suggestion_payload(
                            None,
                            as_of=local_today,
                            date_basis=date_basis,
                            failed=True,
                        )
                suggestion_only = bool(
                    suggestion_kind == "pure"
                    and focus_segment is None
                    and answer_scope != "general"
                    and (outcome is None or not outcome.hits)
                )
                history = await self._history_before(
                    user_id,
                    session_id,
                    answer_scope=answer_scope,
                    selected_ids=tuple(selected_snapshot or ()),
                    exclude_resource_answers=focus_segment is not None,
                )
                context_has_resource = (
                    answer_scope != "general"
                    or focus_segment is not None
                    or history.has_resource
                    or bool(history.source_ids)
                )
            except Exception:
                self._release_reservation(session_id)
                raise
            now = utc_now()
            user_message_id = str(uuid.uuid4())
            assistant_id = str(uuid.uuid4())
            session.add(
                MentorMessageRow(
                    id=user_message_id,
                    session_id=session_id,
                    user_id=user_id,
                    role="user",
                    content=content,
                    status="complete",
                    client_message_id=client_message_id,
                    answer_scope=answer_scope,
                    teaching_mode=teaching_approach,
                    answer_resource_ids=selected_snapshot,
                    answer_focus_resource_id=focus_resource_id,
                    answer_focus_paragraph_id=focus_paragraph_id,
                    answer_context_has_resource=context_has_resource,
                    answer_context_resource_ids=list(history.source_ids),
                    created_at=now,
                    completed_at=now,
                )
            )
            session.add(
                MentorMessageRow(
                    id=assistant_id,
                    session_id=session_id,
                    user_id=user_id,
                    role="assistant",
                    content="",
                    status="streaming",
                    heartbeat_at=now,
                    retrieval=(
                        _focus_retrieval()
                        if focus_segment is not None
                        else (_retrieval_payload(outcome) if outcome is not None else None)
                    ),
                    suggestions=suggestion_block,
                    created_at=now + timedelta(microseconds=1),
                )
            )
            row.updated_at = now
            if row.title == "新会话":
                row.title = content[:30] or "新会话"
            try:
                await session.commit()
            except IntegrityError as exc:
                await session.rollback()
                self._release_reservation(session_id)
                existing_id = (
                    await self._find_client_message(session, session_id, client_message_id)
                    if client_message_id
                    else None
                )
                raise _duplicate_message(existing_id or "") from exc
            except Exception:
                await session.rollback()
                self._release_reservation(session_id)
                raise
            handle = MentorRunHandle(
                session_id=session_id,
                project_id=row.project_id,
                user_id=user_id,
                assistant_id=assistant_id,
                user_message_id=user_message_id,
                content="",
                last_flush_at=asyncio.get_running_loop().time(),
                suggestions=suggestion_block,
                suggestion_only=suggestion_only,
                teaching_mode=teaching_approach,
            )
            try:
                tools = (
                    tuple(
                        build_mentor_tools(
                            self._session_factory,
                            user_id=user_id,
                            project_id=row.project_id,
                            resource_ids=tuple(row.selected_resource_ids or ()),
                            citation_sink=handle.citation_sink,
                        )
                    )
                    if answer_scope == "general"
                    else ()
                )
            except Exception:
                self._release_reservation(session_id)
                raise
            focus_evidence = _focus_payload(focus_segment) if focus_segment is not None else None
            if focus_evidence is not None:
                self._record_citations(handle, [focus_evidence])
            elif outcome is not None:
                self._seed_evidence_citations(handle, outcome)
            request = MentorTurnRequest(
                user_id=user_id,
                session_id=session_id,
                project_id=row.project_id,
                message_id=assistant_id,
                user_message_id=user_message_id,
                user_content=content,
                history=history.messages,
                system_prompt=(
                    context.prompt
                    if suggestion_only
                    else context.prompt + _suggestion_context(suggestion_block)
                )
                + _teaching_context(teaching_approach),
                credential=credential.credential,
                model=credential.model,
                parameters=credential.parameters,
                tools=tools,
                selected_resource_ids=tuple(row.selected_resource_ids or ()),
                answer_scope=answer_scope,
                teaching_mode=teaching_approach,
                evidence=(focus_evidence,)
                if focus_evidence is not None
                else _evidence_payload(outcome),
                retrieval=(
                    _focus_retrieval()
                    if focus_segment is not None
                    else (_retrieval_payload(outcome) if outcome is not None else None)
                ),
            )
            self._registry.runs[session_id] = handle
            self._registry.reservation_projects.pop(session_id, None)
            try:
                handle.task = asyncio.create_task(self._execute(handle, request))
            except Exception:
                self._release_reservation(session_id)
                raise
            return handle

    async def retry_message(
        self,
        user_id: str,
        session_id: str,
        message_id: str,
        *,
        client_timezone: str | None = None,
    ) -> MentorRunHandle:
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row)
            if row.project_id in self._registry.deleting_projects:
                raise _project_unavailable()
            if not await self._project_available(session, user_id, row.project_id):
                raise _project_unavailable()
            target = await session.scalar(
                select(MentorMessageRow).where(
                    MentorMessageRow.id == message_id,
                    MentorMessageRow.session_id == session_id,
                    MentorMessageRow.user_id == user_id,
                )
            )
            if target is None or target.role != "assistant" or target.status != "failed":
                raise InvalidInput("只能重试失败的助手消息")
            latest = await session.scalar(
                select(MentorMessageRow)
                .where(MentorMessageRow.session_id == session_id)
                .order_by(MentorMessageRow.created_at.desc(), MentorMessageRow.id.desc())
                .limit(1)
            )
            if latest is None or latest.id != target.id:
                raise InvalidInput("只能重试会话中的最后一条失败消息")
            user_message = await session.scalar(
                select(MentorMessageRow)
                .where(
                    MentorMessageRow.session_id == session_id,
                    MentorMessageRow.role == "user",
                    or_(
                        MentorMessageRow.created_at < target.created_at,
                        and_(
                            MentorMessageRow.created_at == target.created_at,
                            MentorMessageRow.id < target.id,
                        ),
                    ),
                )
                .order_by(MentorMessageRow.created_at.desc(), MentorMessageRow.id.desc())
                .limit(1)
            )
            if user_message is None:
                raise InvalidInput("重试消息缺少对应的用户消息")
            if not await self._reserve_run(session_id, row.project_id):
                raise _run_conflict()
            try:
                credential = await self._credentials.load(user_id)
                self._runtime.validate_credential(credential.credential)
                context = await build_base_context(self._session_factory, user_id, row.project_id)
                if not context.project_available:
                    raise _project_unavailable()
                local_today, date_basis = _local_context(client_timezone)
                suggestion_kind = (
                    None
                    if user_message.answer_focus_resource_id is not None
                    else _suggestion_kind(user_message.content)
                )
                # Retry repeats the scope recorded when the question was sent,
                # not whatever the composer shows now. Stored IDs are rechecked
                # against current project links inside the search.
                scope = user_message.answer_scope or "general"
                teaching_mode = user_message.teaching_mode
                if teaching_mode is not None and teaching_mode not in _TEACHING_APPROACHES:
                    raise InvalidInput("重试消息的教学方式不合法")
                snapshot = (
                    tuple(user_message.answer_resource_ids or ()) if scope == "selected" else None
                )
                if (
                    scope == "selected"
                    and not snapshot
                    and user_message.answer_focus_resource_id is None
                    and suggestion_kind != "pure"
                ):
                    raise InvalidInput(
                        "已选资料为空：请先选择资料，或改用「项目资料」。",
                        code="mentor_scope_empty",
                    )
                focus_resource_id = user_message.answer_focus_resource_id
                focus_paragraph_id = user_message.answer_focus_paragraph_id
                if (focus_resource_id is None) != (focus_paragraph_id is None):
                    raise InvalidInput("重试消息的选段信息不完整")
                focus_segment: ResourceSegment | None = None
                if focus_resource_id is not None and focus_paragraph_id is not None:
                    if scope != "selected":
                        raise InvalidInput(
                            "选段提问只能使用已选资料范围", code="mentor_focus_scope_invalid"
                        )
                    focus_segment = await self._resolve_focus(
                        session,
                        user_id,
                        row.project_id,
                        tuple(snapshot or ()),
                        focus_resource_id,
                        focus_paragraph_id,
                    )
                outcome = (
                    await ResourceSearchService(session).search(
                        user_id, row.project_id, user_message.content, selected_ids=snapshot
                    )
                    if scope != "general" and focus_segment is None
                    else None
                )
                suggestion_block: dict[str, Any] | None = None
                if suggestion_kind is not None:
                    try:
                        suggestion_result = await MentorSuggestionService(session).suggest(
                            user_id,
                            row.project_id,
                            as_of=local_today,
                            date_basis=date_basis,
                            timezone_name=client_timezone,
                            limit=3,
                        )
                        suggestion_block = _suggestion_payload(
                            suggestion_result,
                            as_of=local_today,
                            date_basis=date_basis,
                        )
                    except Exception:
                        suggestion_block = _suggestion_payload(
                            None,
                            as_of=local_today,
                            date_basis=date_basis,
                            failed=True,
                        )
                suggestion_only = bool(
                    suggestion_kind == "pure"
                    and focus_segment is None
                    and scope != "general"
                    and (outcome is None or not outcome.hits)
                )
                history = await self._history_before(
                    user_id,
                    session_id,
                    before=user_message.id,
                    answer_scope=scope,
                    selected_ids=tuple(snapshot or ()),
                    exclude_resource_answers=focus_segment is not None,
                )
                user_message.answer_context_resource_ids = list(history.source_ids)
                user_message.answer_context_has_resource = (
                    scope != "general"
                    or focus_segment is not None
                    or history.has_resource
                    or bool(history.source_ids)
                )
            except Exception:
                self._release_reservation(session_id)
                raise
            now = utc_now()
            assistant_id = str(uuid.uuid4())
            session.add(
                MentorMessageRow(
                    id=assistant_id,
                    session_id=session_id,
                    user_id=user_id,
                    role="assistant",
                    content="",
                    status="streaming",
                    heartbeat_at=now,
                    retrieval=(
                        _focus_retrieval()
                        if focus_segment is not None
                        else (_retrieval_payload(outcome) if outcome is not None else None)
                    ),
                    suggestions=suggestion_block,
                    created_at=now + timedelta(microseconds=1),
                )
            )
            row.updated_at = now
            try:
                await session.commit()
            except Exception:
                await session.rollback()
                self._release_reservation(session_id)
                raise
            handle = MentorRunHandle(
                session_id=session_id,
                project_id=row.project_id,
                user_id=user_id,
                assistant_id=assistant_id,
                user_message_id=user_message.id,
                content="",
                last_flush_at=asyncio.get_running_loop().time(),
                suggestions=suggestion_block,
                suggestion_only=suggestion_only,
                teaching_mode=teaching_mode,
            )
            try:
                tools = (
                    tuple(
                        build_mentor_tools(
                            self._session_factory,
                            user_id=user_id,
                            project_id=row.project_id,
                            resource_ids=tuple(row.selected_resource_ids or ()),
                            citation_sink=handle.citation_sink,
                        )
                    )
                    if scope == "general"
                    else ()
                )
            except Exception:
                self._release_reservation(session_id)
                raise
            focus_evidence = _focus_payload(focus_segment) if focus_segment is not None else None
            if focus_evidence is not None:
                self._record_citations(handle, [focus_evidence])
            elif outcome is not None:
                self._seed_evidence_citations(handle, outcome)
            request = MentorTurnRequest(
                user_id=user_id,
                session_id=session_id,
                project_id=row.project_id,
                message_id=assistant_id,
                user_message_id=user_message.id,
                user_content=user_message.content,
                history=history.messages,
                system_prompt=(
                    context.prompt
                    if suggestion_only
                    else context.prompt + _suggestion_context(suggestion_block)
                )
                + _teaching_context(teaching_mode),
                credential=credential.credential,
                model=credential.model,
                parameters=credential.parameters,
                tools=tools,
                selected_resource_ids=tuple(row.selected_resource_ids or ()),
                answer_scope=scope,
                teaching_mode=teaching_mode,
                evidence=(focus_evidence,)
                if focus_evidence is not None
                else _evidence_payload(outcome),
                retrieval=(
                    _focus_retrieval()
                    if focus_segment is not None
                    else (_retrieval_payload(outcome) if outcome is not None else None)
                ),
            )
            self._registry.runs[session_id] = handle
            self._registry.reservation_projects.pop(session_id, None)
            try:
                handle.task = asyncio.create_task(self._execute(handle, request))
            except Exception:
                self._release_reservation(session_id)
                raise
            return handle

    async def stream_run(self, handle: MentorRunHandle) -> AsyncIterator[str]:
        """Yield OpenTutor SSE frames until the run's terminal event."""
        try:
            while True:
                try:
                    event = await asyncio.wait_for(
                        handle.queue.get(), timeout=self._settings.mentor_heartbeat_seconds
                    )
                except TimeoutError:
                    yield ": ping\n\n"
                    if handle.terminal:
                        break
                    continue
                yield self._sse(event)
                if event.type in {"message_end", "error"}:
                    break
        finally:
            if not handle.terminal and handle.task is not None:
                await self.interrupt_handle(handle)

    async def interrupt(self, user_id: str, session_id: str) -> None:
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row)
        handle = self._active_run(session_id)
        if handle is not None:
            await self.interrupt_handle(handle)

    async def interrupt_handle(self, handle: MentorRunHandle) -> None:
        if handle.task is None or handle.task.done():
            return
        handle.task.cancel()
        try:
            await asyncio.wait_for(
                asyncio.shield(handle.task),
                timeout=self._settings.mentor_cancel_timeout_seconds,
            )
        except (TimeoutError, asyncio.CancelledError):
            pass

    # ------------------------------------------------------------------ project deletion

    async def begin_project_deletion(self, user_id: str, project_id: str) -> None:
        # Ownership is checked before any guard or cancellation: another account
        # must not be able to stop this project's runs by guessing its id.
        async with self._session_factory() as session:
            await ProjectService(session).get_project(user_id, project_id)
        async with self._registry.lock:
            if project_id in self._registry.reservation_projects.values():
                raise ApiError(
                    "该项目的导师运行正在启动，项目暂未删除。",
                    code="project_deletion_blocked",
                    status_code=503,
                )
            self._registry.deleting_projects.add(project_id)
            handles = [
                handle
                for handle in self._registry.runs.values()
                if handle is not None
                and handle.project_id == project_id
                and handle.user_id == user_id
            ]
        try:
            for handle in handles:
                await self.interrupt_handle(handle)
                if handle.task is None or not handle.task.done():
                    raise ApiError(
                        "无法停止该项目的导师运行，项目暂未删除。",
                        code="project_deletion_blocked",
                        status_code=503,
                    )
        except BaseException:
            async with self._registry.lock:
                self._registry.deleting_projects.discard(project_id)
            raise

    async def finish_project_deletion(self, project_id: str) -> None:
        async with self._registry.lock:
            self._registry.deleting_projects.discard(project_id)

    # ------------------------------------------------------------------ recovery

    async def recover_stale_runs(self) -> int:
        cutoff = utc_now() - timedelta(seconds=self._settings.mentor_run_stale_seconds)
        async with self._session_factory() as session:
            result = await session.execute(
                update(MentorMessageRow)
                .where(
                    MentorMessageRow.status == "streaming",
                    func.coalesce(MentorMessageRow.heartbeat_at, MentorMessageRow.created_at)
                    < cutoff,
                )
                .values(
                    status="interrupted",
                    error_code="run_stale",
                    completed_at=utc_now(),
                    heartbeat_at=None,
                )
            )
            await session.commit()
            return int(getattr(result, "rowcount", 0) or 0)

    # ------------------------------------------------------------------ credentials

    async def credentials(self, user_id: str) -> list[CredentialMetadata]:
        return await self._credentials.list(user_id)

    async def create_credential(
        self,
        user_id: str,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None = None,
        name: str | None = None,
    ) -> CredentialMetadata:
        return await self._credentials.create(user_id, credential, model, parameters, name)

    async def update_credential(
        self,
        user_id: str,
        credential_id: str,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None = None,
        name: str | None = None,
    ) -> CredentialMetadata:
        return await self._credentials.update(
            user_id, credential_id, credential, model, parameters, name
        )

    async def delete_credential(self, user_id: str, credential_id: str) -> None:
        await self._credentials.delete(user_id, credential_id)

    async def activate_credential(self, user_id: str, credential_id: str) -> CredentialMetadata:
        return await self._credentials.activate(user_id, credential_id)

    def provider_schemas(self) -> list[dict[str, Any]]:
        return list(self._runtime.provider_schemas())

    def model_cards(self, provider: str) -> list[dict[str, Any]]:
        """AgentScope's curated model catalog for one provider (offline)."""
        return list(self._runtime.model_cards(provider))

    async def test_credential(
        self,
        credential: dict[str, Any],
        model: str,
        parameters: dict[str, Any] | None = None,
    ) -> int:
        """Try the given credential against the provider without persisting it."""
        return int(await self._runtime.test_connection(credential, model, parameters))

    # ------------------------------------------------------------------ exercise drafts

    async def generate_exercise_draft(self, user_id: str, session_id: str) -> MentorExerciseDraft:
        """Generate and validate a two-question draft from selected resources.

        Nothing is written until the whole draft passes validation. Assessment
        creation is the learner's confirmation step, not this call.
        """
        await self.recover_stale_runs()
        async with self._session_factory() as session:
            row = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row)
            if row.project_id in self._registry.deleting_projects:
                raise _project_unavailable()
            if not await self._project_available(session, user_id, row.project_id):
                raise _project_unavailable()
            project_id = row.project_id
            selected = tuple(row.selected_resource_ids or ())
            if not selected:
                raise ExerciseSourcesRequired()
            credential = await self._credentials.load(user_id)
            self._runtime.validate_credential(credential.credential)
            sources, unreadable = await collect_exercise_sources(
                ResourceTextService(session), user_id, project_id, selected
            )
        if not sources:
            raise ExerciseSourcesUnreadable(unreadable)

        try:
            raw = await self._runtime.complete(
                EXERCISE_SYSTEM_PROMPT,
                build_exercise_source_message(sources),
                credential.credential,
                credential.model,
                credential.parameters,
            )
        except ApiError as error:
            raise ApiError(
                "生成练习失败，请稍后重试。",
                code="exercise_generation_failed",
                status_code=502,
                details={"cause": error.code},
            ) from error
        except Exception as exc:
            logger.exception("Exercise generation failed: session=%s", session_id)
            raise ApiError(
                "生成练习失败，请稍后重试。",
                code="exercise_generation_failed",
                status_code=502,
            ) from exc

        questions = validate_exercise_output(raw, sources)
        now = utc_now()
        draft = MentorExerciseDraftRow(
            id=str(uuid.uuid4()),
            user_id=user_id,
            project_id=project_id,
            session_id=session_id,
            resource_ids=list(selected),
            payload={"title": exercise_title(sources), "questions": questions},
            status="pending",
            assessment_id=None,
            validation={"unreadable": unreadable} if unreadable else None,
            created_at=now,
            updated_at=now,
        )
        async with self._session_factory() as session:
            # The session may have been deleted or archived while the model was answering.
            row_after_generation = await self._session_row(session, user_id, session_id)
            self._ensure_session_active(row_after_generation)
            # Sources may have been deleted or detached from the project during
            # generation; a draft must never cite material the learner no longer
            # has in that project. Checked in the same transaction as the insert.
            await self._require_sources_still_linked(session, user_id, project_id, questions)
            session.add(draft)
            await session.commit()
            return self._draft_dto(draft)

    async def quick_practice(
        self,
        user_id: str,
        resource_id: str,
        project_id: str,
        client_request_id: str,
    ) -> tuple[str, bool]:
        """Start a two-question practice from one reading resource.

        The request id is bound to the resource and project: replay returns the
        same assessment only for the same source. Quick-practice drafts are
        internal; the mentor draft endpoints never see them.
        """
        await self.recover_stale_runs()
        lock = self._quick_lock(user_id, client_request_id)
        async with lock:
            existing = await self._draft_by_request(user_id, client_request_id)
            if existing is not None:
                return await self._resume_quick_practice(existing, user_id, project_id, resource_id)

            async with self._session_factory() as session:
                resource = await ResourceService(session).get(user_id, resource_id)
                if project_id not in resource.project_ids:
                    raise ResourceNotFound("资料不存在")
                filename = (resource.file.name if resource.file else "").lower()
                if resource.file is None or not filename.endswith(_QUICK_PRACTICE_SUFFIXES):
                    raise ApiError(
                        "这份资料暂不支持出题，请先使用 TXT 或 Markdown。",
                        code="practice_unsupported_format",
                        status_code=422,
                    )
                credential = await self._credentials.load(user_id)
                self._runtime.validate_credential(credential.credential)
                sources, unreadable = await collect_exercise_sources(
                    ResourceTextService(session),
                    user_id,
                    project_id,
                    [resource_id],
                )
            if not sources:
                raise ApiError(
                    "这份资料没有可提取的文本，无法出题。",
                    code="practice_unreadable",
                    status_code=422,
                    details={"unreadable": unreadable},
                )

            try:
                raw = await self._runtime.complete(
                    EXERCISE_SYSTEM_PROMPT,
                    build_exercise_source_message(sources),
                    credential.credential,
                    credential.model,
                    credential.parameters,
                )
            except ApiError as error:
                raise ApiError(
                    "生成练习失败，请稍后重试。",
                    code="practice_generation_failed",
                    status_code=502,
                    details={"cause": error.code},
                ) from error
            except Exception as exc:
                logger.exception("Quick practice generation failed: resource=%s", resource_id)
                raise ApiError(
                    "生成练习失败，请稍后重试。",
                    code="practice_generation_failed",
                    status_code=502,
                ) from exc

            questions = validate_exercise_output(raw, sources)
            now = utc_now()
            draft = MentorExerciseDraftRow(
                id=str(uuid.uuid4()),
                user_id=user_id,
                project_id=project_id,
                session_id=None,
                resource_ids=[resource_id],
                payload={"title": exercise_title(sources), "questions": questions},
                status="pending",
                assessment_id=None,
                validation={"unreadable": unreadable} if unreadable else None,
                origin="reading",
                client_request_id=client_request_id,
                created_at=now,
                updated_at=now,
            )
            try:
                async with self._session_factory() as session:
                    await self._require_sources_still_linked(
                        session, user_id, project_id, questions
                    )
                    session.add(draft)
                    await session.commit()
            except IntegrityError:
                # Another instance won the same request id; resume its draft.
                existing = await self._draft_by_request(user_id, client_request_id)
                if existing is None:
                    raise Conflict(
                        "这个练习请求已在处理，请稍后重试。",
                        code="practice_request_in_progress",
                    ) from None
                return await self._resume_quick_practice(existing, user_id, project_id, resource_id)

            confirmed = await self.confirm_exercise_draft(user_id, draft.id, origin="reading")
            if not confirmed.assessment_id:
                raise Conflict("练习状态异常：已确认但没有对应评估")
            return confirmed.assessment_id, True

    async def _resume_quick_practice(
        self,
        draft: MentorExerciseDraftRow,
        user_id: str,
        project_id: str,
        resource_id: str,
    ) -> tuple[str, bool]:
        stored_resources = tuple(draft.resource_ids or ())
        if draft.project_id != project_id or stored_resources != (resource_id,):
            raise Conflict(
                "这个练习请求属于另一份资料或项目。",
                code="practice_request_conflict",
            )
        # Re-check both sides before replaying: the source may have been moved
        # out of the project, and the assessment may have been deleted.
        async with self._session_factory() as session:
            resource = await ResourceService(session).get(user_id, resource_id)
            if project_id not in resource.project_ids:
                raise ResourceNotFound("资料不存在")
            if draft.status == "confirmed" and draft.assessment_id:
                try:
                    await AssessmentService(session).get(user_id, draft.assessment_id)
                except ResourceNotFound:
                    raise Conflict(
                        "对应的练习评估已不存在，请重新开始练习。",
                        code="practice_assessment_missing",
                    ) from None
                return draft.assessment_id, False
        confirmed = await self.confirm_exercise_draft(user_id, draft.id, origin="reading")
        if not confirmed.assessment_id:
            raise Conflict("练习状态异常：已确认但没有对应评估")
        return confirmed.assessment_id, False

    async def _draft_by_request(
        self, user_id: str, client_request_id: str
    ) -> MentorExerciseDraftRow | None:
        async with self._session_factory() as session:
            return await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.client_request_id == client_request_id,
                )
            )

    def _quick_lock(self, user_id: str, client_request_id: str) -> asyncio.Lock:
        key = (user_id, client_request_id)
        lock = self._registry.quick_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._registry.quick_locks[key] = lock
        return lock

    async def confirm_exercise_draft(
        self,
        user_id: str,
        draft_id: str,
        *,
        origin: str = "mentor",
        source_validator: Callable[[AsyncSession, MentorExerciseDraftRow], Awaitable[None]]
        | None = None,
    ) -> MentorExerciseDraft:
        """Turn a pending draft into one assessment, idempotently.

        The pending draft is claimed with one conditional UPDATE, so two service
        instances (including separate lock registries) cannot both create an
        assessment. The loser waits briefly for the winner's result; a failed
        confirmation clears its claim and leaves the draft retryable.

        ``source_validator`` lets book practice re-check its chapter citations
        inside the confirmation transaction without teaching the mentor domain
        about learning-book tables.
        """
        lock = self._draft_lock(draft_id)
        async with lock:
            deadline = asyncio.get_running_loop().time() + _CONFIRM_WAIT_SECONDS
            while True:
                claimed_at = await self._claim_draft(user_id, draft_id, origin=origin)
                if claimed_at is not None:
                    try:
                        return await self._complete_confirmation(
                            user_id,
                            draft_id,
                            claimed_at,
                            origin=origin,
                            source_validator=source_validator,
                        )
                    except _ClaimLost:
                        # Another instance took ownership while this one stalled;
                        # its own assessment was rolled back. The latest row is
                        # authoritative: a completed confirmation is returned
                        # even if this request's wait deadline already passed.
                        state = await self._draft_row(user_id, draft_id, origin=origin)
                        if state.status == "confirmed":
                            return await self._return_confirmed(user_id, state.id, origin=origin)
                        if state.status != "pending":
                            raise Conflict("练习草稿当前状态不能确认") from None
                        if asyncio.get_running_loop().time() >= deadline:
                            raise Conflict(
                                "该草稿正在被确认，请稍后重试。",
                                code="exercise_confirmation_in_progress",
                            ) from None
                        await asyncio.sleep(_CONFIRM_POLL_SECONDS)
                        continue
                state = await self._draft_row(user_id, draft_id, origin=origin)
                if state.status == "confirmed":
                    return await self._return_confirmed(user_id, state.id, origin=origin)
                if state.status != "pending":
                    raise Conflict("练习草稿当前状态不能确认")
                if asyncio.get_running_loop().time() >= deadline:
                    raise Conflict(
                        "该草稿正在被确认，请稍后重试。",
                        code="exercise_confirmation_in_progress",
                    )
                await asyncio.sleep(_CONFIRM_POLL_SECONDS)

    async def _claim_draft(
        self, user_id: str, draft_id: str, *, origin: str = "mentor"
    ) -> str | None:
        """Atomically take ownership of a pending draft, or return None."""
        now = utc_now()
        token = uuid.uuid4().hex
        stale_before = now - timedelta(seconds=_CONFIRM_CLAIM_STALE_SECONDS)
        async with self._session_factory() as session:
            result = await session.execute(
                update(MentorExerciseDraftRow)
                .where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == origin,
                    MentorExerciseDraftRow.status == "pending",
                    or_(
                        MentorExerciseDraftRow.confirmation_started_at.is_(None),
                        MentorExerciseDraftRow.confirmation_started_at < stale_before,
                    ),
                )
                .values(
                    confirmation_started_at=now,
                    confirmation_token=token,
                    updated_at=now,
                )
            )
            await session.commit()
            return token if int(getattr(result, "rowcount", 0) or 0) == 1 else None

    async def _complete_confirmation(
        self,
        user_id: str,
        draft_id: str,
        claim_token: str,
        *,
        origin: str = "mentor",
        source_validator: Callable[[AsyncSession, MentorExerciseDraftRow], Awaitable[None]]
        | None = None,
    ) -> MentorExerciseDraft:
        try:
            async with self._session_factory() as session:
                row = await session.scalar(
                    select(MentorExerciseDraftRow)
                    .where(
                        MentorExerciseDraftRow.id == draft_id,
                        MentorExerciseDraftRow.user_id == user_id,
                        MentorExerciseDraftRow.origin == origin,
                    )
                    .with_for_update()
                )
                if row is None:
                    raise ResourceNotFound("练习草稿不存在")
                if row.status == "confirmed":
                    return await self._confirmed_draft(session, row)
                if row.status != "pending":
                    raise Conflict("练习草稿当前状态不能确认")
                questions = self._draft_questions(row)
                if source_validator is not None:
                    await source_validator(session, row)
                else:
                    await self._require_sources_still_linked(
                        session, user_id, row.project_id, questions
                    )
                question_drafts = tuple(
                    QuestionDraft(
                        kind="single-choice",
                        prompt=str(question.get("prompt", "")),
                        options=tuple(str(option) for option in question.get("options", [])),
                        correct_index=int(question.get("correctIndex", 0)),
                        points=1,
                        explanation=str(question.get("explanation", "")) or None,
                    )
                    for question in questions
                )
                sources = tuple(
                    {"citations": list(question.get("citations", []))} for question in questions
                )
                payload = row.payload if isinstance(row.payload, dict) else {}
                assessment = await AssessmentService(session).create_without_commit(
                    user_id,
                    AssessmentDraft(
                        project_id=row.project_id,
                        title=str(payload.get("title") or "资料练习"),
                        description="由导师根据选中的资料生成的练习。",
                        kind="quiz",
                        questions=question_drafts,
                    ),
                    sources=sources,
                )
                # Binding the draft is part of the same transaction as the
                # assessment insert, and only succeeds while this request still
                # owns the claim. A timed-out claim that resumed here loses this
                # conditional update and rolls its assessment back.
                now = utc_now()
                claimed = await session.execute(
                    update(MentorExerciseDraftRow)
                    .where(
                        MentorExerciseDraftRow.id == draft_id,
                        MentorExerciseDraftRow.user_id == user_id,
                        MentorExerciseDraftRow.status == "pending",
                        MentorExerciseDraftRow.confirmation_token == claim_token,
                    )
                    .values(
                        status="confirmed",
                        assessment_id=assessment.id,
                        confirmation_started_at=None,
                        confirmation_token=None,
                        updated_at=now,
                    )
                )
                if int(getattr(claimed, "rowcount", 0) or 0) != 1:
                    await session.rollback()
                    raise _ClaimLost
                await session.commit()
                fresh = await session.get(MentorExerciseDraftRow, draft_id)
                linked = await self._linked_resource_ids(session, user_id, row.project_id)
                return self._draft_dto(fresh or row, linked)
        except _ClaimLost:
            # Someone else owns (or finished) this draft; do not clear their claim.
            raise
        except BaseException:
            await self._clear_claim(user_id, draft_id, claim_token)
            raise

    async def _clear_claim(self, user_id: str, draft_id: str, claim_token: str) -> None:
        async with self._session_factory() as session:
            await session.execute(
                update(MentorExerciseDraftRow)
                .where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.status == "pending",
                    MentorExerciseDraftRow.confirmation_token == claim_token,
                )
                .values(
                    confirmation_started_at=None,
                    confirmation_token=None,
                    updated_at=utc_now(),
                )
            )
            await session.commit()

    async def _draft_row(
        self, user_id: str, draft_id: str, *, origin: str = "mentor"
    ) -> MentorExerciseDraftRow:
        async with self._session_factory() as session:
            row = await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == origin,
                )
            )
            if row is None:
                raise ResourceNotFound("练习草稿不存在")
            return row

    async def _return_confirmed(
        self, user_id: str, draft_id: str, *, origin: str = "mentor"
    ) -> MentorExerciseDraft:
        async with self._session_factory() as session:
            row = await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == origin,
                )
            )
            if row is None or row.status != "confirmed":
                raise ResourceNotFound("练习草稿不存在")
            return await self._confirmed_draft(session, row)

    async def _confirmed_draft(
        self,
        session: AsyncSession,
        row: MentorExerciseDraftRow,
    ) -> MentorExerciseDraft:
        if not row.assessment_id:
            raise Conflict("练习草稿状态异常：已确认但没有对应评估")
        try:
            await AssessmentService(session).get(row.user_id, row.assessment_id)
        except ResourceNotFound:
            raise Conflict(
                "对应的评估已不存在，无法再次确认。",
                code="exercise_assessment_missing",
            ) from None
        linked = await self._linked_resource_ids(session, row.user_id, row.project_id)
        return self._draft_dto(row, linked)

    @staticmethod
    async def _linked_resource_ids(
        session: AsyncSession, user_id: str, project_id: str
    ) -> set[str]:
        resources = await ResourceService(session).list(user_id, project_id=project_id)
        return {resource.id for resource in resources}

    @staticmethod
    def _draft_questions(row: MentorExerciseDraftRow) -> list[dict[str, Any]]:
        payload = row.payload if isinstance(row.payload, dict) else {}
        questions = payload.get("questions")
        if not isinstance(questions, list) or len(questions) != 2:
            raise Conflict("练习草稿内容不完整，无法确认")
        cleaned: list[dict[str, Any]] = []
        for question in questions:
            if not isinstance(question, dict):
                raise Conflict("练习草稿内容不完整，无法确认")
            options = question.get("options")
            correct_index = question.get("correctIndex")
            if (
                not isinstance(options, list)
                or len(options) < 2
                or not isinstance(correct_index, int)
                or isinstance(correct_index, bool)
                or not 0 <= correct_index < len(options)
            ):
                raise Conflict("练习草稿内容不完整，无法确认")
            cleaned.append(question)
        return cleaned

    def _draft_lock(self, draft_id: str) -> asyncio.Lock:
        lock = self._registry.draft_locks.get(draft_id)
        if lock is None:
            lock = asyncio.Lock()
            self._registry.draft_locks[draft_id] = lock
        return lock

    async def get_exercise_draft(self, user_id: str, draft_id: str) -> MentorExerciseDraft:
        async with self._session_factory() as session:
            row = await session.scalar(
                select(MentorExerciseDraftRow).where(
                    MentorExerciseDraftRow.id == draft_id,
                    MentorExerciseDraftRow.user_id == user_id,
                    MentorExerciseDraftRow.origin == "mentor",
                )
            )
            if row is None:
                raise ResourceNotFound("练习草稿不存在")
            # Reopening reflects current project links: a detached or deleted
            # source is reported as unavailable and its text is withheld.
            linked = {
                resource.id
                for resource in await ResourceService(session).list(
                    user_id, project_id=row.project_id
                )
            }
            return self._draft_dto(row, linked)

    @staticmethod
    async def _require_sources_still_linked(
        session: AsyncSession,
        user_id: str,
        project_id: str,
        questions: list[dict[str, Any]],
    ) -> None:
        cited = {
            str(citation.get("resourceId"))
            for question in questions
            for citation in question.get("citations", [])
            if isinstance(citation, dict)
        }
        unavailable: list[str] = []
        resources = ResourceService(session)
        for resource_id in sorted(cited):
            try:
                resource = await resources.get(user_id, resource_id)
            except ResourceNotFound:
                unavailable.append(resource_id)
                continue
            if project_id not in resource.project_ids:
                unavailable.append(resource_id)
        if unavailable:
            raise ApiError(
                "生成过程中有资料被删除或移出项目，请重新选择资料后再生成。",
                code="exercise_sources_unavailable",
                status_code=409,
                details={"resourceIds": unavailable},
            )

    # ------------------------------------------------------------------ execution

    async def _execute(self, handle: MentorRunHandle, request: MentorTurnRequest) -> None:
        heartbeat = asyncio.create_task(self._heartbeat(handle))
        try:
            handle.queue.put_nowait(
                MentorEvent(
                    "message_start",
                    {
                        "sessionId": handle.session_id,
                        "userMessageId": handle.user_message_id,
                        "messageId": handle.assistant_id,
                        "createdAt": utc_now().isoformat(),
                        "teachingApproach": handle.teaching_mode,
                    },
                )
            )
            if handle.suggestions is not None:
                handle.queue.put_nowait(MentorEvent("suggestions", handle.suggestions))
            if handle.suggestion_only:
                message = _suggestion_intro_text(handle.suggestions or {})
                handle.content = message
                handle.queue.put_nowait(
                    MentorEvent(
                        "text_delta",
                        {"messageId": handle.assistant_id, "delta": message},
                    )
                )
                await self._finalize(handle, status="complete")
                handle.queue.put_nowait(
                    MentorEvent(
                        "message_end",
                        {
                            "messageId": handle.assistant_id,
                            "status": "complete",
                            "completedAt": utc_now().isoformat(),
                        },
                    )
                )
                return
            if request.answer_scope != "general" and not request.evidence:
                # No evidence: answer deterministically instead of asking the model.
                message = (
                    _small_talk_text(request.answer_scope)
                    if _is_small_talk(request.user_content)
                    else _no_evidence_text(request.answer_scope, request.retrieval)
                )
                handle.content = message
                handle.queue.put_nowait(
                    MentorEvent(
                        "text_delta",
                        {"messageId": handle.assistant_id, "delta": message},
                    )
                )
                await self._finalize(handle, status="complete")
                handle.queue.put_nowait(
                    MentorEvent(
                        "message_end",
                        {
                            "messageId": handle.assistant_id,
                            "status": "complete",
                            "completedAt": utc_now().isoformat(),
                        },
                    )
                )
                return
            async for event in self._runtime.stream_turn(request):
                if event.type == "text_delta":
                    handle.content += str(event.data.get("delta", ""))
                    handle.queue.put_nowait(event)
                    if self._should_flush(handle):
                        await self._flush(handle)
                elif event.type == "tool_start":
                    handle.tool_calls.append(
                        {
                            "id": event.data.get("toolCallId", ""),
                            "name": event.data.get("name", "tool"),
                            "status": "running",
                            "inputSummary": event.data.get("inputSummary", ""),
                            "resultSummary": "",
                            "durationMs": 0,
                        }
                    )
                    handle.queue.put_nowait(event)
                elif event.type == "tool_end":
                    call_id = event.data.get("toolCallId", "")
                    for call in handle.tool_calls:
                        if call["id"] == call_id:
                            call.update(
                                {
                                    "status": event.data.get("status", "success"),
                                    "resultSummary": event.data.get("resultSummary", ""),
                                    "durationMs": event.data.get("durationMs", 0),
                                }
                            )
                    added = self._merge_citations(handle)
                    handle.queue.put_nowait(
                        MentorEvent("tool_end", {**event.data, "citations": added})
                    )
                elif event.type == "message_end":
                    status = event.data.get("status", "complete")
                    await self._finalize(handle, status=status)
                    handle.queue.put_nowait(
                        MentorEvent(
                            "message_end",
                            {
                                "messageId": handle.assistant_id,
                                "status": status,
                                "completedAt": utc_now().isoformat(),
                            },
                        )
                    )
                    return
                elif event.type == "error":
                    await self._finalize(
                        handle,
                        status="failed",
                        error_code=str(event.data.get("code", "provider_error")),
                    )
                    handle.queue.put_nowait(event)
                    return
                else:
                    handle.queue.put_nowait(event)
            if not handle.terminal:
                await self._finalize(handle, status="complete")
                handle.queue.put_nowait(
                    MentorEvent(
                        "message_end",
                        {
                            "messageId": handle.assistant_id,
                            "status": "complete",
                            "completedAt": utc_now().isoformat(),
                        },
                    )
                )
        except asyncio.CancelledError:
            await asyncio.shield(self._finalize(handle, status="interrupted"))
            handle.queue.put_nowait(
                MentorEvent(
                    "message_end",
                    {
                        "messageId": handle.assistant_id,
                        "status": "interrupted",
                        "completedAt": utc_now().isoformat(),
                    },
                )
            )
            raise
        except Exception:
            logger.exception("Mentor run failed: session=%s", handle.session_id)
            await self._finalize(handle, status="failed", error_code="provider_error")
            handle.queue.put_nowait(
                MentorEvent(
                    "error",
                    {
                        "messageId": handle.assistant_id,
                        "code": "provider_error",
                        "message": "导师暂时无法回答，请稍后重试。",
                        "retryable": True,
                    },
                )
            )
        finally:
            heartbeat.cancel()
            try:
                await heartbeat
            except asyncio.CancelledError:
                pass
            async with self._registry.lock:
                if self._registry.runs.get(handle.session_id) is handle:
                    self._registry.runs.pop(handle.session_id, None)
                self._registry.reservation_projects.pop(handle.session_id, None)

    async def _heartbeat(self, handle: MentorRunHandle) -> None:
        while not handle.terminal:
            await asyncio.sleep(self._settings.mentor_heartbeat_seconds)
            try:
                await self._flush(handle)
            except Exception:
                logger.error("Mentor heartbeat flush failed: session=%s", handle.session_id)

    @staticmethod
    def _seed_evidence_citations(handle: MentorRunHandle, outcome: SearchOutcome) -> None:
        """Record exactly the excerpts supplied for this turn.

        Resource-mode answers do not run tools, so the service seeds the same
        citation path the tools use; the model can never add to it.
        """
        MentorService._record_citations(handle, [dict(item) for item in _evidence_payload(outcome)])

    @classmethod
    def _merge_citations(cls, handle: MentorRunHandle) -> list[dict[str, Any]]:
        """Fold tool-written citations into the message, returning the new ones."""
        added = cls._record_citations(handle, handle.citation_sink)
        handle.citation_sink.clear()
        return added

    @staticmethod
    def _record_citations(handle: MentorRunHandle, citations: Any) -> list[dict[str, Any]]:
        """Keep only citations a resource tool actually returned, deduplicated.

        Returns the entries appended by this call, so a tool event can carry
        exactly its own verified sources.
        """
        added: list[dict[str, Any]] = []
        if not isinstance(citations, list):
            return added
        seen = {(item.get("resourceId"), item.get("paragraphId")) for item in handle.citations}
        for item in citations:
            if not isinstance(item, dict):
                continue
            resource_id = item.get("resourceId")
            paragraph_id = item.get("paragraphId")
            quote = item.get("quote")
            if not isinstance(resource_id, str) or not isinstance(paragraph_id, str):
                continue
            if not isinstance(quote, str) or not quote:
                continue
            key = (resource_id, paragraph_id)
            if key in seen:
                continue
            seen.add(key)
            entry: dict[str, Any] = {
                "resourceId": resource_id,
                "paragraphId": paragraph_id,
                "quote": quote[:_MAX_CITATION_QUOTE_CHARS],
                "sourceName": str(item.get("sourceName") or ""),
            }
            page = item.get("page")
            if isinstance(page, int) and not isinstance(page, bool) and page > 0:
                entry["page"] = page
            handle.citations.append(entry)
            added.append(entry)
        return added

    def _should_flush(self, handle: MentorRunHandle) -> bool:
        now = asyncio.get_running_loop().time()
        return (
            now - handle.last_flush_at >= _PARTIAL_FLUSH_SECONDS
            or len(handle.content) - handle.flushed_chars >= _PARTIAL_FLUSH_CHARS
        )

    async def _flush(self, handle: MentorRunHandle) -> None:
        if handle.terminal:
            return
        self._merge_citations(handle)
        async with self._session_factory() as session:
            await session.execute(
                update(MentorMessageRow)
                .where(
                    MentorMessageRow.id == handle.assistant_id,
                    MentorMessageRow.status == "streaming",
                )
                .values(
                    content=handle.content,
                    tool_calls=handle.tool_calls or None,
                    citations=handle.citations or None,
                    heartbeat_at=utc_now(),
                )
            )
            await session.commit()
        handle.last_flush_at = asyncio.get_running_loop().time()
        handle.flushed_chars = len(handle.content)

    async def _finalize(
        self, handle: MentorRunHandle, *, status: str, error_code: str | None = None
    ) -> None:
        if handle.terminal:
            return
        self._merge_citations(handle)
        async with self._session_factory() as session:
            await session.execute(
                update(MentorMessageRow)
                .where(
                    MentorMessageRow.id == handle.assistant_id,
                    MentorMessageRow.status == "streaming",
                )
                .values(
                    content=handle.content,
                    tool_calls=handle.tool_calls or None,
                    citations=handle.citations or None,
                    status=status,
                    error_code=error_code,
                    completed_at=utc_now(),
                    heartbeat_at=None,
                )
            )
            await session.commit()
        handle.terminal = True

    # ------------------------------------------------------------------ helpers

    async def _reserve_run(self, session_id: str, project_id: str) -> bool:
        async with self._registry.lock:
            if project_id in self._registry.deleting_projects:
                raise _project_unavailable()
            if session_id in self._registry.deleting_sessions:
                raise _run_conflict()
            if session_id in self._registry.runs:
                return False
            self._registry.runs[session_id] = None
            self._registry.reservation_projects[session_id] = project_id
            return True

    def _release_reservation(self, session_id: str) -> None:
        if self._registry.runs.get(session_id) is None:
            self._registry.runs.pop(session_id, None)
            self._registry.reservation_projects.pop(session_id, None)

    def _active_run(self, session_id: str) -> MentorRunHandle | None:
        handle = self._registry.runs.get(session_id)
        return handle if isinstance(handle, MentorRunHandle) else None

    async def _find_client_message(
        self, session: AsyncSession, session_id: str, client_message_id: str
    ) -> str | None:
        """Return the assistant id paired with an existing client message."""
        user_message = await session.scalar(
            select(MentorMessageRow).where(
                MentorMessageRow.session_id == session_id,
                MentorMessageRow.client_message_id == client_message_id,
            )
        )
        if user_message is None:
            return None
        assistant = await session.scalar(
            select(MentorMessageRow)
            .where(
                MentorMessageRow.session_id == session_id,
                MentorMessageRow.role == "assistant",
                or_(
                    MentorMessageRow.created_at > user_message.created_at,
                    and_(
                        MentorMessageRow.created_at == user_message.created_at,
                        MentorMessageRow.id > user_message.id,
                    ),
                ),
            )
            .order_by(MentorMessageRow.created_at, MentorMessageRow.id)
            .limit(1)
        )
        return assistant.id if assistant is not None else user_message.id

    async def _session_row(
        self, session: AsyncSession, user_id: str, session_id: str
    ) -> MentorSessionRow:
        row = await session.scalar(
            select(MentorSessionRow).where(
                MentorSessionRow.id == session_id,
                MentorSessionRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("导师会话不存在")
        return row

    @staticmethod
    async def _project_available(session: AsyncSession, user_id: str, project_id: str) -> bool:
        try:
            await ProjectService(session).get_project(user_id, project_id)
        except ResourceNotFound:
            return False
        return True

    async def _resolve_focus(
        self,
        session: AsyncSession,
        user_id: str,
        project_id: str,
        selected_snapshot: tuple[str, ...],
        resource_id: str,
        paragraph_id: str,
    ) -> ResourceSegment:
        """Re-read the selected paragraph under the stored scope and project."""
        if resource_id not in selected_snapshot:
            # Do not reveal whether a foreign/unselected resource exists.
            raise ResourceNotFound("选段资料不在本轮资料中")
        return await ResourceTextService(session).segment(
            user_id, resource_id, paragraph_id, project_id
        )

    async def _history_before(
        self,
        user_id: str,
        session_id: str,
        *,
        before: str | None = None,
        answer_scope: str = "general",
        selected_ids: tuple[str, ...] = (),
        exclude_resource_answers: bool = False,
    ) -> HistoryReplay:
        async with self._session_factory() as session:
            statement = select(MentorMessageRow).where(
                MentorMessageRow.session_id == session_id,
                MentorMessageRow.user_id == user_id,
            )
            if before:
                cursor = await session.scalar(
                    select(MentorMessageRow).where(MentorMessageRow.id == before)
                )
                if cursor is not None:
                    statement = statement.where(
                        or_(
                            MentorMessageRow.created_at < cursor.created_at,
                            and_(
                                MentorMessageRow.created_at == cursor.created_at,
                                MentorMessageRow.id < cursor.id,
                            ),
                        )
                    )
            statement = statement.order_by(
                MentorMessageRow.created_at.desc(), MentorMessageRow.id.desc()
            ).limit(self._settings.mentor_history_message_limit * 4)
            rows = list(reversed((await session.scalars(statement)).all()))
            session_row = await session.scalar(
                select(MentorSessionRow).where(
                    MentorSessionRow.id == session_id,
                    MentorSessionRow.user_id == user_id,
                )
            )
            project_id = session_row.project_id if session_row is not None else None
            valid_ids = (
                {
                    resource.id
                    for resource in await ResourceService(session).list(
                        user_id, project_id=project_id
                    )
                }
                if project_id is not None
                else set()
            )

        turns: list[tuple[str, str, bool, frozenset[str]]] = []
        index = 0
        while index < len(rows):
            user = rows[index]
            if user.role != "user" or user.status != "complete":
                index += 1
                continue
            # A retried turn stores user, failed assistant, complete assistant.
            # Pair the user with the first complete assistant after it and skip
            # failed/interrupted attempts, so the retried turn stays replayable.
            assistant = None
            next_index = index + 1
            while next_index < len(rows) and rows[next_index].role != "user":
                candidate = rows[next_index]
                if candidate.role == "assistant" and candidate.status == "complete":
                    assistant = candidate
                    break
                next_index += 1
            if assistant is not None:
                turn_scope = user.answer_scope or "general"
                turn_ids = tuple(user.answer_resource_ids or ())
                context_ids = tuple(user.answer_context_resource_ids or ())
                turn_has_resource = (
                    turn_scope != "general"
                    or bool(assistant.citations)
                    or bool(user.answer_context_has_resource)
                    or bool(context_ids)
                )
                citation_ids = {
                    str(citation.get("resourceId"))
                    for citation in (assistant.citations or ())
                    if isinstance(citation, dict) and citation.get("resourceId")
                }
                turn_sources = set(turn_ids) | citation_ids | set(context_ids)
                sources_valid = turn_sources <= valid_ids
                if exclude_resource_answers and turn_has_resource:
                    # A focus turn must not receive earlier resource-grounded
                    # answers, nor general turns that inherited such material.
                    index = next_index + 1
                    continue
                if exclude_resource_answers or _history_scope_allowed(
                    turn_scope,
                    turn_ids,
                    answer_scope,
                    selected_ids,
                    turn_has_resource=turn_has_resource,
                    sources_valid=sources_valid,
                ):
                    source_set = frozenset(turn_sources)
                    turns.extend(
                        [
                            ("user", user.content, turn_has_resource, source_set),
                            ("assistant", assistant.content, turn_has_resource, source_set),
                        ]
                    )
                index = next_index + 1
            else:
                index += 1
        selected: list[tuple[str, str, bool, frozenset[str]]] = []
        chars = 0
        for role, content, turn_has_resource, sources in reversed(turns):
            if len(selected) + 2 > self._settings.mentor_history_message_limit:
                break
            if chars + len(content) > self._settings.mentor_history_char_limit:
                break
            selected.append((role, content, turn_has_resource, sources))
            chars += len(content)
        selected_sources: set[str] = set()
        for _role, _content, _flag, sources in selected:
            selected_sources.update(sources)
        return HistoryReplay(
            messages=tuple(
                (role, content) for role, content, _flag, _sources in reversed(selected)
            ),
            has_resource=any(flag for _role, _content, flag, _sources in selected),
            source_ids=tuple(sorted(selected_sources)),
        )

    @staticmethod
    def _session_dto(row: MentorSessionRow, *, project_available: bool = True) -> MentorSession:
        return MentorSession(
            id=row.id,
            user_id=row.user_id,
            project_id=row.project_id,
            project_name=row.project_name,
            title=row.title,
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
            project_available=project_available,
            archived_at=ensure_utc(row.archived_at) if row.archived_at is not None else None,
            selected_resource_ids=tuple(row.selected_resource_ids or ()),
        )

    @staticmethod
    @staticmethod
    def _draft_dto(
        row: MentorExerciseDraftRow, linked: set[str] | None = None
    ) -> MentorExerciseDraft:
        payload = row.payload if isinstance(row.payload, dict) else {}
        raw_questions = payload.get("questions")
        unreadable = (row.validation or {}).get("unreadable") if row.validation else None
        unavailable: set[str] = set()
        questions: list[dict[str, Any]] = []
        for question in raw_questions or ():
            if not isinstance(question, dict):
                continue
            citations: list[dict[str, Any]] = []
            for citation in question.get("citations") or ():
                if not isinstance(citation, dict):
                    continue
                resource_id = str(citation.get("resourceId", ""))
                available = linked is None or resource_id in linked
                if not available:
                    unavailable.add(resource_id)
                citations.append(
                    {
                        **citation,
                        "available": available,
                        # A detached source keeps its identity but not its text.
                        "quote": str(citation.get("quote", "")) if available else "",
                        "sourceName": (str(citation.get("sourceName", "")) if available else ""),
                    }
                )
            questions.append({**question, "citations": citations})
        return MentorExerciseDraft(
            id=row.id,
            session_id=row.session_id,
            project_id=row.project_id,
            status=row.status,
            title=str(payload.get("title") or "资料练习"),
            resource_ids=tuple(row.resource_ids or ()),
            questions=tuple(questions),
            unreadable=tuple(item for item in unreadable or () if isinstance(item, dict)),
            unavailable_resource_ids=tuple(sorted(unavailable)),
            assessment_id=row.assessment_id,
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
        )

    @staticmethod
    def _message_dto(row: MentorMessageRow) -> MentorMessage:
        return MentorMessage(
            id=row.id,
            session_id=row.session_id,
            user_id=row.user_id,
            role=row.role,
            content=row.content,
            status=row.status,
            error_code=row.error_code,
            tool_calls=tuple(row.tool_calls or ()),
            citations=tuple(row.citations or ()),
            answer_scope=row.answer_scope,
            teaching_mode=row.teaching_mode,
            answer_resource_ids=tuple(row.answer_resource_ids or ()),
            answer_focus_resource_id=row.answer_focus_resource_id,
            answer_focus_paragraph_id=row.answer_focus_paragraph_id,
            retrieval=row.retrieval,
            suggestions=row.suggestions,
            created_at=ensure_utc(row.created_at),
            completed_at=ensure_utc(row.completed_at) if row.completed_at else None,
        )

    @staticmethod
    def _sse(event: MentorEvent) -> str:
        payload = json.dumps(event.data, ensure_ascii=False, separators=(",", ":"))
        return f"event: {event.type}\ndata: {payload}\n\n"
