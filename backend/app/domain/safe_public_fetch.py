"""Fetch and validate public learning-source files without DNS rebinding gaps.

The HTTP connection is opened to an IP address that was already checked, while
TLS SNI and the HTTP Host header continue to use the original DNS name. A single
deadline covers DNS, redirects, headers and the complete response body.
"""

from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import re
import socket
import ssl
import unicodedata
from dataclasses import dataclass
from email.message import Message
from urllib.parse import parse_qsl, quote, unquote, urljoin, urlsplit, urlunsplit

from pypdf import PdfReader

from app.core.errors import InvalidInput
from app.domain.resources import MAX_RESOURCE_FILE_BYTES

__all__ = [
    "FetchedPublicFile",
    "PublicFetchFailure",
    "fetch_public_file",
    "sanitize_filename",
    "validate_candidate_link",
    "validate_file_content",
]

_MAX_REDIRECTS = 5
_MAX_HEADER_BYTES = 32 * 1024
_MAX_HEADER_LINES = 100
_TOTAL_TIMEOUT_SECONDS = 20.0
_READ_CHUNK_BYTES = 64 * 1024
_SUPPORTED_SUFFIXES = {".pdf", ".txt", ".md", ".markdown"}
_MIME_SUFFIX = {
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md",
    "text/x-markdown": ".md",
    "application/markdown": ".md",
}
_CREDENTIAL_QUERY_KEYS = {
    "access_token",
    "api_key",
    "apikey",
    "auth",
    "authorization",
    "key",
    "password",
    "passwd",
    "sig",
    "signature",
    "token",
}


class PublicFetchFailure(InvalidInput):
    """A candidate URL could not be safely fetched or imported."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message, details={"reason": reason})
        self.reason = reason


@dataclass(frozen=True)
class FetchedPublicFile:
    requested_url: str
    resolved_url: str
    filename: str
    content_type: str
    content: bytes
    sha256: str


@dataclass(frozen=True)
class _ParsedUrl:
    url: str
    scheme: str
    host: str
    port: int
    target: str
    host_header: str
    literal_ip: ipaddress.IPv4Address | ipaddress.IPv6Address | None


def _parse_url(value: str) -> _ParsedUrl:
    raw = value.strip()
    if not raw or len(raw) > 2048 or any(ord(char) < 0x20 or ord(char) == 0x7F for char in raw):
        raise PublicFetchFailure("invalid_url", "来源链接格式不合法")
    try:
        parts = urlsplit(raw)
        port = parts.port
    except ValueError:
        raise PublicFetchFailure("invalid_url", "来源链接格式不合法") from None
    if parts.scheme.lower() not in {"http", "https"} or not parts.hostname:
        raise PublicFetchFailure("invalid_url", "来源链接必须使用 HTTP 或 HTTPS")
    if parts.username is not None or parts.password is not None:
        raise PublicFetchFailure("invalid_url", "来源链接不能包含账号或密码")
    if any(
        key.casefold() in _CREDENTIAL_QUERY_KEYS or key.casefold().startswith(("x-amz-", "x-goog-"))
        for key, _ in parse_qsl(parts.query, keep_blank_values=True)
    ):
        raise PublicFetchFailure("invalid_url", "来源链接不能包含访问令牌或签名参数")
    scheme = parts.scheme.lower()
    port = port or (443 if scheme == "https" else 80)
    if port not in {80, 443}:
        raise PublicFetchFailure("invalid_url", "来源链接端口不受支持")

    raw_host = parts.hostname.rstrip(".")
    if "%" in raw_host:
        raise PublicFetchFailure("invalid_url", "来源链接不能包含带范围的 IP 地址")
    try:
        literal_ip = ipaddress.ip_address(raw_host)
        host = literal_ip.compressed
    except ValueError:
        try:
            host = raw_host.encode("idna").decode("ascii").lower()
        except UnicodeError:
            raise PublicFetchFailure("invalid_url", "来源域名格式不合法") from None
        labels = host.split(".")
        if (
            len(host) > 253
            or not host
            or any(
                not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels
            )
        ):
            raise PublicFetchFailure("invalid_url", "来源域名格式不合法") from None
        literal_ip = None
    if literal_ip is not None and not _is_public(literal_ip):
        raise PublicFetchFailure("private_address", "来源链接必须指向公网地址")

    default_port = 443 if scheme == "https" else 80
    host_header = f"[{host}]" if ":" in host else host
    if port != default_port:
        host_header = f"{host_header}:{port}"
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(parts.query, safe="/?@!$&'()*+,;=:-._~%")
    target = path
    if parts.query:
        target = f"{target}?{query}"
    return _ParsedUrl(raw, scheme, host, port, target, host_header, literal_ip)


def validate_candidate_link(value: str) -> str:
    """Normalize an external link without fetching it."""
    parsed = _parse_url(value)
    parts = urlsplit(parsed.url)
    host = f"[{parsed.host}]" if ":" in parsed.host else parsed.host
    default_port = 443 if parsed.scheme == "https" else 80
    netloc = host if parsed.port == default_port else f"{host}:{parsed.port}"
    path = quote(parts.path or "/", safe="/%:@!$&'()*+,;=-._~")
    query = quote(parts.query, safe="/?@!$&'()*+,;=:-._~%")
    return urlunsplit((parsed.scheme, netloc, path, query, ""))


def _is_public(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return False
    return ip.is_global and not (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved
    )


async def _resolve_public(
    parsed: _ParsedUrl,
) -> list[ipaddress.IPv4Address | ipaddress.IPv6Address]:
    if parsed.literal_ip is not None:
        addresses = [parsed.literal_ip]
    else:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(
                parsed.host, parsed.port, type=socket.SOCK_STREAM
            )
        except (TimeoutError, OSError):
            raise PublicFetchFailure("dns_failed", "无法解析来源域名") from None
        addresses = []
        for info in infos:
            host_value = info[4][0]
            if not isinstance(host_value, str):
                continue
            try:
                address = ipaddress.ip_address(host_value.split("%", 1)[0])
            except ValueError:
                continue
            if address not in addresses:
                addresses.append(address)
    if not addresses or any(not _is_public(address) for address in addresses):
        raise PublicFetchFailure("private_address", "来源域名解析到非公网地址，已拒绝读取")
    return addresses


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


def _filename_from_headers(headers: dict[str, str], final_url: _ParsedUrl) -> str:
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


async def _read_line(reader: asyncio.StreamReader) -> bytes:
    try:
        line = await reader.readline()
    except (ValueError, asyncio.LimitOverrunError):
        raise PublicFetchFailure("invalid_response", "来源服务器返回了过长的响应头") from None
    if len(line) > 8192:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了过长的响应头")
    return line


async def _read_response_headers(reader: asyncio.StreamReader) -> tuple[int, dict[str, str]]:
    status_line = await _read_line(reader)
    match = re.fullmatch(rb"HTTP/1\.[01] ([0-9]{3})(?: [^\r\n]*)?\r?\n", status_line)
    if match is None:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了无效响应")
    status = int(match.group(1))
    headers: dict[str, str] = {}
    total = len(status_line)
    for _ in range(_MAX_HEADER_LINES):
        line = await _read_line(reader)
        total += len(line)
        if total > _MAX_HEADER_BYTES:
            raise PublicFetchFailure("invalid_response", "来源服务器响应头超过限制")
        if line in {b"\r\n", b"\n"}:
            return status, headers
        name, separator, value = line.partition(b":")
        if not separator or not name:
            raise PublicFetchFailure("invalid_response", "来源服务器返回了无效响应头")
        key = name.decode("ascii", errors="ignore").strip().lower()
        decoded = value.decode("latin-1").strip()
        headers[key] = f"{headers[key]}, {decoded}" if key in headers else decoded
    raise PublicFetchFailure("invalid_response", "来源服务器响应头过多")


async def _read_bounded_body(reader: asyncio.StreamReader, headers: dict[str, str]) -> bytes:
    encoding = headers.get("content-encoding", "identity").lower()
    if encoding not in {"", "identity"}:
        raise PublicFetchFailure("unsupported_encoding", "来源文件使用了不支持的压缩编码")
    length_text = headers.get("content-length")
    if length_text is not None:
        try:
            length = int(length_text)
        except ValueError:
            raise PublicFetchFailure("invalid_response", "来源服务器返回了无效文件长度") from None
        if length < 0 or length > MAX_RESOURCE_FILE_BYTES:
            raise PublicFetchFailure("too_large", "来源文件超过 10 MB 上限")

    transfer = [
        part.strip()
        for part in headers.get("transfer-encoding", "").lower().split(",")
        if part.strip()
    ]
    if transfer and transfer != ["chunked"]:
        raise PublicFetchFailure("unsupported_encoding", "来源服务器使用了不支持的传输编码")
    if transfer and length_text is not None:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了冲突的文件长度")
    chunks: list[bytes] = []
    size = 0
    if transfer:
        while True:
            line = await _read_line(reader)
            raw_size = line.split(b";", 1)[0].strip()
            if not re.fullmatch(rb"[0-9A-Fa-f]+", raw_size):
                raise PublicFetchFailure("invalid_response", "来源服务器返回了无效分块") from None
            chunk_size = int(raw_size, 16)
            if chunk_size == 0:
                # Read and ignore trailers, still bounding their total size.
                trailer_bytes = 0
                while True:
                    trailer = await _read_line(reader)
                    trailer_bytes += len(trailer)
                    if trailer_bytes > _MAX_HEADER_BYTES:
                        raise PublicFetchFailure("invalid_response", "来源服务器尾部响应头过大")
                    if trailer in {b"\r\n", b"\n"}:
                        return b"".join(chunks)
            size += chunk_size
            if size > MAX_RESOURCE_FILE_BYTES:
                raise PublicFetchFailure("too_large", "来源文件超过 10 MB 上限")
            try:
                chunks.append(await reader.readexactly(chunk_size))
                ending = await reader.readexactly(2)
            except asyncio.IncompleteReadError:
                raise PublicFetchFailure("truncated_response", "来源文件传输不完整") from None
            if ending != b"\r\n":
                raise PublicFetchFailure("invalid_response", "来源服务器返回了无效分块")
    if length_text is not None:
        remaining = length
        try:
            while remaining:
                part = await reader.readexactly(min(_READ_CHUNK_BYTES, remaining))
                chunks.append(part)
                remaining -= len(part)
        except asyncio.IncompleteReadError:
            raise PublicFetchFailure("truncated_response", "来源文件传输不完整") from None
        return b"".join(chunks)
    while True:
        part = await reader.read(_READ_CHUNK_BYTES)
        if not part:
            return b"".join(chunks)
        size += len(part)
        if size > MAX_RESOURCE_FILE_BYTES:
            raise PublicFetchFailure("too_large", "来源文件超过 10 MB 上限")
        chunks.append(part)


async def _request_one(parsed: _ParsedUrl) -> tuple[int, dict[str, str], bytes]:
    addresses = await _resolve_public(parsed)
    last_error: OSError | None = None
    for address in addresses:
        writer: asyncio.StreamWriter | None = None
        try:
            reader, writer = await asyncio.open_connection(
                host=address.compressed,
                port=parsed.port,
                ssl=ssl.create_default_context() if parsed.scheme == "https" else None,
                server_hostname=parsed.host if parsed.scheme == "https" else None,
                ssl_handshake_timeout=5.0 if parsed.scheme == "https" else None,
                limit=64 * 1024,
            )
            peer = writer.get_extra_info("peername")
            if not peer or ipaddress.ip_address(peer[0].split("%", 1)[0]) != address:
                raise PublicFetchFailure("peer_mismatch", "连接地址与已校验的公网地址不一致")
            request = (
                f"GET {parsed.target} HTTP/1.1\r\n"
                f"Host: {parsed.host_header}\r\n"
                "User-Agent: OpenTutor-LearningPath/1.0\r\n"
                "Accept: application/pdf, text/plain, text/markdown, application/octet-stream\r\n"
                "Accept-Encoding: identity\r\n"
                "Connection: close\r\n\r\n"
            ).encode("ascii")
            writer.write(request)
            await writer.drain()
            status, headers = await _read_response_headers(reader)
            body = (
                b""
                if status in {301, 302, 303, 307, 308}
                else await _read_bounded_body(reader, headers)
            )
            return status, headers, body
        except PublicFetchFailure:
            raise
        except (OSError, ssl.SSLError) as exc:
            last_error = exc
        finally:
            if writer is not None:
                writer.close()
                try:
                    await writer.wait_closed()
                except OSError:
                    pass
    raise PublicFetchFailure("connection_failed", "无法连接到公开来源") from last_error


def _validate_content(filename: str, content_type: str, content: bytes) -> tuple[str, str]:
    if len(content) > MAX_RESOURCE_FILE_BYTES:
        raise PublicFetchFailure("too_large", "来源文件超过 10 MB 上限")
    safe_name = sanitize_filename(filename)
    suffix = "." + safe_name.rsplit(".", 1)[-1].lower() if "." in safe_name else ""
    mime = content_type.split(";", 1)[0].strip().lower()
    sample = content[:512].lstrip().lower()
    if mime == "text/html" or sample.startswith((b"<!doctype html", b"<html", b"<head", b"<body")):
        raise PublicFetchFailure("unsupported_format", "网页正文暂不能导入，请保留为外部链接")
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


async def fetch_public_file(url: str) -> FetchedPublicFile:
    """Fetch a public PDF/TXT/Markdown file with fixed-IP connections and a hard deadline."""
    requested = _parse_url(url).url
    current = requested
    try:
        async with asyncio.timeout(_TOTAL_TIMEOUT_SECONDS):
            for redirect_count in range(_MAX_REDIRECTS + 1):
                parsed = _parse_url(current)
                status, headers, body = await _request_one(parsed)
                if status in {301, 302, 303, 307, 308}:
                    location = headers.get("location")
                    if not location:
                        raise PublicFetchFailure("invalid_redirect", "来源重定向缺少目标地址")
                    if redirect_count == _MAX_REDIRECTS:
                        raise PublicFetchFailure("too_many_redirects", "来源重定向次数超过 5 次")
                    current = urljoin(current, location)
                    _parse_url(current)
                    continue
                if not 200 <= status < 300:
                    raise PublicFetchFailure("http_error", f"来源服务器返回 HTTP {status}")
                content_type = headers.get("content-type", "application/octet-stream")
                filename = _filename_from_headers(headers, parsed)
                safe_name, safe_type = _validate_content(filename, content_type, body)
                return FetchedPublicFile(
                    requested_url=requested,
                    resolved_url=current,
                    filename=safe_name,
                    content_type=safe_type,
                    content=body,
                    sha256=hashlib.sha256(body).hexdigest(),
                )
    except TimeoutError:
        raise PublicFetchFailure(
            "total_timeout", f"读取来源超过 {_TOTAL_TIMEOUT_SECONDS:g} 秒总时限"
        ) from None
    raise PublicFetchFailure("too_many_redirects", "来源重定向次数超过 5 次")
