# Design

## Context

现状（本变更开始前）：

- 评估只有前端 Mock：`learning.mock.ts` 的 `listAssessments / listAssessmentsByProject`，
  演示数据带 `score / maxScore / completedAt / basis / evidence`。
- 知识点详情里的「掌握度」是演示数据里的静态字段（`mastery`），与任何作答无关；
  上一轮知识结构接入后，真实节点没有 `mastery`，界面显示「未评估」。
- 工作台把「评估条数 + 已完成任务数」当作学习证据计数。
- 后端已有项目、资源、任务、知识结构；`relationsAvailability.assessmentIds` 为 `unavailable`。

## Goals / Non-Goals

**Goals**

- 评估、题目、作答、结果真实持久化；评分是确定性的算术。
- 证据可追溯到评估、具体作答与知识点。
- 知识点掌握状态由已完成评估推导，规则明确、可解释、可测试；没有证据时保持「未评估」。
- 三个页面（项目评估页签 / 知识点详情 / 工作台）读同一份数据，操作后同步。
- Mock 与 API 同形，演示数据不再冒充真实成绩。

**Non-Goals**

- 不做 AI 出题、LLM 批改、题库管理、自适应考试、复杂画像、预测模型。
- 不做主观题（没有客观判定就不给分；后续要做时必须显示"待人工/AI 评价"，不能伪造分数）。
- 不做多次重考与历史尝试；需要重新评估就新建一次评估。
- 不重算项目进度百分比（见 D9）。

## Decisions

### D1：四张表

```text
assessments(
  id String(36) PK, user_id String(100) 非空索引, project_id String(36) 非空索引 + FK,
  title String(200) 非空, description Text 非空 '',
  kind String(20) 非空 ('quiz' | 'practice' | 'project'),
  status String(20) 非空 ('draft' | 'completed'),
  score Integer 可空, max_score Integer 可空,
  created_at, updated_at, completed_at 可空
)

assessment_questions(
  id String(36) PK, assessment_id String(36) 非空索引 + FK,
  position Integer, kind String(20) ('single-choice' | 'true-false'),
  prompt String(500), options JSON (list[str]), correct_index Integer, points Integer
)

assessment_answers(
  id String(36) PK, assessment_id FK, question_id FK,
  selected_index Integer, is_correct Boolean, points_awarded Integer, answered_at
  —— (assessment_id, question_id) 唯一
)

assessment_nodes(
  assessment_id FK, node_id FK —— 复合主键，两侧索引
)
```

**理由**

- 评估必须挂在项目下（与任务、章节同理）；题目与作答必须挂在评估下。
  `assessment_answers` 是「证据能追溯到具体作答」的落点，没有它证据就只剩一个总分。
- `score / max_score` 在提交时由题目分值与作答结果算出并**落库**，读取时不再重算：
  结果一旦提交就应当稳定，即使将来题目编辑规则变化也不追溯改写历史。
- `kind` 只是分类标签（自测 / 练习 / 项目验收），不改变评分方式。
- 评估与知识点是多对多：一次评估可以覆盖多个知识点，一个知识点也可能被多次评估覆盖。

**备选方案**：作答直接以 JSON 存在 `assessments.answers` 列 —— 被否决：无法按题关联、
无法约束"每题恰好一次作答"，证据也不可追溯。

### D2：只支持可客观判定的题型

**选择**：`single-choice`（单选，2–8 个选项）与 `true-false`（判断，固定"正确/错误"）。
两者在存储上同构：`options` + `correct_index`。评分规则是纯粹的算术：
每题 `points_awarded = selected_index == correct_index ? points : 0`。

**理由**：用户要求「优先支持能够客观判定结果的基础题型」「不要伪造评分结果」。
本阶段**不提供**主观题；将来加入时必须带 `pending` 评价状态，而不是给 0 分冒充结果。

### D3：生命周期是「草稿 → 提交 → 冻结」

**选择**：

- 新建的评估是 `draft`：可改标题、说明、覆盖知识点与题目；
- `POST /api/assessments/{id}/submit` 要求**每道题各作答一次**，计算分数、写入作答记录、
  置为 `completed` 并写 `completed_at`；
- 提交后不可再改、不可重复提交（409 `assessment_completed`）；需要重新评估就新建一次。

**理由**：一次评估对应一份稳定的证据。允许多次提交会让"这次分数覆盖上次"变成隐式规则，
证据也会失去时间线。

**备选方案**：允许多次尝试（attempt 表）—— 表达能力更强，但当前没有对比不同尝试的产品
需求，先不引入。

### D4：学习证据是**投影**，不是新表

**选择**：知识点读到的证据由「已完成的、覆盖该知识点的评估」派生：

```json
{
  "basis": "recorded",
  "source": "评估「第 2 章阶段自测」",
  "note": "答对 4 / 5 题（80%）",
  "assessmentId": "...",
  "occurredAt": "2026-11-22T..."
}
```

`basis` 为 `recorded`（真实作答）；Mock 模式下为 `mock`（演示数据源）。
不生成任何解释性文字——分数与对错都是算出来的，不是模型说的。

**理由**：证据的事实源就是评估与作答。单独存一张证据表等于给同一份事实开第二处写法，
一旦两边不一致，最难判断的是"到底哪个才算证据"。

### D5：掌握度规则（明确、可解释、可测试）

**选择**：对一个知识点，取覆盖它的**已完成**评估：

```text
evidenceCount = 0            → 无掌握度（界面显示「未评估」）
percent       = 四舍五入（half-up）(sum(得分) / sum(满分) * 100)
level         = percent < 60        → learning
                percent < 85        → familiar
                其它                → mastered
basis         = recorded（Mock 为 mock）
evidence      = 每次评估一条（来源 + 得分说明 + 时间）
```

四舍五入用整数运算实现 half-up（不是 Python 的银行家舍入），与前端 Mock 的
`Math.round` 逐位一致——否则 84.5 会在两种数据源下得到不同的等级。

规则完全由证据决定：没有评估就没有等级；分数变化，等级随之变化；同一份数据在任何页面
算出的结果一致。

**备选方案**：按"最近一次评估"计算 —— 被否决：一次低分就可能把多次好成绩抹掉，
而证据列表仍然显示所有记录，界面会自相矛盾。按全部已完成评估汇总更稳定，也更容易核对。

**不做加权**：没有证据表明某类评估更可信，人为加权不可解释。

### D6：归属与校验

| 情形 | 结果 |
| --- | --- |
| 评估的项目不存在 / 属于别人 | 404 |
| 覆盖的知识点不属于该评估的项目 | 422「知识点不属于该学习项目」 |
| 知识点不存在 / 属于别人 | 404 |
| 题目为空、选项数不在 2–8、correctIndex 越界、分值 ≤0 | 422 |
| 提交时漏答 / 重复作答 / 选项越界 | 422 |
| 重复提交已完成的评估 | 409 `assessment_completed` |
| 编辑已完成的评估 | 409 `assessment_completed` |

`projectId` 创建后不可修改。

### D7：删除语义

- 删除**评估** → 它的题目、作答、知识点关联（证据随之消失）；
- 删除**知识点** → 知识点的评估关联（评估本身保留，但不再覆盖它）；
- 删除**项目** → 项目的全部评估与其子记录；
- 删除**章节** → 其节点被删，评估关联随之删除（与节点删除同一条路径）；
- 不产生孤儿行：SQLite 默认不启用外键级联，业务层全部显式删除。

### D8：API 契约

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/assessments` | 列表（摘要），支持 `?projectId=` `?status=` |
| `POST` | `/api/assessments` | 创建（草稿，201） |
| `GET` | `/api/assessments/{id}` | 详情（含题目与选项，**不含正确答案**） |
| `PATCH` | `/api/assessments/{id}` | 编辑（仅草稿） |
| `DELETE` | `/api/assessments/{id}` | 删除（204） |
| `POST` | `/api/assessments/{id}/submit` | 提交作答，返回结果视图 |
| `GET` | `/api/assessments/{id}/result` | 结果视图（含正确答案与本人作答；未完成时 409） |

响应字段与前端 `Assessment` 对齐：列表/详情含 `status`、`score`、`maxScore`、
`completedAt`、`knowledgeNodeIds` 与派生字段 `questionCount`。**评估响应本身不带证据
列表**——证据是知识点侧的概念（D4），挂在 `GET /api/knowledge/nodes` 的 `mastery` 里，
避免同一份事实在评估与知识点两个响应里各写一遍。结果视图额外含每题的
`correctIndex`、`selectedIndex`、`isCorrect`。

### D9：项目进度的最小调整

**选择**：`progress.evidenceCount` 由「已完成评估数」得出（此前恒为 0）；
`percent` 仍为 0、`basis` 仍为 `estimated`，摘要改为说明"进度汇总规则尚未接入评估证据"。

**理由**：证据计数是事实，可以如实给出；进度百分比需要一套新的汇总规则（是否按节点
掌握度平均？是否计入任务？），不在本阶段随意发明。

### D10：前端数据层与页面

- 查询键带用户维度：`assessments(user)`、`assessmentsByProject(user, projectId)`、
  `assessment(user, id)`、`assessmentResult(user, id)`；列表键是详情键前缀。
- 写操作：`useCreateAssessment / useUpdateAssessment / useDeleteAssessment /
  useSubmitAssessment`；成功后失效评估、知识点（掌握度）、项目（证据计数与关系）三类键。
- 新增路由 `/assessments/:assessmentId`：草稿显示题目与作答表单，完成后显示结果。
- 项目评估页签：列表（状态、得分、覆盖知识点）→ 新建（标题、类型、知识点、题目）→
  开始作答 / 查看结果 → 删除（确认框说明连带作答记录）。
- 知识点详情：`mastery` 有值时显示等级与证据（每条证据可跳到评估结果）；
  没有时保持「未评估」并说明需要评估记录。
- 工作台：评估统计只统计已完成；学习证据计数 = 已完成评估 + 已完成任务。

### D11：Mock 与 API 同形

Mock 补齐创建 / 编辑 / 删除 / 提交 / 结果查询，并**按同一规则**从 `store.assessments`
派生知识点掌握度（演示数据的 `basis` 为 `mock`）。演示节点上原有的静态 `mastery`
不再作为事实源，避免"演示掌握度"与"评估算出的掌握度"两套数字同时存在。

## Risks / Trade-offs

- **评估题目编辑的自由度**：草稿可改题目；提交后冻结。用户若想改题重考，需要新建评估，
  历史证据因此保留。
- **一次评估覆盖多知识点**：分数是整体分数，不拆到每个知识点；掌握度用它作为同一条证据。
  题目级别的知识点标注不做（会引入题目-知识点关系的第二套结构）。
- **没有重考**：评估结论会一直留在证据列表里。用户可以用新评估覆盖"当前状态"，
  但旧的证据不会消失——这是有意的可追溯性。
- **PostgreSQL 未验证**：与既有迁移一样只跑过 SQLite。

## Migration Plan

- 新增 `0010_assessments`：建四张表与索引/外键，不改既有表。
- 回退：`0010 → 0009` 删四张表；既有表逐字段不变（`test_migrations.py` 断言）。

## Testing Strategy

- **后端**：`test_assessments_api.py` —— 创建/校验/编辑/删除、提交与评分（含错题）、
  结果视图不泄露答案、掌握度推导（无证据 / 低分 / 高分 / 多评估汇总）、知识点与项目删除
  的清理、跨账号 404、重启持久化、项目证据计数与 `assessmentIds` 关系。
- **迁移**：`test_migrations.py` 增加 `0010` 的建表与回退断言。
- **前端**：API 客户端（作答视图不含正确答案、结果视图含）、Mock 全流程与掌握度派生、
  hooks 键与失效、评估页签（列表/新建/删除）、作答页（提交后显示结果）、知识点详情的
  掌握度与证据、工作台统计。
- **E2E**：`assessments.spec.ts` —— 建评估（含两题）→ 作答提交 → 查看结果 →
  知识点掌握度变为真实等级 → 证据可见 → 刷新后仍在 → 跨账号隔离 → 删除评估后证据消失；
  数据自动清理。
