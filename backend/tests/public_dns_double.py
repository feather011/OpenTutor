"""Shared DNS double for tests that exercise the public web fetch path.

The double answers only for the public test hosts a case explicitly lists;
every other host is forwarded to the resolver that was installed before the
double.  A PostgreSQL test database host therefore still resolves through the
real resolver even while the double is active, instead of being sent to the
documentation IP used to satisfy the public-address policy.
"""

from __future__ import annotations

import asyncio
import socket
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from typing import Any

import pytest

PUBLIC_TEST_IP = "93.184.216.34"
PUBLIC_TEST_HOSTS = frozenset({"example.org", "example.com"})

AddrInfo = tuple[
    socket.AddressFamily,
    socket.SocketKind,
    int,
    str,
    tuple[str, int] | tuple[str, int, int, int] | tuple[int, bytes],
]
GetAddrInfo = Callable[..., Awaitable[list[Any]]]


def make_public_dns(
    original: GetAddrInfo, hosts: frozenset[str] = PUBLIC_TEST_HOSTS
) -> GetAddrInfo:
    """Build a resolver that redirects only ``hosts`` and delegates the rest."""

    async def public_dns(
        _loop: asyncio.AbstractEventLoop, host: object, port: Any, **kwargs: Any
    ) -> list[AddrInfo]:
        if isinstance(host, str) and host.casefold() in hosts:
            return [
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    socket.IPPROTO_TCP,
                    "",
                    (PUBLIC_TEST_IP, port),
                )
            ]
        return await original(_loop, host, port, **kwargs)

    return public_dns


@contextmanager
def public_web_dns(
    monkeypatch: pytest.MonkeyPatch, hosts: frozenset[str] = PUBLIC_TEST_HOSTS
) -> Iterator[None]:
    """Install the double for one web-preview phase, restoring it on exit."""

    original = asyncio.BaseEventLoop.getaddrinfo
    with monkeypatch.context() as patch:
        patch.setattr(asyncio.BaseEventLoop, "getaddrinfo", make_public_dns(original, hosts))
        yield
