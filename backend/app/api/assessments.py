"""评估的业务路由。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/assessments` | 列表（摘要），支持 `?projectId=` `?status=` |
| `POST` | `/api/assessments` | 创建草稿（201） |
| `GET` | `/api/assessments/{id}` | 详情（题目与选项，不含正确答案） |
| `PATCH` | `/api/assessments/{id}` | 编辑（仅草稿） |
| `DELETE` | `/api/assessments/{id}` | 删除（204） |
| `POST` | `/api/assessments/{id}/submit` | 提交作答并返回结果 |
| `GET` | `/api/assessments/{id}/result` | 结果视图（未完成时 409） |

跨账号与不存在一律 404；编辑/重复提交已完成的评估返回 409。路由与其它业务模块同构：
工厂函数 + 注入的身份解析器。
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import InvalidInput
from app.core.identity import IdentityResolver
from app.db.session import get_session
from app.domain.assessments import (
    Assessment,
    AssessmentAnswerDraft,
    AssessmentDraft,
    AssessmentPatch,
    AssessmentResult,
    AssessmentService,
    QuestionDraft,
)
from app.schemas.assessments import (
    AssessmentCreateRequest,
    AssessmentDetailResponse,
    AssessmentQuestionResponse,
    AssessmentResponse,
    AssessmentResultResponse,
    AssessmentSubmitRequest,
    AssessmentUpdateRequest,
    QuestionRequest,
    QuestionResultResponse,
)

__all__ = ["create_assessments_router"]

SessionDep = Annotated[AsyncSession, Depends(get_session)]


def _to_assessment(assessment: Assessment) -> AssessmentResponse:
    """领域实体 → 响应体。"""
    return AssessmentResponse(
        id=assessment.id,
        project_id=assessment.project_id,
        title=assessment.title,
        description=assessment.description,
        kind=assessment.kind,
        status=assessment.status,
        score=assessment.score,
        max_score=assessment.max_score,
        knowledge_node_ids=list(assessment.knowledge_node_ids),
        question_count=assessment.question_count,
        created_at=assessment.created_at,
        updated_at=assessment.updated_at,
        completed_at=assessment.completed_at,
    )


def _to_question_drafts(questions: list[QuestionRequest]) -> tuple[QuestionDraft, ...]:
    return tuple(
        QuestionDraft(
            kind=question.kind,
            prompt=question.prompt,
            options=tuple(question.options),
            correct_index=question.correct_index,
            points=question.points,
        )
        for question in questions
    )


def _to_result(result: AssessmentResult) -> AssessmentResultResponse:
    return AssessmentResultResponse(
        assessment=_to_assessment(result.assessment),
        questions=[
            QuestionResultResponse(
                question_id=question.question_id,
                position=question.position,
                kind=question.kind,
                prompt=question.prompt,
                options=list(question.options),
                correct_index=question.correct_index,
                selected_index=question.selected_index,
                is_correct=question.is_correct,
                points=question.points,
                points_awarded=question.points_awarded,
                explanation=question.explanation,
                source=question.source,
            )
            for question in result.questions
        ],
    )


def create_assessments_router(identity_resolver: IdentityResolver) -> APIRouter:
    """按注入的身份解析器构造评估路由。"""
    router = APIRouter(prefix="/assessments", tags=["assessments"])
    UserIdDep = Annotated[str, Depends(identity_resolver)]

    @router.get("", response_model=list[AssessmentResponse])
    async def list_assessments(
        session: SessionDep,
        user_id: UserIdDep,
        project_id: Annotated[str | None, Query(alias="projectId")] = None,
        status_filter: Annotated[str | None, Query(alias="status")] = None,
    ) -> list[AssessmentResponse]:
        """列出当前账号的评估。"""
        service = AssessmentService(session)
        assessments = await service.list_assessments(
            user_id, project_id=project_id, status=status_filter
        )
        return [_to_assessment(assessment) for assessment in assessments]

    @router.post("", response_model=AssessmentResponse, status_code=status.HTTP_201_CREATED)
    async def create_assessment(
        payload: AssessmentCreateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AssessmentResponse:
        """创建草稿评估。项目归属、知识点归属与题目都由服务端校验。"""
        service = AssessmentService(session)
        assessment = await service.create(
            user_id,
            AssessmentDraft(
                project_id=payload.project_id,
                title=payload.title,
                description=payload.description,
                kind=payload.kind,
                knowledge_node_ids=tuple(payload.knowledge_node_ids),
                questions=_to_question_drafts(payload.questions),
            ),
        )
        return _to_assessment(assessment)

    @router.get("/{assessment_id}", response_model=AssessmentDetailResponse)
    async def get_assessment(
        assessment_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AssessmentDetailResponse:
        """取评估详情。作答视图**不含**正确答案。"""
        service = AssessmentService(session)
        assessment, questions = await service.get_with_questions(user_id, assessment_id)
        return AssessmentDetailResponse(
            assessment=_to_assessment(assessment),
            questions=[
                AssessmentQuestionResponse(
                    id=question.id,
                    position=question.position,
                    kind=question.kind,
                    prompt=question.prompt,
                    options=list(question.options),
                    points=question.points,
                )
                for question in questions
            ],
        )

    @router.patch("/{assessment_id}", response_model=AssessmentResponse)
    async def update_assessment(
        assessment_id: str,
        payload: AssessmentUpdateRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AssessmentResponse:
        """编辑草稿。已完成的评估返回 409；`projectId` 一律 422。"""
        if payload.project_id is not None:
            raise InvalidInput("评估不能更换所属项目")
        service = AssessmentService(session)
        assessment = await service.update(
            user_id,
            assessment_id,
            AssessmentPatch(
                title=payload.title,
                description=payload.description,
                kind=payload.kind,
                knowledge_node_ids=(
                    tuple(payload.knowledge_node_ids)
                    if payload.knowledge_node_ids is not None
                    else None
                ),
                questions=(
                    _to_question_drafts(payload.questions)
                    if payload.questions is not None
                    else None
                ),
            ),
        )
        return _to_assessment(assessment)

    @router.delete("/{assessment_id}", status_code=status.HTTP_204_NO_CONTENT)
    async def delete_assessment(
        assessment_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> None:
        """删除评估及其题目、作答与知识点关联。"""
        service = AssessmentService(session)
        await service.delete(user_id, assessment_id)

    @router.post("/{assessment_id}/submit", response_model=AssessmentResultResponse)
    async def submit_assessment(
        assessment_id: str,
        payload: AssessmentSubmitRequest,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AssessmentResultResponse:
        """提交作答。每题恰好一次，评分是确定性的算术。"""
        service = AssessmentService(session)
        result = await service.submit(
            user_id,
            assessment_id,
            [
                AssessmentAnswerDraft(
                    question_id=answer.question_id,
                    selected_index=answer.selected_index,
                )
                for answer in payload.answers
            ],
        )
        return _to_result(result)

    @router.get("/{assessment_id}/result", response_model=AssessmentResultResponse)
    async def get_assessment_result(
        assessment_id: str,
        session: SessionDep,
        user_id: UserIdDep,
    ) -> AssessmentResultResponse:
        """查看结果；未提交的评估返回 409。"""
        service = AssessmentService(session)
        return _to_result(await service.result(user_id, assessment_id))

    return router
