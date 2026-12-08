"""Shared public transport: compression, content type and policy seam."""

from __future__ import annotations

import asyncio
import gzip
import socket
import zlib
from typing import cast

import pytest

from app.domain.safe_public_policy import PublicFetchFailure
from app.domain.safe_public_transport import fetch_public_bytes

PUBLIC_IP = "93.184.216.34"


class FakeWriter:
    def __init__(self, peer: tuple[str, int]) -> None:
        self._peer = peer
        self.request = b""

    def get_extra_info(self, name: str) -> object:
        return self._peer if name == "peername" else None

    def write(self, value: bytes) -> None:
        self.request += value

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        return None

    async def wait_closed(self) -> None:
        return None


def make_connection(response: bytes, *, peer_ip: str = PUBLIC_IP):
    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, FakeWriter]:
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        return reader, FakeWriter((peer_ip, port))

    return factory


def make_dns(monkeypatch: pytest.MonkeyPatch, ip: str = PUBLIC_IP) -> None:
    async def public_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", public_dns)


def response(
    body: bytes,
    *,
    status: str = "200 OK",
    content_type: str = "text/plain",
    extra: str = "",
    content_length: int | None = None,
) -> bytes:
    length = len(body) if content_length is None else content_length
    return (
        f"HTTP/1.1 {status}\r\nContent-Length: {length}\r\n"
        f"Content-Type: {content_type}\r\n{extra}\r\n"
    ).encode("ascii") + body


def test_gzip_body_is_decompressed(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    body = "特征值分解".encode()
    compressed = gzip.compress(body)
    raw = response(
        compressed,
        extra="Content-Encoding: gzip\r\n",
        content_length=len(compressed),
    )
    result = asyncio.run(
        fetch_public_bytes(
            "https://example.org/article",
            connection_factory=make_connection(raw),
            max_bytes=10 * 1024 * 1024,
        )
    )
    assert result.body == body


def test_gzip_decompression_bomb_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    compressed = gzip.compress(b"x" * 1000)
    raw = response(
        compressed,
        extra="Content-Encoding: gzip\r\n",
        content_length=len(compressed),
    )
    with pytest.raises(PublicFetchFailure, match="解压后"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=make_connection(raw),
                max_bytes=100,
            )
        )


def test_deflate_and_unknown_encoding(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    body = b"deflated body"
    compressed = zlib.compress(body)
    raw = response(
        compressed,
        extra="Content-Encoding: deflate\r\n",
        content_length=len(compressed),
    )
    result = asyncio.run(
        fetch_public_bytes(
            "https://example.org/article",
            connection_factory=make_connection(raw),
            max_bytes=1024,
        )
    )
    assert result.body == body

    with pytest.raises(PublicFetchFailure, match="压缩编码"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=make_connection(
                    response(b"br", extra="Content-Encoding: br\r\n")
                ),
                max_bytes=1024,
            )
        )


def test_content_type_gate(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    accepted = lambda value: value in {"text/html", "application/xhtml+xml"}  # noqa: E731
    result = asyncio.run(
        fetch_public_bytes(
            "https://example.org/article",
            connection_factory=make_connection(
                response(b"<html></html>", content_type="text/html")
            ),
            max_bytes=1024,
            accept_content_type=accepted,
            content_type_error=("web_preview_unsupported_content", "not html"),
        )
    )
    assert result.body == b"<html></html>"

    with pytest.raises(PublicFetchFailure) as caught:
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=make_connection(
                    response(b"%PDF-", content_type="application/pdf")
                ),
                max_bytes=1024,
                accept_content_type=accepted,
                content_type_error=("web_preview_unsupported_content", "not html"),
            )
        )
    assert caught.value.reason == "web_preview_unsupported_content"


def test_declared_body_limit_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    with pytest.raises(PublicFetchFailure, match="大小上限"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=make_connection(response(b"x" * 100, content_length=100)),
                max_bytes=50,
            )
        )


def test_chunked_body_is_read(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    raw = (
        b"HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n"
        b"Transfer-Encoding: chunked\r\n\r\n"
        b"5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n"
    )
    result = asyncio.run(
        fetch_public_bytes(
            "https://example.org/article",
            connection_factory=make_connection(raw),
            max_bytes=1024,
        )
    )
    assert result.body == b"hello world"


def test_peer_mismatch_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    with pytest.raises(PublicFetchFailure, match="公网地址"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=make_connection(response(b"text"), peer_ip="93.184.216.35"),
                max_bytes=1024,
            )
        )


def test_private_dns_is_rejected_before_connection(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch, ip="10.0.0.8")
    called = False

    async def factory(*_args: object, **_kwargs: object) -> None:
        nonlocal called
        called = True
        raise AssertionError("must not connect")

    with pytest.raises(PublicFetchFailure, match="非公网"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=factory,  # type: ignore[arg-type]
                max_bytes=1024,
            )
        )
    assert called is False


def test_redirect_to_private_never_connects_twice(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    calls = 0

    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
        nonlocal calls
        calls += 1
        reader = asyncio.StreamReader()
        reader.feed_data(b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1/internal\r\n\r\n")
        reader.feed_eof()
        return reader, cast(asyncio.StreamWriter, FakeWriter((host, port)))

    with pytest.raises(PublicFetchFailure, match="公网地址"):
        asyncio.run(
            fetch_public_bytes(
                "https://example.org/article",
                connection_factory=factory,
                max_bytes=1024,
            )
        )
    assert calls == 1
