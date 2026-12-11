"""Decode and extract article text from a safely fetched HTML document.

The input is untrusted data. This module never renders HTML, executes scripts,
loads subresources or lets page text change agent permissions. Extraction is
bounded and returns only the plain-text prefix that would be saved.
"""

from __future__ import annotations

import asyncio
import codecs
import hashlib
import html as html_module
import importlib.metadata
import re
import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import urlsplit

from charset_normalizer import from_bytes, is_binary

from app.domain.public_connection import ConnectionFactory, open_public_connection
from app.domain.resource_text import (
    WebCoverage,
    _split_paragraphs_with_continuation,
    join_paragraph_chunks,
)
from app.domain.safe_public_policy import PublicFetchFailure
from app.domain.safe_public_transport import fetch_public_bytes

__all__ = [
    "EXTRACTION_TIMEOUT_SECONDS",
    "MAX_DETECTOR_CHAOS",
    "MAX_HTML_BYTES",
    "MAX_WEB_PARAGRAPHS",
    "MAX_WEB_TEXT_CHARS",
    "WebCoverage",
    "WebDocument",
    "decode_html",
    "extract_web_article",
    "fetch_web_document",
]

MAX_HTML_BYTES = 10 * 1024 * 1024
MAX_WEB_TEXT_CHARS = 400_000
MAX_WEB_PARAGRAPHS = 5_000
EXCERPT_CHARS = 500
#: A detector result is usable only when it is the sole plausible candidate and
#: its chaos score is low. This deliberately rejects short ambiguous samples.
MAX_DETECTOR_CHAOS = 5.0
#: Decode + extract runs off the event loop and has its own request deadline.
EXTRACTION_TIMEOUT_SECONDS = 5.0
#: Bounds both running and queued extraction work. A timed-out worker keeps its
#: slot until the Python thread actually finishes; it cannot be killed.
MAX_IN_FLIGHT_EXTRACTIONS = 4
_EXTRACTION_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="web-extract")
_EXTRACTION_SLOTS = threading.BoundedSemaphore(MAX_IN_FLIGHT_EXTRACTIONS)
_HTML_TYPES = {"text/html", "application/xhtml+xml"}
_META_TAG = re.compile(rb"<meta\b[^>]*>", re.IGNORECASE)
_CHARSET_IN_TAG = re.compile(rb"charset\s*=\s*[\"']?\s*([a-zA-Z0-9._:-]+)", re.IGNORECASE)
_ENTITY_DECL = re.compile(r"<!ENTITY", re.IGNORECASE)
_EXTERNAL_DTD = re.compile(r"<!DOCTYPE[^>]*(?:SYSTEM|PUBLIC)", re.IGNORECASE)
_TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
_TAG = re.compile(r"<[^>]+>")
_UTF16_FAMILY = {"utf-16", "utf-16-le", "utf-16-be"}
_UTF8_FAMILY = {"utf-8", "utf-8-sig"}

WebTruncationReason = Literal["char_limit", "paragraph_limit"]


@dataclass(frozen=True)
class WebDocument:
    requested_url: str
    resolved_url: str
    title: str
    source_name: str
    charset: str
    content_type: str
    text: str
    excerpt: str
    text_bytes: int
    html_sha256: str
    text_sha256: str
    extractor_version: str
    fetched_at: datetime
    coverage: WebCoverage


@dataclass(frozen=True)
class WebArticle:
    title: str
    text: str
    paragraphs: tuple[str, ...]
    truncated: bool
    truncation_reason: WebTruncationReason | None


def _declared_charset(content_type: str) -> str:
    for part in content_type.split(";")[1:]:
        key, _, value = part.strip().partition("=")
        if key.lower() == "charset":
            return value.strip("\"' ").lower()
    return ""


def _canonical_charset(value: str) -> str:
    try:
        return codecs.lookup(value).name
    except LookupError:
        raise PublicFetchFailure("html_undecodable", "网页声明了无效的字符编码") from None


def _same_charset(left: str, right: str) -> bool:
    if left == right:
        return True
    if left in _UTF16_FAMILY and right in _UTF16_FAMILY:
        return True
    return left in _UTF8_FAMILY and right in _UTF8_FAMILY


def _bom_charset(body: bytes) -> tuple[str, str] | None:
    if body.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig", "utf-8"
    if body.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16", "utf-16"
    return None


def _meta_charsets(body: bytes) -> set[str]:
    found: set[str] = set()
    for tag in _META_TAG.findall(body[:4096]):
        match = _CHARSET_IN_TAG.search(tag)
        if match is not None:
            value = match.group(1).decode("ascii", errors="ignore").lower()
            if value:
                found.add(_canonical_charset(value))
    return found


def _decode_strict(body: bytes, codec: str, canonical: str) -> tuple[str, str]:
    try:
        text = body.decode(codec)
    except (LookupError, UnicodeDecodeError):
        raise PublicFetchFailure("html_undecodable", "网页编码无法解码正文") from None
    if "\x00" in text or "�" in text or not text.strip():
        raise PublicFetchFailure("html_undecodable", "网页编码无法解码正文")
    return text, canonical


def _detect_charset(body: bytes) -> tuple[str, str]:
    if is_binary(body):
        raise PublicFetchFailure("html_undecodable", "网页内容不是可解码的文本")
    matches = list(from_bytes(body))
    if not matches:
        raise PublicFetchFailure("html_undecodable", "网页编码无法识别")
    best = matches[0]
    if best.encoding is None or best.percent_chaos > MAX_DETECTOR_CHAOS:
        raise PublicFetchFailure("html_undecodable", "网页编码无法可靠识别")
    if len(matches) > 1 and matches[1].percent_chaos <= MAX_DETECTOR_CHAOS:
        raise PublicFetchFailure("html_undecodable", "网页编码存在多个可信候选")
    canonical = _canonical_charset(best.encoding)
    return _decode_strict(body, canonical, canonical)


def decode_html(body: bytes, content_type: str) -> tuple[str, str]:
    """Decode with an explicit precedence and fail closed on conflicts.

    BOM > HTTP charset > meta charset. A declared encoding is authoritative: if
    it is invalid or cannot decode the body, the request fails instead of
    guessing another encoding. Only an undeclared document may use UTF-8 strict
    decoding or a single unambiguous detector result.
    """
    header = _declared_charset(content_type)
    header_canonical = _canonical_charset(header) if header else ""
    meta_values = _meta_charsets(body)
    if len(meta_values) > 1:
        raise PublicFetchFailure("html_charset_conflict", "网页包含多个冲突的字符编码声明")
    meta_canonical = next(iter(meta_values)) if meta_values else ""

    if header_canonical and meta_canonical and not _same_charset(header_canonical, meta_canonical):
        raise PublicFetchFailure("html_charset_conflict", "HTTP 与网页的字符编码声明冲突")

    bom = _bom_charset(body)
    if bom is not None:
        codec, bom_canonical = bom
        declared = header_canonical or meta_canonical
        if declared and not _same_charset(bom_canonical, declared):
            raise PublicFetchFailure("html_charset_conflict", "BOM 与字符编码声明冲突")
        return _decode_strict(body, codec, bom_canonical)

    if header_canonical:
        return _decode_strict(body, header_canonical, header_canonical)
    if meta_canonical:
        return _decode_strict(body, meta_canonical, meta_canonical)

    try:
        return _decode_strict(body, "utf-8", "utf-8")
    except PublicFetchFailure:
        return _detect_charset(body)


def _title_fallback(html: str) -> str:
    match = _TITLE.search(html)
    if match is None:
        return ""
    value = html_module.unescape(_TAG.sub(" ", match.group(1)))
    return " ".join(value.split())[:200]


def _normalized_blocks(raw: str) -> list[str]:
    blocks: list[str] = []
    for line in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        block = " ".join(line.split())
        if block:
            blocks.append(block)
    return blocks


def extract_web_article(html: str) -> WebArticle:
    """Extract a bounded, plain-text article prefix from decoded HTML."""
    if _ENTITY_DECL.search(html) or _EXTERNAL_DTD.search(html):
        raise PublicFetchFailure("html_entities_rejected", "网页包含不允许的外部实体声明")
    try:
        import trafilatura
    except ImportError:
        raise PublicFetchFailure("extractor_unavailable", "网页正文提取组件不可用") from None

    try:
        metadata = trafilatura.extract_metadata(html)
        raw = trafilatura.extract(
            html,
            include_comments=False,
            include_tables=True,
            include_links=False,
            include_images=False,
            favor_precision=True,
        )
    except Exception:
        raise PublicFetchFailure("extractor_failed", "网页正文提取失败") from None
    blocks = _normalized_blocks(raw or "")
    if not blocks:
        raise PublicFetchFailure("no_article", "未能从网页提取正文")
    body = "\n\n".join(blocks)
    truncated = False
    reason: WebTruncationReason | None = None
    if len(body) > MAX_WEB_TEXT_CHARS:
        body = body[:MAX_WEB_TEXT_CHARS]
        truncated = True
        reason = "char_limit"
    paragraphs, continues, paragraph_truncated = _split_paragraphs_with_continuation(body)
    if len(paragraphs) > MAX_WEB_PARAGRAPHS:
        paragraphs = paragraphs[:MAX_WEB_PARAGRAPHS]
        continues = continues[:MAX_WEB_PARAGRAPHS]
        paragraph_truncated = True
    if paragraph_truncated:
        truncated = True
        reason = reason or "paragraph_limit"
    # Keep hard-cut chunks adjacent so re-splitting the stored text restores the
    # same paragraph ids and continuation flags.
    text = join_paragraph_chunks(paragraphs, continues)
    title = (getattr(metadata, "title", None) or "").strip() or _title_fallback(html)
    return WebArticle(
        title=title[:200],
        text=text,
        paragraphs=tuple(paragraphs),
        truncated=truncated,
        truncation_reason=reason,
    )


def _extractor_version() -> str:
    try:
        version = importlib.metadata.version("trafilatura")
    except importlib.metadata.PackageNotFoundError:
        version = "missing"
    return f"trafilatura-{version}"


def _decode_and_extract(body: bytes, content_type: str) -> tuple[str, WebArticle]:
    decoded, charset = decode_html(body, content_type)
    return charset, extract_web_article(decoded)


def _decode_and_extract_guarded(
    body: bytes, content_type: str, slots: threading.BoundedSemaphore
) -> tuple[str, WebArticle]:
    """Release the admission slot only when the worker thread really ends."""
    try:
        return _decode_and_extract(body, content_type)
    finally:
        slots.release()


def _consume_extraction_result(future: asyncio.Future[tuple[str, WebArticle]]) -> None:
    """A timed-out extraction still needs its exception retrieved."""
    try:
        if not future.cancelled():
            future.exception()
    except BaseException:
        pass


async def fetch_web_document(
    url: str, *, connection_factory: ConnectionFactory = open_public_connection
) -> WebDocument:
    """Fetch one public HTML document, decode it and extract its article prefix."""
    slots = _EXTRACTION_SLOTS
    if not slots.acquire(blocking=False):
        raise PublicFetchFailure("html_extraction_busy", "网页正文提取繁忙，请稍后重试")
    try:
        response = await fetch_public_bytes(
            url,
            connection_factory=connection_factory,
            max_bytes=MAX_HTML_BYTES,
            accept="text/html, application/xhtml+xml",
            accept_content_type=lambda content_type: content_type in _HTML_TYPES,
            content_type_error=("unsupported_content_type", "来源不是可读取的网页"),
        )
    except BaseException:
        slots.release()
        raise
    loop = asyncio.get_running_loop()
    try:
        future = loop.run_in_executor(
            _EXTRACTION_EXECUTOR,
            _decode_and_extract_guarded,
            response.body,
            response.headers.get("content-type", ""),
            slots,
        )
    except BaseException:
        slots.release()
        raise
    future.add_done_callback(_consume_extraction_result)
    try:
        charset, article = await asyncio.wait_for(
            asyncio.shield(future), timeout=EXTRACTION_TIMEOUT_SECONDS
        )
    except TimeoutError:
        raise PublicFetchFailure("html_extraction_timeout", "网页正文提取超时") from None
    host = urlsplit(response.resolved_url).hostname or ""
    excerpt = "\n\n".join(article.paragraphs[:3])[:EXCERPT_CHARS]
    return WebDocument(
        requested_url=response.requested_url,
        resolved_url=response.resolved_url,
        title=(article.title or host or "网页资料")[:200],
        source_name=host,
        charset=charset,
        content_type=response.headers.get("content-type", "text/html"),
        text=article.text,
        excerpt=excerpt,
        text_bytes=len(article.text.encode("utf-8")),
        html_sha256=hashlib.sha256(response.body).hexdigest(),
        text_sha256=hashlib.sha256(article.text.encode("utf-8")).hexdigest(),
        extractor_version=_extractor_version(),
        fetched_at=datetime.now(UTC),
        coverage=WebCoverage(
            html_bytes=len(response.body),
            text_chars=len(article.text),
            paragraph_count=len(article.paragraphs),
            character_limit=MAX_WEB_TEXT_CHARS,
            paragraph_limit=MAX_WEB_PARAGRAPHS,
            truncated=article.truncated,
            truncation_reason=article.truncation_reason,
        ),
    )
