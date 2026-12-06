"""学习计划服务层的边界用例。

这里覆盖 API 用例不容易触发的分支：并发下两个请求同时通过"是否已安排"的预检查，
由数据库唯一约束兜底——`IntegrityError` 必须被映射成 409，而不是 500。
"""

from __future__ import annotations

from datetime import date
from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import Conflict
from app.domain.plan import PlanService


class _DuplicateOnCommitSession:
    """第一次 `scalar()` 返回任务，第二次返回 None（预检查未命中），flush 时撞唯一约束。"""

    def __init__(self) -> None:
        self._scalar_calls = 0
        self.rolled_back = False
        self.added: list[Any] = []

    async def scalar(self, _statement: Any) -> Any:
        self._scalar_calls += 1
        if self._scalar_calls == 1:
            return SimpleNamespace(status="todo")
        return None

    def add(self, row: Any) -> None:
        self.added.append(row)

    async def flush(self) -> None:
        raise IntegrityError("INSERT INTO plan_entries", {}, Exception("UNIQUE"))

    async def commit(self) -> None:
        return None

    async def rollback(self) -> None:
        self.rolled_back = True


async def test_唯一约束冲突映射为409并回滚() -> None:
    session = _DuplicateOnCommitSession()
    service = PlanService(cast(AsyncSession, session))

    with pytest.raises(Conflict, match="已经安排过"):
        await service.schedule("user-a", "task-1", date(2026, 11, 23))

    assert session.rolled_back is True
    assert len(session.added) == 1
