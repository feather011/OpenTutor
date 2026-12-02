# Design

## Context

现状（本变更开始前）：

- 知识结构只有前端 Mock：`learning.mock.ts` 的 `listChapters / listKnowledgeNodes /
  listKnowledgeNodesByProject / listKnowledgeNodesByResource / getKnowledgeNode`；
  演示数据是 3 个章节、12 个节点，节点带 `prerequisiteIds`、`resourceIds`、`mastery`。
- 后端没有章节表、节点表与任何知识结构 API；`project_relations.py` 的五类关系里
  `knowledgeNodeIds` 报告 `unavailable`。
- 三处页面消费知识结构：`/knowledge`（全局树 + 节点详情）、项目详情「知识结构」页签、
  资源详情的「关联知识点」。全部只读。
- 项目、资源、任务已经走通真实链路（表、API、隔离、E2E）；资源与项目是多对多
  （`resource_projects`），任务必须归属项目（`tasks.project_id`）。

## Goals / Non-Goals

**Goals**

- 章节与节点成为真实持久化的业务实体；CRUD 与排序全部落库。
- 章节必须归属一个自己的学习项目；节点通过章节确定归属。
- 资源与节点建立经过归属校验的双向关联，两侧页面读同一份数据。
- 删除章节 / 节点 / 项目时正确清理关系；**资源本身永远不被误删**。
- 项目的 `knowledgeNodeIds` 变为可查询（`available`）。
- 三种数据源模式保持可用；Mock 与 API 同形。

**Non-Goals**

- 不做掌握度计算、评估、学习证据（响应里不出现 `mastery`）。
- 不做 AI 生成/整理知识树、图数据库、复杂图算法、自动推导关系。
- 不做节点级父子树（Mock 里的 `parentId` 从未被使用，不引入）。
- 不引入新依赖、不改 `agentscope/`。

## Decisions

### D1：`knowledge_chapters` 与 `knowledge_nodes`

**选择**：

```text
knowledge_chapters(
  id String(36) PK,
  user_id String(100) 非空索引,
  project_id String(36) 非空索引 + FK learning_projects.id,
  title String(200) 非空,
  description Text 非空默认 '',
  position Integer 非空默认 0,
  created_at, updated_at
)

knowledge_nodes(
  id String(36) PK,
  chapter_id String(36) 非空索引 + FK knowledge_chapters.id,
  title String(200) 非空,
  objective Text 非空默认 '',
  position Integer 非空默认 0,
  created_at, updated_at
)
```

**理由**

- 章节是「知识结构」的顶层容器，**必须**挂在项目下——知识结构脱离项目就没有学习语境，
  这与任务必须归属项目的取舍一致。
- 节点只存 `chapter_id`：章节已经带 `project_id` 与 `user_id`，节点再存一份就是同一份
  归属的第二处写法。章节不能跨项目搬家，因此节点的项目归属是稳定派生的。
- `position` 是排序的唯一持久化字段；相等时按 `id` 兜底。后端、Mock 与前端
  「上移 / 下移」使用**同一条**排序规则（`position → id`），因此同一份数据在任何
  一侧都不会因为兜底顺序不同而换位。

**备选方案**：节点表冗余 `project_id` / `user_id` —— 被否决：多一条「必须在代码里维持
两者一致」的不变量，而收益只是少一次 join。

### D2：章节与节点的排序

**选择**：创建时 `position = (同组最大值 + 1)`；`PATCH` 接受 `position`。
界面上的「上移 / 下移」就是对相邻两项交换 `position`（两次 PATCH）。
`position` 允许相等，排序再按 `id` 兜底（`position → id`）。

**理由**：不引入 `reorder` 专用端点，也不维护"位置连续且唯一"的约束——那需要一次写入
重排整组，复杂度不成比例。交换失败最多导致顺序不变，不会破坏数据。

### D3：节点 ↔ 资源的关系表与唯一写入口

**选择**：`knowledge_node_resources(node_id, resource_id)` 复合主键、两侧外键、两侧索引。
关系的权威侧在**节点**：`PATCH /api/knowledge/nodes/{id}` 的 `resourceIds` 提供即全量替换
（与资源的 `projectIds` 同一语义）。资源详情页从资源侧操作时，前端按差集对相应节点发 PATCH。

**理由**：一个写入口意味着不会出现"从资源侧改的和从节点侧改的打架"。资源侧一次操作可能
涉及多个节点（每个节点各一次 PATCH），在当前数据规模（几十个节点）下可以接受；
真出现性能问题再加批量端点，而不是现在就维护两条写入路径。

**备选方案**：`PUT /api/resources/{id}/knowledge-nodes` 整组替换 —— 表达能力相同，
但同一张关系表出现第二条写入路径，容易出现两处校验不一致。

### D4：关联校验——资源必须属于当前账号且已挂在该节点所在项目下

**选择**：写入 `resourceIds` / `prerequisiteIds` 时逐项校验：

| 情形 | 结果 |
| --- | --- |
| 资源不存在、或属于别的账号 | 404 |
| 资源属于当前账号，但没有挂到节点所在项目 | 422「资源不属于该学习项目」 |
| 前置节点不在同一项目、或就是自己 | 422 |

**理由**：资源是独立实体（可以不属于任何项目），但"支撑某个知识点"只在同一学习语境里
成立。放行跨项目关联会让项目详情的知识结构与资源列表互相矛盾；放行跨账号则直接是数据
泄露。404 与 422 的分工沿用既有约定：**存在性/归属用 404**（不泄露他人数据是否存在），
**同一账号内的非法组合用 422**。

**备选方案**：自动把资源挂到节点所在项目 —— 被否决：那会让一次"关联知识点"的操作
悄悄改变资源与项目的关系（用户没同意）。

### D5：删除语义

**选择**：

- 删除**章节** → 显式删除该章节下的节点，再删节点上的资源关联、**出边与入边前置引用**
  （前置关系可以跨章节），最后删章节；
- 删除**节点** → 显式删除它的资源关联与前置引用（包括别的节点把它当前置的引用），再删节点；
- 删除**资源** → 显式删除它的节点关联（在既有 `ResourceService.delete` 里补一步）；
- 删除**项目** → 显式删除该项目的章节、节点、两类关系，再删项目；
- **资源本身**在任何情况下都不因为"知识点被删"而删除。

SQLite 默认不启用外键约束，因此全部显式删除；外键仍然写上，给 PostgreSQL 多一层保护。

### D6：掌握度不落库

**选择**：后端响应**不含** `mastery`。前端 `KnowledgeNode.mastery` 改为可选；
没有掌握度时，树与详情显示「未评估」，并说明「掌握度需要评估记录，评估功能尚未接入」。
Mock 数据仍带 `mastery`（它本来就是演示数据，来源标注会说明）。

**理由**：本阶段明确不做掌握度计算。凭空返回 `mastery: {level: 'not-started'}` 会把
"还没测过"说成一个测量结果；可选字段让"没有"与"测出来是未开始"可以区分开。

### D7：项目关系 `knowledgeNodeIds` 改为 available

**选择**：`derive_project_relations()` 增加一次节点查询（经章节 join 到项目），
把 `knowledgeNodeIds` 报告为 `available` 并按 id 排序。

**理由**：关系已持久化，"空列表"从此确实表示"这个项目没有知识点"。前端不需要改
`relationsAvailability` 的解析逻辑，只是取值从 `unavailable` 变成 `available`。

### D8：API 契约

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/knowledge/chapters` | 列出当前账号的章节，支持 `?projectId=` |
| `POST` | `/api/knowledge/chapters` | 创建（`projectId`、`title` 必填；201） |
| `GET` | `/api/knowledge/chapters/{id}` | 取单个章节 |
| `PATCH` | `/api/knowledge/chapters/{id}` | 改 `title` / `description` / `position`；`projectId` 不可改 |
| `DELETE` | `/api/knowledge/chapters/{id}` | 删除章节及其节点与关系（204） |
| `GET` | `/api/knowledge/nodes` | 列出节点，支持 `?projectId=` `?chapterId=` `?resourceId=` |
| `POST` | `/api/knowledge/nodes` | 创建（`chapterId`、`title` 必填；201） |
| `GET` | `/api/knowledge/nodes/{id}` | 取单个节点（含 `resourceIds` / `prerequisiteIds`） |
| `PATCH` | `/api/knowledge/nodes/{id}` | 改 `title` / `objective` / `position` / `chapterId`（同项目内）/ `resourceIds` / `prerequisiteIds` |
| `DELETE` | `/api/knowledge/nodes/{id}` | 删除节点与关系（204） |

响应字段与前端 `KnowledgeChapter` / `KnowledgeNode` 同形：章节带 `nodeIds`（派生），
节点带 `chapterId`、`prerequisiteIds`、`resourceIds`，**不带 `mastery`**。

### D9：前端数据层

**选择**：

- 查询键带用户维度：`chapters(user)`、`chapter(user,id)`、`knowledgeNodes(user)`、
  `node(user,id)`、`knowledgeNodesByProject(user,projectId)`、
  `knowledgeNodesByResource(user,resourceId)`；列表键是详情键的前缀。
- 新增写操作：`useCreateChapter / useUpdateChapter / useDeleteChapter /
  useCreateKnowledgeNode / useUpdateKnowledgeNode / useDeleteKnowledgeNode`。
  成功后失效章节、节点、项目（节点数会变）与资源（资源详情的关联知识点会变）四类键。
- 章节与节点按项目查询改为**服务端过滤**（`?projectId=`），不再拉全量在客户端筛。

### D10：Mock 与 API 同形

Mock 补齐章节/节点 CRUD 与关系维护，校验口径与后端逐条一致（标题非空/超长、项目与章节
归属、资源必须挂在该项目下、前置必须在同项目、不能自己当前置）。Mock 的
`project.knowledgeNodeIds`、`chapter.nodeIds`、`node.resourceIds` 由同一份 store 派生，
不维护第二份数组。

## Risks / Trade-offs

- **章节删除的连带范围**：删章节会删节点，节点又牵动资源关联。界面必须把这一点写清楚
  （确认框说明"该章节下的 N 个知识点会一并删除；资源本身保留"）。
- **资源必须挂项目才能关联**：用户可能先想"把资料关联到知识点"，此时资源还没挂项目。
  界面在候选列表为空时说明原因并给出去项目里挂资源的入口，而不是给一个空选择框。
- **排序交换的两次写入**：中途失败只导致顺序不变，不会破坏数据；不做事务级保证。
- **PostgreSQL 未验证**：与既有迁移一样只跑过 SQLite。

## Migration Plan

- 新增 `0009_knowledge`：建四张表与索引/外键，不改既有表。
- 回退：`0009 → 0008` 删四张表；既有表逐字段不变（`test_migrations.py` 断言）。
- 开发库只需 `upgrade head`；E2E 依赖迁移后的表。

## Testing Strategy

- **后端**：`test_knowledge_api.py` —— 章节/节点 CRUD、归属校验、同名节点不合并、
  资源关联校验（他人资源 404 / 未挂项目 422 / 正常关联）、前置校验、删除清理、
  跨账号 404、项目关系派生、重启持久化。
- **迁移**：`test_migrations.py` 增加 `0009` 的建表与回退断言。
- **前端**：API 客户端解析与请求体、Mock 写路径与校验、hooks 键与失效、
  `/knowledge` 页面（三态 + CRUD + 资源关联）、资源详情关联管理、项目知识页签。
- **E2E**：`knowledge.spec.ts` —— 建章节 → 建节点 → 关联资源 → 资源详情看到节点 →
  解除关联 → 删除节点/章节 → 刷新后仍在 → 跨账号隔离 → 删项目级联清理，
  数据自动清理（扩展 `test-data.ts`）。
