# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/activity.py`：`ActivityRow`（`id` / `user_id` 索引 / `project_id` 可空索引（**无外键**）/ `project_name` 快照 / `kind` / `title` / `detail` / `outcome` / `related_id` / `occurred_at` 索引）；验证：模型注册进 `Base.metadata`
- [x] 1.2 新增迁移 `0011_activities`；不改既有表；验证：SQLite 往返成功
- [x] 1.3 在 `app/models/__init__.py` 注册

## 2. 后端 · 领域与 API

- [x] 2.1 新增 `app/domain/activities.py`：`Activity` / `ActivityService.list(user_id, *, project_id, limit)` / `record_activity(...)`（只 add 不 commit）/ `delete(user_id, id)` / 删除项目时不清理活动；验证：单测
- [x] 2.2 `record_activity` 自动填充项目名快照（项目行还在时查库，删除项目时用调用方传入的名字）；验证：删项目后活动仍有名字
- [x] 2.3 新增 `app/schemas/activities.py` 与 `app/api/activities.py` 的 `create_activities_router(identity_resolver)`：`GET /api/activities`（`projectId` / `limit`）、`DELETE /api/activities/{id}`；验证：未认证 401、limit 越界 422、越权 404
- [x] 2.4 `app/core/app.py` 装配路由

## 3. 后端 · 在业务写入点产生活动

- [x] 3.1 项目：创建、状态变更、删除（删除事件在删行前写入，带项目名快照）
- [x] 3.2 资源：创建、编辑（字段或项目关联有变化才记）、删除
- [x] 3.3 任务：创建、编辑、完成、重新打开、其它状态变更、删除
- [x] 3.4 知识结构：章节与知识点的创建、编辑、删除（含知识点资源关联变化）
- [x] 3.5 评估：创建、提交完成（带得分）、删除
- [x] 3.6 所有记录与业务写入同一事务；失败请求不产生活动；无变化 PATCH 不产生活动；验证：逐领域用例

## 4. 前端 · 类型、API、分派

- [x] 4.1 `domain/learning.ts`：`ActivityKind` 增加 `project` / `knowledge`；`ActivityEvent` 增加可选 `projectName`
- [x] 4.2 `api/domain/learning.api.ts`：`listActivities({projectId, limit})` 严格解析；验证：解析用例（含 projectName 缺省、kind 非法）
- [x] 4.3 `api/domain/learning.ts`：`activities` 进 `API_BACKED_DOMAINS`，分派到 api 实现，Mock 保持不变

## 5. 前端 · Hooks

- [x] 5.1 `learningKeys.activities` / `activitiesByProject` 加用户维度；`useLearningActivities(options)` / `useLearningActivitiesByProject(projectId, limit?)` 改为服务端过滤；验证：键用例
- [x] 5.2 项目 / 资源 / 任务 / 知识结构 / 评估的**所有写操作**成功后失效活动键；验证：失效用例

## 6. 前端 · 展示

- [x] 6.1 `ActivityList`：新 kind 图标；项目不存在时显示快照名且**不渲染链接**；验证：组件用例
- [x] 6.2 工作台、项目概览、项目卡片三处读真实活动并保持一致（项目卡片取该项目最近一条）；验证：页面用例
- [x] 6.3 来源标注：三处都把 `activities` 纳入 `SourceNotice`；演示数据不标成真实数据
- [x] 6.4 加载 / 空 / 错误态保持现有三态口径（失败不显示成「还没有活动」）

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新架构文档（§2/§4.10/§5/§6/§10）与 `backend/README.md`
- [x] 7.2 `GLOSSARY.md` 增加「学习活动」词条
- [x] 7.3 更新前端 API README、E2E README、`docs/engineering/testing.md` 的用例数与检查范围
- [x] 7.4 后端：`pytest` / `ruff check` / `ruff format --check` / `mypy`
- [x] 7.5 前端：`npm test` / `typecheck` / `lint` / `build`
- [x] 7.6 浏览器验证与记录：`.scratch/activity-domain/verification-log.md`
- [x] 7.7 E2E：`activities.spec.ts`；清理扩展到活动（按标题/id 回删）；多轮不累积
- [x] 7.8 `openspec validate activity-domain --strict`

## Workflow follow-up

- 不做活动中心页面 / 筛选 / 统计；将来需要时再单独设计。
- Mock 写操作不产生活动（演示数据保持静态），API 模式使用真实活动。
- 活动不解析 `related_id`；对象删除后仅按标题/说明展示。
