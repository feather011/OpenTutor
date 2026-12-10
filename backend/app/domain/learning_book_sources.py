"""Source selection, bounded snapshots and citation filtering for learning books.

The model never supplies authoritative quotes. A snapshot records paragraph
hashes from the server's own text; citation views re-read the current paragraph
and only show text when the hash still matches and the resource remains linked
to the project.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ApiError, Conflict, InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.mentor_exercises import (
    MAX_SOURCE_CHARS,
    MAX_SOURCE_RESOURCES,
    SOURCE_EXCERPT_PARAGRAPHS,
)
from app.domain.resource_text import ResourceTextService, ResourceUnreadable
from app.models.learning_book import LearningBookGenerationRunRow, LearningBookRow

__all__ = [
    "CitationView",
    "LearningBookSourceService",
    "SourceEntry",
    "SourceSnapshot",
    "build_source_snapshot",
    "canonicalize_citations",
    "filter_book_citations",
    "paragraph_hash",
]


def paragraph_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class SourceEntry:
    resource_id: str
    resource_title: str
    source_name: str
    paragraph_id: str
    text: str
    text_sha256: str
    page: int | None


@dataclass(frozen=True)
class SourceSnapshot:
    entries: tuple[SourceEntry, ...]
    unreadable: tuple[dict[str, str], ...]
    truncated: bool
    char_count: int

    def allowed_keys(self) -> set[tuple[str, str]]:
        return {(entry.resource_id, entry.paragraph_id) for entry in self.entries}

    def as_dict(self) -> dict[str, Any]:
        return {
            "resources": [
                {
                    "resourceId": entry.resource_id,
                    "title": entry.resource_title,
                    "sourceName": entry.source_name,
                    "paragraphId": entry.paragraph_id,
                    "textSha256": entry.text_sha256,
                    "page": entry.page,
                }
                for entry in self.entries
            ],
            "unreadable": list(self.unreadable),
            "truncated": self.truncated,
            "charCount": self.char_count,
            "limits": {
                "maxResources": MAX_SOURCE_RESOURCES,
                "paragraphsPerResource": SOURCE_EXCERPT_PARAGRAPHS,
                "maxChars": MAX_SOURCE_CHARS,
            },
        }


@dataclass(frozen=True)
class CitationView:
    resource_id: str
    paragraph_id: str
    text_sha256: str
    status: str
    reason: str | None
    quote: str
    source_name: str
    page: int | None

    def as_dict(self) -> dict[str, Any]:
        return {
            "resourceId": self.resource_id,
            "paragraphId": self.paragraph_id,
            "textSha256": self.text_sha256,
            "available": self.status == "available",
            "status": self.status,
            "reason": self.reason,
            "quote": self.quote,
            "sourceName": self.source_name,
            "page": self.page,
        }


async def build_source_snapshot(
    session: AsyncSession,
    user_id: str,
    project_id: str,
    resource_ids: list[str] | tuple[str, ...],
) -> SourceSnapshot:
    """Read bounded paragraphs from selected, project-linked resources."""
    service = ResourceTextService(session)
    entries: list[SourceEntry] = []
    unreadable: list[dict[str, str]] = []
    used_chars = 0
    truncated = False
    for resource_id in list(dict.fromkeys(resource_ids))[:MAX_SOURCE_RESOURCES]:
        try:
            text = await service.load(user_id, resource_id, project_id)
        except ResourceUnreadable as error:
            unreadable.append(
                {"resourceId": resource_id, "reason": error.reason, "message": error.message}
            )
            continue
        except ResourceNotFound:
            unreadable.append(
                {"resourceId": resource_id, "reason": "not_found", "message": "资料不存在"}
            )
            continue
        paragraphs = text.paragraphs[:SOURCE_EXCERPT_PARAGRAPHS]
        pages = text.paragraph_pages[:SOURCE_EXCERPT_PARAGRAPHS]
        if len(text.paragraphs) > len(paragraphs) or text.truncated:
            truncated = True
        for offset, paragraph in enumerate(paragraphs):
            if used_chars + len(paragraph) > MAX_SOURCE_CHARS:
                truncated = True
                break
            used_chars += len(paragraph)
            entries.append(
                SourceEntry(
                    resource_id=text.resource_id,
                    resource_title=text.title,
                    source_name=text.source_name,
                    paragraph_id=f"p{offset}",
                    text=paragraph,
                    text_sha256=paragraph_hash(paragraph),
                    page=pages[offset] if offset < len(pages) else None,
                )
            )
    if not entries and not unreadable:
        raise InvalidInput("请选择至少一份可阅读的资料")
    return SourceSnapshot(
        entries=tuple(entries),
        unreadable=tuple(unreadable),
        truncated=truncated,
        char_count=used_chars,
    )


def canonicalize_citations(
    citations: list[dict[str, Any]], snapshot: SourceSnapshot
) -> list[dict[str, Any]]:
    """Validate references against the served snapshot and fill server hashes.

    Any model-provided quote/source name is ignored.
    """
    allowed = {(entry.resource_id, entry.paragraph_id): entry for entry in snapshot.entries}
    canonical: list[dict[str, Any]] = []
    for citation in citations:
        if not isinstance(citation, dict):
            raise _citation_invalid("引用格式错误")
        resource_id = citation.get("resourceId")
        paragraph_id = citation.get("paragraphId")
        if not isinstance(resource_id, str) or not isinstance(paragraph_id, str):
            raise _citation_invalid("引用缺少资料或段落")
        entry = allowed.get((resource_id, paragraph_id))
        if entry is None:
            raise _citation_invalid("引用不在本次提供的资料范围内")
        canonical.append(
            {
                "resourceId": entry.resource_id,
                "paragraphId": entry.paragraph_id,
                "textSha256": entry.text_sha256,
                "sourceName": entry.source_name,
                "page": entry.page,
            }
        )
    return canonical


def _citation_invalid(message: str) -> ApiError:
    return ApiError(message, code="learning_book_citation_invalid", status_code=422)


async def filter_book_citations(
    session: AsyncSession,
    user_id: str,
    project_id: str,
    citations: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Re-read each cited paragraph and hide text when it is no longer verified."""
    service = ResourceTextService(session)
    views: list[CitationView] = []
    for citation in citations:
        resource_id = str(citation.get("resourceId", ""))
        paragraph_id = str(citation.get("paragraphId", ""))
        expected_hash = str(citation.get("textSha256", ""))
        try:
            segment = await service.segment(user_id, resource_id, paragraph_id, project_id)
        except ResourceNotFound:
            views.append(
                CitationView(
                    resource_id=resource_id,
                    paragraph_id=paragraph_id,
                    text_sha256=expected_hash,
                    status="unavailable",
                    reason="资料已删除或移出项目",
                    quote="",
                    source_name="",
                    page=None,
                )
            )
            continue
        except ResourceUnreadable as error:
            views.append(
                CitationView(
                    resource_id=resource_id,
                    paragraph_id=paragraph_id,
                    text_sha256=expected_hash,
                    status="unavailable",
                    reason=error.message,
                    quote="",
                    source_name="",
                    page=None,
                )
            )
            continue
        if paragraph_hash(segment.text) != expected_hash:
            views.append(
                CitationView(
                    resource_id=resource_id,
                    paragraph_id=paragraph_id,
                    text_sha256=expected_hash,
                    status="changed",
                    reason="当前正文与生成时不同",
                    quote="",
                    source_name="",
                    page=None,
                )
            )
            continue
        views.append(
            CitationView(
                resource_id=resource_id,
                paragraph_id=paragraph_id,
                text_sha256=expected_hash,
                status="available",
                reason=None,
                quote=segment.text,
                source_name=segment.source_name,
                page=segment.page,
            )
        )
    return [view.as_dict() for view in views]


class LearningBookSourceService:
    """Selection changes for an outline draft."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def select_resources(
        self,
        user_id: str,
        book_id: str,
        project_id: str,
        resource_ids: list[str] | tuple[str, ...],
    ) -> LearningBookRow:
        row = await self._session.scalar(
            select(LearningBookRow).where(
                LearningBookRow.id == book_id,
                LearningBookRow.user_id == user_id,
                LearningBookRow.project_id == project_id,
            )
        )
        if row is None:
            raise ResourceNotFound("学习书不存在")
        if row.status != "outline_draft":
            raise Conflict(
                "大纲已确认，不能再修改所选资料。",
                code="learning_book_sources_locked",
            )
        active = await self._session.scalar(
            select(LearningBookGenerationRunRow).where(
                LearningBookGenerationRunRow.book_id == book_id,
                LearningBookGenerationRunRow.kind == "outline",
                LearningBookGenerationRunRow.status == "running",
            )
        )
        if active is not None and ensure_utc(active.lease_expires_at) > utc_now():
            raise Conflict(
                "大纲正在生成，不能修改所选资料。",
                code="learning_book_run_running",
            )
        unique_ids = list(dict.fromkeys(str(item) for item in resource_ids))
        service = ResourceTextService(self._session)
        unreadable: list[dict[str, str]] = []
        for resource_id in unique_ids:
            try:
                await service.load(user_id, resource_id, project_id)
            except ResourceUnreadable as error:
                unreadable.append(
                    {"resourceId": resource_id, "reason": error.reason, "message": error.message}
                )
            except ResourceNotFound:
                unreadable.append(
                    {"resourceId": resource_id, "reason": "not_found", "message": "资料不存在"}
                )
        if unreadable:
            raise ApiError(
                "所选资料中有无法阅读或不属于该项目的资料。",
                code="learning_book_sources_unreadable",
                status_code=422,
                details={"unreadable": unreadable},
            )
        if unique_ids and not tuple(unique_ids) == tuple(row.selected_resource_ids or ()):
            row.selected_resource_ids = unique_ids
            row.outline_stale = True
            row.outline_version = int(row.outline_version) + 1
            row.updated_at = next_updated_at(row.updated_at)
            await self._session.commit()
        return row
