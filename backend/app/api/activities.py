"""学习活动的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/activities` | 列出当前账号的活动，支持 `?projectId=` `?limit=` |
| `DELETE` | `/api/activities/{id}` | 删除自己的一条历史活动（204；前端不暴露入口） |

**没有创建端点**：活动只能由成功的业务写入在同一事务里产生（见
`app/domain/activities.py`）。跨账号与不存在一律 404。
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.activities import MAX_ACTIVITY_LIMIT, Activity, ActivityService
from app.schemas.activities import ActivityResponse

__all__ = ["create_activities_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_response(activity: Activity) -> ActivityResponse:
    return ActivityResponse(
        id=activity.id,
        project_id=activity.project_id,
        project_name=activity.project_name,
        kind=activity.kind,
        title=activity.title,
        detail=activity.detail,
        outcome=activity.outcome,
        related_id=activity.related_id,
        occurred_at=activity.occurred_at,
    )


def create_activities_router(identity_resolver: IdentityResolver) -> APIRouter:
    """按注入的身份解析器构造活动路由。"""
    router = APIRouter(prefix="/activities", tags=["activities"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("", response_model=list[ActivityResponse])
    async def list_activities(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        limit: Annotated[int | None, Query(ge=1, le=MAX_ACTIVITY_LIMIT)] = None,
    ) -> list[ActivityResponse]:
        """列出当前账号的活动（按发生时间倒序）。"""
        service = ActivityService(session)
        activities = await service.list(user_id, project_id=project_id, limit=limit)
        return [_to_response(activity) for activity in activities]

    @router.delete("/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_activity(
        activity_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """回收自己的一条历史活动。"""
        service = ActivityService(session)
        await service.delete(user_id, activity_id)

    return router
