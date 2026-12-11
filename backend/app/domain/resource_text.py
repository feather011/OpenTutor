"""Deterministic text extraction and citations for imported resources.

TXT/Markdown and text PDFs are readable. Paragraph ids are derived from the
stored bytes/page order, so citations remain stable and verifiable. PDF page
numbers are the file's physical 1-based pages; nothing here guesses printed
page labels, fabricates text, runs OCR, or extracts beyond the declared limits.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.core.errors import ApiError, ResourceNotFound
from app.domain.resources import Resource, ResourceService
from app.models.web_import import ResourceWebSnapshotRow

__all__ = [
    "MAX_PARAGRAPHS",
    "MAX_PARAGRAPH_CHARS",
    "MAX_PDF_PAGES",
    "MAX_PDF_TEXT_CHARS",
    "PdfCoverage",
    "ResourceSegment",
    "ResourceText",
    "ResourceTextService",
    "ResourceUnreadable",
    "WebCoverage",
    "paragraphs_from_content",
]

MAX_PARAGRAPH_CHARS = 2000
MAX_PARAGRAPHS = 5000
MAX_EXCERPT_BYTES = 16384
MAX_PDF_PAGES = 200
MAX_PDF_TEXT_CHARS = 400_000
_READABLE_SUFFIXES = (".txt", ".md", ".markdown", ".pdf")


class ResourceUnreadable(ApiError):
    """The resource exists but has no extractable text.

    It is an ``ApiError`` so the HTTP layer reports the same reason the mentor
    tool reports, without a second mapping table. The original file stays
    downloadable: unreadable is not missing.
    """

    status_code = 422
    code = "resource_unreadable"

    def __init__(self, reason: str, message: str, *, coverage: PdfCoverage | None = None) -> None:
        details: dict[str, object] = {"reason": reason}
        if coverage is not None:
            details["coverage"] = coverage.as_dict()
        super().__init__(message, details=details)
        self.reason = reason


@dataclass(frozen=True)
class PdfCoverage:
    page_count: int
    pages_processed: int
    text_chars: int
    truncated: bool
    truncation_reason: Literal["page_limit", "char_limit", "paragraph_limit"] | None

    def as_dict(self) -> dict[str, object]:
        return {
            "pageCount": self.page_count,
            "pagesProcessed": self.pages_processed,
            "textChars": self.text_chars,
            "truncated": self.truncated,
            "truncationReason": self.truncation_reason,
        }


@dataclass(frozen=True)
class WebCoverage:
    html_bytes: int
    text_chars: int
    paragraph_count: int
    character_limit: int
    paragraph_limit: int
    truncated: bool
    truncation_reason: Literal["char_limit", "paragraph_limit"] | None

    def as_dict(self) -> dict[str, object]:
        return {
            "htmlBytes": self.html_bytes,
            "textChars": self.text_chars,
            "paragraphCount": self.paragraph_count,
            "characterLimit": self.character_limit,
            "paragraphLimit": self.paragraph_limit,
            "truncated": self.truncated,
            "truncationReason": self.truncation_reason,
        }


@dataclass(frozen=True)
class ResourceSegment:
    resource_id: str
    resource_title: str
    paragraph_id: str
    text: str
    source_name: str
    page: int | None = None


@dataclass(frozen=True)
class ResourceText:
    resource_id: str
    title: str
    source_name: str
    paragraphs: tuple[str, ...]
    truncated: bool
    kind: Literal["text", "pdf", "web"] = "text"
    paragraph_pages: tuple[int | None, ...] = ()
    #: True when a paragraph was hard-cut at ``MAX_PARAGRAPH_CHARS`` and its next
    #: paragraph continues the same source paragraph. Clients must not infer this
    #: from text length: the cut counts code points, while JavaScript counts UTF-16
    #: units, and a natural 2000-character paragraph is not a cut.
    paragraph_continues: tuple[bool, ...] = ()
    page_count: int | None = None
    coverage: PdfCoverage | None = None
    web_coverage: WebCoverage | None = None


def paragraphs_from_content(content: bytes, content_type: str) -> tuple[str, ...]:
    """Extract paragraph text from already-validated draft content.

    This is the draft-candidate counterpart of ``ResourceTextService.load``.
    It performs the same deterministic paragraph split and PDF parsing without
    creating a ``resources`` row or a ``resource_files`` row.
    """
    if "pdf" in content_type.lower() or content.startswith(b"%PDF-"):
        return _load_pdf(content).paragraphs
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ResourceUnreadable("not_utf8", "文本不是有效 UTF-8") from exc
    paragraphs, _ = _split_paragraphs(text)
    return tuple(paragraphs)


def _split_paragraphs_with_continuation(
    text: str,
) -> tuple[list[str], list[bool], bool]:
    """Split text into paragraph chunks and record which chunks were hard-cut.

    ``continues[index]`` is true when chunk ``index`` was cut at
    ``MAX_PARAGRAPH_CHARS`` and chunk ``index + 1`` is its direct continuation.
    The flag travels over the API so clients can rejoin chunks without guessing
    from character counts.
    """
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    chunks: list[str] = []
    continues: list[bool] = []
    for raw in re.split(r"\n\s*\n", normalized):
        paragraph = raw.strip()
        if not paragraph:
            continue
        pieces = [
            paragraph[offset : offset + MAX_PARAGRAPH_CHARS]
            for offset in range(0, len(paragraph), MAX_PARAGRAPH_CHARS)
        ]
        for position, piece in enumerate(pieces):
            chunks.append(piece)
            continues.append(position + 1 < len(pieces))
    truncated = len(chunks) > MAX_PARAGRAPHS
    return chunks[:MAX_PARAGRAPHS], continues[:MAX_PARAGRAPHS], truncated


def _split_paragraphs(text: str) -> tuple[list[str], bool]:
    """Backward-compatible split used where paragraph boundaries alone are enough."""
    chunks, _, truncated = _split_paragraphs_with_continuation(text)
    return chunks, truncated


def join_paragraph_chunks(
    chunks: list[str] | tuple[str, ...], continues: list[bool] | tuple[bool, ...]
) -> str:
    """Rebuild source text, dropping the separator where a chunk was hard-cut."""
    parts: list[str] = []
    for index, chunk in enumerate(chunks):
        if index > 0:
            parts.append("" if index - 1 < len(continues) and continues[index - 1] else "\n\n")
        parts.append(chunk)
    return "".join(parts)


def _pdf_reader(content: bytes):  # type: ignore[no-untyped-def]
    from pypdf import PdfReader

    if not content.startswith(b"%PDF-"):
        raise ResourceUnreadable("pdf_invalid", "PDF 文件内容无效")
    try:
        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted and reader.decrypt("") == 0:
            raise ResourceUnreadable("pdf_encrypted", "PDF 已加密，无法提取正文")
        return reader
    except ResourceUnreadable:
        raise
    except Exception:
        raise ResourceUnreadable("pdf_invalid", "PDF 文件无法解析") from None


def _load_pdf(content: bytes) -> ResourceText:
    reader = _pdf_reader(content)
    try:
        page_count = len(reader.pages)
    except Exception:
        raise ResourceUnreadable("pdf_invalid", "PDF 文件无法解析") from None

    paragraphs: list[str] = []
    pages: list[int | None] = []
    continues: list[bool] = []
    text_chars = 0
    pages_processed = 0
    reason: Literal["page_limit", "char_limit", "paragraph_limit"] | None = None
    page_limit = min(page_count, MAX_PDF_PAGES)

    for index in range(page_limit):
        if text_chars >= MAX_PDF_TEXT_CHARS:
            reason = "char_limit"
            break
        try:
            page_text = reader.pages[index].extract_text() or ""
        except Exception:
            raise ResourceUnreadable("pdf_invalid", "PDF 文件无法解析") from None
        pages_processed += 1
        page_text = page_text.replace("\r\n", "\n").replace("\r", "\n")
        if page_text:
            remaining = MAX_PDF_TEXT_CHARS - text_chars
            if len(page_text) > remaining:
                page_text = page_text[:remaining]
                reason = "char_limit"
            chunks, chunk_continues, paragraph_truncated = _split_paragraphs_with_continuation(
                page_text
            )
            for chunk_index, paragraph in enumerate(chunks):
                if len(paragraphs) >= MAX_PARAGRAPHS:
                    reason = reason or "paragraph_limit"
                    break
                paragraphs.append(paragraph)
                pages.append(index + 1)
                continues.append(chunk_continues[chunk_index])
            if paragraph_truncated:
                reason = reason or "paragraph_limit"
            text_chars += len(page_text)
            if reason in {"char_limit", "paragraph_limit"}:
                break

    if pages_processed < page_count and reason is None:
        reason = "page_limit"
    truncated = reason is not None
    if not paragraphs:
        if reason is not None:
            raise ResourceUnreadable(
                "pdf_extraction_limited",
                f"仅处理了前 {pages_processed} / {page_count} 页，未发现可提取文本；请下载原件查看",
                coverage=PdfCoverage(
                    page_count=page_count,
                    pages_processed=pages_processed,
                    text_chars=text_chars,
                    truncated=True,
                    truncation_reason=reason,
                ),
            )
        raise ResourceUnreadable("pdf_no_text", "这份 PDF 没有可提取的文本，可能是扫描件")

    return ResourceText(
        resource_id="",
        title="",
        source_name="",
        paragraphs=tuple(paragraphs),
        truncated=truncated,
        kind="pdf",
        paragraph_pages=tuple(pages),
        paragraph_continues=tuple(continues),
        page_count=page_count,
        coverage=PdfCoverage(
            page_count=page_count,
            pages_processed=pages_processed,
            text_chars=text_chars,
            truncated=truncated,
            truncation_reason=reason,
        ),
    )


class ResourceTextService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        self._resources = ResourceService(session)

    async def load(
        self, user_id: str, resource_id: str, project_id: str | None = None
    ) -> ResourceText:
        resource: Resource = await self._resources.get(user_id, resource_id)
        if project_id is not None and project_id not in resource.project_ids:
            raise ResourceNotFound("原文件不存在")
        if resource.file is None:
            if resource.web_snapshot is not None:
                return await self._load_web_snapshot(resource)
            raise ResourceUnreadable("no_file", "该资源没有可读取的原文件")
        name = resource.file.name
        suffix = ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else ""
        if suffix not in _READABLE_SUFFIXES:
            raise ResourceUnreadable("unsupported_format", "当前只支持 TXT、Markdown 或 PDF 原文")
        try:
            file = await self._resources.get_file(user_id, resource_id)
        except ResourceNotFound:
            raise ResourceUnreadable("no_file", "该资源没有可读取的原文件") from None

        if suffix == ".pdf":
            text = _load_pdf(file.content)
            return ResourceText(
                resource_id=resource.id,
                title=resource.title,
                source_name=resource.source_name or name,
                paragraphs=text.paragraphs,
                truncated=text.truncated,
                kind="pdf",
                paragraph_pages=text.paragraph_pages,
                paragraph_continues=text.paragraph_continues,
                page_count=text.page_count,
                coverage=text.coverage,
            )

        if file.content.startswith(b"%PDF-"):
            raise ResourceUnreadable("unsupported_format", "PDF 文件请使用 .pdf 扩展名")
        try:
            decoded = file.content.decode("utf-8-sig")
        except UnicodeDecodeError:
            raise ResourceUnreadable("not_utf8", "原文件不是 UTF-8 文本") from None
        if "\0" in decoded:
            raise ResourceUnreadable("binary_content", "原文件不是普通文本")
        if not decoded.strip():
            raise ResourceUnreadable("empty_text", "原文件没有可阅读的文本")
        paragraphs, continues, truncated = _split_paragraphs_with_continuation(decoded)
        if not paragraphs:
            raise ResourceUnreadable("empty_text", "原文件没有可阅读的段落")
        return ResourceText(
            resource_id=resource.id,
            title=resource.title,
            source_name=resource.source_name or name,
            paragraphs=tuple(paragraphs),
            truncated=truncated,
            kind="text",
            paragraph_pages=tuple(None for _ in paragraphs),
            paragraph_continues=tuple(continues),
        )

    async def _load_web_snapshot(self, resource: Resource) -> ResourceText:
        row = await self._session.scalar(
            select(ResourceWebSnapshotRow)
            .options(undefer(ResourceWebSnapshotRow.text))
            .where(ResourceWebSnapshotRow.resource_id == resource.id)
        )
        if row is None:
            raise ResourceUnreadable("snapshot_missing", "网页快照正文不存在")
        if not row.text.strip():
            raise ResourceUnreadable("empty_text", "网页快照没有可阅读的文本")
        paragraphs, continues, split_truncated = _split_paragraphs_with_continuation(row.text)
        if not paragraphs:
            raise ResourceUnreadable("empty_text", "网页快照没有可阅读的段落")
        raw_coverage = row.coverage if isinstance(row.coverage, dict) else {}
        truncation_reason = raw_coverage.get("truncationReason")
        if split_truncated and not isinstance(truncation_reason, str):
            truncation_reason = "paragraph_limit"
        reason: Literal["char_limit", "paragraph_limit"] | None = None
        if truncation_reason in {"char_limit", "paragraph_limit"}:
            reason = truncation_reason
        web_coverage = WebCoverage(
            html_bytes=int(raw_coverage.get("htmlBytes") or 0),
            text_chars=len(row.text),
            paragraph_count=len(paragraphs),
            character_limit=int(raw_coverage.get("characterLimit") or 400_000),
            paragraph_limit=int(raw_coverage.get("paragraphLimit") or MAX_PARAGRAPHS),
            truncated=bool(raw_coverage.get("truncated")) or split_truncated,
            truncation_reason=reason,
        )
        return ResourceText(
            resource_id=resource.id,
            title=resource.title,
            source_name=resource.source_name or row.resolved_url,
            paragraphs=tuple(paragraphs),
            truncated=web_coverage.truncated,
            kind="web",
            paragraph_pages=tuple(None for _ in paragraphs),
            paragraph_continues=tuple(continues),
            web_coverage=web_coverage,
        )

    async def segments(
        self,
        user_id: str,
        resource_id: str,
        *,
        start: int = 0,
        count: int = 20,
        project_id: str | None = None,
    ) -> tuple[list[ResourceSegment], bool]:
        text = await self.load(user_id, resource_id, project_id)
        begin = max(0, start)
        selected = text.paragraphs[begin : begin + max(1, count)]
        segment_pages = text.paragraph_pages[begin : begin + max(1, count)]
        segments = [
            ResourceSegment(
                resource_id=text.resource_id,
                resource_title=text.title,
                paragraph_id=f"p{begin + offset}",
                text=paragraph,
                source_name=text.source_name,
                page=segment_pages[offset] if offset < len(segment_pages) else None,
            )
            for offset, paragraph in enumerate(selected)
        ]
        return segments, begin + len(selected) < len(text.paragraphs) or text.truncated

    async def segment(
        self, user_id: str, resource_id: str, paragraph_id: str, project_id: str | None = None
    ) -> ResourceSegment:
        if not re.fullmatch(r"p\d{1,6}", paragraph_id):
            raise ApiError("段落标识非法", code="invalid_segment", status_code=422)
        index = int(paragraph_id[1:])
        canonical_id = f"p{index}"
        if paragraph_id != canonical_id:
            raise ApiError("段落标识非法", code="invalid_segment", status_code=422)
        text = await self.load(user_id, resource_id, project_id)
        if index >= len(text.paragraphs):
            raise ResourceNotFound("段落不存在")
        return ResourceSegment(
            resource_id=text.resource_id,
            resource_title=text.title,
            paragraph_id=paragraph_id,
            text=text.paragraphs[index],
            source_name=text.source_name,
            page=text.paragraph_pages[index] if index < len(text.paragraph_pages) else None,
        )
