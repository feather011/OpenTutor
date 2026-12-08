"""Deterministic HTTP transport for the web-import E2E run.

This module is test composition only: URL, DNS, redirect and peer policy still
run, but DNS resolves to a public test address and the byte connection returns
controlled HTML. It reuses the production app and routes.
"""

from __future__ import annotations

import asyncio
import socket
from typing import cast

from app.core.app import create_app

PUBLIC_IP = "93.184.216.34"

ARTICLE_A = """<!doctype html><html><head><title>E2E 网页快照 A</title><meta charset="utf-8"></head>
<body><article><h1>E2E 网页快照 A</h1>
<p>第一段：WEB-MARKER-A 特征值描述线性变换的缩放比例。这是用于浏览器验收的中文正文。</p>
<p>第二段：特征向量在变换后方向保持不变。</p>
</article></body></html>"""

ARTICLE_B = """<!doctype html><html><head><title>E2E 网页快照 B</title><meta charset="utf-8"></head>
<body><article><h1>E2E 网页快照 B</h1>
<p>第一段：WEB-MARKER-B 页面内容已经更新，但旧快照应保持不变。</p>
<p>第二段：这是重新导入后的第二版正文。</p>
</article></body></html>"""

SPA_SHELL = """<!doctype html><html><head><title>需要脚本</title></head>
<body><div id="app"></div><script>window.__APP__ = 1;</script></body></html>"""


class FakeWriter:
    def __init__(self, reader: asyncio.StreamReader, host: str, port: int) -> None:
        self._reader = reader
        self._peer = (host, port)
        self.request = b""

    def get_extra_info(self, name: str) -> object:
        return self._peer if name == "peername" else None

    def write(self, value: bytes) -> None:
        self.request += value

    async def drain(self) -> None:
        path = b"/"
        first_line = self.request.split(b"\r\n", 1)[0]
        parts = first_line.split(b" ")
        if len(parts) >= 2:
            path = parts[1].split(b"?", 1)[0]
        if path == b"/empty":
            body = SPA_SHELL.encode("utf-8")
        elif path == b"/changed":
            body = ARTICLE_B.encode("utf-8")
        else:
            body = ARTICLE_A.encode("utf-8")
        response = (
            f"HTTP/1.1 200 OK\r\nContent-Length: {len(body)}\r\n"
            "Content-Type: text/html; charset=utf-8\r\n\r\n"
        ).encode("ascii") + body
        self._reader.feed_data(response)
        self._reader.feed_eof()

    def close(self) -> None:
        return None

    async def wait_closed(self) -> None:
        return None


async def fake_connection(
    host: str, port: int, **_kwargs: object
) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    reader = asyncio.StreamReader()
    return reader, cast(asyncio.StreamWriter, FakeWriter(reader, host, port))


async def fake_dns(
    _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
) -> list[tuple[int, int, int, str, tuple[str, int]]]:
    return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (PUBLIC_IP, port))]


asyncio.BaseEventLoop.getaddrinfo = fake_dns  # type: ignore[assignment, method-assign]
app = create_app(web_connection_factory=fake_connection)
