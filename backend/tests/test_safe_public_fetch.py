"""The public-source fetcher is exercised without reaching the network."""

from __future__ import annotations

import asyncio
import socket

import pytest

from app.domain import safe_public_transport
from app.domain.safe_public_fetch import (
    FetchedPublicFile,
    PublicFetchFailure,
    _is_public,
    fetch_public_file,
    sanitize_filename,
    validate_candidate_link,
    validate_file_content,
)

PUBLIC_IP = "93.184.216.34"


class FakeWriter:
    request = b""

    def __init__(self, peer: tuple[str, int]) -> None:
        self._peer = peer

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


def make_connection(response: bytes, *, delay: float = 0.0):
    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, FakeWriter]:
        if delay:
            await asyncio.sleep(delay)
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        return reader, FakeWriter((host, port))

    return factory


def make_public_dns(monkeypatch: pytest.MonkeyPatch, ip: str = PUBLIC_IP) -> None:
    async def public_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", public_dns)


def http_response(
    body: bytes,
    *,
    status: str = "200 OK",
    content_type: str = "text/plain",
    extra: str = "",
) -> bytes:
    return (
        f"HTTP/1.1 {status}\r\nContent-Length: {len(body)}\r\n"
        f"Content-Type: {content_type}\r\n{extra}\r\n"
    ).encode("ascii") + body


def test_public_link_normalization_and_restrictions() -> None:
    assert (
        validate_candidate_link(" HTTPS://ExAmple.org:443/course/lesson.md#part-2 ")
        == "https://example.org/course/lesson.md"
    )
    for url in (
        "file:///etc/passwd",
        "https://user:pass@example.org/lesson.pdf",
        "https://example.org/lesson.pdf?access_token=secret",
        "https://example.org/lesson.pdf?X-Amz-Signature=secret",
        "http://example.org:8080/lesson.pdf",
        "http://127.0.0.1/lesson.txt",
        "http://[::1]/lesson.txt",
    ):
        with pytest.raises(PublicFetchFailure):
            validate_candidate_link(url)


def test_filename_and_file_content_validation() -> None:
    assert sanitize_filename("../../private\\lesson.md") == "lesson.md"
    long_name = sanitize_filename(f"{'x' * 180}.markdown")
    assert len(long_name) == 120
    assert long_name.endswith(".markdown")
    safe_name, mime, digest = validate_file_content(
        "..\\lesson.md", "application/octet-stream", b"# Lesson\nText"
    )
    assert safe_name == "lesson.md"
    assert mime == "text/markdown"
    assert len(digest) == 64
    for filename, media_type, content in (
        ("lesson.txt", "text/plain", b"\xff"),
        ("page.html", "text/html", b"<html>not an importable document</html>"),
        ("lesson.exe", "application/octet-stream", b"data"),
    ):
        with pytest.raises(PublicFetchFailure):
            validate_file_content(filename, media_type, content)


def test_non_public_dns_answer_is_rejected_before_connection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def private_dns(
        _self: asyncio.AbstractEventLoop, host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        assert host == "example.org"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.8", port))]

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", private_dns)
    with pytest.raises(PublicFetchFailure, match="非公网"):
        asyncio.run(fetch_public_file("https://example.org/lesson.txt"))


def test_fetch_connects_to_prevalidated_ip_and_checks_peer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    public_ip = "93.184.216.34"
    body = b"A public text handout."
    response = (
        b"HTTP/1.1 200 OK\r\n"
        b"Content-Length: "
        + str(len(body)).encode("ascii")
        + b"\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n"
        + body
    )

    async def public_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (public_ip, port))]

    class FakeWriter:
        request = b""

        def get_extra_info(self, name: str) -> object:
            return (public_ip, 443) if name == "peername" else None

        def write(self, value: bytes) -> None:
            self.request += value

        async def drain(self) -> None:
            return None

        def close(self) -> None:
            return None

        async def wait_closed(self) -> None:
            return None

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", public_dns)

    async def run() -> tuple[FetchedPublicFile, FakeWriter]:
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        writer = FakeWriter()

        async def open_pinned(
            host: str, port: int, **_kwargs: object
        ) -> tuple[asyncio.StreamReader, FakeWriter]:
            assert host == public_ip
            assert port == 443
            return reader, writer

        monkeypatch.setattr(asyncio, "open_connection", open_pinned)
        return await fetch_public_file("https://example.org/lesson.txt"), writer

    fetched, writer = asyncio.run(run())

    assert fetched.content == body
    assert fetched.requested_url == "https://example.org/lesson.txt"
    assert "Host: example.org" in writer.request.decode("ascii")
    assert b"example.org" not in writer.request.split(b"\r\n", 1)[0]


def test_html_is_not_accepted_as_a_file_import(monkeypatch: pytest.MonkeyPatch) -> None:
    make_public_dns(monkeypatch)
    response = http_response(b"<html><body>article</body></html>", content_type="text/html")
    with pytest.raises(PublicFetchFailure, match="添加网页"):
        asyncio.run(
            fetch_public_file(
                "https://example.org/article.txt",
                connection_factory=make_connection(response),
            )
        )


def test_private_ip_classification() -> None:
    import ipaddress

    assert not _is_public(ipaddress.ip_address("127.0.0.1"))
    assert not _is_public(ipaddress.ip_address("169.254.1.1"))
    assert _is_public(ipaddress.ip_address("93.184.216.34"))


def test_redirect_to_private_address_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    make_public_dns(monkeypatch)
    response = b"HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1/internal.txt\r\n\r\n"
    with pytest.raises(PublicFetchFailure, match="公网地址"):
        asyncio.run(
            fetch_public_file(
                "https://example.org/start.txt",
                connection_factory=make_connection(response),
            )
        )


def test_total_fetch_deadline_covers_a_slow_response(monkeypatch: pytest.MonkeyPatch) -> None:
    make_public_dns(monkeypatch)
    monkeypatch.setattr(safe_public_transport, "_TOTAL_TIMEOUT_SECONDS", 0.001)
    response = http_response(b"too late")
    with pytest.raises(PublicFetchFailure, match=r"0\.001 秒"):
        asyncio.run(
            fetch_public_file(
                "https://example.org/start.txt",
                connection_factory=make_connection(response, delay=0.02),
            )
        )


def test_uploaded_file_size_limit_and_redirect_cycle(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.domain.resources import MAX_RESOURCE_FILE_BYTES

    with pytest.raises(PublicFetchFailure, match="10 MB"):
        validate_file_content("large.txt", "text/plain", b"a" * (MAX_RESOURCE_FILE_BYTES + 1))

    make_public_dns(monkeypatch)
    response = b"HTTP/1.1 302 Found\r\nLocation: https://example.org/next.txt\r\n\r\n"
    with pytest.raises(PublicFetchFailure, match="重定向"):
        asyncio.run(
            fetch_public_file(
                "https://example.org/start.txt",
                connection_factory=make_connection(response),
            )
        )
