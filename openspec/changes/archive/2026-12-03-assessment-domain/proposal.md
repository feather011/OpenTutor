# Proposal

## Why

评估目前是**只有数字、没有过程**的一层演示数据：项目详情的评估页签、知识点详情里的
掌握度、工作台的「学习证据」都读 `learning.mock.ts` 里固定的几条评估记录；后端没有
评估表、没有题目、没有作答记录，也没有任何可追溯的证据。后果是：

- 用户看到的「第 2 章阶段自测 16/20」与自己做过的任何事无关——不能作答、不能提交、
  不能查看错在哪里；
- 知识点详情里的掌握度是写死的演示等级，无法回答「凭什么说我会了」；
- 工作台的「学习证据 = 评估条数 + 已完成任务」里，评估那一半永远是演示数字。

知识结构已经落库（章节 / 知识点 / 前置 / 资源关联），任务也已经是真实实体。评估是
把「学过什么」变成「学到什么程度」的最后一段：没有真实作答，就没有可追溯的证据；
没有证据，掌握度就只能继续是 0 或演示值。

## What Changes

- **新增 `assessments`**：`id / user_id / project_id / title / description / kind /
  status / score / max_score / created_at / updated_at / completed_at`。
  评估**必须归属一个学习项目**，状态只有 `draft` / `completed`。
- **新增 `assessment_questions`**：题目（单选 / 判断）、选项、正确选项、分值、排序。
  **只支持可客观判定的题型**；主观题不在本阶段，不做「假评分」。
- **新增 `assessment_answers`**：一次提交的作答记录（选了哪个选项、对错、得分、时间），
  是「证据能追溯到具体作答」的落点。
- **新增 `assessment_nodes`**：评估覆盖哪些知识点；评估与知识点必须同属一个项目。
- **新增评估 API**：
  - `GET/POST /api/assessments`、`GET/PATCH/DELETE /api/assessments/{id}`；
  - `POST /api/assessments/{id}/submit`、`GET /api/assessments/{id}/result`。
  - 草稿可编辑；提交后冻结；答案在作答视图中**不下发**，结果视图中才给出对错与正确答案。
- **学习证据是投影，不是新表**：已完成评估覆盖的知识点会产生可追溯的证据条目
  （评估、作答、得分、时间），由读取时派生。系统不生成解释性文字，也不允许用模型
  自述认定掌握。
- **掌握度由证据推导**：知识点在**至少一次已完成评估**覆盖时才有掌握度；
  `percent = 已得/满分`，`level` 按明确阈值（<60 学习中，60–84 熟悉，≥85 掌握）；
  没有证据时保持「未评估」。Mock 使用同一套规则，只是 `basis` 标为 `mock`。
- **项目关系升级**：`relationsAvailability.assessmentIds` 变为 `available`；
  删除项目时连带删除评估与作答。
- **页面接入**：项目评估页签（列表 / 新建 / 作答 / 结果 / 删除）、知识点详情的
  掌握度与证据、工作台的评估统计都读真实数据；新增 `/assessments/:id` 作答与结果页。
- **项目进度**：`evidenceCount` 改为真实已完成评估数（此前恒为 0）；
  百分比汇总规则不在本阶段，继续按 0 / 估算展示并说明原因。

## Capabilities

### New Capabilities

- `assessment-evidence`: 评估的创建、管理、作答、提交与结果查看；评估对学习项目与
  知识点的归属；可追溯的学习证据；由证据推导的知识点掌握状态；删除评估 / 知识点 /
  项目时的关联清理；以 `user_id` 为单位的数据隔离。

### Modified Capabilities

无。`backend-service-baseline` 的通用关系形态不变；本变更把 `assessmentIds` 从
`unavailable` 变为 `available` 的行为写在新能力里。

## Impact

- **新增数据表**：`assessments`、`assessment_questions`、`assessment_answers`、
  `assessment_nodes`（一条迁移 `0010_assessments`）。既有表结构不变。
- **新增依赖**：**无**（不引入 LLM 批改，评分是确定性的算术）。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`、`app/core/app.py`、`app/domain/project_relations.py`
    （`assessmentIds`）、`app/domain/projects.py`（删除清理与证据计数）、
    `app/domain/knowledge.py`（节点掌握度与证据）、`app/api/knowledge.py`（响应含掌握度）。
  - 前端：`domain/learning.ts`、`api/domain/learning.{ts,api.ts,mock.ts}`、
    `hooks/use-learning-data.ts`、`components/knowledge/KnowledgeNodeDetail.tsx`、
    `pages/projects/project-sections.tsx`、`pages/workbench/WorkbenchPage.tsx`、
    `App.tsx`（评估作答路由）。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`test_project_relations.py`、
  `learning.test.ts`（导出清单与分派）、既有页面测试（hooks mock 补新导出）。
  **改写而非删除**，用例总数只增不减。
- **归档顺序**：依赖 `knowledge-domain` 的节点归属与 `backend-foundation` 的项目归属。
  `assessmentIds` 的 MODIFIED 语义写在新能力里，不要求 `backend-foundation` 先归档。
