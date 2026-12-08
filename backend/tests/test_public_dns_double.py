"""The shared DNS double must leave non-preview hosts on the real resolver."""

from __future__ import annotations

import asyncio
import socket

import pytest

from tests.public_dns_double import PUBLIC_TEST_IP, public_web_dns

DATABASE_SENTINEL_IP = "10.20.30.40"


def test_public_web_dns_redirects_listed_hosts_and_delegates_the_rest(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def database_dns(
        _self: asyncio.AbstractEventLoop, _host: str, port: int, **_kwargs: object
    ) -> list[tuple[int, int, int, str, tuple[str, int]]]:
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (DATABASE_SENTINEL_IP, port))]

    # Stand in for the resolver a PostgreSQL DSN would use.  The double must
    # forward to it, not answer with the documentation IP.
    monkeypatch.setattr(asyncio.BaseEventLoop, "getaddrinfo", database_dns)
    original = asyncio.BaseEventLoop.getaddrinfo
    loop = asyncio.new_event_loop()
    try:
        with public_web_dns(monkeypatch):
            assert asyncio.BaseEventLoop.getaddrinfo is not original
            preview = loop.run_until_complete(
                loop.getaddrinfo("example.org", 443, type=socket.SOCK_STREAM)
            )
            database = loop.run_until_complete(
                loop.getaddrinfo("db.internal", 5432, type=socket.SOCK_STREAM)
            )
        assert asyncio.BaseEventLoop.getaddrinfo is original
    finally:
        loop.close()

    assert preview[0][4] == (PUBLIC_TEST_IP, 443)
    assert database[0][4] == (DATABASE_SENTINEL_IP, 5432)
