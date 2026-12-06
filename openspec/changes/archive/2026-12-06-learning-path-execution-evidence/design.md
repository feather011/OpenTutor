# Design

## Context

See `proposal.md` for motivation. 代码审计结论（详细矩阵见 `.scratch/learning-path-execution-evidence/audit.md`）：

- 应用时 `learning_path_apply.py` 为每个步骤写入 `learning_path_artifacts`：`resource`（每个引用资料一条）、`knowledge_node`、`task`，有日期时再加 `plan_entry`；`draft.applied_result` 保存版本、章节和各步骤实体 ID 快照。
- `TaskRow` 只有项目、标题、状态、日期与完成时间，**没有知识点或步骤字段**。步骤与任务只能经 artifact 映射关联；任务完成本身不携带任何作答事实。
- `AssessmentNodeRow` 把已完成评估关联到知识点；`app/domain/evidence.py` 的 `mastery_by_node` 以“该节点全部已完成评估的总得分/总满分”推导百分比。评估是节点级证据，**不是步骤级成绩**。
- `QuestionBankItemNodeRow` 把题库题关联到知识点，`QuestionBankAttemptRow` 记录独立练习；这些记录**不进入** `mastery_by_node`。
- SQLite 不启用外键级联，任务/知识点/资源/评估删除时不会清理 artifact；只有项目删除会显式删除草稿、候选与 artifact。执行视图必须容忍悬空 ID，不能把缺失记录当成 0 或完成。
- 资源是否仍属于项目由 `resource_projects` 判定；阅读原文接口要求 `projectId` 且校验项目关联。因此“移出项目”必须独立于“记录仍存在”表达。
- 权限沿用 `app/core/identity.py` 的身份依赖和现有项目归属校验；跨账号草稿/项目一律 404。

## Goals / Non-Goals

**Goals:**

- 用一次只读请求返回已应用路径的执行事实，步骤顺序与应用内容稳定。
- 让“任务完成”“评估证据”“练习记录”三种事实各自可读、互不冒充。
- 对删除、移出项目、节点移动给出明确状态，且不泄露已失效资料正文。
- 下一步建议可解释、确定性、零写入。
- 前端在现有“学习路径”页内呈现，不新增独立产品导航。

**Non-Goals:**

- 不生成评估/练习题，不改变掌握度算法，不写任务或计划。
- 不做学习时长、连续天数、跨路径汇总。
- 不为 Mock 数据源伪造执行进度；该视图只对真实后端数据开放。
- 不新增表、迁移或后台任务。

## Decisions

### D1：独立的只读执行端点，不把执行数据塞进草稿响应

新增 `GET /api/learning-path/drafts/{draftId}/execution?today=YYYY-MM-DD`。草稿响应继续只负责编辑态与 `appliedResult`；执行视图读取当前任务/知识/评估/题库，语义不同，分开可避免每次编辑草稿都做多表聚合。

备选：在 `GET /drafts/{id}` 内嵌执行数据。否决：草稿轮询会反复聚合评估与题库；且未应用草稿不应出现执行字段。

### D2：步骤身份以应用快照为准，当前记录只补状态

- 步骤顺序、标题、目标、预计分钟来自应用后已冻结的 `draft.steps`（应用后服务端禁止再编辑）。
- 计划日期分两份：`originalPlannedDate` 来自 `draft.steps.plannedDate`（应用时的历史事实），`currentPlannedDate` 来自**按 task_id 读取的当前** `plan_entries.planned_date`（`uq_plan_entries_user_task` 保证每个任务至多一条，改期或移除后能反映最新状态）。执行视图分别返回；到期判断只允许使用 `currentPlannedDate`。
- 每步实体 ID 来自 `applied_result`（node/task/plan）与 `learning_path_artifacts`（resource）。artifact 是资源到步骤的唯一映射，`appliedResult.resourceIds` 只有全局列表，不能替代。
- 当前表只用于读取标题、状态、完成时间、章节归属与资源项目关联；**不按标题重新匹配**，避免同名实体串线。
- 若 artifact 缺失或 ID 不在本项目，该资源/节点/任务显示为 `deleted`（不可用），不猜测替代记录，也不新增单独状态。

备选：用草稿步骤里的 `sources` 重新解析资源。否决：资料来源是审核时引用，应用可能导入新资源，重解析会产生第二套映射。

### D3：证据是节点级投影，评估共享必须显式

- 收集本路径所有存在节点的 ID，一次调用 `mastery_by_node` 得到每个节点的 `Mastery`（level/percent/evidence）。
- 同时批量读取这些节点的已完成评估，计算 `coveredNodeCount`：一份评估覆盖多个知识点时标记 `shared=true`。
- **共享判定口径**：只要一份评估的 `assessment_nodes` 覆盖 **多于一个知识点**，就标记 `shared=true`，不要求第二个节点属于本路径。覆盖当前步骤节点 + 路径外节点的评估同样是共享评估；不存在“路径内多节点才算共享”的特例。
- **共享聚合的展示规则**：只要参与聚合的评估中有任意一份 `shared=true`，该节点的数值不得标成“本知识点掌握”或“掌握度 80%”，而应返回 `mastery.display="aggregate-with-shared"`，前端显示“关联评估汇总”并说明“包含覆盖多个知识点的整份评估成绩，不是本步骤的独立得分”。评价文字只用聚合依据（总得分/总满分、共享评估份数），不拆成单场分数。
- 没有已完成评估 → `evidence.state="not-assessed"`，`mastery=null`；前端显示“未评估”，绝不显示 0%。
- 节点不存在 → `evidence.state="node-missing"`；前端显示“知识点已删除，证据不可用”，**不得**显示“未评估”，也不产生“完成但未评估”建议。
- 题库练习：按节点批量读取关联题目，返回每题 ID/题干、作答次数、答对次数、最近作答时间与最近对错，以及聚合计数；无论练习结果如何都不改变 `mastery`。已解除节点关联或题目不存在时不再出现在 `items`。
- 任务状态原样返回（`todo`/`in-progress`/`done` + `completedAt`）。任务 done 与 `mastery` 是两个字段，前端不合成“步骤完成度”。

备选：把任务完成折算成百分比进度。否决：没有作答事实支撑，违反“掌握必须有证据”。

### D4：缺失与失效用有限状态表达，内容安全优先

每个映射实体返回 `state`：

| 实体 | 状态 | 判定 |
| --- | --- | --- |
| 知识点 | `available` / `deleted` / `moved` | 行是否存在；章节是否变化 |
| 任务 | `available` / `deleted` | 行是否存在且属于本项目 |
| 计划安排 | `available` / `removed` | 按 task_id 是否存在当前 plan entry；`originalPlannedDate` 与 `currentPlannedDate` 分开 |
| 资源 | `available` / `out-of-project` / `deleted` | 行存在 + `resource_projects` 关联 |
| 评估 | `available` / `deleted` | 仅在证据列表出现当前仍存在的已完成评估 |

- `out-of-project` 的资源只返回标题与状态，不返回段落、页码、原文或引用；阅读入口禁用。
- 节点 `moved` 仍可用，返回当前 `chapterId/chapterTitle`。
- 节点 `deleted` 时 `evidence.state="node-missing"`，文案为“知识点已删除，证据不可用”；不计算掌握度，也不显示“未评估”。
- 计划安排 `removed` 时保留 `originalPlannedDate` 作为应用时的历史信息，但 `currentPlannedDate=null`，不产生到期建议。
- 所有查询带 `user_id` 与 `project_id` 约束；资源还校验项目关联；跨账号/跨项目草稿返回 404。

### D5：下一步建议是纯函数，规则固定且带依据

在领域层实现纯函数 `suggest_next_steps(steps, today)`，输入只包含已组装的执行事实，输出有序候选（不落库、不发事件）：

1. `resource-unavailable`：步骤有资源 `deleted`/`out-of-project`，理由指出资源状态。
2. `task-unavailable`：任务已删除。
3. `due`：任务未完成且**当前** `currentPlannedDate <= today`，理由含当前计划日期；安排已移除或只有 `originalPlannedDate` 时不产生。
4. `completed-without-evidence`：任务 done、节点存在且 `mastery=null`，理由引用完成时间，明确“尚未评估”；节点已删除时不产生。
5. `review-below-threshold`：`mastery.percent` 低于 60，理由引用**聚合依据**（总得分/总满分，若含共享评估则注明“关联评估汇总，包含覆盖多知识点的整份成绩”），不写成单场评估分数。

排序：步骤顺序优先，同一步骤按上述优先级；最多返回固定上限（如 5 条）并在响应中保留每条 `code`、`stepId`、`reason`。无候选时返回空数组，不生成“继续加油”之类无依据文案。

备选：让模型生成建议。否决：当前阶段需要可测试、可解释的确定性规则；模型建议可作为后续独立能力。

### D6：从步骤发起的练习必须显式建立知识点关联

审计确认：评估可以通过 `knowledge_node_ids` 关联知识点，题库题可以通过 `question_bank_item_nodes` 关联；但**导师快速练习**在确认时创建的 `AssessmentDraft` 没有传 `knowledge_node_ids`，因此不会进入掌握度；题库题也需要用户手动关联。若步骤只跳转到“练习”而不建立关联，用户做完后仍会看到“未评估”。

采用的最小方案：

- 每个步骤提供“针对本步骤做评估”入口：跳转 `/projects/{id}/assessments?nodeId={nodeId}&create=1`。评估页读取该参数并预选知识点；创建与提交仍走现有评估 API，`assessment_nodes` 由服务端写入。
- 提供“管理本步骤练习”入口：跳转到 `/question-bank?projectId={id}&nodeId={nodeId}&view=manage`，复用现有题库筛选；题目只有关联该节点后，其尝试才出现在执行视图。
- 导师快速练习不在本变更中扩展；执行视图不得把未关联的导师练习算作步骤证据。步骤文案统一为“只有关联本知识点的评估和练习会显示在这里”。
- 没有可靠的记录 ID 或来源字段证明某条评估/练习是“从本步骤发起”的，因此**不得**提示“本次记录未关联本步骤”；只能给出上述通用说明。若将来要提示具体记录，需先设计服务端可验证的来源关联。
- E2E 必须从步骤入口创建/关联记录，断言数据库关联与执行视图证据同时出现，不能靠测试夹具预插入关联绕过产品路径。

备选：自动把项目内所有评估都算到步骤。否决：会把无关评估和共享分数错误归因。

### D7：读取一致性用显式快照，不靠“同一个 Session”

审计确认当前 `create_database` 使用 `NullPool`，未设置 `journal_mode`、`busy_timeout` 或驱动级 `isolation_level`；`aiosqlite`/pysqlite 的默认事务控制**不会因为一条 SELECT 就向数据库发出 `BEGIN`**。因此“在同一个 AsyncSession 里连续 SELECT”在 SQLite 上不自动等于同一快照。

实现要求：

- 在第一条业务查询前、同一 `AsyncSession` 上：
  - 通过 `connection(execution_options={"isolation_level": "SERIALIZABLE", "postgresql_readonly": True})` 设置隔离级别与 PostgreSQL 只读属性；SQLite 忽略 `postgresql_readonly`。应用代码不按方言分支（现有架构测试禁止 `dialect`/方言名判断）。
  - 随后执行一次 `BEGIN`：SQLite 需要它才会真正开启读事务；PostgreSQL 在 SQLAlchemy 已开启的事务里重复 `BEGIN` 只产生服务器警告，不改变事务。
  - 所有查询使用同一会话；服务只执行 SELECT，事务结束由会话关闭回滚。
- 记录测试环境：断言并记录 `PRAGMA journal_mode` 的实际值（当前默认配置预期为 `delete`，不假设 WAL）；`busy_timeout` 为 5000ms；读事务保持短小，不在事务内做网络或模型调用。
- 交错测试必须证明：读事务开始后，另一连接提交的资源解除关联/任务删除/项目删除不会让同一响应混用前后态；读事务结束后再读才看到新状态。测试同时记录 journal mode、busy_timeout 与等待/超时结果。
- 项目或草稿在事务开始前已不存在 → 404；读取期间发生删除时，要么返回完整前态，要么返回稳定的不可用状态，不能返回半套数据。
- PostgreSQL 定向套件用 `SHOW transaction_isolation=serializable` 与 `SHOW transaction_read_only=on` 断言两项属性。

备选：按方言分别使用 `REPEATABLE READ` / `BEGIN DEFERRED`。否决：违反现有架构测试“应用代码不得按数据库方言分支”；`SERIALIZABLE` 为两者共同支持，且读事务足够短。

备选：接受最终一致并在前端逐字段容错。否决：同一响应里“资源可用但项目关联为空”会直接误导，且难以测试。



### D8：API 响应与前端落点

响应（camelCase）包含：`draftId/projectId/goal/appliedVersion/appliedAt/steps[]/suggestions[]`。每个 step 包含 `stepId/position/title/objective/estimatedMinutes/originalPlannedDate/currentPlannedDate`、`node/task/planEntry/resources`、`evidence{state,mastery,assessments[],practice}`。`mastery` 在共享聚合时带 `display="aggregate-with-shared"` 与聚合说明。

前端：

- 在 `LearningPathSection` 的已应用卡片下新增“执行”区，使用 `useLearningPathExecution(draft.id)`（`enabled: draft.status === 'applied'`）。
- 每步展示任务状态、当前计划日期（与原始日期不同时并列显示）、资料入口、评估证据或状态文案（评估含完成时间）、练习题目入口与最近结果；资源不可用时禁用阅读入口。
- 证据区：无评估显示“未评估”；节点删除显示“知识点已删除，证据不可用”；共享聚合显示“关联评估汇总”，不显示“本知识点掌握”。
- 步骤提供“针对本步骤做评估”（`/projects/{id}/assessments?nodeId=&create=1`）与“管理本步骤练习”（`/question-bank?...&nodeId=&view=manage`）入口；入口不自动创建记录。
- 入口使用现有路由：`/read/{resourceId}?projectId=`、`/projects/{id}/knowledge`、`/projects/{id}/tasks`、`/assessments/{id}`；练习记录链接到题库条目。
- 建议区展示理由与跳转，不提供“一键完成/改期”动作。
- 错误：404 显示项目或草稿不可用；其他错误显示重试，不伪造空进度。
- 学习路径功能本身是 API-only，执行视图沿用该边界；Mock 模式下不显示演示进度。

### D9：批量读取，避免步骤数放大查询

固定查询次数：draft（1）、artifact（1）、node+chapter（1）、task（1）、plan entry（1）、resource+project link（1）、assessment+node count（1）、bank item+attempt 聚合（2）。路径最多 12 步，无需分页；现有索引覆盖 `learning_path_artifacts(draft_id)`、`assessment_nodes(node_id)`、`question_bank_item_nodes(node_id)`、`question_bank_attempts(bank_item_id)`。

## Risks / Trade-offs

- **悬空 artifact** → 显式 `deleted` 状态，不用空值冒充 0；补测试覆盖各类删除。
- **共享评估的归属歧义** → 含共享评估的聚合标为“关联评估汇总”，不出现“本知识点掌握”；建议引用聚合依据。
- **删除节点被误读为未评估** → 单独的 `node-missing` 状态与文案，不产生“完成未评估”建议。
- **改期/移除计划后仍按旧日期提醒** → 原始日期只作历史，到期判断只读当前 plan entry。
- **练习未建立节点关联** → 从步骤发起时预选/筛选；未关联时明确提示，不把记录算作证据。
- **节点移动导致证据跨章节** → 仍按节点 ID 读取，属同一项目内移动；显示当前章节，不重建路径。
- **“未评估”被误解为 0%** → API 用 `mastery: null`，前端只渲染“未评估”；组件测试锁死。
- **建议规则显得机械** → 每条必须有事实理由与证据链接；无依据时不返回建议；后续可独立替换为模型建议。
- **并发读取出现混合状态** → 显式 `SERIALIZABLE` 快照与首条查询前 `BEGIN`，并做交错读写测试；不能只靠“同一个 Session”。
- **PostgreSQL `SERIALIZABLE` 读事务在极端并发下可能被序列化中止** → 读取事务保持短小、只读；端点返回稳定错误，客户端可重试；不在此变更引入自动重试循环。

## Migration Plan

无数据模型变更、无迁移。先部署只读 API，再发布前端执行区；回滚只需移除前端入口与路由，不影响已应用记录。所有读取均为现有数据，回滚不丢数据。

## Open Questions

无。评估覆盖多节点时的展示口径、练习不计入掌握、建议零写入均已在规格中确定。
