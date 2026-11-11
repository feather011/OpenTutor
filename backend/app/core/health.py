"""健康检查：组件探针注册表。

设计依据（spec：Health reporting covers database reachability）：健康端点要能区分
"服务正常"和"数据库不可达"。

为了让"哪些组件参与健康判定"成为一个可扩展、可注入的约定，而不是写死在端点里的
if-else，这里用**探针注册表**：每个被检查的组件提供一个异步探针，探针返回自己的
组件状态，注册表负责汇总。

这一层是通用契约，不认识数据库。数据库相关的探针实现在 `app.db.health`，
由根应用在启动时注册——这样核心层不依赖任何基础设施实现。
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Literal

__all__ = [
    "ComponentState",
    "ComponentStatus",
    "HealthRegistry",
    "OverallState",
    "Probe",
]

ComponentState = Literal["ok", "unhealthy", "unavailable"]
OverallState = Literal["ok", "unhealthy"]


@dataclass(frozen=True)
class ComponentStatus:
    """单个被检查组件的状态。"""

    name: str
    state: ComponentState
    message: str | None = None


Probe = Callable[[], Awaitable[ComponentStatus]]


class HealthRegistry:
    """收集各组件探针的结果。"""

    def __init__(self) -> None:
        self._probes: list[Probe] = []

    def register(self, probe: Probe) -> None:
        """注册一个组件探针。"""
        self._probes.append(probe)

    async def collect(self) -> tuple[OverallState, dict[str, ComponentStatus]]:
        """执行全部探针，返回整体状态与逐组件状态。

        整体状态为 `unhealthy` 当且仅当存在 `unhealthy` 的组件。
        `unavailable` 表示该组件在本阶段尚未接入（例如 PostgreSQL 探针），
        它会被如实报告，但不判定服务为不健康。
        """
        components: dict[str, ComponentStatus] = {}
        for probe in self._probes:
            status = await probe()
            components[status.name] = status
        overall: OverallState = (
            "unhealthy"
            if any(status.state == "unhealthy" for status in components.values())
            else "ok"
        )
        return overall, components
