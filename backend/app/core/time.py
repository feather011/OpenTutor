"""时间工具。

设计依据（design.md D5）：时间一律是**带时区的 UTC**，API 输出 ISO 8601 字符串。

有两个坑在这里收口，业务代码不必各自处理：

* **读回**：SQLite 不保存时区，从库里读出来的 ``datetime`` 是 naive 的。
  把它当成 UTC（而不是当作本地时间）才能与写入的值一致，否则"看起来对不上"
  的偏移会静默发生。`ensure_utc` 负责这一步。
* **输出**：前端 Mock 用 `Date#toISOString()` 生成时间字符串，形状是
  `2026-11-10T08:30:00.000Z`（毫秒 + `Z`）。`to_iso` 输出同样的形状，
  前端 `new Date(...)` 的解析结果与 Mock 完全一致，不需要额外转换。

写入前的"严格递增"由 `next_updated_at` 负责：`updated_at` 必须严格大于上一次的值，
即使两次写入发生在同一微秒内、或系统时钟回拨。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

__all__ = ["UTC", "ensure_utc", "next_updated_at", "to_iso", "utc_now"]


def utc_now() -> datetime:
    """当前时刻（带时区的 UTC）。"""
    return datetime.now(UTC)


def ensure_utc(value: datetime) -> datetime:
    """把时间统一成带时区的 UTC。

    naive 值按 UTC 解释——SQLite 读回来的就是这种形态。
    """
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def to_iso(value: datetime) -> str:
    """格式化成 ISO 8601 字符串，形状与前端 `Date#toISOString()` 一致。

    例：`2026-11-10T08:30:00.000Z`。
    """
    moment = ensure_utc(value)
    return f"{moment.strftime('%Y-%m-%dT%H:%M:%S')}.{moment.microsecond // 1000:03d}Z"


def next_updated_at(previous: datetime) -> datetime:
    """计算严格大于 `previous` 的下一个 `updated_at`。

    规则：新时间戳必须**严格大于**上一次的 `updated_at`，而不是"大于等于"，
    也不只是"大于创建时间"。同一微秒内的连续两次更新、或系统时钟回拨，
    都会让 `max(现在, 上一次 + 1µs)` 落在正确的一侧。
    """
    earlier = ensure_utc(previous)
    now = utc_now()
    if now > earlier:
        return now
    return earlier + timedelta(microseconds=1)
