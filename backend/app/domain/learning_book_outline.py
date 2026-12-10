"""Outline generation, structural edits and confirmation for learning books."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Protocol
from uuid import uuid4

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.learning_book_runs import request_fingerprint
from app.domain.learning_book_sources import SourceSnapshot, build_source_snapshot
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.learning_project import LearningProjectRow

__all__ = [
    "LearningBookOutlineService",
    "OutlineChapter",
    "OutlineGenerationInvalid",
    "build_outline_source_message",
    "parse_outline_output",
]

MAX_OUTLINE_CHAPTERS = 20
MAX_TITLE_CHARS = 200
MAX_SUMMARY_CHARS = 500
OUTLINE_LEASE_SECONDS = 120


class OutlineRuntime(Protocol):
    def validate_credential(self, credential: dict[str, Any]) -> None: ...

    async def complete(
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        *,
        max_tokens: int = 1200,
        timeout_seconds: float = 90.0,
    ) -> str: ...


class OutlineCredentialStore(Protocol):
    async def load(self, user_id: str) -> Any: ...


class OutlineGenerationInvalid(ApiError):
    status_code = 422
    code = "learning_book_outline_invalid"

    def __init__(self, reason: str) -> None:
        super().__init__(reason)


@dataclass(frozen=True)
class OutlineChapter:
    title: str
    summary: str


def build_outline_source_message(goal: str, snapshot: SourceSnapshot) -> str:
    lines = [
        "学习目标：",
        goal.strip(),
        "",
        "可用资料段落（只能据此规划章节）：",
    ]
    for entry in snapshot.entries:
        lines.append(
            f"[{entry.resource_id} {entry.paragraph_id}] {entry.source_name}: {entry.text}"
        )
    if snapshot.truncated:
        lines.append("（来源已按预算截断）")
    return "\n".join(lines)


def parse_outline_output(raw: str, snapshot: SourceSnapshot) -> list[OutlineChapter]:
    del snapshot  # outline titles are prose; no source quote is accepted or stored
    try:
        payload = json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        raise OutlineGenerationInvalid("生成结果不是有效 JSON") from None
    if not isinstance(payload, dict) or payload.get("status") != "ok":
        raise OutlineGenerationInvalid("生成结果状态无效")
    chapters = payload.get("chapters")
    if not isinstance(chapters, list) or not 1 <= len(chapters) <= MAX_OUTLINE_CHAPTERS:
        raise OutlineGenerationInvalid(f"章节数必须在 1–{MAX_OUTLINE_CHAPTERS} 之间")
    result: list[OutlineChapter] = []
    seen: set[str] = set()
    for item in chapters:
        if not isinstance(item, dict):
            raise OutlineGenerationInvalid("章节格式错误")
        title = item.get("title")
        summary = item.get("summary", "")
        if not isinstance(title, str) or not title.strip():
            raise OutlineGenerationInvalid("章节标题不能为空")
        title = title.strip()
        if len(title) > MAX_TITLE_CHARS:
            raise OutlineGenerationInvalid("章节标题过长")
        if not isinstance(summary, str):
            raise OutlineGenerationInvalid("章节摘要格式错误")
        summary = summary.strip()
        if len(summary) > MAX_SUMMARY_CHARS:
            raise OutlineGenerationInvalid("章节摘要过长")
        key = title.casefold()
        if key in seen:
            raise OutlineGenerationInvalid("章节标题重复")
        seen.add(key)
        result.append(OutlineChapter(title=title, summary=summary))
    return result


def _outline_fingerprint(user_id: str, book_id: str, version: int, resource_ids: list[str]) -> str:
    return request_fingerprint(
        user_id=user_id,
        book_id=book_id,
        kind="outline",
        chapter_id=None,
        base_outline_version=version,
        base_chapter_version=None,
        selected_resource_ids=resource_ids,
    )


class LearningBookOutlineService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        runtime: OutlineRuntime,
        credentials: OutlineCredentialStore,
    ) -> None:
        self._session_factory = session_factory
        self._runtime = runtime
        self._credentials = credentials

    async def generate_outline(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        *,
        client_request_id: str,
        expected_outline_version: int,
    ) -> LearningBookRow:
        run_id, token, snapshot, goal = await self._claim_outline(
            user_id,
            book_id,
            project_id,
            client_request_id,
            expected_outline_version,
        )
        if run_id is None:
            return await self._load_book(user_id, book_id, project_id)
        assert token and snapshot is not None
        try:
            credential = await self._credentials.load(user_id)
            self._runtime.validate_credential(credential.credential)
            raw = await self._runtime.complete(
                "你是学习书大纲规划器。只输出 JSON："
                '{"status":"ok","chapters":[{"title":"...","summary":"..."}]}。'
                "章节必须来自提供的资料，不要编造引用。",
                build_outline_source_message(goal, snapshot),
                credential.credential,
                credential.model,
                credential.parameters,
                max_tokens=1_200,
                timeout_seconds=90.0,
            )
            chapters = parse_outline_output(raw, snapshot)
        except Exception as error:
            await self._finish_run(run_id, token, "failed", error_code="generation_failed")
            if isinstance(error, ApiError):
                raise
            raise ApiError(
                "生成大纲失败，请稍后重试。",
                code="learning_book_outline_failed",
                status_code=502,
            ) from error

        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.id == run_id,
                    LearningBookGenerationRunRow.user_id == user_id,
                )
            )
            if run is None or run.claim_token != token or run.status != "running":
                return book
            if book.status != "outline_draft" or book.outline_version != expected_outline_version:
                await self._mark_run(session, run, "superseded", error_code="version_changed")
                await session.commit()
                raise Conflict("大纲已变化，请重新生成。", code="learning_book_outline_conflict")
            existing = await session.scalars(
                select(LearningBookChapterRow).where(LearningBookChapterRow.book_id == book_id)
            )
            for chapter in existing.all():
                if chapter.content.strip() or chapter.status != "outline":
                    await self._mark_run(session, run, "superseded", error_code="content_exists")
                    await session.commit()
                    raise Conflict(
                        "已有章节内容，不能覆盖大纲。",
                        code="learning_book_outline_has_content",
                    )
            await session.execute(
                delete(LearningBookChapterRow).where(LearningBookChapterRow.book_id == book_id)
            )
            now = utc_now()
            for position, draft in enumerate(chapters):
                session.add(
                    LearningBookChapterRow(
                        id=str(uuid4()),
                        book_id=book_id,
                        position=position,
                        title=draft.title,
                        content="",
                        citations=[],
                        status="outline",
                        version=1,
                        created_at=now,
                        updated_at=now,
                    )
                )
            book.outline_version = expected_outline_version + 1
            book.outline_stale = False
            book.updated_at = next_updated_at(book.updated_at)
            await self._mark_run(
                session,
                run,
                "succeeded",
                result={"chapterCount": len(chapters)},
            )
            await session.commit()
            return book

    async def _claim_outline(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        client_request_id: str,
        expected_outline_version: int,
    ) -> tuple[str | None, str, SourceSnapshot | None, str]:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            fingerprint = _outline_fingerprint(
                user_id,
                book_id,
                expected_outline_version,
                list(book.selected_resource_ids or ()),
            )
            existing = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.user_id == user_id,
                    LearningBookGenerationRunRow.client_request_id == client_request_id,
                )
            )
            now = utc_now()
            if existing is not None:
                if existing.request_fingerprint != fingerprint:
                    raise Conflict(
                        "请求编号已用于其他生成请求。",
                        code="learning_book_request_conflict",
                    )
                if existing.status == "succeeded":
                    return None, "", None, book.goal
                if existing.status == "running":
                    if ensure_utc(existing.lease_expires_at) > now:
                        raise Conflict(
                            "大纲正在生成，请稍后重试。",
                            code="learning_book_run_running",
                        )
                    await self._mark_run(session, existing, "stale", error_code="lease_expired")
                    await session.commit()
                    raise Conflict(
                        "上次生成已超时，请重新发起。",
                        code="learning_book_run_stale",
                    )
                raise Conflict(
                    "该请求已结束，请重新发起生成。",
                    code="learning_book_request_finished",
                )
            if book.status != "outline_draft":
                raise Conflict("大纲已确认，不能重新生成。", code="learning_book_outline_locked")
            if book.outline_version != expected_outline_version:
                raise Conflict("大纲已变化，请刷新后重试。", code="learning_book_outline_conflict")
            snapshot = await build_source_snapshot(
                session, user_id, project_id, list(book.selected_resource_ids or ())
            )
            if not snapshot.entries:
                raise InvalidInput(
                    "所选资料没有可阅读的段落，不能生成大纲。",
                    code="learning_book_sources_unreadable",
                )
            active = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.book_id == book_id,
                    LearningBookGenerationRunRow.kind == "outline",
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            if active is not None:
                if ensure_utc(active.lease_expires_at) > now:
                    raise Conflict("大纲正在生成，请稍后重试。", code="learning_book_run_running")
                await self._mark_run(session, active, "stale", error_code="lease_expired")
            book.generation_epoch = int(book.generation_epoch) + 1
            token = uuid4().hex
            run = LearningBookGenerationRunRow(
                id=str(uuid4()),
                user_id=user_id,
                book_id=book_id,
                chapter_id=None,
                kind="outline",
                status="running",
                claim_token=token,
                lease_expires_at=now + timedelta(seconds=OUTLINE_LEASE_SECONDS),
                request_fingerprint=fingerprint,
                client_request_id=client_request_id,
                base_outline_version=expected_outline_version,
                base_chapter_version=None,
                sources_snapshot=snapshot.as_dict(),
                result=None,
                error_code=None,
                active_outline_book_id=book_id,
                active_chapter_id=None,
                created_at=now,
                updated_at=now,
            )
            session.add(run)
            try:
                await session.commit()
            except IntegrityError:
                await session.rollback()
                raise Conflict(
                    "大纲正在生成，请稍后重试。", code="learning_book_run_running"
                ) from None
            return run.id, token, snapshot, book.goal

    async def add_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        *,
        title: str,
        position: int,
        expected_outline_version: int,
    ) -> LearningBookChapterRow:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            await self._require_outline_editable(session, book, expected_outline_version)
            chapters = await self._chapters(session, book_id)
            position = max(0, min(position, len(chapters)))
            for chapter in chapters:
                if chapter.position >= position:
                    chapter.position += 1
            now = utc_now()
            chapter = LearningBookChapterRow(
                id=str(uuid4()),
                book_id=book_id,
                position=position,
                title=self._title(title),
                content="",
                citations=[],
                status="outline",
                version=1,
                created_at=now,
                updated_at=now,
            )
            session.add(chapter)
            book.outline_version = expected_outline_version + 1
            book.updated_at = next_updated_at(book.updated_at)
            await session.commit()
            return chapter

    async def rename_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        title: str,
        expected_outline_version: int,
    ) -> LearningBookChapterRow:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            await self._require_outline_editable(session, book, expected_outline_version)
            chapter = await self._chapter(session, book_id, chapter_id)
            chapter.title = self._title(title)
            chapter.updated_at = next_updated_at(chapter.updated_at)
            book.outline_version = expected_outline_version + 1
            book.updated_at = next_updated_at(book.updated_at)
            await session.commit()
            return chapter

    async def reorder_chapters(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        *,
        chapter_ids: list[str],
        expected_outline_version: int,
    ) -> list[LearningBookChapterRow]:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            await self._require_outline_editable(session, book, expected_outline_version)
            chapters = await self._chapters(session, book_id)
            if len(chapter_ids) != len(chapters) or set(chapter_ids) != {
                chapter.id for chapter in chapters
            }:
                raise InvalidInput("排序必须包含且只包含当前全部章节", code="invalid_chapter_order")
            by_id = {chapter.id: chapter for chapter in chapters}
            for position, chapter_id in enumerate(chapter_ids):
                chapter = by_id[chapter_id]
                chapter.position = position
                chapter.updated_at = next_updated_at(chapter.updated_at)
            book.outline_version = expected_outline_version + 1
            book.updated_at = next_updated_at(book.updated_at)
            await session.commit()
            return [by_id[chapter_id] for chapter_id in chapter_ids]

    async def delete_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        expected_outline_version: int,
    ) -> None:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            await self._require_outline_editable(session, book, expected_outline_version)
            chapter = await self._chapter(session, book_id, chapter_id)
            if chapter.content.strip() or chapter.status != "outline":
                raise Conflict(
                    "已有正文的章节不能从大纲删除。", code="learning_book_chapter_has_content"
                )
            pending_preview = await session.scalar(
                select(LearningBookChapterPreviewRow.id).where(
                    LearningBookChapterPreviewRow.chapter_id == chapter_id,
                    LearningBookChapterPreviewRow.status == "pending",
                )
            )
            if pending_preview is not None:
                raise Conflict(
                    "章节有待审预览，不能删除。",
                    code="learning_book_preview_pending",
                )
            active = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.chapter_id == chapter_id,
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            if active is not None:
                raise Conflict("章节正在生成，不能删除。", code="learning_book_run_running")
            await session.delete(chapter)
            for position, remaining in enumerate(await self._chapters(session, book_id)):
                if remaining.id == chapter_id:
                    continue
                remaining.position = position
            book.outline_version = expected_outline_version + 1
            book.updated_at = next_updated_at(book.updated_at)
            await session.commit()

    async def confirm_outline(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        *,
        expected_outline_version: int,
    ) -> LearningBookRow:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            if book.status != "outline_draft":
                return book
            if book.outline_version != expected_outline_version:
                raise Conflict("大纲已变化，请刷新后重试。", code="learning_book_outline_conflict")
            if book.outline_stale:
                raise Conflict(
                    "所选资料已变化，请重新生成大纲。", code="learning_book_outline_stale"
                )
            active = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.book_id == book_id,
                    LearningBookGenerationRunRow.kind == "outline",
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            if active is not None:
                raise Conflict("大纲正在生成，请稍后确认。", code="learning_book_run_running")
            if not await self._chapters(session, book_id):
                raise Conflict("大纲没有章节，不能确认。", code="learning_book_outline_empty")
            book.status = "confirmed"
            book.updated_at = next_updated_at(book.updated_at)
            await session.commit()
            return book

    async def _require_outline_editable(
        self, session: AsyncSession, book: LearningBookRow, expected_version: int
    ) -> None:
        if book.outline_version != expected_version:
            raise Conflict("大纲已变化，请刷新后重试。", code="learning_book_outline_conflict")
        active = await session.scalar(
            select(LearningBookGenerationRunRow).where(
                LearningBookGenerationRunRow.book_id == book.id,
                LearningBookGenerationRunRow.kind == "outline",
                LearningBookGenerationRunRow.status == "running",
            )
        )
        if active is not None:
            raise Conflict("大纲正在生成，不能修改。", code="learning_book_run_running")

    @staticmethod
    def _title(value: str) -> str:
        text = value.strip()
        if not text:
            raise InvalidInput("章节标题不能为空")
        if len(text) > MAX_TITLE_CHARS:
            raise InvalidInput("章节标题过长")
        return text

    async def _load_book(self, user_id: str, book_id: str, project_id: str) -> LearningBookRow:
        async with self._session_factory() as session:
            return await self._lock_book(session, user_id, book_id, project_id)

    @staticmethod
    async def _lock_project(session: AsyncSession, user_id: str, project_id: str) -> None:
        found = await session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    @staticmethod
    async def _lock_book(
        session: AsyncSession, user_id: str, book_id: str, project_id: str
    ) -> LearningBookRow:
        row = await session.scalar(
            select(LearningBookRow)
            .where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
            .with_for_update()
        )
        if row is None:
            raise ResourceNotFound("学习书不存在")
        return row

    @staticmethod
    async def _chapters(session: AsyncSession, book_id: str) -> list[LearningBookChapterRow]:
        rows = await session.scalars(
            select(LearningBookChapterRow)
            .where(LearningBookChapterRow.book_id == book_id)
            .order_by(
                LearningBookChapterRow.position,
                LearningBookChapterRow.created_at,
                LearningBookChapterRow.id,
            )
        )
        return list(rows.all())

    @staticmethod
    async def _chapter(
        session: AsyncSession, book_id: str, chapter_id: str
    ) -> LearningBookChapterRow:
        row = await session.scalar(
            select(LearningBookChapterRow).where(
                LearningBookChapterRow.id == chapter_id,
                LearningBookChapterRow.book_id == book_id,
            )
        )
        if row is None:
            raise ResourceNotFound("章节不存在")
        return row

    @staticmethod
    async def _mark_run(
        session: AsyncSession,
        run: LearningBookGenerationRunRow,
        status: str,
        *,
        result: dict[str, Any] | None = None,
        error_code: str | None = None,
    ) -> None:
        run.status = status
        run.result = result
        run.error_code = error_code
        run.active_outline_book_id = None
        run.active_chapter_id = None
        run.updated_at = utc_now()

    async def _finish_run(
        self, run_id: str, token: str, status: str, *, error_code: str | None
    ) -> None:
        async with self._session_factory() as session:
            await session.execute(
                update(LearningBookGenerationRunRow)
                .where(
                    LearningBookGenerationRunRow.id == run_id,
                    LearningBookGenerationRunRow.claim_token == token,
                    LearningBookGenerationRunRow.status == "running",
                )
                .values(
                    status=status,
                    error_code=error_code,
                    active_outline_book_id=None,
                    active_chapter_id=None,
                    updated_at=utc_now(),
                )
            )
            await session.commit()
