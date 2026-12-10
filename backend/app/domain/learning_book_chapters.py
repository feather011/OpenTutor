"""Chapter generation, preview confirmation and explicit chapter editing."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Protocol
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.learning_book_outline import build_outline_source_message
from app.domain.learning_book_runs import request_fingerprint
from app.domain.learning_book_sources import (
    SourceSnapshot,
    build_source_snapshot,
    canonicalize_citations,
    filter_book_citations,
)
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.learning_project import LearningProjectRow

__all__ = [
    "BookReadView",
    "ChapterDraft",
    "ChapterGenerationOutcome",
    "ChapterOutputInvalid",
    "ChapterPreviewService",
    "ChapterReadView",
    "PreviewConfirmation",
    "PreviewReadView",
    "build_chapter_source_message",
    "parse_chapter_output",
]

MAX_CHAPTER_CHARS = 6_000
MAX_CHAPTER_CITATIONS = 20
CHAPTER_LEASE_SECONDS = 120
CHAPTER_MAX_TOKENS = 3_000


class ChapterRuntime(Protocol):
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


class ChapterCredentialStore(Protocol):
    async def load(self, user_id: str) -> Any: ...


class ChapterOutputInvalid(ApiError):
    status_code = 422
    code = "learning_book_chapter_invalid"

    def __init__(self, reason: str) -> None:
        super().__init__(reason)


@dataclass(frozen=True)
class ChapterDraft:
    content: str
    citations: list[dict[str, Any]]


@dataclass(frozen=True)
class ChapterGenerationOutcome:
    book: LearningBookRow
    chapter: LearningBookChapterRow
    run: LearningBookGenerationRunRow
    preview: LearningBookChapterPreviewRow | None
    replayed: bool


@dataclass(frozen=True)
class PreviewConfirmation:
    preview: LearningBookChapterPreviewRow
    chapter_version: int
    result_digest: str
    replayed: bool


@dataclass(frozen=True)
class _Claim:
    outcome: ChapterGenerationOutcome
    snapshot: SourceSnapshot | None


def build_chapter_source_message(goal: str, title: str, snapshot: SourceSnapshot) -> str:
    return "\n".join(
        [
            f"章节标题：{title}",
            "",
            build_outline_source_message(goal, snapshot),
        ]
    )


def parse_chapter_output(raw: str, snapshot: SourceSnapshot) -> ChapterDraft:
    try:
        payload = json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        raise ChapterOutputInvalid("生成结果不是有效 JSON") from None
    if not isinstance(payload, dict) or payload.get("status") != "ok":
        raise ChapterOutputInvalid("生成结果状态无效")
    content = payload.get("content")
    if not isinstance(content, str) or not content.strip():
        raise ChapterOutputInvalid("章节正文不能为空")
    content = content.strip()
    if len(content) > MAX_CHAPTER_CHARS:
        raise ChapterOutputInvalid(f"章节正文超过 {MAX_CHAPTER_CHARS} 字符")
    citations = payload.get("citations", [])
    if not isinstance(citations, list) or len(citations) > MAX_CHAPTER_CITATIONS:
        raise ChapterOutputInvalid(f"引用最多 {MAX_CHAPTER_CITATIONS} 条")
    try:
        canonical = canonicalize_citations(citations, snapshot)
    except ApiError as error:
        raise ChapterOutputInvalid(error.message) from None
    return ChapterDraft(content=content, citations=canonical)


def _sources_digest(snapshot: SourceSnapshot) -> str:
    raw = json.dumps(snapshot.as_dict(), sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _result_digest(content: str, citations: list[dict[str, Any]]) -> str:
    raw = json.dumps({"content": content, "citations": citations}, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class ChapterReadView:
    chapter: LearningBookChapterRow
    citations: list[dict[str, Any]]
    pending_preview: PreviewReadView | None
    active_run: LearningBookGenerationRunRow | None


@dataclass(frozen=True)
class PreviewReadView:
    preview: LearningBookChapterPreviewRow
    citations: list[dict[str, Any]]
    stale_based: bool


@dataclass(frozen=True)
class ChapterSummary:
    id: str
    position: int
    title: str
    status: str
    version: int
    has_content: bool


@dataclass(frozen=True)
class PendingPreviewSummary:
    id: str
    chapter_id: str
    base_chapter_version: int
    stale_based: bool
    created_at: datetime


@dataclass(frozen=True)
class ActiveRunSummary:
    id: str
    kind: str
    status: str
    chapter_id: str | None
    lease_expires_at: datetime
    started_at: datetime


@dataclass(frozen=True)
class BookReadView:
    book: LearningBookRow
    chapters: list[ChapterSummary]
    active_run: ActiveRunSummary | None
    pending_previews: list[PendingPreviewSummary]


def _chapter_sort_key(chapter: LearningBookChapterRow) -> tuple[int, Any, str]:
    return (chapter.position, chapter.created_at, chapter.id)


class ChapterPreviewService:
    def __init__(
        self,
        session_factory: async_sessionmaker[AsyncSession],
        runtime: ChapterRuntime,
        credentials: ChapterCredentialStore,
    ) -> None:
        self._session_factory = session_factory
        self._runtime = runtime
        self._credentials = credentials

    async def generate_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        client_request_id: str,
        expected_chapter_version: int,
    ) -> ChapterGenerationOutcome:
        claim = await self._claim(
            user_id,
            book_id,
            project_id,
            chapter_id,
            client_request_id,
            expected_chapter_version,
        )
        if claim.outcome.replayed:
            return claim.outcome
        run_id = claim.outcome.run.id
        token = claim.outcome.run.claim_token
        snapshot = claim.snapshot
        if snapshot is None:
            await self._finish_run(run_id, token, "failed", error_code="snapshot_missing")
            raise ApiError(
                "本次生成的来源快照不可用，请重新发起。",
                code="learning_book_chapter_failed",
                status_code=409,
            )
        try:
            credential = await self._credentials.load(user_id)
            self._runtime.validate_credential(credential.credential)
            raw = await self._runtime.complete(
                "你是学习书章节撰写器。只输出 JSON："
                '{"status":"ok","content":"...","citations":'
                '[{"resourceId":"...","paragraphId":"..."}]}。'
                "正文必须依据提供的资料段落，不要编造引用或页码。",
                build_chapter_source_message(
                    claim.outcome.book.goal, claim.outcome.chapter.title, snapshot
                ),
                credential.credential,
                credential.model,
                credential.parameters,
                max_tokens=CHAPTER_MAX_TOKENS,
                timeout_seconds=90.0,
            )
            draft = parse_chapter_output(raw, snapshot)
        except Exception as error:
            error_code = str(getattr(error, "code", "") or "generation_failed")[:50]
            await self._finish_run(run_id, token, "failed", error_code=error_code)
            if isinstance(error, ApiError):
                raise
            raise ApiError(
                "生成章节失败，请稍后重试。",
                code="learning_book_chapter_failed",
                status_code=502,
            ) from error
        return await self._save_preview(claim.outcome, draft, snapshot, run_id=run_id, token=token)

    async def _claim(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        client_request_id: str,
        expected_chapter_version: int,
    ) -> _Claim:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            chapter = await self._lock_chapter(session, book_id, chapter_id)
            fingerprint = request_fingerprint(
                user_id=user_id,
                book_id=book_id,
                kind="chapter",
                chapter_id=chapter_id,
                base_outline_version=int(book.outline_version),
                base_chapter_version=expected_chapter_version,
                selected_resource_ids=list(book.selected_resource_ids or ()),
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
                return _Claim(
                    outcome=await self._outcome(session, existing, book, chapter, replayed=True),
                    snapshot=None,
                )
            if book.status != "confirmed":
                raise Conflict(
                    "请先确认大纲，再生成章节正文。",
                    code="learning_book_outline_not_confirmed",
                )
            if chapter.version != expected_chapter_version:
                raise Conflict(
                    "章节已变化，请刷新后重试。",
                    code="learning_book_chapter_conflict",
                )
            pending = await session.scalar(
                select(LearningBookChapterPreviewRow.id).where(
                    LearningBookChapterPreviewRow.chapter_id == chapter_id,
                    LearningBookChapterPreviewRow.status == "pending",
                )
            )
            if pending is not None:
                raise Conflict(
                    "该章节已有待确认预览，请先确认或放弃。",
                    code="learning_book_preview_pending",
                )
            snapshot = await build_source_snapshot(
                session, user_id, project_id, list(book.selected_resource_ids or ())
            )
            if not snapshot.entries:
                raise InvalidInput(
                    "所选资料没有可阅读的段落，不能生成章节。",
                    code="learning_book_sources_unreadable",
                )
            active = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.chapter_id == chapter_id,
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            if active is not None:
                if ensure_utc(active.lease_expires_at) > now:
                    raise Conflict("章节正在生成，请稍后重试。", code="learning_book_run_running")
                await self._mark_run(session, active, "stale", error_code="lease_expired")
            token = uuid4().hex
            run = LearningBookGenerationRunRow(
                id=str(uuid4()),
                user_id=user_id,
                book_id=book_id,
                chapter_id=chapter_id,
                kind="chapter",
                status="running",
                claim_token=token,
                lease_expires_at=now + timedelta(seconds=CHAPTER_LEASE_SECONDS),
                request_fingerprint=fingerprint,
                client_request_id=client_request_id,
                base_outline_version=int(book.outline_version),
                base_chapter_version=expected_chapter_version,
                sources_snapshot=snapshot.as_dict(),
                result=None,
                error_code=None,
                active_outline_book_id=None,
                active_chapter_id=chapter_id,
                created_at=now,
                updated_at=now,
            )
            session.add(run)
            try:
                await session.commit()
            except IntegrityError:
                await session.rollback()
                raise Conflict(
                    "章节正在生成，请稍后重试。", code="learning_book_run_running"
                ) from None
            return _Claim(
                outcome=ChapterGenerationOutcome(
                    book=book,
                    chapter=chapter,
                    run=run,
                    preview=None,
                    replayed=False,
                ),
                snapshot=snapshot,
            )

    async def _save_preview(
        self,
        claim: ChapterGenerationOutcome,
        draft: ChapterDraft,
        snapshot: SourceSnapshot,
        *,
        run_id: str,
        token: str,
    ) -> ChapterGenerationOutcome:
        user_id = claim.run.user_id
        book_id = claim.book.id
        project_id = claim.book.project_id
        chapter_id = claim.chapter.id
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            chapter = await self._lock_chapter(session, book_id, chapter_id)
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.id == run_id,
                    LearningBookGenerationRunRow.user_id == user_id,
                )
            )
            if run is None:
                raise Conflict(
                    "生成任务已失效，请重新发起。",
                    code="learning_book_run_missing",
                )
            if run.claim_token != token or run.status != "running":
                return await self._outcome_from(session, book, chapter, run)
            if book.status != "confirmed":
                await self._mark_run(session, run, "superseded", error_code="outline_changed")
                await session.commit()
                raise Conflict(
                    "大纲状态已变化，请重新生成章节。",
                    code="learning_book_chapter_conflict",
                )
            pending = await session.scalar(
                select(LearningBookChapterPreviewRow.id).where(
                    LearningBookChapterPreviewRow.chapter_id == chapter_id,
                    LearningBookChapterPreviewRow.status == "pending",
                )
            )
            if pending is not None:
                await self._mark_run(session, run, "superseded", error_code="preview_pending")
                await session.commit()
                raise Conflict(
                    "该章节已有待确认预览，请先确认或放弃。",
                    code="learning_book_preview_pending",
                )
            current = await filter_book_citations(
                session,
                user_id,
                project_id,
                [
                    {
                        "resourceId": entry.resource_id,
                        "paragraphId": entry.paragraph_id,
                        "textSha256": entry.text_sha256,
                    }
                    for entry in snapshot.entries
                ],
            )
            if any(not view["available"] for view in current):
                await self._mark_run(session, run, "superseded", error_code="sources_changed")
                await session.commit()
                raise Conflict(
                    "生成期间资料已失效或发生变化，未保存预览。",
                    code="learning_book_sources_unavailable",
                )
            now = utc_now()
            preview = LearningBookChapterPreviewRow(
                id=str(uuid4()),
                user_id=user_id,
                book_id=book_id,
                chapter_id=chapter_id,
                run_id=run_id,
                base_chapter_version=int(claim.run.base_chapter_version or 1),
                content=draft.content,
                citations=draft.citations,
                sources_digest=_sources_digest(snapshot),
                status="pending",
                confirmed_chapter_version=None,
                result_digest=None,
                active_chapter_id=chapter_id,
                created_at=now,
                updated_at=now,
            )
            session.add(preview)
            await self._mark_run(
                session,
                run,
                "succeeded",
                result={"previewId": preview.id},
            )
            await session.commit()
            return ChapterGenerationOutcome(
                book=book,
                chapter=chapter,
                run=run,
                preview=preview,
                replayed=False,
            )

    async def confirm_preview(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        preview_id: str,
        *,
        expected_chapter_version: int,
    ) -> PreviewConfirmation:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            chapter = await self._lock_chapter(session, book_id, chapter_id)
            preview = await self._lock_preview(session, book_id, chapter_id, preview_id)
            if preview.status == "confirmed":
                assert preview.confirmed_chapter_version is not None
                assert preview.result_digest is not None
                return PreviewConfirmation(
                    preview=preview,
                    chapter_version=preview.confirmed_chapter_version,
                    result_digest=preview.result_digest,
                    replayed=True,
                )
            if preview.status != "pending":
                raise Conflict("该预览已不可确认。", code="learning_book_preview_not_pending")
            if (
                chapter.version != expected_chapter_version
                or chapter.version != preview.base_chapter_version
            ):
                raise Conflict(
                    "章节版本已变化，请放弃旧预览并重新生成。",
                    code="learning_book_preview_version_conflict",
                )
            if book.status != "confirmed":
                raise Conflict(
                    "大纲状态已变化，不能确认该预览。",
                    code="learning_book_chapter_conflict",
                )
            views = await filter_book_citations(
                session, user_id, project_id, list(preview.citations or ())
            )
            unavailable = [view for view in views if not view["available"]]
            if unavailable:
                raise Conflict(
                    "预览引用的资料已失效或发生变化，请放弃并重新生成。",
                    code="learning_book_sources_unavailable",
                )
            chapter.content = preview.content
            chapter.citations = list(preview.citations or ())
            chapter.status = "ready"
            chapter.version = int(chapter.version) + 1
            chapter.updated_at = next_updated_at(chapter.updated_at)
            digest = _result_digest(preview.content, list(preview.citations or ()))
            preview.status = "confirmed"
            preview.confirmed_chapter_version = chapter.version
            preview.result_digest = digest
            preview.active_chapter_id = None
            preview.updated_at = next_updated_at(preview.updated_at)
            await session.commit()
            return PreviewConfirmation(
                preview=preview,
                chapter_version=chapter.version,
                result_digest=digest,
                replayed=False,
            )

    async def discard_preview(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        preview_id: str,
    ) -> LearningBookChapterPreviewRow:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            await self._lock_book(session, user_id, book_id, project_id)
            await self._lock_chapter(session, book_id, chapter_id)
            preview = await self._lock_preview(session, book_id, chapter_id, preview_id)
            if preview.status == "discarded":
                return preview
            if preview.status != "pending":
                raise Conflict(
                    "该预览已确认或已被取代，不能放弃。",
                    code="learning_book_preview_not_pending",
                )
            preview.status = "discarded"
            preview.active_chapter_id = None
            preview.updated_at = next_updated_at(preview.updated_at)
            await session.commit()
            return preview

    async def update_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        title: str | None,
        content: str | None,
        expected_chapter_version: int,
    ) -> LearningBookChapterRow:
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            book = await self._lock_book(session, user_id, book_id, project_id)
            chapter = await self._lock_chapter(session, book_id, chapter_id)
            if book.status != "confirmed":
                raise Conflict(
                    "请先确认大纲，再编辑章节正文。",
                    code="learning_book_outline_not_confirmed",
                )
            if chapter.version != expected_chapter_version:
                raise Conflict(
                    "章节已变化，请刷新后重试。",
                    code="learning_book_chapter_conflict",
                )
            if title is not None:
                text = title.strip()
                if not text:
                    raise InvalidInput("章节标题不能为空")
                if len(text) > 200:
                    raise InvalidInput("章节标题过长")
                chapter.title = text
            if content is not None:
                text = content.strip()
                if len(text) > MAX_CHAPTER_CHARS:
                    raise InvalidInput(f"章节正文超过 {MAX_CHAPTER_CHARS} 字符")
                chapter.content = text
                if text:
                    chapter.status = "ready"
            chapter.version = int(chapter.version) + 1
            chapter.updated_at = next_updated_at(chapter.updated_at)
            await session.commit()
            return chapter

    async def _outcome(
        self,
        session: AsyncSession,
        run: LearningBookGenerationRunRow,
        book: LearningBookRow,
        chapter: LearningBookChapterRow,
        *,
        replayed: bool,
    ) -> ChapterGenerationOutcome:
        return await self._outcome_from(session, book, chapter, run, replayed=replayed)

    async def _outcome_from(
        self,
        session: AsyncSession,
        book: LearningBookRow,
        chapter: LearningBookChapterRow,
        run: LearningBookGenerationRunRow,
        *,
        replayed: bool = False,
    ) -> ChapterGenerationOutcome:
        preview = await session.scalar(
            select(LearningBookChapterPreviewRow).where(
                LearningBookChapterPreviewRow.run_id == run.id
            )
        )
        return ChapterGenerationOutcome(
            book=book,
            chapter=chapter,
            run=run,
            preview=preview,
            replayed=replayed,
        )

    async def read_chapter(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
    ) -> ChapterReadView:
        async with self._session_factory() as session:
            book = await self._find_book(session, user_id, book_id, project_id)
            chapter = await self._find_chapter(session, book_id, chapter_id)
            citations = await filter_book_citations(
                session, user_id, project_id, list(chapter.citations or ())
            )
            preview_row = await session.scalar(
                select(LearningBookChapterPreviewRow).where(
                    LearningBookChapterPreviewRow.chapter_id == chapter_id,
                    LearningBookChapterPreviewRow.status == "pending",
                )
            )
            pending = None
            if preview_row is not None:
                preview_citations = await filter_book_citations(
                    session, user_id, project_id, list(preview_row.citations or ())
                )
                pending = PreviewReadView(
                    preview=preview_row,
                    citations=preview_citations,
                    stale_based=preview_row.base_chapter_version != chapter.version,
                )
            active = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.chapter_id == chapter_id,
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            del book
            return ChapterReadView(
                chapter=chapter,
                citations=citations,
                pending_preview=pending,
                active_run=active,
            )

    async def read_book(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
    ) -> BookReadView:
        async with self._session_factory() as session:
            book = await self._find_book(session, user_id, book_id, project_id)
            chapters = list(
                (
                    await session.scalars(
                        select(LearningBookChapterRow).where(
                            LearningBookChapterRow.book_id == book_id
                        )
                    )
                ).all()
            )
            chapters.sort(key=_chapter_sort_key)
            previews = list(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow).where(
                            LearningBookChapterPreviewRow.book_id == book_id,
                            LearningBookChapterPreviewRow.status == "pending",
                        )
                    )
                ).all()
            )
            by_id = {chapter.id: chapter for chapter in chapters}
            pending = [
                PendingPreviewSummary(
                    id=preview.id,
                    chapter_id=preview.chapter_id,
                    base_chapter_version=preview.base_chapter_version,
                    stale_based=(
                        preview.chapter_id not in by_id
                        or preview.base_chapter_version != by_id[preview.chapter_id].version
                    ),
                    created_at=preview.created_at,
                )
                for preview in previews
            ]
            active = await session.scalar(
                select(LearningBookGenerationRunRow)
                .where(
                    LearningBookGenerationRunRow.book_id == book_id,
                    LearningBookGenerationRunRow.status == "running",
                )
                .order_by(LearningBookGenerationRunRow.created_at)
            )
            return BookReadView(
                book=book,
                chapters=[
                    ChapterSummary(
                        id=chapter.id,
                        position=chapter.position,
                        title=chapter.title,
                        status=chapter.status,
                        version=chapter.version,
                        has_content=bool(chapter.content.strip()),
                    )
                    for chapter in chapters
                ],
                active_run=(
                    ActiveRunSummary(
                        id=active.id,
                        kind=active.kind,
                        status=active.status,
                        chapter_id=active.chapter_id,
                        lease_expires_at=active.lease_expires_at,
                        started_at=active.created_at,
                    )
                    if active is not None
                    else None
                ),
                pending_previews=pending,
            )

    async def prune_terminal_runs(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        chapter_id: str,
        *,
        keep: int = 20,
        window_days: int = 30,
    ) -> int:
        """Delete old terminal runs while protecting replay and audit records.

        Runs inside the idempotency window, runs referenced by any preview and
        non-terminal runs are always kept. The soft cap applies only to older,
        unprotected terminal runs, so protected history may exceed ``keep``.
        """
        if keep < 0 or window_days < 0:
            raise InvalidInput("保留参数不能为负")
        async with self._session_factory() as session:
            await self._lock_project(session, user_id, project_id)
            await self._lock_book(session, user_id, book_id, project_id)
            await self._lock_chapter(session, book_id, chapter_id)
            cutoff = utc_now() - timedelta(days=window_days)
            runs = list(
                (
                    await session.scalars(
                        select(LearningBookGenerationRunRow)
                        .where(LearningBookGenerationRunRow.chapter_id == chapter_id)
                        .order_by(
                            LearningBookGenerationRunRow.updated_at.desc(),
                            LearningBookGenerationRunRow.id,
                        )
                    )
                ).all()
            )
            preview_run_ids = set(
                (
                    await session.scalars(
                        select(LearningBookChapterPreviewRow.run_id).where(
                            LearningBookChapterPreviewRow.chapter_id == chapter_id
                        )
                    )
                ).all()
            )
            old_terminal = [
                run
                for run in runs
                if run.status != "running"
                and run.id not in preview_run_ids
                and ensure_utc(run.updated_at) < cutoff
            ]
            to_delete = old_terminal[keep:]
            for run in to_delete:
                await session.delete(run)
            await session.commit()
            return len(to_delete)

    @staticmethod
    async def _lock_project(session: AsyncSession, user_id: str, project_id: str) -> None:
        found = await session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if found is None:
            raise ResourceNotFound("学习项目不存在")

    @staticmethod
    async def _find_book(
        session: AsyncSession, user_id: str, book_id: str, project_id: str
    ) -> LearningBookRow:
        row = await session.scalar(
            select(LearningBookRow).where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
        )
        if row is None:
            raise ResourceNotFound("学习书不存在")
        return row

    @staticmethod
    async def _find_chapter(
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
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise ResourceNotFound("学习书不存在")
        return row

    @staticmethod
    async def _lock_chapter(
        session: AsyncSession, book_id: str, chapter_id: str
    ) -> LearningBookChapterRow:
        row = await session.scalar(
            select(LearningBookChapterRow)
            .where(
                LearningBookChapterRow.id == chapter_id,
                LearningBookChapterRow.book_id == book_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise ResourceNotFound("章节不存在")
        return row

    @staticmethod
    async def _lock_preview(
        session: AsyncSession, book_id: str, chapter_id: str, preview_id: str
    ) -> LearningBookChapterPreviewRow:
        row = await session.scalar(
            select(LearningBookChapterPreviewRow)
            .where(
                LearningBookChapterPreviewRow.id == preview_id,
                LearningBookChapterPreviewRow.book_id == book_id,
                LearningBookChapterPreviewRow.chapter_id == chapter_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise ResourceNotFound("预览不存在")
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
            run = await session.scalar(
                select(LearningBookGenerationRunRow).where(
                    LearningBookGenerationRunRow.id == run_id,
                    LearningBookGenerationRunRow.claim_token == token,
                    LearningBookGenerationRunRow.status == "running",
                )
            )
            if run is None:
                return
            await self._mark_run(session, run, status, error_code=error_code)
            await session.commit()
