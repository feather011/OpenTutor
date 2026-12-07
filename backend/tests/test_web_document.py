"""Web article decoding, extraction and bounded-prefix behavior."""

from __future__ import annotations

import asyncio
import socket
import threading
import time
from datetime import UTC, datetime

import pytest

from app.domain import resource_text, web_document
from app.domain.safe_public_policy import PublicFetchFailure
from app.domain.web_document import (
    decode_html,
    extract_web_article,
    fetch_web_document,
)

PUBLIC_IP = "93.184.216.34"


class FakeWriter:
    def __init__(self, peer: tuple[str, int]) -> None:
        self._peer = peer

    def get_extra_info(self, name: str) -> object:
        return self._peer if name == "peername" else None

    def write(self, _value: bytes) -> None:
        return None

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        return None

    async def wait_closed(self) -> None:
        return None


def make_connection(body: bytes, content_type: str = "text/html; charset=utf-8"):
    response = (
        f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\nContent-Type: {content_type}\r\n\r\n"
    ).encode("ascii") + body

    async def factory(
        host: str, port: int, **_kwargs: object
    ) -> tuple[asyncio.StreamReader, FakeWriter]:
        reader = asyncio.StreamReader()
        reader.feed_data(response)
        reader.feed_eof()
        return reader, FakeWriter((host, port))

    return factory


def make_dns(monkeypatch: pytest.MonkeyPatch) -> None:
    async def public_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, port))]

    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", public_dns)


ARTICLE = """<!doctype html>
<html><head><title>特征值分解入门 - 示例站</title><meta charset="utf-8">
<script>window.evil = "SCRIPT_MARKER";</script>
<style>.x { color: red }</style></head>
<body>
<nav>首页 导航 NAV_MARKER</nav>
<article>
<h1>特征值分解入门</h1>
<p>第一段：矩阵的特征值描述线性变换的缩放比例。这是足够长的正文，用来验证中文正文可以稳定提取。</p>
<p>第二段：特征向量在变换后方向保持不变。第二段同样包含足够多的文字，避免被当成噪声过滤。</p>
</article>
<footer>版权 FOOTER_MARKER</footer>
<script>document.write("BODY_SCRIPT_MARKER")</script>
</body></html>
"""

SPA_SHELL = """<!doctype html>
<html><head><title>登录后查看</title><script>window.__APP__ = 1;</script></head>
<body><div id="app"></div><noscript>请开启 JavaScript</noscript></body></html>
"""


def test_extract_article_plain_text() -> None:
    article = extract_web_article(ARTICLE)
    assert article.title.startswith("特征值分解入门")
    assert "特征值描述线性变换" in article.text
    assert "SCRIPT_MARKER" not in article.text
    assert "BODY_SCRIPT_MARKER" not in article.text
    assert "NAV_MARKER" not in article.text
    assert "FOOTER_MARKER" not in article.text
    assert len(article.paragraphs) >= 3
    assert article.truncated is False


def test_decode_declared_and_detected_charsets() -> None:
    text = ARTICLE
    decoded, charset = decode_html(text.encode("utf-8"), "text/html; charset=utf-8")
    assert charset == "utf-8"
    assert "特征值分解入门" in decoded

    gb = ARTICLE.replace('charset="utf-8"', 'charset="gb18030"').encode("gb18030")
    decoded_gb, charset_gb = decode_html(gb, "text/html")
    assert "特征值分解入门" in decoded_gb
    assert charset_gb == "gb18030"


def test_javascript_shell_and_entities_fail_closed() -> None:
    with pytest.raises(PublicFetchFailure) as shell:
        extract_web_article(SPA_SHELL)
    assert shell.value.reason == "no_article"

    with pytest.raises(PublicFetchFailure) as entities:
        extract_web_article(
            '<!DOCTYPE html SYSTEM "http://example.org/test.dtd"><html><body>text</body></html>'
        )
    assert entities.value.reason == "html_entities_rejected"


def test_character_limit_truncates_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(web_document, "MAX_WEB_TEXT_CHARS", 30)
    article = extract_web_article(ARTICLE)
    assert article.truncated is True
    assert article.truncation_reason == "char_limit"
    assert len(article.text) <= 30


def test_paragraph_limit_marks_truncated(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(resource_text, "MAX_PARAGRAPHS", 2)
    monkeypatch.setattr(web_document, "MAX_WEB_PARAGRAPHS", 2)
    article = extract_web_article(ARTICLE)
    assert article.truncated is True
    assert article.truncation_reason == "paragraph_limit"
    assert len(article.paragraphs) == 2


def test_declared_charsets_are_authoritative_and_conflicts_fail() -> None:
    utf8 = ARTICLE.encode("utf-8")
    with pytest.raises(PublicFetchFailure) as conflict:
        decode_html(
            b"\xef\xbb\xbf" + utf8,
            "text/html; charset=gb18030",
        )
    assert conflict.value.reason == "html_charset_conflict"

    with pytest.raises(PublicFetchFailure) as header_meta:
        decode_html(
            ARTICLE.replace('charset="utf-8"', 'charset="gb18030"').encode("utf-8"),
            "text/html; charset=utf-8",
        )
    assert header_meta.value.reason == "html_charset_conflict"

    with pytest.raises(PublicFetchFailure) as invalid:
        decode_html(utf8, "text/html; charset=not-a-real-codec")
    assert invalid.value.reason == "html_undecodable"

    with pytest.raises(PublicFetchFailure) as undecodable:
        decode_html(
            ARTICLE.replace('<meta charset="utf-8">', "").encode("utf-8"),
            "text/html; charset=ascii",
        )
    assert undecodable.value.reason == "html_undecodable"


def test_undeclared_low_confidence_detection_fails_closed() -> None:
    with pytest.raises(PublicFetchFailure) as random_bytes:
        decode_html(bytes([0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88]), "text/html")
    assert random_bytes.value.reason == "html_undecodable"

    short_gb = "特征值分解入门".encode("gb18030")
    with pytest.raises(PublicFetchFailure) as ambiguous:
        decode_html(short_gb, "text/html")
    assert ambiguous.value.reason == "html_undecodable"


def test_undeclared_long_gb18030_can_be_detected_unambiguously() -> None:
    source = "特征值分解入门。矩阵的特征值描述线性变换的缩放比例。" * 30
    text, charset = decode_html(source.encode("gb18030"), "text/html")
    assert "特征值分解入门" in text
    assert charset == "gb18030"


def test_extraction_timeout_fails_without_blocking_the_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    monkeypatch.setattr(web_document, "EXTRACTION_TIMEOUT_SECONDS", 0.01)

    def slow_extract(_body: bytes, _content_type: str) -> object:
        import time

        time.sleep(0.05)
        return ("utf-8", web_document.WebArticle("late", "late", ("late",), False, None))

    monkeypatch.setattr(web_document, "_decode_and_extract", slow_extract)
    with pytest.raises(PublicFetchFailure) as timeout:
        asyncio.run(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        )
    assert timeout.value.reason == "html_extraction_timeout"


def test_extraction_admission_rejects_when_all_slots_are_taken(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    slots = threading.BoundedSemaphore(1)
    slots.acquire()
    monkeypatch.setattr(web_document, "_EXTRACTION_SLOTS", slots)

    called = False

    async def factory(*_args: object, **_kwargs: object) -> None:
        nonlocal called
        called = True
        raise AssertionError("busy admission must not fetch the page")

    with pytest.raises(PublicFetchFailure) as busy:
        asyncio.run(fetch_web_document("https://example.org/article", connection_factory=factory))  # type: ignore[arg-type]
    assert busy.value.reason == "html_extraction_busy"
    assert called is False
    slots.release()


def test_failed_fetch_releases_the_admission_slot(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(web_document, "_EXTRACTION_SLOTS", slots)

    with pytest.raises(PublicFetchFailure) as unsupported:
        asyncio.run(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(b"%PDF-1.7", "application/pdf"),
            )
        )
    assert unsupported.value.reason == "unsupported_content_type"
    assert slots.acquire(blocking=False) is True
    slots.release()


def test_timeout_keeps_the_slot_until_the_worker_finishes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(web_document, "_EXTRACTION_SLOTS", slots)
    monkeypatch.setattr(web_document, "EXTRACTION_TIMEOUT_SECONDS", 0.01)

    def slow_extract(_body: bytes, _content_type: str) -> object:
        time.sleep(0.1)
        return ("utf-8", web_document.WebArticle("late", "late", ("late",), False, None))

    monkeypatch.setattr(web_document, "_decode_and_extract", slow_extract)
    with pytest.raises(PublicFetchFailure) as timeout:
        asyncio.run(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        )
    assert timeout.value.reason == "html_extraction_timeout"
    assert slots.acquire(blocking=False) is False
    time.sleep(0.25)
    assert slots.acquire(blocking=False) is True
    slots.release()


def test_client_cancellation_keeps_the_slot_until_the_worker_finishes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(web_document, "_EXTRACTION_SLOTS", slots)

    def slow_extract(_body: bytes, _content_type: str) -> object:
        time.sleep(0.1)
        return ("utf-8", web_document.WebArticle("late", "late", ("late",), False, None))

    monkeypatch.setattr(web_document, "_decode_and_extract", slow_extract)

    async def run() -> None:
        task = asyncio.create_task(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        )
        await asyncio.sleep(0.01)
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    asyncio.run(run())
    assert slots.acquire(blocking=False) is False
    time.sleep(0.25)
    assert slots.acquire(blocking=False) is True
    slots.release()


def test_concurrent_slow_extraction_gets_one_busy_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)
    slots = threading.BoundedSemaphore(1)
    monkeypatch.setattr(web_document, "_EXTRACTION_SLOTS", slots)

    def slow_extract(_body: bytes, _content_type: str) -> object:
        time.sleep(0.1)
        return ("utf-8", web_document.WebArticle("late", "late", ("late",), False, None))

    monkeypatch.setattr(web_document, "_decode_and_extract", slow_extract)

    async def run() -> None:
        first = asyncio.create_task(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        )
        await asyncio.sleep(0.01)
        with pytest.raises(PublicFetchFailure) as busy:
            await fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        assert busy.value.reason == "html_extraction_busy"
        await first

    asyncio.run(run())


def test_slow_extraction_does_not_block_the_event_loop(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    make_dns(monkeypatch)

    def slow_extract(_body: bytes, _content_type: str) -> object:
        import time

        time.sleep(0.05)
        return ("utf-8", web_document.WebArticle("late", "late", ("late",), False, None))

    monkeypatch.setattr(web_document, "_decode_and_extract", slow_extract)

    async def run() -> bool:
        task = asyncio.create_task(
            fetch_web_document(
                "https://example.org/article",
                connection_factory=make_connection(ARTICLE.encode()),
            )
        )
        await asyncio.sleep(0.01)
        finished_early = task.done()
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        return finished_early

    assert asyncio.run(run()) is False


def test_fetch_web_document_records_provenance(monkeypatch: pytest.MonkeyPatch) -> None:
    make_dns(monkeypatch)
    before = datetime.now(UTC)
    document = asyncio.run(
        fetch_web_document(
            "https://example.org/article",
            connection_factory=make_connection(ARTICLE.encode()),
        )
    )
    assert document.requested_url == "https://example.org/article"
    assert document.resolved_url == "https://example.org/article"
    assert document.source_name == "example.org"
    assert document.title.startswith("特征值分解入门")
    assert document.charset == "utf-8"
    assert document.text_bytes == len(document.text.encode("utf-8"))
    assert len(document.html_sha256) == 64
    assert len(document.text_sha256) == 64
    assert document.extractor_version.startswith("trafilatura-")
    assert document.fetched_at >= before
    assert document.coverage.truncated is False
    assert document.coverage.paragraph_count >= 3
    assert document.excerpt
