# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/assessment.py`：`AssessmentRow`（`id` / `user_id` / `project_id` 外键索引 / `title` / `description` / `kind` / `status` / `score` / `max_score` / 时间戳 / `completed_at`）、`AssessmentQuestionRow`（`assessment_id` 外键索引 / `position` / `kind` / `prompt` / `options` JSON / `correct_index` / `points`）、`AssessmentAnswerRow`（`assessment_id` + `question_id` 唯一 / `selected_index` / `is_correct` / `points_awarded` / `answered_at`）、`AssessmentNodeRow`（复合主键、两侧外键与索引）；验证：模型注册进 `Base.metadata`
- [x] 1.2 新增迁移 `0010_assessments`；**不改既有表**；验证：SQLite 往返成功，既有表逐字段不变
- [x] 1.3 在 `app/models/__init__.py` 注册新模型

## 2. 后端 · 领域

- [x] 2.1 新增 `app/domain/assessments.py`：`AssessmentService` 提供 list / get / create / update / delete / submit / result，全部以 `user_id` 为第一参数；验证：单测覆盖创建、越权 404
- [x] 2.2 题型校验（D2/D6）：`single-choice` 选项 2–8、`true-false` 固定选项；`correctIndex` 越界、分值 ≤0、标题为空/超长、题目为空或超过上限 → 422；验证：逐项单测
- [x] 2.3 归属校验：项目属于当前账号；知识点必须属于该项目；跨账号资源 404、跨项目 422；验证：单测
- [x] 2.4 评分：每题 `points` 命中正确选项得分；提交时写 `score / max_score / completed_at` 与作答记录；重复提交 409；漏答/重复作答 422；验证：单测覆盖全对、部分对、漏答
- [x] 2.5 作答视图不下发 `correctIndex`；结果视图返回每题正确答案与本人选择；未完成读结果 409；验证：单测
- [x] 2.6 掌握度与证据（D4/D5）：按覆盖该节点的已完成评估汇总 `percent/level/evidence`；无证据不返回；Mock 同规则；验证：单测覆盖 0 / 1 / 多评估、阈值边界
- [x] 2.7 删除语义（D7）：删评估清理题目/作答/节点关联；删节点清理评估关联；删项目清理评估与子记录；验证：单测
- [x] 2.8 新增 `app/schemas/assessments.py` 与 `app/api/assessments.py` 的 `create_assessments_router(identity_resolver)`；验证：路由出现在 `app.openapi()`，未认证 401
- [x] 2.9 `app/core/app.py` 装配路由

## 3. 后端 · 知识结构与项目集成

- [x] 3.1 `KnowledgeService` 的节点响应带掌握度与证据（批量查询，避免 N+1）；验证：节点详情含 `mastery`，无证据时不出现该字段
- [x] 3.2 `derive_project_relations()` 派生 `assessmentIds` 并报告 `available`；验证：关系用例
- [x] 3.3 项目 `evidenceCount` = 已完成评估数；摘要说明进度汇总规则未接入；验证：项目用例

## 4. 前端 · 类型、API、Mock 与分派

- [x] 4.1 `domain/learning.ts`：`Assessment` 增加 `status` / `description` / `questionCount`，`score` / `maxScore` / `completedAt` 按状态可缺省；新增题目、草稿、结果类型；验证：typecheck
- [x] 4.2 `api/domain/learning.api.ts`：评估列表/详情/结果/创建/更新/删除/提交；解析严格；验证：API 客户端用例
- [x] 4.3 `api/domain/learning.mock.ts`：同样的全流程（内存 store），并用同一规则派生节点掌握度；验证：Mock 全流程用例
- [x] 4.4 `api/domain/learning.ts`：`assessments` 进 `API_BACKED_DOMAINS` 并接 api 实现；验证：漂移护栏

## 5. 前端 · Hooks

- [x] 5.1 查询键加用户维度（列表 / 按项目 / 详情 / 结果），列表键是详情键前缀；验证：键用例
- [x] 5.2 新增 `useCreateAssessment / useUpdateAssessment / useDeleteAssessment / useSubmitAssessment`；成功后失效评估、知识点、项目三类键；验证：失效用例

## 6. 前端 · 页面

- [x] 6.1 新增 `AssessmentFormDialog`（标题、类型、覆盖知识点、题目编辑器：题型 / 选项 / 正确答案 / 分值）；评估列表直接落在页签表格里（无需单独组件）；编辑只改标题时不提交题目；验证：组件/页面用例
- [x] 6.2 项目评估页签：列表（状态、得分、知识点）、新建、删除（确认框说明连带作答）；验证：页签用例
- [x] 6.3 新增 `/assessments/:id` 作答页：草稿显示题目与选项、提交后显示结果（得分、每题对错、正确答案）；验证：页面用例
- [x] 6.4 知识点详情：掌握度等级、百分比、证据列表（可跳到评估结果）；无证据保持「未评估」；验证：页面用例
- [x] 6.5 工作台：评估统计只计已完成；学习证据计数 = 已完成评估 + 已完成任务；验证：既有工作台用例改写
- [x] 6.6 来源标注：评估领域按数据源标注；演示掌握度标 `mock`

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新 `docs/architecture/backend-foundation.md`（§2/§4.9/§5/§6/§10）
- [x] 7.2 `GLOSSARY.md` 增加「评估」「作答记录」「学习证据」「掌握度」词条
- [x] 7.3 更新 `backend/README.md`、`frontend/src/api/README.md`、`domain/README.md`、`e2e/README.md`、`docs/engineering/testing.md`
- [x] 7.4 后端：`pytest` / `ruff check` / `ruff format --check` / `mypy`
- [x] 7.5 前端：`npm test` / `typecheck` / `lint` / `build`
- [x] 7.6 浏览器验证：建评估 → 作答 → 结果 → 知识点掌握度 → 工作台统计；记录到 `.scratch/assessment-domain/verification-log.md`
- [x] 7.7 E2E：`assessments.spec.ts`，扩展 `test-data.ts` 清理（评估）；全量 E2E 全绿、多轮数据不累积
- [x] 7.8 `openspec validate assessment-domain --strict`

## Workflow follow-up

- 主观题与 LLM 批改不在本阶段；将来加入时必须带「待评价」状态，不能伪造分数。
- 没有重考/多次尝试；需要重新评估就新建一次，旧证据保留。
- 项目进度百分比仍按 0 / 估算展示；汇总规则需要单独的产品决定。
