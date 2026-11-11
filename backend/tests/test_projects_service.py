"""学习项目服务层。

对应 tasks.md 3.1 / 3.3：创建语义、列表与过滤、按 id 取回、更新语义、
用户隔离。业务规则不依赖 HTTP，也不依赖 ORM。
"""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import next_updated_at
from app.domain.projects import (
    NO_EVIDENCE_SUMMARY,
    ProgressBasis,
    Project,
    ProjectDraft,
    ProjectPatch,
    ProjectService,
    ProjectStatus,
)

USER_A = "user-a"
USER_B = "user-b"


def _service(session: AsyncSession) -> ProjectService:
    return ProjectService(session)


# --------------------------------------------------------------------- 创建


async def test_只提供名称也能创建其余字段用默认值(migrated_session: AsyncSession) -> None:
    project = await _service(migrated_session).create_project(USER_A, ProjectDraft(name="量子力学"))

    assert project.name == "量子力学"
    assert project.goal == ""
    assert project.description == ""
    assert project.subject == ""
    assert project.status is ProjectStatus.ACTIVE


async def test_名称去掉首尾空白(migrated_session: AsyncSession) -> None:
    project = await _service(migrated_session).create_project(
        USER_A, ProjectDraft(name="  线性代数  ")
    )

    assert project.name == "线性代数"


async def test_空名称被拒绝(migrated_session: AsyncSession) -> None:
    with pytest.raises(InvalidInput):
        await _service(migrated_session).create_project(USER_A, ProjectDraft(name="   "))


async def test_初始进度语义与前端_mock_逐字段一致(migrated_session: AsyncSession) -> None:
    """对应 tasks.md 3.1：与 `frontend/src/api/domain/learning.ts` 的 Mock 版对齐。

    Mock 的 `createProject` 写死：进度 0、basis 为 `estimated`、
    证据条数 0、进度时间戳等于创建时间、五个关系列表为空。
    """
    project = await _service(migrated_session).create_project(USER_A, ProjectDraft(name="项目"))

    assert project.progress.percent == 0
    assert project.progress.basis is ProgressBasis.ESTIMATED
    assert project.progress.evidence_count == 0
    assert project.progress.summary == NO_EVIDENCE_SUMMARY
    assert project.progress.updated_at == project.created_at
    assert project.relations.resource_ids == ()
    assert project.relations.knowledge_node_ids == ()
    assert project.relations.task_ids == ()
    assert project.relations.assessment_ids == ()
    assert project.relations.mentor_session_ids == ()


async def test_进度摘要不依赖项目创建时间(migrated_session: AsyncSession) -> None:
    """决策 A1：摘要描述的是"目前没有证据"，不是"刚创建"。

    改名、改状态之后，这句话依然成立。
    """
    service = _service(migrated_session)
    project = await service.create_project(USER_A, ProjectDraft(name="项目"))

    updated = await service.update_project(USER_A, project.id, ProjectPatch(name="改了名"))

    assert updated.progress.summary == project.progress.summary
    assert "创建" not in updated.progress.summary


async def test_进度来源永远不会是_mock(migrated_session: AsyncSession) -> None:
    project = await _service(migrated_session).create_project(USER_A, ProjectDraft(name="项目"))

    assert project.progress.basis is not None
    assert project.progress.basis.value in {"recorded", "estimated"}


async def test_归属用户由服务端填充客户端无法指定(migrated_session: AsyncSession) -> None:
    """`ProjectDraft` 里根本没有归属用户这一项，客户端无从干预。"""
    draft = ProjectDraft(name="项目")

    assert not hasattr(draft, "user_id")
    assert not hasattr(draft, "userId")

    project = await _service(migrated_session).create_project(USER_A, draft)
    listing = await _service(migrated_session).list_projects(USER_A)

    assert [item.id for item in listing] == [project.id]
    assert await _service(migrated_session).list_projects(USER_B) == []


async def test_创建时间与更新时间在创建时相同(migrated_session: AsyncSession) -> None:
    project = await _service(migrated_session).create_project(USER_A, ProjectDraft(name="项目"))

    assert project.created_at == project.updated_at


# --------------------------------------------------------------------- 读取


async def test_列表只包含当前用户的项目(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    await service.create_project(USER_A, ProjectDraft(name="A 的项目"))
    await service.create_project(USER_B, ProjectDraft(name="B 的项目"))

    names = [project.name for project in await service.list_projects(USER_A)]

    assert names == ["A 的项目"]


async def test_列表可以按状态过滤(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    await service.create_project(USER_A, ProjectDraft(name="进行中"))
    await service.create_project(USER_A, ProjectDraft(name="已暂停", status=ProjectStatus.PAUSED))
    await service.create_project(
        USER_A, ProjectDraft(name="已完成", status=ProjectStatus.COMPLETED)
    )

    paused = await service.list_projects(USER_A, ProjectStatus.PAUSED)

    assert [project.name for project in paused] == ["已暂停"]


async def test_按_id_取回自己的项目(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="项目"))

    fetched = await service.get_project(USER_A, created.id)

    assert fetched.id == created.id
    assert fetched.name == "项目"


async def test_取回不存在的项目按不存在处理(migrated_session: AsyncSession) -> None:
    with pytest.raises(ResourceNotFound):
        await _service(migrated_session).get_project(USER_A, "不存在的 id")


async def test_取回别人的项目按不存在处理(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="A 的项目"))

    with pytest.raises(ResourceNotFound):
        await service.get_project(USER_B, created.id)


# --------------------------------------------------------------------- 更新


async def test_未提供的字段保持不变(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(
        USER_A,
        ProjectDraft(
            name="原名",
            goal="原目标",
            description="原描述",
            subject="物理",
            status=ProjectStatus.ACTIVE,
        ),
    )

    updated = await service.update_project(USER_A, created.id, ProjectPatch(name="新名"))

    assert updated.name == "新名"
    assert updated.goal == "原目标"
    assert updated.description == "原描述"
    assert updated.subject == "物理"
    assert updated.status is ProjectStatus.ACTIVE


async def test_更新会推进更新时间戳(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="项目"))

    updated = await service.update_project(USER_A, created.id, ProjectPatch(name="改名"))

    assert updated.updated_at > created.updated_at
    assert updated.updated_at > created.created_at


async def test_更新时间戳严格递增(migrated_session: AsyncSession) -> None:
    """决策 4：`updatedAt` 必须**严格大于**上一次的值，不只是"大于创建时间"。"""
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="项目"))

    first = await service.update_project(USER_A, created.id, ProjectPatch(name="一次"))
    second = await service.update_project(USER_A, created.id, ProjectPatch(name="两次"))
    third = await service.update_project(USER_A, created.id, ProjectPatch(name="三次"))

    assert created.updated_at < first.updated_at
    assert first.updated_at < second.updated_at
    assert second.updated_at < third.updated_at


def test_同一微秒内的连续更新时间戳仍然严格递增() -> None:
    """系统时钟不动时（同一微秒）也必须严格递增。"""
    base = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)

    first = next_updated_at(base)
    second = next_updated_at(first)

    assert first > base
    assert second > first


async def test_更新不会改变进度证据(migrated_session: AsyncSession) -> None:
    """改名或改状态不产生新的学习证据，进度数值与证据条数不变。"""
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="项目"))

    updated = await service.update_project(
        USER_A,
        created.id,
        ProjectPatch(name="改名", status=ProjectStatus.COMPLETED),
    )

    assert updated.progress.percent == created.progress.percent
    assert updated.progress.evidence_count == created.progress.evidence_count
    assert updated.progress.basis is created.progress.basis


async def test_更新别人的项目按不存在处理且项目未被改动(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="A 的项目"))

    with pytest.raises(ResourceNotFound):
        await service.update_project(USER_B, created.id, ProjectPatch(name="被改了"))

    unchanged = await service.get_project(USER_A, created.id)
    assert unchanged.name == "A 的项目"
    assert unchanged.updated_at == created.updated_at


async def test_更新不存在的项目按不存在处理(migrated_session: AsyncSession) -> None:
    with pytest.raises(ResourceNotFound):
        await _service(migrated_session).update_project(
            USER_A, "不存在的 id", ProjectPatch(name="x")
        )


async def test_更新请求不能修改归属用户(migrated_session: AsyncSession) -> None:
    """补丁里没有归属用户这一项，因此不存在"改归属"的可能。"""
    assert "user_id" not in ProjectPatch.__dataclass_fields__
    assert "userId" not in ProjectPatch.__dataclass_fields__


async def test_更新后的项目仍然属于原用户(migrated_session: AsyncSession) -> None:
    service = _service(migrated_session)
    created = await service.create_project(USER_A, ProjectDraft(name="项目"))

    await service.update_project(USER_A, created.id, ProjectPatch(name="改名"))

    assert await service.list_projects(USER_B) == []
    assert len(await service.list_projects(USER_A)) == 1


def test_领域实体与持久化模型是分开的两套类型() -> None:
    """业务规则不依赖 ORM：领域实体上没有 SQLAlchemy 的痕迹。"""
    assert not hasattr(Project, "__table__")
    assert not hasattr(Project, "__tablename__")
