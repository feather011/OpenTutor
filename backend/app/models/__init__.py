"""业务模型包。

约定：所有模型继承 `app.db.base.Base`，由 Alembic 的 `Base.metadata` 统一收集，
DDL 只能通过迁移脚本产生，应用启动时不会隐式建表或改表。

在 `app.models` 被导入时导入各模型模块，模型才会注册进 `Base.metadata`——
Alembic 环境靠这一点拿到 `target_metadata`。
"""

from __future__ import annotations

from app.models.activity import ActivityRow
from app.models.assessment import (
    AssessmentAnswerRow,
    AssessmentNodeRow,
    AssessmentQuestionRow,
    AssessmentRow,
)
from app.models.knowledge import (
    KnowledgeChapterRow,
    KnowledgeNodePrerequisiteRow,
    KnowledgeNodeResourceRow,
    KnowledgeNodeRow,
)
from app.models.learning_book import (
    LearningBookChapterPreviewRow,
    LearningBookChapterRow,
    LearningBookGenerationRunRow,
    LearningBookRow,
)
from app.models.learning_path import (
    LearningPathArtifactRow,
    LearningPathCandidateRow,
    LearningPathDraftRow,
)
from app.models.learning_project import LearningProjectRow
from app.models.mentor import (
    MentorCredentialRow,
    MentorExerciseDraftRow,
    MentorMessageRow,
    MentorSessionRow,
)
from app.models.plan_entry import PlanEntryRow
from app.models.question_bank import (
    QuestionBankAttemptRow,
    QuestionBankItemNodeRow,
    QuestionBankItemRow,
    ReviewItemRow,
)
from app.models.resource import ResourceFileRow, ResourceRow
from app.models.resource_project import ResourceProjectRow
from app.models.session import SessionRow
from app.models.task import TaskRow
from app.models.user import UserRow
from app.models.web_import import (
    ResourceWebSnapshotRow,
    WebImportCandidateRow,
    WebPreviewQuotaRow,
)

__all__ = [
    "ActivityRow",
    "AssessmentAnswerRow",
    "AssessmentNodeRow",
    "AssessmentQuestionRow",
    "AssessmentRow",
    "KnowledgeChapterRow",
    "KnowledgeNodePrerequisiteRow",
    "KnowledgeNodeResourceRow",
    "KnowledgeNodeRow",
    "LearningBookChapterPreviewRow",
    "LearningBookChapterRow",
    "LearningBookGenerationRunRow",
    "LearningBookRow",
    "LearningPathArtifactRow",
    "LearningPathCandidateRow",
    "LearningPathDraftRow",
    "LearningProjectRow",
    "MentorCredentialRow",
    "MentorExerciseDraftRow",
    "MentorMessageRow",
    "MentorSessionRow",
    "PlanEntryRow",
    "QuestionBankAttemptRow",
    "QuestionBankItemNodeRow",
    "QuestionBankItemRow",
    "ResourceFileRow",
    "ResourceProjectRow",
    "ResourceRow",
    "ResourceWebSnapshotRow",
    "ReviewItemRow",
    "SessionRow",
    "TaskRow",
    "UserRow",
    "WebImportCandidateRow",
    "WebPreviewQuotaRow",
]
