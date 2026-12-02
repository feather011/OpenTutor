"""HTTP 契约的公共基座。

字段名统一用 camelCase 输出（`userId` / `createdAt`），与前端领域类型一一对应；
入参同时接受 snake_case（`populate_by_name=True`），避免服务端内部代码被迫写别名。
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict

__all__ = ["Schema", "to_camel"]


def to_camel(name: str) -> str:
    """snake_case → camelCase。"""
    head, *rest = name.split("_")
    return head + "".join(part.capitalize() for part in rest)


class Schema(BaseModel):
    """camelCase 契约基类。"""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)
