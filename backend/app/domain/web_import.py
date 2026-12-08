"""Web preview candidates: bounded fetch, review and cancellation.

A preview is not a resource. Confirmation and snapshot creation are a separate
transaction in the next increment; this module never writes resources, links or
activities.
"""

from __future__ import annotations

import asyncio
import hashlib
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import NoReturn

from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, Conflict, ResourceNotFound
from app.core.time import ensure_utc, utc_now
from app.domain.public_connection import ConnectionFactory, open_public_connection
from app.domain.resources import Resource, ResourceDraft, ResourceService
from app.domain.safe_public_policy import PublicFetchFailure
from app.domain.web_document import WebDocument, fetch_web_document
from app.models.learning_project import LearningProjectRow
from app.models.web_import import (
    ResourceWebSnapshotRow,
    WebImportCandidateRow,
    WebPreviewQuotaRow,
)

__all__ = [
    "CLEANUP_GRACE",
    "MAX_PENDING_PREVIEWS",
    "PREVIEW_LIST_LIMIT",
    "PREVIEW_TTL",
    "ConfirmResult",
    "WebImportService",
    "WebPreview",
]

PREVIEW_TTL = timedelta(minutes=30)
CLEANUP_GRACE = timedelta(hours=24)
MAX_PENDING_PREVIEWS = 10
PREVIEW_LIST_LIMIT = 50
_LOCK_RETRIES = 3

_ERROR_MAP: dict[str, tuple[str, int]] = {
    "invalid_url": ("web_preview_invalid_url", 422),
    "private_address": ("web_preview_private_address", 422),
    "unsupported_content_type": ("web_preview_unsupported_content", 422),
    "too_large": ("web_preview_too_large", 413),
    "total_timeout": ("web_preview_timeout", 504),
    "too_many_redirects": ("web_preview_redirect", 422),
    "invalid_redirect": ("web_preview_redirect", 422),
    "http_error": ("web_preview_fetch_failed", 502),
    "dns_failed": ("web_preview_fetch_failed", 502),
    "connection_failed": ("web_preview_fetch_failed", 502),
    "peer_mismatch": ("web_preview_fetch_failed", 502),
    "unsupported_encoding": ("web_preview_invalid_response", 502),
    "invalid_response": ("web_preview_invalid_response", 502),
    "truncated_response": ("web_preview_invalid_response", 502),
    "html_undecodable": ("web_preview_undecodable", 422),
    "html_charset_conflict": ("web_preview_charset_conflict", 422),
    "html_entities_rejected": ("web_preview_no_content", 422),
    "no_article": ("web_preview_no_content", 422),
    "extractor_failed": ("web_preview_fetch_failed", 502),
    "extractor_unavailable": ("web_preview_fetch_failed", 503),
    "html_extraction_timeout": ("web_preview_extraction_timeout", 504),
    "html_extraction_busy": ("web_preview_extraction_busy", 503),
}


@dataclass(frozen=True)
class WebPreview:
    id: str
    user_id: str
    project_id: str | None
    status: str
    title: str
    source_name: str
    requested_url: str
    resolved_url: str
    excerpt: str
    text: str | None
    text_bytes: int
    text_chars: int
    paragraph_count: int
    truncated: bool
    truncation_reason: str | None
    coverage: dict[str, object]
    fetched_at: datetime
    expires_at: datetime
    created_at: datetime
    resource_id: str | None


@dataclass(frozen=True)
class ConfirmResult:
    resource: Resource
    created: bool


def _to_preview(row: WebImportCandidateRow, *, text: str | None = None) -> WebPreview:
    coverage = row.coverage if isinstance(row.coverage, dict) else {}
    text_chars = coverage.get("textChars")
    paragraph_count = coverage.get("paragraphCount")
    truncation_reason = coverage.get("truncationReason")
    return WebPreview(
        id=row.id,
        user_id=row.user_id,
        project_id=row.project_id,
        status=row.status,
        title=row.title,
        source_name=row.source_name,
        requested_url=row.requested_url,
        resolved_url=row.resolved_url,
        excerpt=row.excerpt,
        text=text,
        text_bytes=row.text_bytes,
        text_chars=text_chars if isinstance(text_chars, int) else 0,
        paragraph_count=paragraph_count if isinstance(paragraph_count, int) else 0,
        truncated=bool(coverage.get("truncated")),
        truncation_reason=truncation_reason if isinstance(truncation_reason, str) else None,
        coverage=dict(coverage),
        fetched_at=ensure_utc(row.fetched_at),
        expires_at=ensure_utc(row.expires_at),
        created_at=ensure_utc(row.created_at),
        resource_id=row.confirmed_resource_id if row.status == "confirmed" else None,
    )


def _raise_fetch_error(error: PublicFetchFailure) -> NoReturn:
    code, status = _ERROR_MAP.get(error.reason, ("web_preview_fetch_failed", 502))
    raise ApiError(error.message, code=code, status_code=status) from error


class _RetryConfirm(Exception):
    """Internal signal: another transaction changed the candidate; retry."""


class WebImportService:
    def __init__(
        self,
        session: AsyncSession,
        *,
        connection_factory: ConnectionFactory = open_public_connection,
    ) -> None:
        self._session = session
        self._connection_factory = connection_factory

    async def preview(self, user_id: str, url: str, *, project_id: str | None = None) -> WebPreview:
        if project_id is not None:
            await self._require_project(user_id, project_id)
        try:
            document = await fetch_web_document(url, connection_factory=self._connection_factory)
        except PublicFetchFailure as error:
            _raise_fetch_error(error)
        return await self._store_candidate(user_id, project_id, document)

    async def list_previews(
        self, user_id: str, *, project_id: str | None = None
    ) -> list[WebPreview]:
        now = utc_now()
        statement = (
            select(WebImportCandidateRow)
            .where(
                WebImportCandidateRow.user_id == user_id,
                WebImportCandidateRow.status == "pending",
                WebImportCandidateRow.expires_at > now,
            )
            .order_by(WebImportCandidateRow.created_at.desc())
            .limit(PREVIEW_LIST_LIMIT)
        )
        if project_id is not None:
            statement = statement.where(WebImportCandidateRow.project_id == project_id)
        rows = list((await self._session.scalars(statement)).all())
        return [_to_preview(row) for row in rows]

    async def get_preview(self, user_id: str, candidate_id: str) -> WebPreview:
        row = await self._session.scalar(
            select(WebImportCandidateRow).where(
                WebImportCandidateRow.id == candidate_id,
                WebImportCandidateRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("预览不存在", code="web_preview_not_found", status_code=404)
        if row.status == "pending" and ensure_utc(row.expires_at) <= utc_now():
            raise ApiError("预览已过期，请重新获取", code="web_preview_expired", status_code=410)
        if row.status == "cancelled":
            raise ApiError("预览已取消", code="web_preview_cancelled", status_code=410)
        if row.status == "confirmed":
            raise Conflict(
                "预览已确认",
                code="web_preview_already_confirmed",
                details={"resourceId": row.confirmed_resource_id},
            )
        if row.status == "confirming":
            raise Conflict(
                "预览正在确认，请稍后重试",
                code="web_preview_confirm_in_progress",
                details={"retryable": True},
            )
        text = await self._session.scalar(
            select(WebImportCandidateRow.text).where(
                WebImportCandidateRow.id == candidate_id,
                WebImportCandidateRow.user_id == user_id,
            )
        )
        if text is None:
            raise ResourceNotFound("预览不存在", code="web_preview_not_found", status_code=404)
        return _to_preview(row, text=text)

    async def cancel_preview(self, user_id: str, candidate_id: str) -> None:
        for attempt in range(_LOCK_RETRIES):
            try:
                result = await self._session.execute(
                    update(WebImportCandidateRow)
                    .where(
                        WebImportCandidateRow.id == candidate_id,
                        WebImportCandidateRow.user_id == user_id,
                        WebImportCandidateRow.status == "pending",
                    )
                    .values(status="cancelled")
                )
                await self._session.commit()
                if getattr(result, "rowcount", 0):
                    return
            except OperationalError as error:
                await self._session.rollback()
                if "locked" not in str(error).lower() or attempt == _LOCK_RETRIES - 1:
                    raise ApiError(
                        "取消预览繁忙，请稍后重试",
                        code="web_preview_busy",
                        status_code=503,
                    ) from error
                await asyncio.sleep(0.02 * (attempt + 1))
                continue

            row = await self._session.scalar(
                select(WebImportCandidateRow).where(
                    WebImportCandidateRow.id == candidate_id,
                    WebImportCandidateRow.user_id == user_id,
                )
            )
            if row is None:
                raise ResourceNotFound("预览不存在", code="web_preview_not_found", status_code=404)
            if row.status == "cancelled":
                return
            if row.status == "confirmed":
                raise Conflict(
                    "预览已确认，不能取消",
                    code="web_preview_already_confirmed",
                    details={"resourceId": row.confirmed_resource_id},
                )
            if row.status == "confirming":
                raise Conflict(
                    "预览正在确认，不能取消",
                    code="web_preview_confirm_in_progress",
                    details={"retryable": True},
                )
        raise ApiError("取消预览繁忙，请稍后重试", code="web_preview_busy", status_code=503)

    async def confirm_candidate(self, user_id: str, candidate_id: str) -> ConfirmResult:
        for attempt in range(_LOCK_RETRIES):
            try:
                return await self._confirm_once(user_id, candidate_id)
            except _RetryConfirm:
                await self._session.rollback()
                continue
            except IntegrityError:
                await self._session.rollback()
                continue
            except OperationalError as error:
                await self._session.rollback()
                if "locked" not in str(error).lower() or attempt == _LOCK_RETRIES - 1:
                    raise ApiError(
                        "确认预览繁忙，请稍后重试",
                        code="web_preview_busy",
                        status_code=503,
                    ) from error
                await asyncio.sleep(0.02 * (attempt + 1))
        raise ApiError("确认预览繁忙，请稍后重试", code="web_preview_busy", status_code=503)

    async def _confirm_once(self, user_id: str, candidate_id: str) -> ConfirmResult:
        now = utc_now()
        row = await self._session.scalar(
            select(WebImportCandidateRow).where(
                WebImportCandidateRow.id == candidate_id,
                WebImportCandidateRow.user_id == user_id,
            )
        )
        if row is None:
            raise ResourceNotFound("预览不存在", code="web_preview_not_found", status_code=404)
        if row.status == "confirmed":
            return await self._replay_confirmed(user_id, row)
        if row.status == "cancelled":
            raise ApiError("预览已取消", code="web_preview_cancelled", status_code=410)
        if row.status == "confirming":
            raise Conflict(
                "预览正在确认，请稍后重试",
                code="web_preview_confirm_in_progress",
                details={"retryable": True},
            )
        if row.status != "pending" or ensure_utc(row.expires_at) <= now:
            raise ApiError("预览已过期，请重新获取", code="web_preview_expired", status_code=410)

        if row.project_id is not None:
            try:
                await self._lock_project(user_id, row.project_id)
            except ResourceNotFound:
                # The project may have been deleted after another connection
                # confirmed this candidate. Re-read the candidate before
                # deciding: a confirmed candidate must still replay its
                # surviving resource instead of reporting the deleted project.
                await self._session.rollback()
                refreshed = await self._session.scalar(
                    select(WebImportCandidateRow)
                    .where(
                        WebImportCandidateRow.id == candidate_id,
                        WebImportCandidateRow.user_id == user_id,
                    )
                    .execution_options(populate_existing=True)
                )
                if refreshed is None:
                    raise ResourceNotFound(
                        "预览不存在", code="web_preview_not_found", status_code=404
                    ) from None
                if refreshed.status == "confirmed":
                    return await self._replay_confirmed(user_id, refreshed)
                if refreshed.status == "cancelled":
                    raise ApiError(
                        "预览已取消", code="web_preview_cancelled", status_code=410
                    ) from None
                if ensure_utc(refreshed.expires_at) <= utc_now():
                    raise ApiError(
                        "预览已过期，请重新获取",
                        code="web_preview_expired",
                        status_code=410,
                    ) from None
                raise ResourceNotFound(
                    "学习项目不存在",
                    code="web_preview_project_unavailable",
                    status_code=404,
                ) from None

        new_resource_id = str(uuid.uuid4())
        claim_now = utc_now()
        claimed = await self._session.execute(
            update(WebImportCandidateRow)
            .where(
                WebImportCandidateRow.id == candidate_id,
                WebImportCandidateRow.user_id == user_id,
                WebImportCandidateRow.status == "pending",
                WebImportCandidateRow.expires_at > claim_now,
            )
            .values(
                status="confirming",
                confirmed_resource_id=new_resource_id,
                confirm_started_at=claim_now,
            )
            .execution_options(synchronize_session=False)
        )
        if not getattr(claimed, "rowcount", 0):
            await self._session.rollback()
            refreshed = await self._session.scalar(
                select(WebImportCandidateRow).where(
                    WebImportCandidateRow.id == candidate_id,
                    WebImportCandidateRow.user_id == user_id,
                )
            )
            if refreshed is None:
                raise ResourceNotFound("预览不存在", code="web_preview_not_found", status_code=404)
            if refreshed.status == "confirmed":
                return await self._replay_confirmed(user_id, refreshed)
            if refreshed.status == "cancelled":
                raise ApiError("预览已取消", code="web_preview_cancelled", status_code=410)
            if refreshed.status == "confirming":
                raise Conflict(
                    "预览正在确认，请稍后重试",
                    code="web_preview_confirm_in_progress",
                    details={"retryable": True},
                )
            if ensure_utc(refreshed.expires_at) <= utc_now():
                raise ApiError(
                    "预览已过期，请重新获取", code="web_preview_expired", status_code=410
                )
            raise _RetryConfirm

        # The claim statement may have waited on a lock. TTL is checked again
        # with the current clock before any resource is created.
        if ensure_utc(row.expires_at) <= utc_now():
            await self._session.rollback()
            raise ApiError("预览已过期，请重新获取", code="web_preview_expired", status_code=410)

        text = await self._session.scalar(
            select(WebImportCandidateRow.text).where(
                WebImportCandidateRow.id == candidate_id,
                WebImportCandidateRow.user_id == user_id,
            )
        )
        if text is None or hashlib.sha256(text.encode("utf-8")).hexdigest() != row.text_sha256:
            await self._session.rollback()
            raise Conflict("预览内容已变化，请重新获取", code="web_preview_hash_mismatch")

        draft = ResourceDraft(
            title=row.title,
            type="web",
            source_name=row.source_name,
            source_url=row.resolved_url,
            summary_basis="none",
            project_ids=(row.project_id,) if row.project_id is not None else (),
        )
        try:
            resource = await ResourceService(self._session).create_without_commit(user_id, draft)
            self._session.add(
                ResourceWebSnapshotRow(
                    resource_id=resource.id,
                    requested_url=row.requested_url,
                    resolved_url=row.resolved_url,
                    content_type=row.content_type,
                    charset=row.charset,
                    text=text,
                    text_bytes=row.text_bytes,
                    html_sha256=row.html_sha256,
                    text_sha256=row.text_sha256,
                    extractor_version=row.extractor_version,
                    coverage=row.coverage,
                    fetched_at=row.fetched_at,
                    created_at=now,
                )
            )
            await self._session.execute(
                update(WebImportCandidateRow)
                .where(
                    WebImportCandidateRow.id == candidate_id,
                    WebImportCandidateRow.user_id == user_id,
                    WebImportCandidateRow.status == "confirming",
                )
                .values(status="confirmed", confirmed_resource_id=resource.id)
                .execution_options(synchronize_session=False)
            )
            await self._session.commit()
        except ResourceNotFound as error:
            await self._session.rollback()
            raise ResourceNotFound(
                "学习项目不存在",
                code="web_preview_project_unavailable",
                status_code=404,
            ) from error
        except Exception:
            await self._session.rollback()
            raise
        return ConfirmResult(
            resource=await ResourceService(self._session).get(user_id, resource.id),
            created=True,
        )

    async def _replay_confirmed(self, user_id: str, row: WebImportCandidateRow) -> ConfirmResult:
        resource_id = row.confirmed_resource_id
        if resource_id is None:
            raise ApiError("导入的资源已删除", code="web_preview_resource_deleted", status_code=410)
        try:
            resource = await ResourceService(self._session).get(user_id, resource_id)
        except ResourceNotFound:
            raise ApiError(
                "导入的资源已删除", code="web_preview_resource_deleted", status_code=410
            ) from None
        return ConfirmResult(resource=resource, created=False)

    async def _store_candidate(
        self, user_id: str, project_id: str | None, document: WebDocument
    ) -> WebPreview:
        for attempt in range(_LOCK_RETRIES):
            try:
                return await self._store_candidate_once(user_id, project_id, document)
            except OperationalError as error:
                await self._session.rollback()
                if "locked" not in str(error).lower() or attempt == _LOCK_RETRIES - 1:
                    raise ApiError(
                        "网页预览繁忙，请稍后重试",
                        code="web_preview_busy",
                        status_code=503,
                    ) from error
                await asyncio.sleep(0.02 * (attempt + 1))
        raise AssertionError("unreachable")

    async def _store_candidate_once(
        self, user_id: str, project_id: str | None, document: WebDocument
    ) -> WebPreview:
        now = utc_now()
        if project_id is not None:
            await self._lock_project(user_id, project_id)
        await self._ensure_quota(user_id, now)
        # This write serializes capacity checks for the account. On SQLite it
        # takes the database write lock; on PostgreSQL it locks the quota row.
        await self._session.execute(
            update(WebPreviewQuotaRow)
            .where(WebPreviewQuotaRow.user_id == user_id)
            .values(touched_at=now)
        )
        # The quota UPDATE may have waited for another transaction. Re-read the
        # clock after the lock is held so expired candidates are not counted
        # against capacity and the new candidate gets a fresh lifetime.
        locked_at = utc_now()
        await self._cleanup(user_id, locked_at)
        pending = await self._session.scalar(
            select(func.count())
            .select_from(WebImportCandidateRow)
            .where(
                WebImportCandidateRow.user_id == user_id,
                WebImportCandidateRow.status == "pending",
                WebImportCandidateRow.expires_at > locked_at,
            )
        )
        if int(pending or 0) >= MAX_PENDING_PREVIEWS:
            await self._session.rollback()
            raise Conflict(
                f"未完成的网页预览已达 {MAX_PENDING_PREVIEWS} 个，请先确认或取消一个",
                code="web_preview_capacity_reached",
            )
        row = WebImportCandidateRow(
            user_id=user_id,
            project_id=project_id,
            requested_url=document.requested_url,
            resolved_url=document.resolved_url,
            title=document.title,
            source_name=document.source_name,
            content_type=document.content_type,
            charset=document.charset,
            text=document.text,
            excerpt=document.excerpt,
            text_bytes=document.text_bytes,
            html_sha256=document.html_sha256,
            text_sha256=document.text_sha256,
            extractor_version=document.extractor_version,
            coverage=document.coverage.as_dict(),
            status="pending",
            fetched_at=document.fetched_at,
            expires_at=locked_at + PREVIEW_TTL,
            created_at=locked_at,
        )
        self._session.add(row)
        await self._session.commit()
        return _to_preview(row)

    async def _ensure_quota(self, user_id: str, now: datetime) -> None:
        if await self._session.get(WebPreviewQuotaRow, user_id) is not None:
            return
        try:
            async with self._session.begin_nested():
                self._session.add(WebPreviewQuotaRow(user_id=user_id, touched_at=now))
                await self._session.flush()
        except IntegrityError:
            # Another connection created the row first; it now exists.
            pass

    async def _cleanup(self, user_id: str, now: datetime) -> None:
        await self._session.execute(
            delete(WebImportCandidateRow).where(
                WebImportCandidateRow.user_id == user_id,
                WebImportCandidateRow.status.in_(("pending", "cancelled")),
                WebImportCandidateRow.expires_at < now - CLEANUP_GRACE,
            )
        )

    async def _require_project(self, user_id: str, project_id: str) -> None:
        found = await self._session.scalar(
            select(LearningProjectRow.id).where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
        )
        if found is None:
            raise ResourceNotFound(
                "学习项目不存在",
                code="web_preview_project_unavailable",
                status_code=404,
            )

    async def _lock_project(self, user_id: str, project_id: str) -> None:
        """Re-check under the project-delete lock order before saving a candidate."""
        found = await self._session.scalar(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )
        if found is None:
            raise ResourceNotFound(
                "学习项目不存在",
                code="web_preview_project_unavailable",
                status_code=404,
            )
