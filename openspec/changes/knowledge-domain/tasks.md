# Tasks

## 1. 后端 · 数据层

- [x] 1.1 新增 `app/models/knowledge.py`（或拆分 `knowledge_chapter.py` / `knowledge_node.py` / 关系表）：`KnowledgeChapterRow`（`id` / `user_id` / `project_id` 外键索引 / `title` / `description` / `position` / `created_at` / `updated_at`）、`KnowledgeNodeRow`（`id` / `chapter_id` 外键索引 / `title` / `objective` / `position` / 时间戳）、`KnowledgeNodeResourceRow`（`node_id` + `resource_id` 复合主键、两侧外键、两侧索引）、`KnowledgeNodePrerequisiteRow`（`node_id` + `prerequisite_id` 复合主键、两侧外键）；验证：模型注册进 `Base.metadata`，字段与设计 D1 一致
- [x] 1.2 新增迁移 `0009_knowledge`；**不改 `learning_projects` / `resources` / `tasks` 结构**；验证：`upgrade head` / `downgrade base` 在 SQLite 往返成功，既有表逐字段不变
- [x] 1.3 在 `app/models/__init__.py` 注册新模型；验证：`from app.models import KnowledgeChapterRow, KnowledgeNodeRow` 可用

## 2. 后端 · 领域与 API

- [x] 2.1 新增 `app/domain/knowledge.py`：`ChapterService` / `KnowledgeNodeService`（或一个 `KnowledgeService`）提供章节与节点的 list / get / create / update / delete，全部以 `user_id` 为第一参数；节点归属经章节校验；验证：单测覆盖创建、按 id 取、越权 404
- [x] 2.2 校验口径与设计 D3/D4 一致：标题非空/≤200、描述/目标长度上限、`position ≥ 0`、章节所属项目归属、节点所属章节归属、资源归属与项目成员资格、前置节点同项目且非自身；验证：单测覆盖每种非法输入与错误码（404 / 422）
- [x] 2.3 排序：`position` 升序 → `id`（后端 / Mock / 前端同一规则）；创建时 `position = max+1`；验证：单测覆盖同 position 的确定性顺序
- [x] 2.4 删除语义（D5）：删章节连带删节点、删节点清理资源关联与前置引用、删资源清理节点关联；验证：单测断言删除后两侧查询都不再出现、资源本身保留
- [x] 2.5 新增 `app/schemas/knowledge.py`：创建/更新/响应契约（camelCase），响应含 `nodeIds` / `resourceIds` / `prerequisiteIds`，**不含 `mastery`**；验证：422 由统一错误出口处理
- [x] 2.6 新增 `app/api/knowledge.py` 的 `create_knowledge_router(identity_resolver)`：`GET/POST /api/knowledge/chapters`、`GET/PATCH/DELETE /api/knowledge/chapters/{id}`、`GET/POST /api/knowledge/nodes`、`GET/PATCH/DELETE /api/knowledge/nodes/{id}`；列表支持 `?projectId=` `?chapterId=` `?resourceId=`；验证：路由出现在 `app.openapi()`，未认证 401
- [x] 2.7 在 `app/core/app.py` 装配知识结构路由；验证：`create_app` 后 `/api/knowledge/chapters` 可达

## 3. 后端 · 项目与资源集成

- [x] 3.1 `derive_project_relations()` 从节点表（经章节 join）派生 `knowledgeNodeIds` 并报告 `available`；验证：`test_project_relations.py` 断言 available 与内容
- [x] 3.2 `ProjectService.delete_project()` 在删项目前显式删除章节、节点与两类关系；验证：单测断言删项目后章节/节点 404、资源仍在
- [x] 3.3 `ResourceService.delete()` 显式删除节点关联；验证：单测断言删资源后节点不再引用它

## 4. 前端 · 类型、API、Mock 与分派

- [x] 4.1 `domain/learning.ts`：`KnowledgeNode` 增加 `projectId`，`mastery` 改为可选；新增 `ChapterDraft` / `ChapterPatch` / `KnowledgeNodeDraft` / `KnowledgeNodePatch` / 查询条件类型；验证：typecheck 通过
- [x] 4.2 `api/domain/learning.api.ts` 新增章节/节点 CRUD 与按项目/章节/资源查询；解析严格（不补字段、不伪造 mastery）；验证：新增 API 客户端用例
- [x] 4.3 `api/domain/learning.mock.ts` 补齐章节/节点 CRUD 与关系维护，校验与 API 同形；`project.knowledgeNodeIds`、`chapter.nodeIds` 由 store 派生；验证：Mock 写路径用例
- [x] 4.4 `api/domain/learning.ts` 的 `dispatch` 为 knowledge 传 api 实现，并把 `'knowledge'` 加入 `API_BACKED_DOMAINS`；验证：漂移护栏用例通过

## 5. 前端 · Hooks 与缓存键

- [x] 5.1 `learningKeys` 的章节/节点键加用户维度（含按项目、按资源）；同步所有引用点；验证：新增用例断言键含用户维度、列表键是详情键前缀
- [x] 5.2 新增 `useCreateChapter / useUpdateChapter / useDeleteChapter / useCreateKnowledgeNode / useUpdateKnowledgeNode / useDeleteKnowledgeNode`；成功后失效章节、节点、项目、资源四类键；验证：新增用例断言失效范围
- [x] 5.3 章节与节点按项目查询改为服务端过滤；验证：用例断言请求带 `projectId`

## 6. 前端 · 页面与组件

- [x] 6.1 `KnowledgeTree` 与 `KnowledgeNodeDetail`：掌握度缺省时显示「未评估」并说明原因；节点详情展示关联资源并提供「管理关联」入口；验证：组件/页面用例
- [x] 6.2 新增 `ChapterFormDialog` 与 `KnowledgeNodeFormDialog`（标题、描述/目标、章节选择）；排序由知识树上的「上移 / 下移」提供（D2），表单不重复一个数值输入；验证：组件用例覆盖必填与提交载荷
- [x] 6.3 `/knowledge` 升级为可管理层：新建章节/节点、编辑、删除（二次确认，说明连带影响）、按项目筛选；验证：页面用例覆盖三态 + 写操作
- [x] 6.4 项目知识结构页签接入同一批组件，新建默认归属当前项目；验证：页签用例
- [x] 6.5 资源详情的「关联知识点」支持关联/解除（候选仅限该资源的项目、且说明资源未挂项目时的原因）；验证：页面用例
- [x] 6.6 来源标注：三处都标注 `knowledge` 领域的来源；`mastery` 不出现时不得标注成「真实掌握度」

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新 `docs/architecture/backend-foundation.md`：§2 结构、§4 数据模型、§5 接口、§6 迁移、§10 限制
- [x] 7.2 `GLOSSARY.md` 增加「知识章节」「知识节点」词条，明确与任务、资源的区别
- [x] 7.3 更新 `backend/README.md`、`frontend/src/api/README.md`、`domain/README.md`、`e2e/README.md`、`docs/engineering/testing.md`
- [x] 7.4 后端检查：`uv run pytest`、`ruff check`、`ruff format --check`、`mypy app tests`
- [x] 7.5 前端检查：`npm test`、`npm run typecheck`、`npm run lint`、`npm run build`
- [x] 7.6 浏览器验证：建章节 → 建节点 → 关联资源 → 资源详情反向可见 → 解除 → 删除，记录到 `.scratch/knowledge-domain/verification-log.md`
- [x] 7.7 E2E：新增知识结构用例，扩展 `test-data.ts` 清理（章节/节点/资源/项目）；验证：全量 E2E 全绿，多轮数据不累积
- [x] 7.8 `openspec validate knowledge-domain --strict`；验证：零退出

## Workflow follow-up

- 掌握度、评估与学习证据留给后续变更：本阶段 API 不返回 `mastery`，界面显示「未评估」。
- 节点级父子树未引入（Mock 的 `parentId` 从未使用）；将来需要时再加自引用列与树校验。
- 资源侧批量关联当前是「按差集逐节点 PATCH」；节点数量级变大后再考虑批量端点。
- 章节在项目之间不可搬家；若成为真实需求，需要定义搬家的连带规则（节点、资源关联）。
