# 执行视图代码审计（2026-12-06）

本文件记录真实调用链，不把“表存在”当成“数据能回流”。设计见
`openspec/changes/learning-path-execution-evidence/`。

## 1. 应用时建立了什么

| 产物 | 写入位置 | 关联方式 |
| --- | --- | --- |
| 章节 | `knowledge_chapters` | `applied_result.chapterId` |
| 知识点 | `knowledge_nodes` | `applied_result.nodeIds[stepId]`；`learning_path_artifacts(entity_kind='knowledge_node')` |
| 任务 | `tasks` | `applied_result.taskIds[stepId]`；artifact `entity_kind='task'` |
| 计划安排 | `plan_entries` | `applied_result.planEntryIds[stepId]`；artifact `entity_kind='plan_entry'` |
| 资料 | `resources` + `resource_projects` | artifact `entity_kind='resource'`，**每步一条**；`applied_result.resourceIds` 只有全局列表 |
| 映射快照 | `learning_path_drafts.applied_result` | 版本、章节、各步骤 ID |

调用链：`POST /api/learning-path/drafts/{id}/apply`
→ `LearningPathApplyCoordinator`
→ `LearningPathApplicationService.apply_without_commit`
（`backend/app/domain/learning_path_apply.py:205-266` 创建 artifact）。

`TaskRow`（`backend/app/models/task.py`）只有 `project_id/title/status/completed_at`，**没有 node_id/step_id**。步骤与任务的唯一关联是 artifact；任务完成不产生作答题。

## 2. 显示内容与事实源

| 计划显示 | 事实源 | 会产生该记录的用户操作 | 当前缺口 |
| --- | --- | --- | --- |
| 步骤顺序/标题/目标/预计分钟/日期 | 应用后冻结的 `draft.steps` | 草稿生成与审核；应用后禁止编辑 | 无步骤级“完成”字段，需要从任务与证据推导展示，不写回 |
| 任务状态/完成时间 | `tasks.status/completed_at` | 任务页勾选、重开、编辑、删除 | 删除任务不清理 artifact，需显示 unavailable |
| 资料入口 | artifact `resource` → `resources` + `resource_projects` | 上传/链接候选并应用；资源页解除项目关联或删除 | artifact 不感知项目关联变化；需实时判定 `out-of-project` |
| 知识点/章节 | artifact/`applied_result` → `knowledge_nodes/chapters` | 应用创建；知识页编辑、移动章节、删除 | 删除不清 artifact；移动后章节变化 |
| 计划日期 | `draft.steps.plannedDate`（应用时） + 按 `task_id` 读取的 `plan_entries.planned_date`（当前） | 应用时带日期的步骤；计划页移动/移除 | 改期后旧日期不能用于到期提醒；移除后只保留历史日期 |
| 掌握度与评估证据 | `assessment_nodes` + `assessments(status=completed)` → `mastery_by_node` | 评估页创建、选择知识点、提交 | **评估是节点级聚合**；没有步骤分数；共享评估会整份计入每个节点 |
| 练习记录 | `question_bank_item_nodes` + `question_bank_attempts` | 题库收藏/导入、关联知识点、独立作答 | **不进入 mastery_by_node**；未关联节点的题目不会出现在步骤记录 |
| 从步骤发起练习 | 评估创建表单（`knowledge_node_ids`）与题库筛选（`nodeId`） | 预选/筛选后创建或关联 | 当前评估页不读取 `nodeId`；导师快速练习不写知识点关联 |
| 下一步建议 | 无现有实现 | 无 | 需新增确定性只读规则 |

## 3. 掌握度与评估的真实行为

- `backend/app/domain/evidence.py` 的 `mastery_by_node` 只读取 `status=completed` 且有分数的评估，按节点汇总“总得分/总满分”，阈值 `<60` 学习中、`60–84` 熟悉、`>=85` 掌握。
- 没有评估 → 返回空字典 → API `mastery=null` → 前端显示“未评估”。
- 同一评估覆盖多个知识点时，`assessment_nodes` 为每个节点各存一行；`mastery_by_node` 会把整份评估的分数同时计入每个节点。执行视图必须标注“共享评估”，不能把它说成某一步的独立成绩。
- 题库题通过 `question_bank_item_nodes` 关联节点；`QuestionBankAttemptRow` 只记录 `selected_index/is_correct/answered_at`，没有进入掌握度计算。

## 4. 删除与权限

| 操作 | 实际行为 | 对执行视图的影响 |
| --- | --- | --- |
| 删除项目 | `ProjectService.delete_project` 显式删除草稿、候选、artifact、任务、知识、评估、计划等 | 草稿不存在 → 执行端点 404 |
| 删除任务 | `TaskService.delete` 只删任务 | artifact 悬空；步骤任务 `deleted` |
| 删除知识点 | `KnowledgeService.delete_node` 清理前置、资源关联、评估关联、题库关联 | artifact 悬空；节点 `deleted`，不推断掌握 |
| 移动知识点章节 | `KnowledgeService.update_node(chapter_id=...)` 限制同项目 | 节点可用，章节变化；需显示 `moved` |
| 解除资源项目关联 | `ResourceService.update(project_ids=...)` 只改 `resource_projects` | 资源仍存在但 `out-of-project`；不得返回原文 |
| 删除资源 | 删除资源与节点/项目关联 | artifact 悬空；资源 `deleted` |
| 删除计划安排 | 计划页移除 entry | artifact 悬空；计划 `removed`，任务保留 |
| 删除评估 | 删除评估、题目、作答与 `assessment_nodes` | 证据消失 → “未评估”；题库快照保留但不再有原评估 |

权限：所有业务查询经 `UserIdDep`；草稿/项目按 owner 过滤；资源阅读接口要求 `projectId` 且校验 `resource_projects`（`backend/app/api/resources.py` 的 `/{id}/text`）。执行端点必须沿用同样的边界，跨账号/跨项目 404。

## 5. 结论

- 可以复用现有记录完成执行视图，不需要新表或第二套进度。
- **不能**从任务完成推导掌握，也**不能**把共享评估的整份分数归给单步。
- 删除/移出项目后的 artifact 悬空是常态，必须显式建模，不能当 0 或空。
- 题库练习只能作为独立练习事实展示，不能并入掌握度。

## 6. 复核回修（2026-12-06）

| 复核问题 | 审计确认 | 设计处理 |
| --- | --- | --- |
| 改期后仍按旧日期推荐 | `draft.steps.plannedDate` 是应用时快照；计划页可移动/移除 `plan_entries` | 分开返回 `originalPlannedDate` 与 `currentPlannedDate`；到期建议只读当前安排；移除后不再提示 |
| 节点删除不能显示“未评估” | 删除节点会清理 `assessment_nodes` 与题库关联，artifact 悬空；无法区分“无评估”与“证据不可用” | 新增 `evidence.state="node-missing"`，文案“知识点已删除，证据不可用”；不产生“完成但未评估”建议 |
| 共享评估仍形成误导数字 | `mastery_by_node` 把整份共享评估计入每个覆盖节点；评估覆盖多知识点即整份计入，与第二个节点是否在路径内无关 | 共享口径统一为“覆盖多于一个知识点”；含共享评估的聚合返回 `aggregate-with-shared`，页面标题为“关联评估汇总”，说明包含整份共享成绩；建议引用聚合依据 |
| 未关联提示缺依据 | 执行视图按节点关联查询，无法知道某条评估/练习是否“从本步骤发起” | 只显示通用提示“只有关联本知识点的评估和练习会显示在这里”；不声称具体记录属于本步骤 |
| 作答回流路径不具体 | 评估 API 支持 `knowledge_node_ids`；题库支持 `nodeId` 筛选；但评估页不读 `nodeId` 预选，导师快速练习创建 `AssessmentDraft` 时未传节点 | 步骤提供预选节点的评估入口与题库管理入口；E2E 必须从界面创建题目并提交；未关联时通用提示且不计证据；导师快速练习不扩展 |
| 单 Session 不保证快照 | PostgreSQL 默认 `READ COMMITTED`；当前 `NullPool` + aiosqlite 默认不会因 SELECT 发出 `BEGIN`，未配置 journal mode/busy_timeout | 连接设置 `SERIALIZABLE` 并在首条查询前 `BEGIN`（不按方言分支）；测试记录 `PRAGMA journal_mode`、`busy_timeout`，用双连接证明同快照，PG 断言 `serializable` |
| 角色记录 | 用户是验收责任人，且明确不手动点测 | 0.2 改为用户复核设计；验收以 Playwright 与 API 检查记录 |

相关代码事实：

- 导师练习确认：`backend/app/domain/mentor.py:1459` 的 `AssessmentDraft(...)` 未传 `knowledge_node_ids`。
- 评估创建：`backend/app/domain/assessments.py` 的 `AssessmentDraft.knowledge_node_ids` 与 `_replace_nodes` 写入 `assessment_nodes`。
- 题库节点筛选：`frontend/src/pages/question-bank/QuestionBankPage.tsx` 读取 `nodeId`。
- 评估页当前没有 `nodeId` 预选逻辑（`frontend/src/pages/projects/project-sections.tsx`）。
- 数据库连接：`backend/app/db/session.py` 使用 `NullPool`，未配置 `journal_mode`、`busy_timeout` 或驱动 `isolation_level`；设计不能假设 SELECT 会自动开启 SQLite 读事务。
- 计划唯一性：`backend/app/models/plan_entry.py` 有 `uq_plan_entries_user_task`，当前安排应按 `task_id` 读取，不能只用应用时的 plan entry ID。
