"""健康检查端点。

路径由根应用统一加上业务前缀（默认 `/api`），即 `GET /api/health`。
"""

from __future__ import annotations

from fastapi import APIRouter, Request
from pydantic import BaseModel

__all__ = ["router"]

router = APIRouter(tags=["health"])


class ComponentReport(BaseModel):
    """单个组件的健康报告。"""

    name: str
    state: str
    message: str | None = None


class HealthReport(BaseModel):
    """整体健康报告。"""

    status: str
    components: dict[str, ComponentReport]


@router.get("/health", response_model=HealthReport)
async def health(request: Request) -> HealthReport:
    """报告服务整体状态与各组件状态。"""
    registry = request.app.state.health_registry
    overall, components = await registry.collect()
    return HealthReport(
        status=overall,
        components={
            name: ComponentReport(
                name=status.name,
                state=status.state,
                message=status.message,
            )
            for name, status in components.items()
        },
    )
