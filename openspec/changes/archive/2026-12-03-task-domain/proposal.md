# Proposal

## Why

学习任务目前是**三处界面共用的一层假数据**：工作台的任务统计与待办、项目详情的任务页签、
`/tasks` 页面都读 `learning.mock.ts` 里的 14 条演示任务；后端没有 `tasks` 表、没有 API。
后果是：

- 用户在项目里"完成任务"，只是改了浏览器内存，刷新即失，换设备完全没有；
- 工作台的"待办 N 项 / 已完成 M 项"是演示数字，与用户实际做过的任何事无关；
- `/tasks` 只能是一个带统计数字的占位页，因为它背后没有可管理的真实任务集合。

资源与项目已经走通了真实链路（表、API、隔离、E2E），任务却停在前端。这不只是少几个接口：
任务是把"项目与资源"变成"实际学习行动"的载体，也是后续评估与学习证据的输入。继续让它停留在
Mock，会让产品看起来有学习过程、实际上没有留下任何可验证的记录。

## What Changes

- **新增 `tasks` 表**：`id / user_id / project_id / title / detail / status / priority /
  due_date / estimated_minutes / created_at / updated_at / completed_at`。`project_id` 外键指向
  `learning_projects.id`；`user_id` 与既有业务表同构（服务端填充、越权 404）。
- **新增任务 API**：`GET/POST /api/tasks`、`GET/PATCH/DELETE /api/tasks/{id}`；列表支持
  `?projectId=` 与 `?status=`。跨账号读写删一律 404。
- **任务必须归属一个学习项目**：创建时 `projectId` 必填，且必须是当前账号名下的项目，否则 404。
  这是与资源的关键区别——资源可以独立存在，任务不能（任务脱离项目就没有学习语境）。
- **删除项目时级联删除其任务**（显式删除，不依赖数据库级联），与既有的资源关联清理一起做。
- **前端任务域接入真实后端**：`dispatch` 为 tasks 提供 api 实现、登记 `API_BACKED_DOMAINS`、
  Mock 补齐写方法（create/update/delete，保持与 API 同形）、查询键补用户维度、
  按项目查询改为服务端过滤。
- **`/tasks` 从占位页升级为真实页面**：跨项目任务列表、按状态/项目筛选、新建任务。
- **任务表单**：新建 / 编辑（标题、描述、所属项目、优先级、截止日期、预计时长）；
  列表行提供编辑与删除入口，删除走二次确认。
- **活动记录仍不接后端**：本阶段不做独立活动领域；任务完成不再写 Mock 活动，
  工作台的活动卡片继续如实标注为「演示数据」。

## Capabilities

### New Capabilities

- `task-management`: 学习任务的创建、查看、编辑、删除与状态流转（含完成与重新打开），
  任务对学习项目的归属与归属校验，删除项目时的任务清理，以及 `user_id` 级数据隔离。

### Modified Capabilities

无。项目关系的「唯一读取入口」保持不变（任务不属于 `relationsAvailability` 的五类关系，
它是独立实体）；资源能力不受影响。

## Impact

- **新增数据表**：`tasks`（一条 Alembic 迁移 `0008_tasks`）。`learning_projects` 与
  `resources` 的表结构不变。
- **新增依赖**：**无**。
- **新增运行时配置**：无。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`（注册）、`app/core/app.py`（装配任务路由）、
    `app/domain/projects.py`（删除项目时级联删任务）。
  - 前端：`api/domain/learning.{ts,api.ts,mock.ts}`、`hooks/use-learning-data.ts`、
    `components/task/`（列表加编辑/删除、新增表单）、`pages/workspace/module-pages.tsx`
    （`/tasks` 页）、`pages/workbench/WorkbenchPage.tsx`、`pages/projects/project-sections.tsx`
    （改用新 hook 签名，若有）。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`learning.test.ts`（导出清单与分派）、
  `ProjectsPage.test.tsx` / `WorkbenchPage.test.tsx`（hooks mock 补新导出）。
  **改写而非删除**，用例总数只增不减。
- **归档顺序**：本变更只新增能力，可独立归档，但 `task-management` 引用的
  「项目归属」语义依赖 `backend-service-baseline` 的既有约定；不影响 PWF → BF → 认证的既有顺序。
