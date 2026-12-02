# Proposal

## Why

知识结构目前是**只有展示、没有来源**的一层演示数据：`/knowledge`、项目详情的知识结构页签、
资源详情的「关联知识点」都读 `learning.mock.ts` 里固定的 3 个章节与 12 个节点；后端没有章节表、
没有节点表，也没有「资源 ↔ 知识点」的关系表。后果是：

- 用户看到的"知识结构"与自己实际的学习项目没有关系——改项目、加资源都不会改变它；
- 资源详情里的「这份资料支撑了哪些知识点」是写死的演示关联，解除或新增都做不到；
- 项目的 `relationsAvailability.knowledgeNodeIds` 永远是 `unavailable`，
  前端只能如实说"查不到"，这不构成任何可用的学习流程。

而知识结构是后续**评估、学习证据与掌握度**的地基：没有真实的节点与资源关联，
评估就不知道该测什么，进度也只能继续停留在估算值。项目、资源、任务三条链路已经走通
（表、API、隔离、E2E），知识结构是同一组基础设施的下一个自然延伸。

## What Changes

- **新增 `knowledge_chapters`**：`id / user_id / project_id / title / description / position /
  created_at / updated_at`。章节**必须归属一个学习项目**，`project_id` 外键指向
  `learning_projects.id`；`user_id` 与既有业务表同构（服务端填充）。
- **新增 `knowledge_nodes`**：`id / chapter_id / title / objective / position / created_at /
  updated_at`。节点归属**由章节决定**（章节属于项目、项目属于用户），节点表不重复存
  `project_id` / `user_id`，避免同一份归属出现两处写法。
- **新增两张关系表**：
  - `knowledge_node_resources`（节点 ↔ 资源，多对多，权威侧在节点）；
  - `knowledge_node_prerequisites`（节点 → 前置节点，同一项目内）。
- **新增知识结构 API**：
  - `GET/POST /api/knowledge/chapters`、`GET/PATCH/DELETE /api/knowledge/chapters/{id}`；
  - `GET/POST /api/knowledge/nodes`、`GET/PATCH/DELETE /api/knowledge/nodes/{id}`；
  - 列表支持 `?projectId=` / `?chapterId=` / `?resourceId=`。
  - 删除章节会一并删除其节点；删除节点会清理资源关联与前置引用，**资源本身保留**。
- **归属与关联校验**：章节所属项目必须是当前账号的项目；节点所属章节必须是当前账号的章节；
  关联资源必须**属于当前账号且已挂在该节点所在项目下**；前置节点必须在同一项目内。
  跨账号一律 404。
- **项目关系升级**：`relationsAvailability.knowledgeNodeIds` 从 `unavailable` 变为
  `available`，由节点表派生；删除项目时显式删除其章节、节点与关系。
- **前端知识域接入真实后端**：`dispatch` 为 knowledge 提供 api 实现、登记
  `API_BACKED_DOMAINS`、Mock 补齐章节/节点写方法（与 API 同形）、查询键补用户维度。
- **页面升级**：`/knowledge` 与项目知识结构页签支持章节与节点的创建/编辑/删除，
  节点详情展示并维护关联资源；资源详情支持从资源侧关联/解除知识点。
- **掌握度不落库**：本阶段不做掌握度计算，API 响应**不含** `mastery`；前端在没有掌握度时
  如实显示「未评估」并说明需要评估记录，而不是伪造一个等级。

## Capabilities

### New Capabilities

- `knowledge-structure`: 学习章节与知识节点的创建、查看、编辑、删除与排序；章节/节点对
  学习项目的归属；节点与学习资源的双向关联；节点前置关系；删除章节/节点/项目时的关联清理；
  以 `user_id` 为单位的数据隔离。

### Modified Capabilities

无。`backend-service-baseline` 的「关系可查询状态」是**通用形态**（逐类给出 available /
unavailable），本变更只是让其中一类从 `unavailable` 变成 `available`，并把这个新行为的规格
放在新能力 `knowledge-structure` 里。这样归档不依赖 `backend-foundation` 先归档，
也不会对尚不存在的主规格写 MODIFIED 段落。

## Impact

- **新增数据表**：`knowledge_chapters`、`knowledge_nodes`、`knowledge_node_resources`、
  `knowledge_node_prerequisites`（一条迁移 `0009_knowledge`）。`learning_projects` /
  `resources` / `tasks` 的表结构不变。
- **新增依赖**：**无**。
- **新增运行时配置**：无。
- **改动的既有代码**：
  - 后端：`app/models/__init__.py`（注册）、`app/core/app.py`（装配路由）、
    `app/domain/projects.py`（删除项目时清理）、`app/domain/project_relations.py`
    （`knowledgeNodeIds` 改为 `available` 并派生）、`app/domain/resources.py`
    （删除资源时清理节点关联）。
  - 前端：`domain/learning.ts`、`api/domain/learning.{ts,api.ts,mock.ts}`、
    `hooks/use-learning-data.ts`、`components/knowledge/`、`pages/knowledge/`、
    `pages/projects/project-sections.tsx`、`pages/library/ResourceDetailPage.tsx`。
- **改动的既有测试**：`test_migrations.py`（head 版本）、`test_project_relations.py`
  （knowledgeNodeIds 现在可查）、`learning.test.ts`（导出清单与分派）、
  既有页面测试（hooks mock 补新导出）。**改写而非删除**，用例总数只增不减。
- **归档顺序**：本变更依赖 `backend-foundation` 的项目归属语义与 `resource-domain` 的资源
  关联；`task-domain` 与它互相独立，可先归档。规格中的 MODIFIED 段落针对
  `backend-service-baseline`，归档时须该能力的主规格已存在。
