"""探索文档的稳定诊断码与 JSON Pointer。

诊断是跨语言契约的一部分：Python 结构校验与 TypeScript Runtime 必须返回**同一组**
`code`/`path`，并按 `path`、`code`、`message` 排序。`message` 只用于人读，不是契约。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

__all__ = [
    "Diagnostic",
    "json_pointer",
    "sort_diagnostics",
]


def _escape_token(token: object) -> str:
    text = str(token)
    return text.replace("~", "~0").replace("/", "~1")


def json_pointer(parts: Sequence[object] | None) -> str:
    """把路径段转成 RFC 6901 JSON Pointer；根路径是空串。"""
    if not parts:
        return ""
    return "".join(f"/{_escape_token(part)}" for part in parts)


@dataclass(frozen=True, slots=True)
class Diagnostic:
    """一条校验诊断。"""

    code: str
    path: str
    message: str = ""
    details: Mapping[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {"code": self.code, "path": self.path, "message": self.message}
        if self.details:
            data["details"] = dict(self.details)
        return data


def sort_diagnostics(diagnostics: Iterable[Diagnostic]) -> tuple[Diagnostic, ...]:
    """按契约排序并去重：path → code → message。"""
    unique: dict[tuple[str, str, str], Diagnostic] = {}
    for item in diagnostics:
        key = (item.path, item.code, item.message)
        unique.setdefault(key, item)
    return tuple(unique[key] for key in sorted(unique))
