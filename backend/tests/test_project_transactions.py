"""事务边界。

对应 spec：A business write is one transaction。

覆盖三件事：

1. 一次写入中途失败**不留部分状态**；
2. 回滚之后，**同一个 Session** 仍然可以正常使用；
3. 回滚之后，**数据库** 仍然可以正常使用（后续请求照常工作）。
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.identity import USER_ID_HEADER
from app.db.session import create_database
from app.domain.projects import ProjectService
from app.models.learning_project import LearningProjectRow

#: 本文件的用例装配开发身份解析器（见 conftest 的 `header_identity_resolver`），
#: 头名只从 `USER_ID_HEADER` 取，避免在多处硬编码身份契约。
HEADERS = {USER_ID_HEADER: "user-a"}


async def _count(session: AsyncSession) -> int:
    result = await session.execute(select(func.count()).select_from(LearningProjectRow))
    return int(result.scalar_one())


def _row(name: str, user_id: str = "user-a") -> LearningProjectRow:
    from app.core.time import utc_now

    now = utc_now()
    return LearningProjectRow(
        id=f"id-{name}",
        name=name,
        goal="",
        description="",
        subject="",
        status="active",
        user_id=user_id,
        created_at=now,
        updated_at=now,
    )


# ------------------------------------------------------- 多行写入的中途失败


async def test_写入中途失败不留部分状态(migrated_database_url: str) -> None:
    """一次写多行，中途失败：已写入的那几行也不能留下。"""
    database = create_database(migrated_database_url)
    try:
        with pytest.raises(RuntimeError):
            async with database.session_scope() as session:
                session.add(_row("第一行"))
                await session.flush()
                session.add(_row("第二行"))
                await session.flush()
                raise RuntimeError("模拟写入中途失败")

        async with database.session_factory() as session:
            assert await _count(session) == 0
    finally:
        await database.dispose()


# ------------------------------------------------------------ 回滚后的会话


async def test_回滚后同一个会话仍然可用(migrated_database_url: str) -> None:
    """回滚之后，同一个 Session 对象还能继续查询与写入。"""
    database = create_database(migrated_database_url)
    try:
        session = database.session_factory()
        try:
            session.add(_row("会被回滚的一行"))
            await session.flush()
            await session.rollback()

            # 回滚之后：查询正常、写入正常、提交正常。
            assert await _count(session) == 0
            session.add(_row("回滚之后写入的一行"))
            await session.commit()
            assert await _count(session) == 1
        finally:
            await session.close()
    finally:
        await database.dispose()


async def test_回滚后数据库仍然可用(migrated_database_url: str) -> None:
    """回滚之后，数据库本身没有被弄坏：新的会话可以照常读写。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            session.add(_row("会被回滚的一行"))
            await session.flush()
            await session.rollback()

        # 换一个全新的会话：数据库照常可用。
        async with database.session_scope() as session:
            assert await _count(session) == 0
            session.add(_row("回滚之后写入的一行"))
        async with database.session_factory() as session:
            assert await _count(session) == 1
    finally:
        await database.dispose()


# ------------------------------------------------------------- 接口层的行为


def test_接口写入失败时不留下脏数据且服务继续可用(
    migrated_app: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """接口写到一半失败：请求返回 500，数据没有留下，服务还能继续用。"""
    from fastapi import FastAPI

    assert isinstance(migrated_app, FastAPI)

    async def _fail_midway(self: ProjectService, user_id: str, draft: object) -> object:
        # 写入一行，然后失败——模拟"写到一半出问题"。
        self._session.add(_row("写到一半的一行"))
        await self._session.flush()
        raise RuntimeError("模拟写入中途失败")

    monkeypatch.setattr(ProjectService, "create_project", _fail_midway)

    with TestClient(migrated_app, raise_server_exceptions=False) as client:
        failed = client.post("/api/projects", json={"name": "项目"}, headers=HEADERS)
        assert failed.status_code == 500
        assert failed.json()["code"] == "internal_error"

        # 服务没有坏：后续请求照常工作，列表为空（没有留下半截数据）。
        listing = client.get("/api/projects", headers=HEADERS)
        assert listing.status_code == 200
        assert listing.json() == []
