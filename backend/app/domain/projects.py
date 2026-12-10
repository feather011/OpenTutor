"""学习项目（LearningProject）的业务服务层。

设计依据：

* **领域模型与持久化模型分离**：领域实体 `Project` 不带 ORM 痕迹，
  ORM 行是 `app.models.learning_project.LearningProjectRow`。
  业务规则不依赖 SQLAlchemy，API 层也不直接碰 ORM。
* **用户隔离在数据层成立**（design.md D4）：所有查询都带 `user_id` 过滤；
  命中不到行时抛 `ResourceNotFound`（404），而不是 403——403 会泄露
  "这个 id 确实存在"这一事实。
* **一次业务写入是一个事务**（spec：A business write is one transaction）：
  写操作在服务层显式 `commit`，读操作不提交。
* **进度是估算，不是测量**（spec：Reported progress states its basis）：
  进度百分比仍按 0、basis 恒为 `estimated`（汇总规则需要单独的产品决定）；
  `evidenceCount` 是该项目下**已完成评估**的真实数量。
  `mock` 这个 basis 永远不会出现在业务 API 的响应里。
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput, ResourceNotFound
from app.core.time import ensure_utc, next_updated_at, utc_now
from app.domain.activities import record_activity
from app.domain.assessments import STATUS_COMPLETED, delete_assessments_for_project
from app.domain.knowledge import delete_knowledge_for_project
from app.domain.learning_book_deletion import delete_learning_books_for_project
from app.domain.project_relations import ProjectRelations, derive_project_relations
from app.domain.question_bank import delete_question_bank_for_project
from app.domain.tasks import delete_tasks_for_project
from app.models.assessment import AssessmentRow
from app.models.learning_path import (
    LearningPathArtifactRow,
    LearningPathCandidateRow,
    LearningPathDraftRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.resource_project import ResourceProjectRow

__all__ = [
    "NO_EVIDENCE_SUMMARY",
    "ProgressBasis",
    "Project",
    "ProjectDraft",
    "ProjectPatch",
    "ProjectProgress",
    "ProjectService",
    "ProjectStatus",
]

#: 状态的中文标签（活动描述用）。
_STATUS_LABELS = {"active": "进行中", "paused": "暂停", "completed": "已完成"}

#: 项目名的最大长度。
NAME_MAX_LENGTH = 200
#: 学科 / 领域标签的最大长度。
SUBJECT_MAX_LENGTH = 200

#: 没有学习证据时的进度摘要文案。
#:
#: 文案刻意**不依赖项目的创建时间**（决策 A1）：项目被改名、改状态之后，
#: 这句话依然成立——它描述的是"目前没有证据"这一事实，而不是"刚创建"这一时刻。
#: 早期版本写的是「项目刚创建，……」，改名后这句话就不再准确了。
NO_EVIDENCE_SUMMARY = "暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。"


class ProjectStatus(StrEnum):
    """项目状态。取值与前端领域类型 `ProjectStatus` 一致。"""

    ACTIVE = "active"
    PAUSED = "paused"
    COMPLETED = "completed"


class ProgressBasis(StrEnum):
    """进度来源。

    **没有 `mock`**：业务 API 永远不报告演示数据（spec：The business API never
    reports mock progress）。演示数据只存在于前端的 Mock 实现里。
    """

    RECORDED = "recorded"
    ESTIMATED = "estimated"


@dataclass(frozen=True)
class ProjectProgress:
    """项目进度摘要。"""

    percent: int
    basis: ProgressBasis
    updated_at: datetime
    evidence_count: int
    summary: str


@dataclass(frozen=True)
class Project:
    """学习项目（领域实体）。"""

    id: str
    name: str
    goal: str
    description: str
    subject: str
    status: ProjectStatus
    created_at: datetime
    updated_at: datetime
    progress: ProjectProgress
    relations: ProjectRelations


@dataclass(frozen=True)
class ProjectDraft:
    """创建项目时的输入。

    只有 `name` 必填，其余字段使用默认值（决策 C1）：新建项目是一个
    "先立个名字、之后再补细节"的轻量动作，不该逼用户一次填完五项。
    """

    name: str
    goal: str = ""
    description: str = ""
    subject: str = ""
    status: ProjectStatus = ProjectStatus.ACTIVE


@dataclass(frozen=True)
class ProjectPatch:
    """更新项目时的输入。

    字段为 `None` 表示"这次请求没有提供它"，保持原值不变。
    """

    name: str | None = None
    goal: str | None = None
    description: str | None = None
    subject: str | None = None
    status: ProjectStatus | None = None


class ProjectService:
    """学习项目服务。

    一个实例绑定一个会话；写操作在方法内部提交，因此"一次业务写入是一个事务"。
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    # ------------------------------------------------------------------ 读

    async def list_projects(
        self,
        user_id: str,
        status: ProjectStatus | None = None,
    ) -> list[Project]:
        """列出当前用户的项目，可按状态过滤。

        结果按创建时间倒序（新的在前），与前端 Mock 的行为一致。
        """
        statement = select(LearningProjectRow).where(LearningProjectRow.user_id == user_id)
        if status is not None:
            statement = statement.where(LearningProjectRow.status == status.value)
        statement = statement.order_by(
            LearningProjectRow.created_at.desc(),
            LearningProjectRow.id.desc(),
        )
        rows = (await self._session.execute(statement)).scalars().all()
        return [await self._to_domain(row) for row in rows]

    async def get_project(self, user_id: str, project_id: str) -> Project:
        """按 id 取项目。

        项目不存在、或属于别的用户，都按"不存在"处理（design.md D4）。
        """
        row = await self._find_row(user_id, project_id)
        if row is None:
            raise ResourceNotFound(f"学习项目不存在: {project_id}")
        return await self._to_domain(row)

    # ------------------------------------------------------------------ 写

    async def create_project(self, user_id: str, draft: ProjectDraft) -> Project:
        """创建项目。

        归属用户由服务端填充：`user_id` 只来自身份解析结果，客户端无从干预。
        """
        name = _require_name(draft.name)
        subject = _require_subject(draft.subject)
        now = utc_now()
        row = LearningProjectRow(
            id=str(uuid.uuid4()),
            name=name,
            goal=draft.goal.strip(),
            description=draft.description.strip(),
            subject=subject,
            status=draft.status.value,
            user_id=user_id,
            created_at=now,
            updated_at=now,
        )
        self._session.add(row)
        await record_activity(
            self._session,
            user_id=user_id,
            kind="project",
            title=f"创建了项目「{name}」",
            detail="新的学习项目已建立",
            project_id=row.id,
            project_name=name,
            related_id=row.id,
        )
        await self._session.commit()
        return await self._to_domain(row)

    async def update_project(
        self,
        user_id: str,
        project_id: str,
        patch: ProjectPatch,
    ) -> Project:
        """更新项目。

        没有提供的字段保持不变；`updated_at` 严格大于上一次的值。
        归属用户不可修改。
        """
        row = await self._find_row(user_id, project_id)
        if row is None:
            raise ResourceNotFound(f"学习项目不存在: {project_id}")

        previous_status = row.status

        if patch.name is not None:
            row.name = _require_name(patch.name)
        if patch.goal is not None:
            row.goal = patch.goal.strip()
        if patch.description is not None:
            row.description = patch.description.strip()
        if patch.subject is not None:
            row.subject = _require_subject(patch.subject)
        if patch.status is not None:
            row.status = patch.status.value

        row.updated_at = next_updated_at(row.updated_at)
        if row.status != previous_status:
            # 只有状态变化值得进活动流；改名 / 改目标不产生记录，避免活动流变成审计日志。
            await record_activity(
                self._session,
                user_id=user_id,
                kind="project",
                title=f"项目「{row.name}」状态改为「{_STATUS_LABELS.get(row.status, row.status)}」",
                detail=f"从「{_STATUS_LABELS.get(previous_status, previous_status)}」"
                f"改为「{_STATUS_LABELS.get(row.status, row.status)}」",
                project_id=row.id,
                project_name=row.name,
                related_id=row.id,
            )
        await self._session.commit()
        return await self._to_domain(row)

    # -------------------------------------------------------------- 内部

    async def delete_project(self, user_id: str, project_id: str) -> None:
        """删除学习项目及其项目关联。

        **不删除资源本身**：资源与项目是多对多，资料可以独立存在。这里只清掉
        `resource_projects` 中指向该项目的关联行，`resources` 表一行不动。

        SQLite 默认不启用外键约束，`ON DELETE CASCADE` 不会生效，因此关联行在这里
        **显式删除**，不依赖数据库级联。

        不存在或不属于当前用户的项目一律抛 404——与读取、更新保持同一语义。
        """
        row = await self._find_row(user_id, project_id)
        if row is None:
            raise ResourceNotFound(f"学习项目不存在: {project_id}")

        # Serialize against question-bank writes on PostgreSQL: they lock the
        # project row before inserting, so a delete that runs first makes the
        # insert wait and then see the project gone.
        await self._session.execute(
            select(LearningProjectRow.id)
            .where(
                LearningProjectRow.id == project_id,
                LearningProjectRow.user_id == user_id,
            )
            .with_for_update()
        )

        await self._session.execute(
            delete(ResourceProjectRow).where(ResourceProjectRow.project_id == project_id)
        )
        # 任务必须归属项目：删项目时一并删除，避免留下指向不存在项目的任务。
        # 知识结构同理：章节挂在项目下，节点挂在章节下，一并显式删除。
        # SQLite 默认不启用外键约束，这些都不依赖数据库级联。
        await delete_tasks_for_project(self._session, project_id)
        await delete_learning_books_for_project(self._session, project_id)
        await delete_knowledge_for_project(self._session, project_id)
        # 题库、复习与复练尝试同样显式删除（SQLite 不启用外键级联）。
        await delete_question_bank_for_project(self._session, project_id)
        # 评估挂在项目下：题目、作答与知识点关联一并显式删除。
        await delete_assessments_for_project(self._session, project_id)
        # 学习路径草稿、候选与 artifact 只属于项目；SQLite 不启用外键级联。
        draft_ids = select(LearningPathDraftRow.id).where(
            LearningPathDraftRow.project_id == project_id
        )
        await self._session.execute(
            delete(LearningPathArtifactRow).where(LearningPathArtifactRow.draft_id.in_(draft_ids))
        )
        await self._session.execute(
            delete(LearningPathCandidateRow).where(
                LearningPathCandidateRow.draft_id.in_(
                    select(LearningPathDraftRow.id).where(
                        LearningPathDraftRow.project_id == project_id
                    )
                )
            )
        )
        await self._session.execute(
            delete(LearningPathDraftRow).where(LearningPathDraftRow.project_id == project_id)
        )
        # 删除事件在删行之前写入：项目名快照要带上，历史活动在项目消失后仍可读。
        await record_activity(
            self._session,
            user_id=user_id,
            kind="project",
            title=f"删除了项目「{row.name}」",
            detail="项目连同它的任务、知识结构、评估与题库已删除；学习资源本身保留",
            project_id=row.id,
            project_name=row.name,
            related_id=row.id,
        )
        await self._session.delete(row)
        await self._session.commit()

    async def _completed_assessment_count(self, project_id: str) -> int:
        """项目的已完成评估数（证据计数）。"""
        count = await self._session.scalar(
            select(func.count())
            .select_from(AssessmentRow)
            .where(
                AssessmentRow.project_id == project_id,
                AssessmentRow.status == STATUS_COMPLETED,
            )
        )
        return int(count or 0)

    async def _find_row(self, user_id: str, project_id: str) -> LearningProjectRow | None:
        """按 (id, user_id) 取一行；不属于当前用户就当没有。"""
        statement = select(LearningProjectRow).where(
            LearningProjectRow.id == project_id,
            LearningProjectRow.user_id == user_id,
        )
        return (await self._session.execute(statement)).scalars().first()

    async def _to_domain(self, row: LearningProjectRow) -> Project:
        """ORM 行 → 领域实体（含关系派生与进度计算）。"""
        relations = await derive_project_relations(self._session, row.id)
        created_at = ensure_utc(row.created_at)
        completed_assessments = await self._completed_assessment_count(row.id)
        return Project(
            id=row.id,
            name=row.name,
            goal=row.goal,
            description=row.description,
            subject=row.subject,
            status=ProjectStatus(row.status),
            created_at=created_at,
            updated_at=ensure_utc(row.updated_at),
            progress=ProjectProgress(
                # 进度百分比仍按 0 / 估算：汇总规则（是否按节点掌握度平均、
                # 是否计入任务）需要一个单独的产品决定，不能在这里随手发明。
                percent=0,
                basis=ProgressBasis.ESTIMATED,
                # 进度的时间戳表示"这批证据的采集时间"；时间戳不因改名改状态推进。
                updated_at=created_at,
                # 已完成评估是**事实**，如实计入证据条数。
                evidence_count=completed_assessments,
                summary=(
                    f"已记录 {completed_assessments} 次评估，但项目进度汇总规则尚未接入"
                    "评估证据，进度仍按 0 计入。"
                    if completed_assessments
                    else NO_EVIDENCE_SUMMARY
                ),
            ),
            relations=relations,
        )


def _require_name(value: str) -> str:
    """项目名：去掉首尾空白后不能为空，且不超长。"""
    name = value.strip()
    if not name:
        raise InvalidInput("项目名称不能为空")
    if len(name) > NAME_MAX_LENGTH:
        raise InvalidInput(f"项目名称不能超过 {NAME_MAX_LENGTH} 个字符")
    return name


def _require_subject(value: str) -> str:
    """学科 / 领域标签：可为空，但有长度上限。"""
    subject = value.strip()
    if len(subject) > SUBJECT_MAX_LENGTH:
        raise InvalidInput(f"学科标签不能超过 {SUBJECT_MAX_LENGTH} 个字符")
    return subject
