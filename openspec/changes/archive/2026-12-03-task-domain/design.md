# Design

## Context

现状（本变更开始前）：

- 任务域只有前端 Mock：`learning.mock.ts` 的 `listTasks / listTasksByProject /
  listPendingTasks / setTaskStatus / completeTask`，共 14 条演示数据。
- 后端没有 `tasks` 表、没有任务 API；`project_relations` 的五类关系里也没有任务
  （任务不是项目的派生关系，而是独立实体，按 `project_id` 归组）。
- 三处页面消费任务：工作台（统计 + 待办）、项目详情任务页签、`/tasks`（占位页 + 统计）。
- 共享组件 `components/task/TaskList.tsx` 提供完成复选框与状态下拉，**没有编辑/删除**。

## Goals / Non-Goals

**Goals**

- 任务成为真实持久化的业务实体，CRUD + 状态流转全部落库。
- 任务必须归属一个自己的项目；越权与跨账号一律 404。
- 删除项目时清理其任务，不留孤儿。
- 工作台、项目任务页签、`/tasks` 三处读同一份真实数据。
- 前端三种数据源模式保持可用；Mock 与 API 同形。

**Non-Goals**

- 不做学习计划/自动排期、知识图谱、测评、Agent 自动生成任务、任务依赖 DAG、周期任务。
- 不做独立的活动领域（任务完成不再写 Mock 活动）。
- 不引入新依赖、不改 `agentscope/`。

## Decisions

### D1：`tasks` 表结构

**选择**：
`tasks(id String(36) PK, user_id String(100) 非空索引, project_id String(36) 非空索引 + 外键,
title String(200), detail Text, status String(20), priority String(10), due_date Date 可空,
estimated_minutes Integer, created_at, updated_at, completed_at 可空)`。

**理由**：与 `resources` / `learning_projects` 同构（UUID 字符串主键、UTC 时间、`user_id` 索引）。
`project_id` 建索引是因为列表按项目过滤是主路径。`due_date` 用 `Date`（业务上是"日期"，
不是时刻），与前端 `dueDate` 的 `YYYY-MM-DD` 语义一致。

**备选方案**：把 `project_id` 做成可空（允许"收件箱任务"）——被否决：属性明确的阶段里
任务脱离项目就没有学习语境，可空会立刻引入"未归属任务"的空态与筛选分支。

### D2：任务必须归属项目，且归属由服务端校验

**选择**：创建时 `projectId` 必填；服务端校验它是**当前账号名下的项目**，否则 404。
更新时不允许改 `projectId`（任务在项目间搬家是另一个产品问题）。

**理由**：与资源的"项目关联可选、可多对多"刻意不同——资源是可以独立存在的资料，
任务是一次学习行动，必须挂在项目里才成立。归属校验复用项目领域已有的 `(id, user_id)` 查询语义。

**备选方案**：允许更新 `projectId` —— 会带来"改归属后旧项目的统计如何变化"的额外规则，
当前没有产品需求，不做。

### D3：状态只有三种，`completedAt` 由服务端维护

**选择**：`status ∈ {todo, in-progress, done}`；切到 `done` 时写入 `completed_at`，
从 `done` 切回其它状态时清空。状态切换是 PATCH 的一个字段，不是独立端点。

**理由**：与前端现有 `TaskStatus`、`TaskList` 的状态下拉完全一致，前端不需要改状态语义。
`completedAt` 由服务端维护，避免客户端传入不一致的时间。

**备选方案**：为"完成/重新打开"单独开端点 —— 多一个端点但没有额外表达力。

### D4：删除项目时显式级联删除任务

**选择**：`ProjectService.delete_project()` 在删资源关联之后、删项目之前，显式删除
`tasks` 中 `project_id = ?` 的行。SQLite 默认不启用外键约束，不依赖 `ON DELETE CASCADE`。

**理由**：与资源关联的清理保持同一模式（`app/domain/projects.py` 已有显式删除关联的先例）。
外键仍然写上，给 PostgreSQL 多一层保护。

### D5：API 契约

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/tasks` | 列表，支持 `?projectId=` `?status=` |
| `POST` | `/api/tasks` | 创建（`projectId`、`title` 必填） |
| `GET` | `/api/tasks/{id}` | 详情 |
| `PATCH` | `/api/tasks/{id}` | 更新（字段可选；`status` 单独可选） |
| `DELETE` | `/api/tasks/{id}` | 硬删除（204） |

错误沿用统一契约：401 未认证、404 不存在或越权、422 输入非法（空标题、非法状态/优先级、
负的预计时长、非法日期）。

**理由**：与项目、资源的端点形状一致（同一工厂模式、同一错误出口、同一 `user_id` 依赖）。

### D6：前端查询键与分派

**选择**：`learningKeys.tasks(userId)`、`learningKeys.tasksByProject(userId, projectId)`；
`dispatch('tasks', mock, api)`；`API_BACKED_DOMAINS` 加入 `'tasks'`。

**理由**：与资源改造同一套规则——键带用户维度（避免换账号串数据），按项目的查询走服务端过滤，
漂移护栏会自动校验登记与实现一致。

### D7：活动记录仍不接后端

**选择**：任务完成不再写 `store.activities`；工作台的「最近活动」继续读 Mock，并由
`SourceNotice` 标注为演示数据。

**理由**：本阶段明确不做独立活动领域。若任务写真实活动而活动表不存在，只能继续往 Mock 写，
那会让"真实操作产生演示记录"的边界更混乱；如实标注来源比伪造联动更诚实。

**影响**：完成真实任务后，工作台的活动卡片不会出现这条记录。这是已知的阶段限制，
在页面来源标注与文档里说明。

### D8：`/tasks` 页面与任务表单

**选择**：`/tasks` 从 `ModulePlaceholder` 升级为真实页面：统计条（任务总数/待处理/已完成/涉及项目）
+ 状态下拉与项目筛选 + `TaskList` + 「新建任务」。任务表单复用 `Dialog` + `Field` 组件，
与资源表单同一风格。

**理由**：占位页的统计数字已经存在，把列表补上即可形成完整的跨项目任务管理；不引入新组件库。

## Risks / Trade-offs

- **活动与任务的状态脱节**（D7）：完成真实任务不会出现在「最近活动」里。已用来源标注说明，
  活动接后端时再补联动。
- **`project_id` 必填**：若将来要"收件箱任务"，需要迁移把列改为可空——这是有意的取舍。
- **删除项目级联任务不可恢复**：与项目删除同为硬删，二次确认里必须写清楚影响。
- **SQLite 与 PostgreSQL 的日期类型**：`Date` 列在两种方言上语义一致，但仍需按既有清单验证。
- **查询键变更**：任务键形状变化会让既有缓存失配，必须同步所有 `invalidateQueries`。

## Migration Plan

1. 后端：迁移 `0008_tasks`；模型注册。
2. 后端：`TaskService`、`schemas/tasks.py`、`api/tasks.py`、`app.py` 装配。
3. 后端：`ProjectService.delete_project` 增加任务清理。
4. 前端：类型、API 客户端、Mock 写方法、分派、`API_BACKED_DOMAINS`。
5. 前端：hooks（键、mutation）、任务表单、`/tasks` 页面、项目任务页签与工作台的失效逻辑。
6. 文档：架构 §2/§4/§5/§6、README、GLOSSARY、前端 README 用例数。

**回滚**：`alembic downgrade -1` 删掉 `tasks` 表，其余表不受影响；前端把
`VITE_OT_DATA_SOURCE` 改回 `mock` 即可回到演示模式。

## Open Questions

- 任务排序规则：默认按「未完成在前、截止日期升序、创建时间倒序」；如果产品要求别的顺序，
  改为 `TaskService.list` 的一处排序即可。
- 任务是否需要"预计时长"以外的排期字段（开始日期等）：当前不需要，等学习计划领域再讨论。
