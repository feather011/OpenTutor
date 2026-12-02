# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/resource.py`：`ResourceRow`（`id` String(36) PK、`user_id` String(100) 非空索引、`title` String(200)、`type` String(20)、`category` String(100)、`source_name` String(300)、`source_url` Text 可空、`source_chapter` String(200) 可空、`source_page` Integer 可空、`model_summary` Text 默认空、`source_excerpt` Text 可空、`summary_basis` String(20)、`keywords` JSON、`created_at`/`updated_at`）；验证：模型注册进 `Base.metadata`，字段类型与设计一致
- [x] 1.2 新增 `app/models/resource_project.py`：复合主键 `(resource_id, project_id)`、两侧外键级联删、两侧索引；验证：`alembic upgrade head` 后 `PRAGMA index_list` 能看到两侧索引
- [x] 1.3 新增迁移 `0006_resources` 与 `0007_resource_projects`；**不改 `learning_projects` 结构**；验证：`upgrade head` / `downgrade base` 在 SQLite 往返成功，`learning_projects` 逐字段不变
- [x] 1.4 在 `app/models/__init__.py` 注册新模型；验证：`from app.models import ResourceRow, ResourceProjectRow` 可用

## 2. 后端 · 领域与 API

- [x] 2.1 新增 `app/domain/resources.py`：`ResourceService(session)` 提供 `create / list / get / update / delete`，所有方法第一个参数是 `user_id`；`update` 的 `project_ids` 为可选，提供时全量替换；验证：单测覆盖创建、按 id 取、越权返回 None
- [x] 2.2 资源写入前校验项目归属：关联的每个 `project_id` 必须是该 `user_id` 名下的项目，否则整体拒绝；验证：单测断言"关联他人项目 → 抛 ResourceNotFound 且不建关联"
- [x] 2.3 删除资源时**显式删除关联行**再删资源（SQLite 默认不开启外键级联）；验证：单测断言删除后 `resource_projects` 无残留
- [x] 2.4 新增 `app/schemas/resources.py`：`ResourceCreateRequest`（`title` 必填，其余默认）、`ResourceUpdateRequest`（全部可选，`projectIds` 可选）、`ResourceResponse`（camelCase，含 `projectIds`、`sourceLocation` 可缺省）；验证：422 由统一错误出口处理，错误体不含 `input`
- [x] 2.5 新增 `app/api/resources.py` 的 `create_resources_router(identity_resolver)`：`GET/POST /api/resources`、`GET/PATCH/DELETE /api/resources/{id}`；列表支持 `projectId` / `category` / `type` / `q`；验证：路由出现在 `app.openapi()`，且 `X-User-ID` 参数仍在
- [x] 2.6 在 `app/core/app.py` 装配资源路由（与项目路由同构）；验证：`create_app` 后 `/api/resources` 可达，未认证 401
- [x] 2.7 越权语义：跨账号读取/更新/删除一律 404，响应体不含资源标题；验证：新增用例覆盖三种操作

## 3. 后端 · 项目关系派生

- [x] 3.1 改 `derive_project_relations()`：从 `resource_projects` 查该项目下的 `resource_id`，按创建时间稳定排序；`resourceIds` 标为 `available`，其余四类保持 `unavailable`；验证：单测断言关联后项目响应含该 id、可用性为 available，其余四类仍 unavailable
- [x] 3.2 保证跨账号不可见：关联表查询以 `project_id` 为条件，而项目本身已按 `user_id` 过滤；验证：新增用例——A 的资源关联到 A 的项目，B 读 B 自己的项目不出现该 id

## 4. 前端 · API、Mock 与分派

- [x] 4.1 `api/domain/learning.api.ts` 新增 `listResources / getResource / createResource / updateResource / deleteResource`，列表支持 `projectId/category/type/q` 查询参数；解析严格（字段缺失即报 `invalid_response`）；验证：新增 API 客户端用例覆盖请求形态与解析
- [x] 4.2 `api/domain/learning.mock.ts` 补齐 `createResource / updateResource / deleteResource`，行为与 API 同形（含硬删、全量替换关联）；验证：Mock 写路径用例
- [x] 4.3 `api/domain/learning.ts` 的 `dispatch` 为 resources 传 api 实现，并把 `'resources'` 加入 `API_BACKED_DOMAINS`；验证：漂移护栏用例通过（表与实现一一对应）
- [x] 4.4 `domain/learning.ts` 新增 `ResourceSummaryBasis = EvidenceBasis | 'none'`，`Resource.summaryBasis` 改用它；验证：typecheck 通过，`'mock'` 数据仍合法
- [x] 4.5 `lib/labels.ts` 为 `none` 提供标签（"暂无摘要"）；验证：资源列表/详情渲染该标签

## 5. 前端 · Hooks 与缓存键

- [x] 5.1 `learningKeys.resources` / `learningKeys.resource` 改为按用户维度生成（形状与 projects 一致）；同步所有引用点；验证：新增用例断言两个身份产生不同键、列表键是详情键前缀
- [x] 5.2 新增 `useCreateResource / useUpdateResource / useDeleteResource`，成功后在 `onSuccess` 里失效资源与项目键（项目侧的 `resourceIds` 也会变）；验证：新增用例断言失效范围
- [x] 5.3 `useLearningResourcesByProject` 改为把 `projectId` 传给 API（而不是拉全量再过滤），Mock 侧保持同形；验证：用例断言请求带 `projectId`
- [x] 5.4 未确认身份时资源查询 `enabled: false`；Mock 模式（`domainAvailability.resources === 'mock'`）不需要身份；验证：扩展 `use-learning-data.mock-mode` 用例

## 6. 前端 · 页面与组件

- [x] 6.1 新增 `components/resource/ResourceFormDialog.tsx`：标题必填、类型/分类/来源名/链接/章节/页码/关键词/摘要录入、项目多选；验证：组件测试覆盖必填校验与提交载荷
- [x] 6.2 资源库页加"新建资源"入口与每行的编辑/删除操作；删除走确认对话框；验证：页面测试覆盖新建成功、删除后列表更新
- [x] 6.3 资源详情页加编辑/删除入口；验证：页面测试
- [x] 6.4 未接入后端（`not-implemented`）时仍如实提示，不静默回落 Mock；验证：既有 source-state 用例不受影响

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新 `docs/architecture/backend-foundation.md`：§2 结构（models/domain/api/schemas 新增文件）、§4 数据模型（两张表）、§5 接口（资源端点）、§6 迁移（0006/0007）；验证：文档中不再出现"没有资源表"的矛盾表述
- [x] 7.2 `GLOSSARY.md` 增加"资源（Resource）"词条，明确它与"知识节点""项目"的区别；验证：词条可检索
- [x] 7.3 更新 `frontend/src/api/README.md` 与 `domain/README.md` 的用例总数与分项；验证：数字与实测一致
- [x] 7.4 后端检查：`uv run pytest`、`ruff check`、`ruff format --check`、`mypy app tests`；验证：全部通过并把实际输出与用例数贴进交付报告
- [x] 7.5 前端检查：`npm test`、`npm run typecheck`、`npm run lint`、`npm run build`；验证：全部通过
- [x] 7.6 浏览器验证：项目 → 新建资源并关联项目 → 详情/列表/筛选正确 → 编辑 → 删除 → 换账号后不可见；验证：记录到 `.scratch/resource-domain/verification-log.md`
- [x] 7.7 `openspec validate resource-domain --strict`；验证：零退出

## Workflow follow-up

- 本变更只新增能力 `resource-management`，可独立归档，不依赖 PWF → BF → authentication 的顺序。
- 文件上传、文档解析、RAG 是后续独立变更，本变更不预留空表。
- `resources.keywords` 使用 JSON 列；PostgreSQL 上的行为需按架构文档 §10.1 的清单验证。
