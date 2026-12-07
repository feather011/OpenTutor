"""Fetch and validate public learning-source files.

The byte transport and public-address policy live in
``safe_public_transport`` / ``safe_public_policy``. This module keeps the file
facade used by learning-path imports and the existing validation contract.
"""

from __future__ import annotations

import hashlib
import re
import unicodedata
from dataclasses import dataclass
from email.message import Message
from urllib.parse import unquote, urlsplit

from pypdf import PdfReader

from app.domain.public_connection import ConnectionFactory, open_public_connection
from app.domain.resources import MAX_RESOURCE_FILE_BYTES
from app.domain.safe_public_policy import (
    ParsedPublicUrl,
    PublicFetchFailure,
    is_public_address,
    parse_public_url,
    validate_candidate_link,
)
from app.domain.safe_public_transport import fetch_public_bytes

__all__ = [
    "FetchedPublicFile",
    "PublicFetchFailure",
    "fetch_public_file",
    "sanitize_filename",
    "validate_candidate_link",
    "validate_file_content",
]

_SUPPORTED_SUFFIXES = {".pdf", ".txt", ".md", ".markdown"}
_MIME_SUFFIX = {
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/x-markdown": ".md",
    "application/markdown": ".md",
}
_FILE_ACCEPT = (
    "application/pdf, text/plain, text/markdown, text/x-markdown, "
    "application/markdown, application/octet-stream"
)
_is_public = is_public_address
_parse_url = parse_public_url


@dataclass(frozen=True)
class FetchedPublicFile:
    requested_url: str
    resolved_url: str
    filename: str
    content_type: str
    content: bytes
    sha256: str


def sanitize_filename(value: str, *, fallback: str = "learning-resource") -> str:
    """Return a safe portable basename with control/path characters removed."""
    normalized = unicodedata.normalize("NFKC", value).replace("\\", "/")
    basename = normalized.rsplit("/", 1)[-1]
    basename = "".join(char for char in basename if ord(char) >= 0x20 and ord(char) != 0x7F)
    basename = basename.replace(":", "_").strip(" .")
    basename = re.sub(r"\s+", " ", basename)
    if not basename or basename in {".", ".."}:
        basename = fallback
    if len(basename) > 120:
        extension = ""
        if "." in basename and not basename.startswith("."):
            possible_extension = "." + basename.rsplit(".", 1)[-1]
            if len(possible_extension) <= 20:
                extension = possible_extension
        basename = basename[: 120 - len(extension)].rstrip(" .") + extension
    basename = basename.rstrip(" .") or fallback
    return basename


def _filename_from_headers(headers: dict[str, str], final_url: ParsedPublicUrl) -> str:
    disposition = headers.get("content-disposition", "")
    message = Message()
    if disposition:
        message["content-disposition"] = disposition
    supplied = message.get_filename()
    path_name = unquote(urlsplit(final_url.url).path.rsplit("/", 1)[-1])
    candidate = sanitize_filename(str(supplied or path_name or ""))
    suffix = candidate.rsplit(".", 1)[-1].lower() if "." in candidate else ""
    content_type = headers.get("content-type", "").split(";", 1)[0].strip().lower()
    expected = _MIME_SUFFIX.get(content_type)
    if f".{suffix}" not in _SUPPORTED_SUFFIXES and expected:
        candidate = f"{candidate}{expected}"
    elif f".{suffix}" not in _SUPPORTED_SUFFIXES:
        raise PublicFetchFailure("unsupported_format", "只支持 PDF、UTF-8 TXT 或 Markdown 文件")
    return sanitize_filename(candidate)


def _validate_content(filename: str, content_type: str, content: bytes) -> tuple[str, str]:
    if len(content) > MAX_RESOURCE_FILE_BYTES:
        raise PublicFetchFailure("too_large", "来源文件超过 10 MB 上限")
    safe_name = sanitize_filename(filename)
    suffix = "." + safe_name.rsplit(".", 1)[-1].lower() if "." in safe_name else ""
    mime = content_type.split(";", 1)[0].strip().lower()
    sample = content[:512].lstrip().lower()
    if mime == "text/html" or sample.startswith((b"<!doctype html", b"<html", b"<head", b"<body")):
        raise PublicFetchFailure("unsupported_format", "网页正文暂不能通过文件导入，请使用添加网页")
    if suffix not in _SUPPORTED_SUFFIXES:
        raise PublicFetchFailure("unsupported_format", "只支持 PDF、UTF-8 TXT 或 Markdown 文件")
    if suffix == ".pdf":
        if not content.startswith(b"%PDF-") or mime in {"text/plain", "text/html"}:
            raise PublicFetchFailure("invalid_content", "PDF 扩展名、类型与文件内容不匹配")
        try:
            from io import BytesIO

            reader = PdfReader(BytesIO(content), strict=False)
            if reader.is_encrypted:
                raise PublicFetchFailure("pdf_encrypted", "加密 PDF 暂不能导入")
            text_chars = 0
            for page in reader.pages[:200]:
                text_chars += len(page.extract_text() or "")
                if text_chars >= 400_000:
                    break
        except PublicFetchFailure:
            raise
        except Exception as exc:
            raise PublicFetchFailure("pdf_invalid", "PDF 文件损坏或无法解析") from exc
        if text_chars == 0:
            raise PublicFetchFailure("pdf_no_text", "PDF 没有可提取文本，扫描件暂不能导入")
        return safe_name, "application/pdf"

    if mime not in {
        "text/plain",
        "text/markdown",
        "text/x-markdown",
        "application/markdown",
        "application/octet-stream",
        "",
    }:
        raise PublicFetchFailure("invalid_content", "文本文件的媒体类型不受支持")
    if content.startswith(b"%PDF-"):
        raise PublicFetchFailure("invalid_content", "文本扩展名与 PDF 文件内容不匹配")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise PublicFetchFailure("not_utf8", "文本文件不是 UTF-8 编码") from None
    if "\x00" in text or not text.strip():
        raise PublicFetchFailure("invalid_content", "文本文件为空或包含二进制内容")
    return safe_name, "text/markdown" if suffix in {".md", ".markdown"} else "text/plain"


def validate_file_content(filename: str, content_type: str, content: bytes) -> tuple[str, str, str]:
    """Validate an uploaded file, returning its cleaned filename, MIME and digest."""
    safe_name, safe_type = _validate_content(filename, content_type, content)
    return safe_name, safe_type, hashlib.sha256(content).hexdigest()


async def fetch_public_file(
    url: str, *, connection_factory: ConnectionFactory = open_public_connection
) -> FetchedPublicFile:
    """Fetch a public PDF/TXT/Markdown file with fixed-IP connections."""
    response = await fetch_public_bytes(
        url,
        connection_factory=connection_factory,
        max_bytes=MAX_RESOURCE_FILE_BYTES,
        accept=_FILE_ACCEPT,
        user_agent="OpenTutor-LearningPath/1.0",
    )
    final_url = parse_public_url(response.resolved_url)
    filename = _filename_from_headers(response.headers, final_url)
    content_type = response.headers.get("content-type", "application/octet-stream")
    safe_name, safe_type = _validate_content(filename, content_type, response.body)
    return FetchedPublicFile(
        requested_url=response.requested_url,
        resolved_url=response.resolved_url,
        filename=safe_name,
        content_type=safe_type,
        content=response.body,
        sha256=hashlib.sha256(response.body).hexdigest(),
    )
