"""会话令牌工具。

对应 openspec changes/authentication-foundation 的 tasks 2.4 与 spec：

* Session tokens are persisted only as one-way hashes
* A session stays valid across a service restart（持久化前提）

覆盖：库里存的是摘要而非令牌、令牌长度与随机性、绝对过期判定。
"""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta

import pytest

from app.core.session_tokens import (
    SESSION_TOKEN_BYTES,
    expiry_from_now,
    hash_token,
    is_expired,
    issue_token,
)

_HEX_DIGEST = re.compile(r"[0-9a-f]{64}")


def test_the_token_is_url_safe_and_long_enough() -> None:
    token = issue_token()

    # 32 字节的 URL-safe base64 是 43 个字符。
    assert len(token) == 43
    assert re.fullmatch(r"[A-Za-z0-9_-]+", token)
    assert SESSION_TOKEN_BYTES == 32


def test_each_token_is_different() -> None:
    tokens = {issue_token() for _ in range(50)}

    assert len(tokens) == 50


def test_only_the_hash_is_stored() -> None:
    token = issue_token()
    digest = hash_token(token)

    assert digest != token
    assert _HEX_DIGEST.fullmatch(digest)
    assert len(digest) == 64
    # 同一个令牌总是同一个摘要（校验时用它查库）。
    assert hash_token(token) == digest


def test_different_tokens_hash_differently() -> None:
    assert hash_token(issue_token()) != hash_token(issue_token())


def test_expiry_is_an_absolute_offset_from_now() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)
    expires_at = expiry_from_now(3600, now=now)

    assert expires_at == now + timedelta(hours=1)


def test_a_non_positive_ttl_is_rejected() -> None:
    with pytest.raises(ValueError):
        expiry_from_now(0)


def test_a_session_past_its_expiry_is_expired() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)

    assert is_expired(now - timedelta(seconds=1), now=now) is True
    # 恰好到期也算过期：过期时刻之后不再接受。
    assert is_expired(now, now=now) is True


def test_a_session_before_its_expiry_is_alive() -> None:
    now = datetime(2026, 1, 1, tzinfo=UTC)

    assert is_expired(now + timedelta(seconds=1), now=now) is False


def test_a_naive_expiry_from_sqlite_is_read_as_utc() -> None:
    """SQLite 读回的是 naive 时间，按 UTC 解释——否则本地时区偏移会让判定整体漂移。"""
    now = datetime(2026, 1, 1, tzinfo=UTC)

    assert is_expired(datetime(2025, 12, 31, 23, 59, 59), now=now) is True
    assert is_expired(datetime(2026, 1, 1, 0, 0, 1), now=now) is False
