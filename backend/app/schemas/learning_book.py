"""Learning-book HTTP contracts (camelCase)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "BookActiveRunResponse",
    "BookChapterSummaryResponse",
    "BookPendingPreviewResponse",
    "ChapterCitationResponse",
    "ChapterGenerateRequest",
    "ChapterReadResponse",
    "ChapterUpdateRequest",
    "LearningBookChapterViewResponse",
    "LearningBookCreateRequest",
    "LearningBookListResponse",
    "LearningBookResponse",
    "LearningBookSourcesRequest",
    "OutlineAddChapterRequest",
    "OutlineConfirmRequest",
    "OutlineGenerateRequest",
    "OutlineRenameChapterRequest",
    "OutlineReorderRequest",
    "PreviewConfirmRequest",
    "PreviewConfirmResponse",
    "PreviewViewResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]


class LearningBookCreateRequest(Schema):
    project_id: str
    goal: str = Field(max_length=500)
    selected_resource_ids: list[str] = Field(default_factory=list)


class LearningBookSourcesRequest(Schema):
    resource_ids: list[str] = Field(default_factory=list)


class BookChapterSummaryResponse(Schema):
    id: str
    position: int
    title: str
    status: str
    version: int
    has_content: bool


class BookActiveRunResponse(Schema):
    id: str
    kind: str
    status: str
    chapter_id: str | None
    lease_expires_at: IsoDatetime
    started_at: IsoDatetime


class BookPendingPreviewResponse(Schema):
    id: str
    chapter_id: str
    base_chapter_version: int
    stale_based: bool
    created_at: IsoDatetime


class LearningBookResponse(Schema):
    id: str
    project_id: str
    goal: str
    status: str
    outline_stale: bool
    selected_resource_ids: list[str]
    outline_version: int
    generation_epoch: int
    chapters: list[BookChapterSummaryResponse]
    active_run: BookActiveRunResponse | None
    pending_previews: list[BookPendingPreviewResponse]
    created_at: IsoDatetime
    updated_at: IsoDatetime


class LearningBookListResponse(Schema):
    items: list[LearningBookResponse]


class OutlineGenerateRequest(Schema):
    client_request_id: str = Field(max_length=100)
    expected_outline_version: int


class OutlineAddChapterRequest(Schema):
    title: str = Field(max_length=200)
    position: int = Field(default=0, ge=0)
    expected_outline_version: int


class OutlineRenameChapterRequest(Schema):
    title: str = Field(max_length=200)
    expected_outline_version: int


class OutlineReorderRequest(Schema):
    chapter_ids: list[str]
    expected_outline_version: int


class OutlineConfirmRequest(Schema):
    expected_outline_version: int


class ChapterGenerateRequest(Schema):
    client_request_id: str = Field(max_length=100)
    expected_chapter_version: int


class ChapterUpdateRequest(Schema):
    title: str | None = Field(default=None, max_length=200)
    content: str | None = None
    expected_chapter_version: int


class PreviewConfirmRequest(Schema):
    expected_chapter_version: int


class ChapterCitationResponse(Schema):
    resource_id: str
    paragraph_id: str
    text_sha256: str
    available: bool
    status: str
    reason: str | None
    quote: str
    source_name: str
    page: int | None


class PreviewViewResponse(Schema):
    id: str
    content: str
    base_chapter_version: int
    stale_based: bool
    status: str
    citations: list[ChapterCitationResponse]


class LearningBookChapterViewResponse(Schema):
    id: str
    book_id: str
    position: int
    title: str
    content: str
    status: str
    version: int
    citations: list[ChapterCitationResponse]
    pending_preview: PreviewViewResponse | None
    active_run: BookActiveRunResponse | None


class ChapterReadResponse(Schema):
    chapter: LearningBookChapterViewResponse


class PreviewConfirmResponse(Schema):
    preview_id: str
    chapter_version: int
    result_digest: str
    replayed: bool


def citation_response(value: dict[str, Any]) -> ChapterCitationResponse:
    return ChapterCitationResponse(
        resource_id=str(value.get("resourceId", "")),
        paragraph_id=str(value.get("paragraphId", "")),
        text_sha256=str(value.get("textSha256", "")),
        available=bool(value.get("available", False)),
        status=str(value.get("status", "unavailable")),
        reason=value.get("reason"),
        quote=str(value.get("quote", "")),
        source_name=str(value.get("sourceName", "")),
        page=value.get("page") if isinstance(value.get("page"), int) else None,
    )
