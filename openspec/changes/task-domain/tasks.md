# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/task.py`：`TaskRow`（`id` String(36) PK、`user_id` String(100) 非空索引、`project_id` String(36) 非空索引 + 外键 `learning_projects.id`、`title` String(200)、`detail` Text、`status` String(20)、`priority` String(10)、`due_date` Date 可空、`estimated_minutes` Integer、`created_at`、`updated_at`、`completed_at` 可空）；验证：模型注册进 `Base.metadata`，字段与设计 D1 一致
- [x] 1.2 新增迁移 `0008_tasks`；**不改 `learning_projects` / `resources` 结构**；验证：`upgrade head` / `downgrade base` 在 SQLite 往返成功，既有两表逐字段不变
- [x] 1.3 在 `app/models/__init__.py` 注册 `TaskRow`；验证：`from app.models import TaskRow` 可用

## 2. 后端 · 领域与 API

- [x] 2.1 新增 `app/domain/tasks.py`：`TaskService(session)` 提供 `list / get / create / update / delete`，全部以 `user_id` 为第一参数（状态流转走 `update`，不额外提供只改状态的重复入口）；验证：单测覆盖创建、按 id 取、越权返回 None
- [x] 2.2 创建时校验 `projectId` 必须属于当前账号，否则抛 `ResourceNotFound`；`title` 非空、`status`/`priority` 合法、`estimatedMinutes ≥ 0`、`dueDate` 为合法日期，非法抛 `InvalidInput`；验证：单测覆盖每种非法输入
- [x] 2.3 状态流转：`done` 写 `completed_at`，从 `done` 切回其它状态清空 `completed_at`；`updated_at` 严格递增；验证：单测覆盖「完成 → 重新打开」
- [x] 2.4 新增 `app/schemas/tasks.py`：`TaskCreateRequest`（`projectId`/`title` 必填）、`TaskUpdateRequest`（全部可选）、`TaskResponse`（camelCase，含 `completedAt`）；验证：422 由统一错误出口处理
- [x] 2.5 新增 `app/api/tasks.py` 的 `create_tasks_router(identity_resolver)`：`GET/POST /api/tasks`、`GET/PATCH/DELETE /api/tasks/{id}`；列表支持 `projectId` / `status`；验证：路由出现在 `app.openapi()`，未认证 401
- [x] 2.6 在 `app/core/app.py` 装配任务路由；验证：`create_app` 后 `/api/tasks` 可达
- [x] 2.7 越权语义：跨账号读取/更新/状态变更/删除一律 404，响应体不含标题；验证：新增用例覆盖四种操作

## 3. 后端 · 项目删除级联

- [x] 3.1 `ProjectService.delete_project()` 在删资源关联之后、删项目之前，显式删除该项目下的任务；验证：单测断言删项目后任务列表不含这些任务、直接读取 404
- [x] 3.2 其他项目的任务不受影响；验证：单测断言同账号另一项目的任务仍在

## 4. 前端 · API、Mock 与分派

- [x] 4.1 `api/domain/learning.api.ts` 新增 `listTasks / getTask / createTask / updateTask / deleteTask`，列表支持 `projectId` / `status`；解析严格；验证：新增 API 客户端用例
- [x] 4.2 `api/domain/learning.mock.ts` 补齐 `createTask / updateTask / deleteTask`，与 API 同形（含状态流转与 `completedAt` 规则；**不再写 mock 活动**）；验证：Mock 写路径用例
- [x] 4.3 `api/domain/learning.ts` 的 `dispatch` 为 tasks 传 api 实现，并把 `'tasks'` 加入 `API_BACKED_DOMAINS`；验证：漂移护栏用例通过
- [x] 4.4 `domain/learning.ts` 补充 `TaskDraft` / `TaskPatch` 类型；验证：typecheck 通过

## 5. 前端 · Hooks 与缓存键

- [x] 5.1 `learningKeys.tasks` / `tasksByProject` 改为按用户维度生成；同步所有引用点；验证：新增用例断言两个身份产生不同键、列表键是项目键的前缀
- [x] 5.2 `useLearningTasksByProject` 改为把 `projectId` 传给 API（服务端过滤）；Mock 侧保持同形；验证：用例断言请求带 `projectId`
- [x] 5.3 新增 `useCreateTask / useUpdateTask / useDeleteTask`；成功后失效任务键与项目键（项目统计会变）；验证：新增用例断言失效范围
- [x] 5.4 未确认身份时任务查询 `enabled: false`；Mock 模式不需要身份；验证：扩展 mock-mode 用例

## 6. 前端 · 页面与表单

- [x] 6.1 新增 `components/task/TaskFormDialog.tsx`：标题必填、描述、所属项目（必选）、优先级、截止日期、预计时长；验证：组件测试覆盖必填校验与提交载荷
- [x] 6.2 `TaskList` 增加行内编辑/删除入口（低干扰图标），删除走 `ConfirmDialog`；验证：组件测试
- [x] 6.3 `/tasks` 从 `ModulePlaceholder` 升级为真实页面：统计条 + 状态/项目筛选 + `TaskList` + 新建任务；验证：页面测试覆盖新建、筛选、删除
- [x] 6.4 工作台与项目任务页签改用新的键与 mutation，完成任务后统计同步；验证：既有页面测试改写后通过
- [x] 6.5 未接入后端（`not-implemented`）时仍如实提示，不静默回落 Mock；验证：既有 source-state 用例不受影响

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新 `docs/architecture/backend-foundation.md`：§2 结构、§4 数据模型（tasks 表）、§5 接口、§6 迁移；验证：文档不再出现"任务未接后端"的矛盾表述
- [x] 7.2 `GLOSSARY.md` 增加"学习任务"词条，明确它与资源、知识节点的区别；验证：词条可检索
- [x] 7.3 更新 `backend/README.md` 的任务 API 段落、`frontend/src/api/README.md` 与 `domain/README.md` 用例数；验证：数字与实测一致
- [x] 7.4 后端检查：`uv run pytest`、`ruff check`、`ruff format --check`、`mypy app tests`；验证：全部通过并贴实际输出
- [x] 7.5 前端检查：`npm test`、`npm run typecheck`、`npm run lint`、`npm run build`；验证：全部通过
- [x] 7.6 浏览器验证：项目内新建任务 → 完成 → 工作台统计同步 → `/tasks` 跨项目可见 → 删除项目任务随之消失 → 换账号不可见；验证：记录到 `.scratch/task-domain/verification-log.md`
- [x] 7.7 E2E：新增任务工作流用例，复用 `test-data.ts` 清理（扩展任务清理）；验证：`npm run test:e2e` 全绿，连续三轮数据不累积
- [x] 7.8 `openspec validate task-domain --strict`；验证：零退出

## Workflow follow-up

- 活动记录仍不接后端（D7）：任务完成不会出现在「最近活动」，页面来源标注已说明；活动领域单独成组。
- `tasks.project_id` 必填：将来若要"收件箱任务"需要迁移放宽该列。
- 任务排序规则（未完成在前、截止日期升序、创建时间倒序）如需调整，只改 `TaskService.list`。
