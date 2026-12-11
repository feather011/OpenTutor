"""资源的 HTTP 契约。

字段名与前端 `Resource` 类型一一对应（camelCase）。

两点约定：

1. **请求不设枚举约束**：`type` / `summary_basis` 由领域层校验并给出统一中文提示，
   而不是让 pydantic 抛英文的 `Input should be ...`。响应模型仍用字面量，保证契约。
2. **`sourceLocation` 只在该资源确实有章节或页码时出现**——没有来源信息时字段整体省略，
   界面因此能区分"没有可靠来源"与"来源为第 0 页"。
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import Field, PlainSerializer

from app.core.time import to_iso
from app.schemas.base import Schema

__all__ = [
    "ResourceCreateRequest",
    "ResourceFileSchema",
    "ResourceLocationSchema",
    "ResourceParagraphResponse",
    "ResourceResponse",
    "ResourceSegmentResponse",
    "ResourceTextResponse",
    "ResourceUpdateRequest",
    "WebCoverageResponse",
    "WebPreviewCreateRequest",
    "WebPreviewItemResponse",
    "WebPreviewListResponse",
    "WebSnapshotResponse",
]

IsoDatetime = Annotated[
    datetime,
    PlainSerializer(to_iso, return_type=str, when_used="json"),
]

ResourceTypeName = Literal["document", "paper", "video", "web", "note"]
SummaryBasisName = Literal["recorded", "estimated", "mock", "none"]


class ResourceLocationSchema(Schema):
    """来源位置。两项都可能缺省。"""

    chapter: str | None = None
    page: int | None = None


class ResourceParagraphResponse(Schema):
    paragraph_id: str
    text: str
    page: int | None = None
    #: True when the server hard-cut this paragraph at its character limit and
    #: the next paragraph continues it. Clients must join on this flag, not on
    #: text length (the cut counts code points, not UTF-16 units).
    continues: bool = False


class ResourceSegmentResponse(Schema):
    """A verified paragraph of an imported text/PDF resource.

    Derived from the stored bytes/page order, so the client can compare its
    citation quote against `text` and tell the learner when the source changed.
    """

    resource_id: str
    resource_title: str
    paragraph_id: str
    text: str
    source_name: str
    page: int | None = None


class PdfCoverageResponse(Schema):
    page_count: int
    pages_processed: int
    text_chars: int
    truncated: bool
    truncation_reason: str | None = None


class WebCoverageResponse(Schema):
    html_bytes: int
    text_chars: int
    paragraph_count: int
    character_limit: int
    paragraph_limit: int
    truncated: bool
    truncation_reason: str | None = None


class ResourceTextResponse(Schema):
    """Whole readable text in source order, with optional PDF page metadata."""

    resource_id: str
    resource_title: str
    source_name: str
    kind: Literal["text", "pdf", "web"]
    paragraphs: list[ResourceParagraphResponse]
    page_count: int | None = None
    truncated: bool
    coverage: PdfCoverageResponse | None = None
    web_coverage: WebCoverageResponse | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class ResourceCreateRequest(Schema):
    """创建资源。只有标题必填，其余取中性默认值。"""

    title: str
    type: str = "document"
    category: str = ""
    source_name: str = ""
    source_url: str | None = None
    source_chapter: str | None = None
    source_page: int | None = None
    model_summary: str = ""
    source_excerpt: str | None = None
    summary_basis: str = "none"
    keywords: list[str] = Field(default_factory=list)
    project_ids: list[str] = Field(default_factory=list)


class ResourceUpdateRequest(Schema):
    """更新资源。

    未提供的字段保持原值；**提供空字符串表示清空该可选字段**。
    `projectIds` 特殊：提供即**全量替换**关联，提供空数组表示解除全部关联，不提供则不变。
    """

    title: str | None = None
    type: str | None = None
    category: str | None = None
    source_name: str | None = None
    source_url: str | None = None
    source_chapter: str | None = None
    source_page: int | None = None
    model_summary: str | None = None
    source_excerpt: str | None = None
    summary_basis: str | None = None
    keywords: list[str] | None = None
    project_ids: list[str] | None = None


class ResourceFileSchema(Schema):
    name: str
    size_bytes: int


class WebSnapshotResponse(Schema):
    """Provenance of a confirmed webpage snapshot; never the full text."""

    requested_url: str
    resolved_url: str
    fetched_at: IsoDatetime
    content_type: str
    charset: str
    extractor_version: str
    text_chars: int
    text_bytes: int
    truncated: bool
    truncation_reason: str | None = None


class ResourceResponse(Schema):
    """资源的响应体。"""

    id: str
    title: str
    type: ResourceTypeName
    category: str
    source_name: str
    source_url: str | None = None
    updated_at: IsoDatetime
    project_ids: list[str]
    #: 只在确实有章节或页码时出现。
    source_location: ResourceLocationSchema | None = None
    model_summary: str
    source_excerpt: str | None = None
    summary_basis: SummaryBasisName
    keywords: list[str]
    file: ResourceFileSchema | None = Field(default=None, exclude_if=lambda value: value is None)
    web_snapshot: WebSnapshotResponse | None = Field(
        default=None, exclude_if=lambda value: value is None
    )


class WebPreviewCreateRequest(Schema):
    """Request one webpage preview; no formal resource is created."""

    url: str = Field(min_length=1, max_length=2048)
    project_id: str | None = Field(default=None, min_length=1, max_length=36)


class WebPreviewItemResponse(Schema):
    """Candidate metadata; `text` appears only when reopening one preview."""

    candidate_id: str
    status: str
    project_id: str | None = None
    title: str
    source_name: str
    requested_url: str
    resolved_url: str
    excerpt: str
    text: str | None = Field(default=None, exclude_if=lambda value: value is None)
    text_bytes: int
    text_chars: int
    paragraph_count: int
    truncated: bool
    truncation_reason: str | None = None
    coverage: dict[str, Any]
    fetched_at: IsoDatetime
    expires_at: IsoDatetime
    created_at: IsoDatetime
    resource_id: str | None = None


class WebPreviewListResponse(Schema):
    items: list[WebPreviewItemResponse]
