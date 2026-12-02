"""严格原始 JSON 解析边界。

契约要求：

* 重复的对象键在**解析边界**拒绝（不允许后者静默覆盖前者）；
* 注释、尾随逗号等非标准 JSON 一律 `invalid_json`；
* 解析错误路径固定为空串；重复键通过 `details.key` 暴露键名。

`object_pairs_hook` 是标准库中成熟的重复键观测点，不需要自写 JSON 解析器。
"""

from __future__ import annotations

import json
from typing import Any

from app.domain.exploration.diagnostics import Diagnostic

__all__ = ["RawJsonError", "parse_raw_json"]

_MAX_NESTING_DEPTH = 64


class RawJsonError(ValueError):
    """原始文本无法进入文档校验。"""

    def __init__(self, diagnostic: Diagnostic) -> None:
        super().__init__(diagnostic.message or diagnostic.code)
        self.diagnostic = diagnostic


class _DuplicateKeyError(ValueError):
    def __init__(self, key: str) -> None:
        super().__init__(key)
        self.key = key


def _reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result: dict[str, Any] = {}
    for key, value in pairs:
        if key in result:
            raise _DuplicateKeyError(key)
        result[key] = value
    return result


def _too_deep(value: object) -> bool:
    stack: list[tuple[object, int]] = [(value, 1)]
    while stack:
        current, depth = stack.pop()
        if depth > _MAX_NESTING_DEPTH:
            return True
        if isinstance(current, dict):
            stack.extend((child, depth + 1) for child in current.values())
        elif isinstance(current, list):
            stack.extend((child, depth + 1) for child in current)
    return False


def parse_raw_json(text: str) -> Any:
    """解析原始 JSON，失败时抛出带稳定诊断码的 `RawJsonError`。"""
    try:
        document = json.loads(text, object_pairs_hook=_reject_duplicate_keys)
    except _DuplicateKeyError as error:
        raise RawJsonError(
            Diagnostic(
                code="duplicate_key",
                path="",
                message=f"重复的对象键：{error.key}",
                details={"key": error.key},
            )
        ) from None
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise RawJsonError(
            Diagnostic(code="invalid_json", path="", message=f"不是合法 JSON：{error}")
        ) from None

    if _too_deep(document):
        raise RawJsonError(
            Diagnostic(
                code="limit_exceeded",
                path="",
                message=f"JSON 嵌套深度超过 {_MAX_NESTING_DEPTH}",
            )
        )
    return document
