"""真实数据库约束异常下的事务行为。

对应 tasks.md 3.5 与设计审查补充要求：**不能只用 monkeypatch 制造异常**，
必须让数据库自己抛出真实的 `IntegrityError`，再验证事务边界没有被破坏。

覆盖四件事：

1. 真实约束冲突（SQLite CHECK）触发回滚，**不留残留记录**；
2. 冲突之后，**同一个 Session** 仍然可以查询与写入；
3. 冲突之后，**数据库** 仍然可以正常读写（新的会话照常工作）；
4. 业务表上的真实唯一键冲突，以及**接口层**遇到真实数据库错误时的行为。

说明：这里用裸 SQL 建了一张带 CHECK 约束的临时表。它**不是**业务表，
不进入 `app.db.base.Base.metadata`，因此不会污染 Alembic 的 autogenerate
（业务表结构只能由迁移产生）。
"""

from __future__ import annotations

import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.identity import USER_ID_HEADER
from app.core.time import utc_now
from app.db.session import create_database
from app.models.learning_project import LearningProjectRow

#: 本文件的用例装配开发身份解析器（见 conftest 的 `header_identity_resolver`），
#: 头名只从 `USER_ID_HEADER` 取，避免在多处硬编码身份契约。
HEADERS = {USER_ID_HEADER: "user-a"}

#: 带真实 CHECK 约束的临时表名（不是业务表）。
CONSTRAINT_TABLE = "constraint_probe"

#: `value` 等于 'forbidden' 时违反 CHECK 约束，由数据库自己拒绝写入。
CONSTRAINT_DDL = (
    f"CREATE TABLE {CONSTRAINT_TABLE} ("
    "id INTEGER PRIMARY KEY, "
    "value TEXT NOT NULL CHECK (value <> 'forbidden'))"
)

#: 业务表上的人为触发器：插入指定名称时由数据库直接报错。
TRIGGER_NAME = "reject_project_name"
TRIGGER_DDL = f"""
CREATE TRIGGER {TRIGGER_NAME}
BEFORE INSERT ON learning_projects
WHEN NEW.name = '触发失败'
BEGIN
    SELECT RAISE(ABORT, 'rejected by trigger');
END
"""


async def _create_constraint_table(engine: AsyncEngine) -> None:
    async with engine.begin() as connection:
        await connection.execute(text(CONSTRAINT_DDL))


async def _probe_count(session: AsyncSession) -> int:
    result = await session.execute(text(f"SELECT COUNT(*) FROM {CONSTRAINT_TABLE}"))
    return int(result.scalar_one())


async def _insert(session: AsyncSession, row_id: int, value: str) -> None:
    await session.execute(
        text(f"INSERT INTO {CONSTRAINT_TABLE} (id, value) VALUES (:id, :value)"),
        {"id": row_id, "value": value},
    )


def _row(name: str, user_id: str = "user-a") -> LearningProjectRow:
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


# ------------------------------------------------------- 真实 CHECK 约束冲突


async def test_真实约束冲突触发回滚且不留残留记录(migrated_database_url: str) -> None:
    """先写一行合法数据，再写一行违反 CHECK 的数据：整笔事务回滚，合法那行也不留下。"""
    database = create_database(migrated_database_url)
    try:
        await _create_constraint_table(database.engine)

        with pytest.raises(IntegrityError):
            async with database.session_scope() as session:
                await _insert(session, 1, "合法值")
                await _insert(session, 2, "forbidden")

        async with database.session_factory() as session:
            assert await _probe_count(session) == 0
    finally:
        await database.dispose()


async def test_真实约束冲突后同一个会话仍然可用(migrated_database_url: str) -> None:
    """冲突并回滚之后，同一个 Session 对象还能继续查询、写入、提交。"""
    database = create_database(migrated_database_url)
    try:
        await _create_constraint_table(database.engine)
        session = database.session_factory()
        try:
            with pytest.raises(IntegrityError):
                await _insert(session, 1, "forbidden")

            # 冲突之后必须先回滚，事务才算重新可用。
            await session.rollback()

            assert await _probe_count(session) == 0
            await _insert(session, 2, "合法值")
            await session.commit()
            assert await _probe_count(session) == 1
        finally:
            await session.close()
    finally:
        await database.dispose()


async def test_真实约束冲突后数据库仍然可用(migrated_database_url: str) -> None:
    """冲突之后，换一个全新的会话：数据库照常读写。"""
    database = create_database(migrated_database_url)
    try:
        await _create_constraint_table(database.engine)

        async with database.session_factory() as session:
            with pytest.raises(IntegrityError):
                await _insert(session, 1, "forbidden")
            await session.rollback()

        # 全新会话：读得到、写得了。
        async with database.session_scope() as session:
            assert await _probe_count(session) == 0
            await _insert(session, 3, "合法值")
        async with database.session_factory() as session:
            assert await _probe_count(session) == 1
    finally:
        await database.dispose()


# --------------------------------------------------------- 业务表上的真实冲突


async def test_业务表主键冲突同样回滚且不留残留(migrated_database_url: str) -> None:
    """业务表上的真实唯一键冲突：第二次写入整笔回滚，第一笔不受影响。"""
    database = create_database(migrated_database_url)
    try:
        async with database.session_scope() as session:
            session.add(_row("同一行"))
            await session.flush()

        with pytest.raises(IntegrityError):
            async with database.session_scope() as session:
                session.add(_row("同一行"))
                await session.flush()

        async with database.session_factory() as session:
            result = await session.execute(select(func.count()).select_from(LearningProjectRow))
            assert int(result.scalar_one()) == 1
    finally:
        await database.dispose()


def test_接口遇到真实数据库错误时不留下脏数据且服务继续可用(
    migrated_app: FastAPI,
    migrated_database_url: str,
) -> None:
    """接口写入触发数据库真实报错：返回 500，数据没有留下，服务还能继续用。"""

    async def _install_trigger() -> None:
        database = create_database(migrated_database_url)
        try:
            async with database.engine.begin() as connection:
                await connection.execute(text(TRIGGER_DDL))
        finally:
            await database.dispose()

    asyncio.run(_install_trigger())

    with TestClient(migrated_app, raise_server_exceptions=False) as client:
        failed = client.post("/api/projects", json={"name": "触发失败"}, headers=HEADERS)
        assert failed.status_code == 500
        assert failed.json()["code"] == "internal_error"

        # 没有留下半截数据。
        assert client.get("/api/projects", headers=HEADERS).json() == []

        # 服务没有坏：后续写入照常成功。
        ok = client.post("/api/projects", json={"name": "正常项目"}, headers=HEADERS)
        assert ok.status_code == 201, ok.text
        assert len(client.get("/api/projects", headers=HEADERS).json()) == 1
