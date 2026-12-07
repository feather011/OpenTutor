"""Shared, bounded public HTTP transport.

URL/DNS/redirect/peer policy lives in ``safe_public_policy``. This module owns
only request framing, response parsing and bounded body handling, and accepts
an injected byte connection below that policy.
"""

from __future__ import annotations

import asyncio
import ipaddress
import re
import ssl
import zlib
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urljoin

from app.domain.public_connection import ConnectionFactory, open_public_connection
from app.domain.safe_public_policy import (
    ParsedPublicUrl,
    PublicFetchFailure,
    parse_public_url,
    resolve_public_addresses,
)

__all__ = ["PublicResponse", "fetch_public_bytes"]

_MAX_REDIRECTS = 5
_MAX_HEADER_BYTES = 32 * 1024
_MAX_HEADER_LINES = 100
_TOTAL_TIMEOUT_SECONDS = 20.0
_READ_CHUNK_BYTES = 64 * 1024
_REDIRECT_STATUSES = {301, 302, 303, 307, 308}
_CONTENT_TYPE_RE = re.compile(r"^[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+$")


@dataclass(frozen=True)
class PublicResponse:
    requested_url: str
    resolved_url: str
    status: int
    headers: dict[str, str]
    body: bytes


def _content_type(headers: dict[str, str]) -> str:
    return headers.get("content-type", "application/octet-stream").split(";", 1)[0].strip().lower()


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


async def _read_identity_body(
    reader: asyncio.StreamReader, headers: dict[str, str], max_bytes: int
) -> bytes:
    length_text = headers.get("content-length")
    length: int | None = None
    if length_text is not None:
        try:
            length = int(length_text)
        except ValueError:
            raise PublicFetchFailure("invalid_response", "来源服务器返回了无效内容长度") from None
        if length < 0 or length > max_bytes:
            raise PublicFetchFailure("too_large", "来源内容超过大小上限")

    transfer = [
        part.strip()
        for part in headers.get("transfer-encoding", "").lower().split(",")
        if part.strip()
    ]
    if transfer and transfer != ["chunked"]:
        raise PublicFetchFailure("unsupported_encoding", "来源服务器使用了不支持的传输编码")
    if transfer and length_text is not None:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了冲突的内容长度")

    async def read() -> bytes:
        chunks: list[bytes] = []
        size = 0
        if transfer:
            while True:
                line = await _read_line(reader)
                raw_size = line.split(b";", 1)[0].strip()
                if not re.fullmatch(rb"[0-9A-Fa-f]+", raw_size):
                    raise PublicFetchFailure(
                        "invalid_response", "来源服务器返回了无效分块"
                    ) from None
                chunk_size = int(raw_size, 16)
                if chunk_size == 0:
                    trailer_bytes = 0
                    while True:
                        trailer = await _read_line(reader)
                        trailer_bytes += len(trailer)
                        if trailer_bytes > _MAX_HEADER_BYTES:
                            raise PublicFetchFailure("invalid_response", "来源服务器尾部响应头过大")
                        if trailer in {b"\r\n", b"\n"}:
                            return b"".join(chunks)
                size += chunk_size
                if size > max_bytes:
                    raise PublicFetchFailure("too_large", "来源内容超过大小上限")
                try:
                    chunks.append(await reader.readexactly(chunk_size))
                    ending = await reader.readexactly(2)
                except asyncio.IncompleteReadError:
                    raise PublicFetchFailure("truncated_response", "来源内容传输不完整") from None
                if ending != b"\r\n":
                    raise PublicFetchFailure("invalid_response", "来源服务器返回了无效分块")
        if length is not None:
            remaining = length
            try:
                while remaining:
                    part = await reader.readexactly(min(_READ_CHUNK_BYTES, remaining))
                    chunks.append(part)
                    remaining -= len(part)
            except asyncio.IncompleteReadError:
                raise PublicFetchFailure("truncated_response", "来源内容传输不完整") from None
            return b"".join(chunks)
        while True:
            part = await reader.read(_READ_CHUNK_BYTES)
            if not part:
                return b"".join(chunks)
            size += len(part)
            if size > max_bytes:
                raise PublicFetchFailure("too_large", "来源内容超过大小上限")
            chunks.append(part)

    return await read()


def _decompress_body(data: bytes, encoding: str, max_bytes: int) -> bytes:
    if encoding in {"", "identity"}:
        return data
    if encoding == "gzip":
        window = 16 + zlib.MAX_WBITS
    elif encoding == "deflate":
        window = zlib.MAX_WBITS
    else:
        raise PublicFetchFailure("unsupported_encoding", "来源服务器使用了不支持的压缩编码")
    try:
        decoder = zlib.decompressobj(window)
        output = decoder.decompress(data, max_bytes + 1)
    except zlib.error:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了损坏的压缩内容") from None
    if len(output) > max_bytes or decoder.unconsumed_tail:
        raise PublicFetchFailure("too_large", "解压后的内容超过大小上限")
    try:
        output += decoder.flush()
    except zlib.error:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了损坏的压缩内容") from None
    if len(output) > max_bytes:
        raise PublicFetchFailure("too_large", "解压后的内容超过大小上限")
    if not decoder.eof or decoder.unused_data:
        raise PublicFetchFailure("invalid_response", "来源服务器返回了损坏的压缩内容")
    return output


async def _read_bounded_body(
    reader: asyncio.StreamReader,
    headers: dict[str, str],
    *,
    max_bytes: int,
    allow_compression: bool,
) -> bytes:
    encoding = headers.get("content-encoding", "identity").strip().lower()
    if encoding not in {"", "identity"} and not allow_compression:
        raise PublicFetchFailure("unsupported_encoding", "来源服务器使用了不支持的压缩编码")
    raw = await _read_identity_body(reader, headers, max_bytes)
    return _decompress_body(raw, encoding, max_bytes)


def _request_bytes(
    parsed: ParsedPublicUrl, accept: str, user_agent: str, compression: bool
) -> bytes:
    encoding = "gzip, deflate" if compression else "identity"
    return (
        f"GET {parsed.target} HTTP/1.1\r\n"
        f"Host: {parsed.host_header}\r\n"
        f"User-Agent: {user_agent}\r\n"
        f"Accept: {accept}\r\n"
        f"Accept-Encoding: {encoding}\r\n"
        "Connection: close\r\n\r\n"
    ).encode("ascii")


async def _request_one(
    parsed: ParsedPublicUrl,
    *,
    connection_factory: ConnectionFactory,
    accept: str,
    user_agent: str,
    max_bytes: int,
    allow_compression: bool,
    accept_content_type: Callable[[str], bool] | None,
    content_type_error: tuple[str, str],
) -> tuple[int, dict[str, str], bytes]:
    addresses = await resolve_public_addresses(parsed)
    last_error: OSError | None = None
    for address in addresses:
        writer: asyncio.StreamWriter | None = None
        try:
            reader, writer = await connection_factory(
                address.compressed,
                parsed.port,
                ssl=ssl.create_default_context() if parsed.scheme == "https" else None,
                server_hostname=parsed.host if parsed.scheme == "https" else None,
                ssl_handshake_timeout=5.0 if parsed.scheme == "https" else None,
                limit=64 * 1024,
            )
            peer = writer.get_extra_info("peername")
            if not peer or ipaddress.ip_address(peer[0].split("%", 1)[0]) != address:
                raise PublicFetchFailure("peer_mismatch", "连接地址与已校验的公网地址不一致")
            writer.write(_request_bytes(parsed, accept, user_agent, allow_compression))
            await writer.drain()
            status, headers = await _read_response_headers(reader)
            if (
                200 <= status < 300
                and accept_content_type is not None
                and not accept_content_type(_content_type(headers))
            ):
                raise PublicFetchFailure(*content_type_error)
            body = (
                b""
                if status in _REDIRECT_STATUSES
                else await _read_bounded_body(
                    reader, headers, max_bytes=max_bytes, allow_compression=allow_compression
                )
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


async def fetch_public_bytes(
    url: str,
    *,
    connection_factory: ConnectionFactory = open_public_connection,
    max_bytes: int,
    accept: str = "text/html, application/xhtml+xml",
    user_agent: str = "OpenTutor-WebReading/1.0",
    accept_content_type: Callable[[str], bool] | None = None,
    content_type_error: tuple[str, str] = (
        "unsupported_content_type",
        "来源不是可读取的网页内容",
    ),
    allow_compression: bool = True,
) -> PublicResponse:
    """Fetch one public resource with a fixed IP and a hard total deadline."""
    requested = parse_public_url(url).url
    current = requested
    try:
        async with asyncio.timeout(_TOTAL_TIMEOUT_SECONDS):
            for redirect_count in range(_MAX_REDIRECTS + 1):
                parsed = parse_public_url(current)
                status, headers, body = await _request_one(
                    parsed,
                    connection_factory=connection_factory,
                    accept=accept,
                    user_agent=user_agent,
                    max_bytes=max_bytes,
                    allow_compression=allow_compression,
                    accept_content_type=accept_content_type,
                    content_type_error=content_type_error,
                )
                if status in _REDIRECT_STATUSES:
                    location = headers.get("location")
                    if not location:
                        raise PublicFetchFailure("invalid_redirect", "来源重定向缺少目标地址")
                    if redirect_count == _MAX_REDIRECTS:
                        raise PublicFetchFailure("too_many_redirects", "来源重定向次数超过 5 次")
                    current = urljoin(current, location)
                    parse_public_url(current)
                    continue
                if not 200 <= status < 300:
                    raise PublicFetchFailure("http_error", f"来源服务器返回 HTTP {status}")
                content_type = _content_type(headers)
                if not _CONTENT_TYPE_RE.fullmatch(content_type):
                    raise PublicFetchFailure("invalid_response", "来源服务器返回了无效内容类型")
                if accept_content_type is not None and not accept_content_type(content_type):
                    raise PublicFetchFailure(*content_type_error)
                return PublicResponse(
                    requested_url=requested,
                    resolved_url=current,
                    status=status,
                    headers=headers,
                    body=body,
                )
    except TimeoutError:
        raise PublicFetchFailure(
            "total_timeout", f"读取来源超过 {_TOTAL_TIMEOUT_SECONDS:g} 秒总时限"
        ) from None
    raise PublicFetchFailure("too_many_redirects", "来源重定向次数超过 5 次")
