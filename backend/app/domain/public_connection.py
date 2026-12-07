"""The injectable byte-connection boundary for public fetches.

Only this layer is replaceable in tests. URL, DNS, redirect and peer policy live
above it, so a fake connection never receives an unvalidated destination.
"""

from __future__ import annotations

import asyncio
import ssl
from collections.abc import Awaitable, Callable
from typing import Any

__all__ = ["ConnectionFactory", "open_public_connection"]

ConnectionFactory = Callable[..., Awaitable[tuple[asyncio.StreamReader, asyncio.StreamWriter]]]


async def open_public_connection(
    host: str,
    port: int,
    *,
    ssl: ssl.SSLContext | None = None,
    server_hostname: str | None = None,
    ssl_handshake_timeout: float | None = None,
    limit: int = 64 * 1024,
    **kwargs: Any,
) -> tuple[asyncio.StreamReader, asyncio.StreamWriter]:
    return await asyncio.open_connection(
        host=host,
        port=port,
        ssl=ssl,
        server_hostname=server_hostname,
        ssl_handshake_timeout=ssl_handshake_timeout,
        limit=limit,
        **kwargs,
    )
