"""Learning-path draft rules for the source-handoff thin slice.

The draft is a review object: it stores a goal, query suggestions and candidate
metadata, but it never creates resources, knowledge nodes, tasks or plan entries.
Applying a reviewed draft is implemented by a later increment and must use its
own transaction.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.core.errors import Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.knowledge import KnowledgeService
from app.domain.learning_path_generation import (
    EvidenceItem,
    GenerationContext,
    LearningPathInsufficientEvidence,
    _weeks,
    validate_steps,
)
from app.domain.projects import ProjectService
from app.domain.resource_text import (
    ResourceTextService,
    paragraphs_from_content,
)
from app.domain.resources import MAX_RESOURCE_FILE_BYTES
from app.domain.safe_public_fetch import (
    FetchedPublicFile,
    fetch_public_file,
    validate_candidate_link,
    validate_file_content,
)
from app.models.learning_path import LearningPathCandidateRow, LearningPathDraftRow
from app.models.learning_project import LearningProjectRow

__all__ = [
    "DRAFT_STATUSES",
    "LearningPathCandidate",
    "LearningPathDraft",
    "LearningPathDraftPatch",
    "LearningPathDraftService",
]

DRAFT_STATUSES: tuple[str, ...] = ("draft",)
GOAL_MAX_LENGTH = 1_000
PREFERENCE_MAX_LENGTH = 100
MAX_EVIDENCE_ITEMS = 80
MAX_EVIDENCE_CHARS = 30_000
_TIMEFRAME = re.compile(r"\s*([1-4一二两三四])\s*周\s*")
_CN_WEEKS = {"一": 1, "二": 2, "两": 2, "三": 3, "四": 4}


@dataclass(frozen=True)
class LearningPathDraft:
    id: str
    user_id: str
    project_id: str
    goal: str
    timeframe: str
    study_effort: str
    query_suggestions: tuple[str, ...]
    selected_resource_ids: tuple[str, ...]
    selected_candidate_ids: tuple[str, ...]
    steps: tuple[dict[str, Any], ...]
    steps_stale: bool
    applied_version: int | None
    applied_at: datetime | None
    applied_result: dict[str, Any] | None
    candidates: tuple[dict[str, Any], ...]
    status: str
    version: int
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True)
class LearningPathCandidate:
    id: str
    kind: str
    title: str
    source_url: str | None
    resolved_url: str | None
    filename: str | None
    content_type: str | None
    size_bytes: int
    sha256: str | None
    status: str
    created_at: datetime

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "kind": self.kind,
            "title": self.title,
            "source_url": self.source_url,
            "resolved_url": self.resolved_url,
            "filename": self.filename,
            "content_type": self.content_type,
            "size_bytes": self.size_bytes,
            "sha256": self.sha256,
            "status": self.status,
            "created_at": self.created_at,
        }


@dataclass(frozen=True)
class LearningPathDraftPatch:
    """Fields omitted by the caller remain unchanged."""

    goal: str | None = None
    timeframe: str | None = None
    study_effort: str | None = None
    expected_version: int | None = None


def _require_goal(value: str) -> str:
    text = " ".join(value.split())
    if not text:
        raise InvalidInput("学习目标不能为空")
    if len(text) > GOAL_MAX_LENGTH:
        raise InvalidInput(f"学习目标不能超过 {GOAL_MAX_LENGTH} 个字符")
    return text


def _optional_preference(value: str, *, field: str) -> str:
    text = value.strip()
    if len(text) > PREFERENCE_MAX_LENGTH:
        raise InvalidInput(f"{field}不能超过 {PREFERENCE_MAX_LENGTH} 个字符")
    return text


def _normalize_timeframe(value: str) -> str:
    text = value.strip()
    if not text:
        return "4 周"
    match = _TIMEFRAME.fullmatch(text)
    if match is None:
        raise InvalidInput("时间范围必须是 1–4 周")
    token = match.group(1)
    weeks = _CN_WEEKS.get(token, int(token) if token.isdigit() else 0)
    if not 1 <= weeks <= 4:
        raise InvalidInput("时间范围必须是 1–4 周")
    return f"{weeks} 周"


def _suggestions(goal: str, project_name: str) -> list[str]:
    """Deterministic query text; never a URL or a claimed search result."""
    base = _require_goal(goal)
    project = project_name.strip()
    candidates = [
        f"{base} 讲义 PDF",
        f"{base} 开放课程 教材",
        f"{base} 学习路线",
    ]
    if project and project not in base:
        candidates[2] = f"{project} {base} 学习路线"
    seen: set[str] = set()
    unique: list[str] = []
    for item in candidates:
        if item not in seen:
            seen.add(item)
            unique.append(item)
    return unique


class LearningPathDraftService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list(self, user_id: str, *, project_id: str | None = None) -> list[LearningPathDraft]:
        if project_id is not None:
            await ProjectService(self._session).get_project(user_id, project_id)
        statement = select(LearningPathDraftRow).where(LearningPathDraftRow.user_id == user_id)
        if project_id is not None:
            statement = statement.where(LearningPathDraftRow.project_id == project_id)
        rows = list(
            (
                await self._session.scalars(
                    statement.order_by(LearningPathDraftRow.updated_at.desc())
                )
            ).all()
        )
        if not rows:
            return []
        candidate_rows = list(
            (
                await self._session.scalars(
                    select(LearningPathCandidateRow)
                    .where(
                        LearningPathCandidateRow.user_id == user_id,
                        LearningPathCandidateRow.draft_id.in_([row.id for row in rows]),
                    )
                    .order_by(LearningPathCandidateRow.created_at)
                )
            ).all()
        )
        by_draft: dict[str, list[LearningPathCandidate]] = {}
        for item in candidate_rows:
            by_draft.setdefault(item.draft_id, []).append(self._to_candidate(item))
        return [self._to_draft(row, by_draft.get(row.id, [])) for row in rows]

    async def get(self, user_id: str, draft_id: str) -> LearningPathDraft:
        row = await self._find(user_id, draft_id)
        return await self._get_domain(row)

    async def create(
        self,
        user_id: str,
        *,
        project_id: str,
        goal: str,
        timeframe: str = "",
        study_effort: str = "",
    ) -> LearningPathDraft:
        await self._lock_project(user_id, project_id)
        project = await ProjectService(self._session).get_project(user_id, project_id)
        normalized_goal = _require_goal(goal)
        now = utc_now()
        row = LearningPathDraftRow(
            user_id=user_id,
            project_id=project_id,
            goal=normalized_goal,
            timeframe=_normalize_timeframe(timeframe),
            study_effort=_optional_preference(study_effort, field="学习投入"),
            query_suggestions=_suggestions(normalized_goal, project.name),
            selected_resource_ids=[],
            selected_candidate_ids=[],
            steps=[],
            steps_stale=False,
            status="draft",
            version=1,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        await self._session.commit()
        await self._session.refresh(row)
        return self._to_draft(row, [])

    async def update(
        self,
        user_id: str,
        draft_id: str,
        patch: LearningPathDraftPatch,
    ) -> LearningPathDraft:
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        expected_version = row.version if patch.expected_version is None else patch.expected_version
        values: dict[str, object] = {
            "version": expected_version + 1,
            "updated_at": next_updated_at(row.updated_at),
        }
        input_changed = False
        if patch.goal is not None:
            normalized_goal = _require_goal(patch.goal)
            input_changed = normalized_goal != row.goal
            values["goal"] = normalized_goal
            project = await ProjectService(self._session).get_project(user_id, row.project_id)
            values["query_suggestions"] = _suggestions(normalized_goal, project.name)
        if patch.timeframe is not None:
            normalized_timeframe = _normalize_timeframe(patch.timeframe)
            input_changed = input_changed or normalized_timeframe != row.timeframe
            values["timeframe"] = normalized_timeframe
        if patch.study_effort is not None:
            normalized_effort = _optional_preference(patch.study_effort, field="学习投入")
            input_changed = input_changed or normalized_effort != row.study_effort
            values["study_effort"] = normalized_effort
        if input_changed and row.steps:
            values["steps_stale"] = True

        # Compare-and-set in one statement: two callers that read the same
        # version cannot both commit an update.
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == expected_version,
            )
            .values(**values)
            .returning(LearningPathDraftRow)
        )
        updated = result.scalar_one_or_none()
        if updated is None:
            current = await self._find(user_id, draft_id)
            raise Conflict(
                "草稿已在别处更新，请刷新后再试",
                code="learning_path_draft_conflict",
                details={"version": current.version},
            )
        candidate_rows = list(
            (
                await self._session.scalars(
                    select(LearningPathCandidateRow)
                    .where(
                        LearningPathCandidateRow.user_id == user_id,
                        LearningPathCandidateRow.draft_id == draft_id,
                    )
                    .order_by(LearningPathCandidateRow.created_at)
                )
            ).all()
        )
        draft = self._to_draft(updated, [self._to_candidate(item) for item in candidate_rows])
        await self._session.commit()
        return draft

    async def set_sources(
        self,
        user_id: str,
        draft_id: str,
        *,
        resource_ids: Sequence[str],
        candidate_ids: Sequence[str],
        version: int,
    ) -> LearningPathDraft:
        await self._lock_project_for_draft(user_id, draft_id)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        if row.version != version:
            raise self._version_conflict(row.version)
        selected_resources = list(dict.fromkeys(resource_ids))
        selected_candidates = list(dict.fromkeys(candidate_ids))
        for resource_id in selected_resources:
            await ResourceTextService(self._session).load(user_id, resource_id, row.project_id)
        if selected_candidates:
            candidates = list(
                (
                    await self._session.scalars(
                        select(LearningPathCandidateRow)
                        .options(undefer(LearningPathCandidateRow.content))
                        .where(
                            LearningPathCandidateRow.draft_id == draft_id,
                            LearningPathCandidateRow.user_id == user_id,
                            LearningPathCandidateRow.id.in_(selected_candidates),
                        )
                    )
                ).all()
            )
            if len(candidates) != len(selected_candidates) or any(
                item.status != "validated" or item.content is None for item in candidates
            ):
                raise InvalidInput("只能选择已验证且仍有内容的候选资料")
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == version,
            )
            .values(
                selected_resource_ids=selected_resources,
                selected_candidate_ids=selected_candidates,
                steps_stale=bool(row.steps),
                version=version + 1,
                updated_at=next_updated_at(row.updated_at),
            )
            .returning(LearningPathDraftRow)
        )
        updated = result.scalar_one_or_none()
        if updated is None:
            current = await self._find(user_id, draft_id)
            raise self._version_conflict(current.version)
        await self._session.commit()
        return await self.get(user_id, draft_id)

    async def prepare_generation(
        self, user_id: str, draft_id: str, *, version: int
    ) -> GenerationContext:
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        if row.version != version:
            raise self._version_conflict(row.version)
        await ProjectService(self._session).get_project(user_id, row.project_id)
        evidence: list[EvidenceItem] = []
        chars = 0
        for resource_id in row.selected_resource_ids or ():
            text = await ResourceTextService(self._session).load(
                user_id, resource_id, row.project_id
            )
            for index, paragraph in enumerate(text.paragraphs):
                if len(evidence) >= MAX_EVIDENCE_ITEMS or chars >= MAX_EVIDENCE_CHARS:
                    break
                remaining = MAX_EVIDENCE_CHARS - chars
                paragraph = paragraph[:remaining]
                chars += len(paragraph)
                evidence.append(
                    EvidenceItem(
                        kind="resource",
                        source_id=resource_id,
                        paragraph_id=f"p{index}",
                        source_name=text.source_name or text.title,
                        page=text.paragraph_pages[index]
                        if index < len(text.paragraph_pages)
                        else None,
                        text=paragraph,
                    )
                )
        if row.selected_candidate_ids:
            candidates = list(
                (
                    await self._session.scalars(
                        select(LearningPathCandidateRow)
                        .options(undefer(LearningPathCandidateRow.content))
                        .where(
                            LearningPathCandidateRow.draft_id == draft_id,
                            LearningPathCandidateRow.user_id == user_id,
                            LearningPathCandidateRow.id.in_(row.selected_candidate_ids),
                        )
                    )
                ).all()
            )
            if len(candidates) != len(row.selected_candidate_ids):
                raise InvalidInput("选中的候选资料已失效或被删除")
            for candidate in candidates:
                if candidate.status != "validated" or candidate.content is None:
                    raise InvalidInput("选中的候选资料尚未验证或没有内容")
                paragraphs = paragraphs_from_content(
                    candidate.content, candidate.content_type or ""
                )
                for index, paragraph in enumerate(paragraphs):
                    if len(evidence) >= MAX_EVIDENCE_ITEMS or chars >= MAX_EVIDENCE_CHARS:
                        break
                    remaining = MAX_EVIDENCE_CHARS - chars
                    paragraph = paragraph[:remaining]
                    chars += len(paragraph)
                    evidence.append(
                        EvidenceItem(
                            kind="candidate",
                            source_id=candidate.id,
                            paragraph_id=f"p{index}",
                            source_name=candidate.title or candidate.filename or "候选资料",
                            page=None,
                            text=paragraph,
                        )
                    )
        if not evidence:
            raise LearningPathInsufficientEvidence("请选择至少一份可读的项目资料或已验证候选。")
        nodes = await KnowledgeService(self._session).list_nodes(user_id, project_id=row.project_id)
        return GenerationContext(
            goal=row.goal,
            timeframe=row.timeframe,
            start_date=ensure_utc(row.created_at).date(),
            weeks=_weeks(row.timeframe),
            evidence=tuple(evidence),
            existing_node_ids=frozenset(node.id for node in nodes),
        )

    async def save_generated_steps(
        self,
        user_id: str,
        draft_id: str,
        *,
        version: int,
        steps: Sequence[dict[str, Any]],
        allowed_source_keys: set[str] | None = None,
    ) -> LearningPathDraft:
        if allowed_source_keys is not None:
            for step in steps:
                for source in step.get("sources", ()):
                    key = f"{source.get('kind')}:{source.get('id')}:{source.get('paragraphId')}"
                    if key not in allowed_source_keys:
                        raise InvalidInput("生成步骤的来源已失效，请重新选择资料并生成")
        await self._lock_project_for_draft(user_id, draft_id)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == version,
            )
            .values(
                steps=steps,
                steps_stale=False,
                version=version + 1,
                updated_at=next_updated_at(row.updated_at),
            )
            .returning(LearningPathDraftRow)
        )
        updated = result.scalar_one_or_none()
        if updated is None:
            current = await self._find(user_id, draft_id)
            raise self._version_conflict(current.version)
        await self._session.commit()
        return await self.get(user_id, draft_id)

    async def save_edited_steps(
        self,
        user_id: str,
        draft_id: str,
        *,
        version: int,
        steps: Sequence[dict[str, Any]],
    ) -> LearningPathDraft:
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        if row.version != version:
            raise self._version_conflict(row.version)
        existing = {str(step.get("id")): step for step in row.steps or ()}
        incoming_ids = [str(step.get("id")) for step in steps]
        if len(incoming_ids) != len(set(incoming_ids)) or set(incoming_ids) != set(existing):
            raise InvalidInput("步骤编辑不能新增、删除或重复步骤 ID")
        context = await self.prepare_generation(user_id, draft_id, version=version)
        raw_steps: list[dict[str, Any]] = []
        for step in steps:
            step_id = str(step.get("id"))
            raw_steps.append({**step, "sources": existing[step_id].get("sources", [])})
        validated = validate_steps(raw_steps, context)
        await self._lock_project_for_draft(user_id, draft_id)
        current = await self._find(user_id, draft_id)
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == version,
            )
            .values(
                steps=validated,
                steps_stale=row.steps_stale,
                version=version + 1,
                updated_at=next_updated_at(current.updated_at),
            )
            .returning(LearningPathDraftRow)
        )
        updated = result.scalar_one_or_none()
        if updated is None:
            raise self._version_conflict(current.version)
        await self._session.commit()
        return await self.get(user_id, draft_id)

    async def add_link(
        self, user_id: str, draft_id: str, *, url: str, title: str = "", version: int
    ) -> LearningPathDraft:
        normalized_url = validate_candidate_link(url)
        return await self._save_candidate(
            user_id,
            draft_id,
            version=version,
            kind="link",
            title=(title.strip() or normalized_url)[:200],
            source_url=normalized_url,
            resolved_url=None,
            filename=None,
            content_type=None,
            content=None,
            sha256=None,
            status="link_pending",
            fingerprint=hashlib.sha256(f"link:{normalized_url}".encode()).hexdigest(),
        )

    async def import_url(
        self, user_id: str, draft_id: str, *, url: str, version: int
    ) -> LearningPathDraft:
        normalized_url = validate_candidate_link(url)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        if row.version != version:
            raise self._version_conflict(row.version)
        # Network I/O must never hold a database transaction or row lock.
        await self._session.rollback()
        fetched = await fetch_public_file(normalized_url)
        return await self._save_fetched(user_id, draft_id, version, fetched)

    async def upload_file(
        self,
        user_id: str,
        draft_id: str,
        *,
        filename: str,
        content_type: str,
        content: bytes,
        version: int,
    ) -> LearningPathDraft:
        if len(content) > MAX_RESOURCE_FILE_BYTES:
            raise InvalidInput("文件不能超过 10 MB", status_code=413)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        if row.version != version:
            raise self._version_conflict(row.version)
        await self._session.rollback()
        safe_name, safe_type, digest = validate_file_content(filename, content_type, content)
        fetched = FetchedPublicFile(
            requested_url="",
            resolved_url="",
            filename=safe_name,
            content_type=safe_type,
            content=content,
            sha256=digest,
        )
        return await self._save_fetched(user_id, draft_id, version, fetched, kind="upload")

    async def remove_candidate(
        self, user_id: str, draft_id: str, candidate_id: str, *, version: int
    ) -> LearningPathDraft:
        await self._lock_project_for_draft(user_id, draft_id)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == version,
            )
            .values(
                version=version + 1,
                updated_at=next_updated_at(row.updated_at),
                steps_stale=bool(row.steps),
                selected_candidate_ids=[
                    item for item in (row.selected_candidate_ids or ()) if item != candidate_id
                ],
            )
            .returning(LearningPathDraftRow.id)
        )
        if result.scalar_one_or_none() is None:
            await self._session.rollback()
            current = await self._find(user_id, draft_id)
            raise self._version_conflict(current.version)
        deleted = await self._session.execute(
            delete(LearningPathCandidateRow)
            .where(
                LearningPathCandidateRow.id == candidate_id,
                LearningPathCandidateRow.draft_id == draft_id,
                LearningPathCandidateRow.user_id == user_id,
            )
            .returning(LearningPathCandidateRow.id)
        )
        if deleted.scalar_one_or_none() is None:
            await self._session.rollback()
            raise ResourceNotFound("来源候选不存在")
        await self._session.commit()
        return await self.get(user_id, draft_id)

    async def _save_fetched(
        self,
        user_id: str,
        draft_id: str,
        version: int,
        fetched: FetchedPublicFile,
        *,
        kind: str = "url_file",
    ) -> LearningPathDraft:
        return await self._save_candidate(
            user_id,
            draft_id,
            version=version,
            kind=kind,
            title=fetched.filename,
            source_url=fetched.requested_url or None,
            resolved_url=fetched.resolved_url or None,
            filename=fetched.filename,
            content_type=fetched.content_type,
            content=fetched.content,
            sha256=fetched.sha256,
            status="validated",
            fingerprint=hashlib.sha256(
                f"url_file:{fetched.requested_url}:{fetched.sha256}".encode()
            ).hexdigest()
            if kind == "url_file"
            else fetched.sha256,
        )

    async def _save_candidate(
        self,
        user_id: str,
        draft_id: str,
        *,
        version: int,
        kind: str,
        title: str,
        source_url: str | None,
        resolved_url: str | None,
        filename: str | None,
        content_type: str | None,
        content: bytes | None,
        sha256: str | None,
        status: str,
        fingerprint: str,
    ) -> LearningPathDraft:
        await self._lock_project_for_draft(user_id, draft_id)
        row = await self._find(user_id, draft_id)
        self._ensure_editable(row)
        existing = await self._session.scalar(
            select(LearningPathCandidateRow).where(
                LearningPathCandidateRow.draft_id == draft_id,
                LearningPathCandidateRow.fingerprint == fingerprint,
                LearningPathCandidateRow.user_id == user_id,
            )
        )
        if existing is not None:
            return await self._get_domain(row)
        result = await self._session.execute(
            update(LearningPathDraftRow)
            .where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
                LearningPathDraftRow.version == version,
            )
            .values(
                version=version + 1,
                updated_at=next_updated_at(row.updated_at),
                steps_stale=bool(row.steps),
            )
            .returning(LearningPathDraftRow.id)
        )
        if result.scalar_one_or_none() is None:
            await self._session.rollback()
            current = await self._find(user_id, draft_id)
            duplicate = await self._session.scalar(
                select(LearningPathCandidateRow.id).where(
                    LearningPathCandidateRow.draft_id == draft_id,
                    LearningPathCandidateRow.user_id == user_id,
                    LearningPathCandidateRow.fingerprint == fingerprint,
                )
            )
            if duplicate is not None:
                return await self._get_domain(current)
            raise self._version_conflict(current.version)
        candidate = LearningPathCandidateRow(
            id=str(uuid.uuid4()),
            draft_id=draft_id,
            user_id=user_id,
            kind=kind,
            title=title[:200],
            source_url=source_url,
            resolved_url=resolved_url,
            filename=filename,
            content_type=content_type,
            size_bytes=len(content or b""),
            sha256=sha256,
            fingerprint=fingerprint,
            status=status,
            content=content,
            created_at=utc_now(),
        )
        self._session.add(candidate)
        try:
            await self._session.commit()
        except IntegrityError:
            await self._session.rollback()
            current = await self._find(user_id, draft_id)
            duplicate = await self._session.scalar(
                select(LearningPathCandidateRow.id).where(
                    LearningPathCandidateRow.draft_id == draft_id,
                    LearningPathCandidateRow.user_id == user_id,
                    LearningPathCandidateRow.fingerprint == fingerprint,
                )
            )
            if duplicate is not None:
                return await self._get_domain(current)
            raise
        return await self.get(user_id, draft_id)

    @staticmethod
    def _ensure_editable(row: LearningPathDraftRow) -> None:
        if row.status != "draft":
            raise Conflict(
                "已应用的学习路径不能再编辑；请新建草稿",
                code="learning_path_draft_applied",
                status_code=409,
            )

    async def _find(self, user_id: str, draft_id: str) -> LearningPathDraftRow:
        row = await self._session.scalar(
            select(LearningPathDraftRow).where(
                LearningPathDraftRow.id == draft_id,
                LearningPathDraftRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound(f"学习路径草稿不存在: {draft_id}")
        return row

    async def _get_domain(self, row: LearningPathDraftRow) -> LearningPathDraft:
        candidates = list(
            (
                await self._session.scalars(
                    select(LearningPathCandidateRow)
                    .where(
                        LearningPathCandidateRow.draft_id == row.id,
                        LearningPathCandidateRow.user_id == row.user_id,
                    )
                    .order_by(LearningPathCandidateRow.created_at)
                )
            ).all()
        )
        return self._to_draft(row, [self._to_candidate(item) for item in candidates])

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        project = await self._session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if project is None:
            raise ResourceNotFound(f"学习项目不存在: {project_id}")

    async def _lock_project_for_draft(self, user_id: str, draft_id: str) -> None:
        # First read only to learn the project id; the write lock always follows
        # the project -> draft order used by project deletion.
        row = await self._find(user_id, draft_id)
        await self._lock_project(user_id, row.project_id)
        await self._find(user_id, draft_id)

    @staticmethod
    def _version_conflict(current_version: int) -> Conflict:
        return Conflict(
            "草稿已在别处更新，请刷新后再试",
            code="learning_path_draft_conflict",
            details={"version": current_version},
        )

    @staticmethod
    def _to_candidate(row: LearningPathCandidateRow) -> LearningPathCandidate:
        return LearningPathCandidate(
            id=row.id,
            kind=row.kind,
            title=row.title,
            source_url=row.source_url,
            resolved_url=row.resolved_url,
            filename=row.filename,
            content_type=row.content_type,
            size_bytes=row.size_bytes,
            sha256=row.sha256,
            status=row.status,
            created_at=ensure_utc(row.created_at),
        )

    @staticmethod
    def _to_draft(
        row: LearningPathDraftRow, candidates: Sequence[LearningPathCandidate]
    ) -> LearningPathDraft:
        return LearningPathDraft(
            id=row.id,
            user_id=row.user_id,
            project_id=row.project_id,
            goal=row.goal,
            timeframe=row.timeframe,
            study_effort=row.study_effort,
            query_suggestions=tuple(row.query_suggestions or ()),
            selected_resource_ids=tuple(row.selected_resource_ids or ()),
            selected_candidate_ids=tuple(row.selected_candidate_ids or ()),
            steps=tuple(row.steps or ()),
            steps_stale=bool(row.steps_stale),
            applied_version=row.applied_version,
            applied_at=ensure_utc(row.applied_at) if row.applied_at else None,
            applied_result=row.applied_result,
            candidates=tuple(item.as_dict() for item in candidates),
            status=row.status,
            version=row.version,
            created_at=ensure_utc(row.created_at),
            updated_at=ensure_utc(row.updated_at),
        )
