# Design

## Context

现状（本变更开始前）：

- 前端资源领域只有**只读且只走 Mock** 的链路：`Resource` 类型（12 个字段）、12 条演示数据、
  `learning.mock.ts` 的三个读方法、3 个只读 hook、资源库与详情两个页面。
- `learning.ts` 的 `dispatch('resources', mock.listResources)` **没有** api 实现；
  `API_BACKED_DOMAINS = ['projects']`，因此 api 模式下资源领域取数会显式抛
  `ApiNotImplementedError`。
- 后端**没有任何资源实现**：没有表、模型、API。`derive_project_relations()`
  恒返回空列表 + 全部 `unavailable`。
- 迁移到 `0005_sessions_expires_at_index`；`backend/pyproject.toml` 没有 `python-multipart`。
- 既有规格（`product-workspace-foundation/specs/knowledge-resources`）只定义资源库的
  **展示**需求，没有 CRUD 需求，且主规范尚未归档。

## Goals / Non-Goals

**Goals**

- 资源成为真实持久化的业务实体，CRUD 全部落库。
- 资源与项目是多对多，可创建时关联，也可后续改。
- 所有读写按 `user_id` 隔离，越权一律 404。
- 项目响应里的 `resourceIds` 来自真实关联表，可用性变为 `available`。
- 前端三种数据源模式都保持可用；Mock 与 API 接口同形。

**Non-Goals**

- 不做文件上传、下载、对象存储。
- 不做文档解析、分块、嵌入、检索。
- 不做资源版本历史、回收站、软删。
- 不做知识结构与资源的自动关联。
- 不引入 AgentScope 依赖，不改 `agentscope/`。
- 不重构项目领域、认证领域或数据源分派机制。

## Decisions

### D1：元数据与项目关联分两张表

**选择**：`resources` 存资源自身字段；`resource_projects` 存资源 ↔ 项目的多对多关联。

**理由**：`projectIds` 是多对多关系。存成 `resources` 上的 JSON 数组会让"查某项目下的资源"
退化成全表扫 + 应用层过滤；写回 `learning_projects` 又违反 BF 的 D8（关系只存关系自己那一侧，
项目侧只做派生镜像）。关联表同时满足按项目查询与"一份资料被多个项目共享"。

**备选方案**：
- `resources.project_ids` JSON 列 —— 查询要全表扫，且无法用数据库约束保证项目存在。
- 在 `learning_projects` 上存 `resource_ids` —— 与既有 D8 冲突，同一份关系两处写法必然分叉。

### D2：`resources.user_id` 与项目表同构

**选择**：`user_id` 用 `String(100)`、非空、建索引，取值来自身份解析结果。

**理由**：与 `learning_projects.user_id` 保持完全一致的列型与语义，迁移、索引与隔离规则不需要
第二套。资源归属由服务端填充，客户端提交的同名字段一律被忽略。

### D3：关联表用复合主键并级联删除

**选择**：`resource_projects(resource_id, project_id)` 复合主键，两侧外键均 `ON DELETE CASCADE`。

**理由**：复合主键天然阻止重复关联；级联删让"删资源"和"删项目"都自动清理关联行，
不需要在业务层补删除逻辑（少一处可能漏的地方）。两侧各建索引，支持双向查询。

**备选方案**：独立自增主键 + 唯一约束 —— 多一列且没有带来任何查询收益。

### D4：`projectIds` 提供即**全量替换**

**选择**：`PATCH /api/resources/{id}` 的 `projectIds` 字段可选；**提供时**用该集合替换现有全部
关联，**不提供时**保持原样。空数组表示解除全部关联。

**理由**：前端表单本来就是"勾选一组项目"，全量替换与表单语义一致，也不需要前端计算差集。
若用增量端点（`POST/DELETE .../projects/{id}`），前端必须记住增删，容易出现"取消了却没发请求"
的漂移。

**备选方案**：独立的关联子资源端点 —— 更 RESTful，但对当前 UI 是多余的一层。

### D5：关系派生只改 `project_relations.py`

**选择**：`derive_project_relations()` 从 `resource_projects` 查 `resource_ids` 并把
`resourceIds` 标记为 `available`；其余四类保持 `unavailable`。

**理由**：该模块是项目关系的**唯一**读取入口（BF D8）。在别处各自查关联表会破坏这条约定，
也会让"某一处改了、另一处没改"的漂移无法被发现。**逐类可用性**保持独立：资源已持久化，
知识节点、任务、评估、导师会话仍未持久化，不能因为资源available 就把它们一起标成可用。

### D6：新增 `ResourceSummaryBasis`，不改 `EvidenceBasis`

**选择**：`ResourceSummaryBasis = 'recorded' | 'estimated' | 'mock' | 'none'`，只用于
`Resource.summaryBasis`；`EvidenceBasis` 保持三值不变。

**理由**：真实资源由用户创建，没有模型生成的摘要。若沿用 `estimated`，界面会显示"估算摘要"
但内容是空的，是把"没有"说成"有"。`EvidenceBasis` 被 `EvidenceRef`（学习证据）共用，
往里加 `none` 会让"证据来源"多出一个没有意义的值。两个概念分开定义更准确。

### D7：资源查询键补上用户维度

**选择**：`learningKeys.resources(userId)` / `learningKeys.resource(userId, resourceId)`，
形状与 projects 一致（用户维度在公共前缀之后、资源 id 之前，列表键是详情键的前缀）。

**理由**：资源接入后端后，缓存必须随身份隔离，否则换账号会读到上一个账号的资源（BF 5.7.2 同类
问题）。护栏用例会遍历 `API_BACKED_DOMAINS` 检查每个领域的键模板含用户维度，登记 `resources`
后自动覆盖。

**注意**：`useLearningResourcesByProject` 与 `useLearningKnowledgeNodesByResource` 也读资源键，
需要同步带上用户维度；知识节点相关的键本轮不改（该领域尚未接后端）。

### D8：本阶段零新依赖、零文件存储

**选择**：不做文件上传；资源只存元数据与外部链接（`sourceUrl`）。

**理由**：文件上传需要 `python-multipart`（新依赖）、存储目录布局、路径安全与大小限制，
是一整块独立的风险面。先把元数据闭环打通，文件作为下一阶段单独评审。

## Risks / Trade-offs

- **关系派生改造影响项目响应**：`resourceIds` 从恒空变为真实列表，前端项目详情页会开始显示
  资源。这是期望行为，但要确认页面在"有资源"与"无资源"两种情况下都正确——前者是新增路径。
- **`PATCH` 的全量替换语义**：调用方若把 `projectIds` 当成增量传，会意外解除关联。
  契约文档、类型注释与测试三处都要写明。
- **删除级联**：`ON DELETE CASCADE` 在 SQLite 上需要 `PRAGMA foreign_keys=ON` 才生效。
  当前连接串未显式开启，因此业务层删除资源时**仍要显式删除关联行**，不能只依赖数据库级联。
- **查询键变更**：资源键形状变化会让既有缓存与失效点失配，必须同步改 `invalidateQueries`。
- **漂移护栏**：`API_BACKED_DOMAINS`、`dispatch` 的 api 实现、Mock 的写方法三处必须同时改，
  否则护栏用例会红——这是保护，不是障碍。
- **PostgreSQL 未验证**：JSON 列（`keywords`）与关联表在 PostgreSQL 上的行为仍需按既有清单验证。

## Migration Plan

1. 后端：`0006_resources`、`0007_resource_projects` 两条迁移；模型注册。
2. 后端：`ResourceService`（CRUD + 归属校验 + 关联替换）、`schemas/resources.py`、`api/resources.py`。
3. 后端：`derive_project_relations()` 改为查关联表。
4. 前端：`learning.api.ts` 加 6 个方法；`learning.mock.ts` 加 3 个写方法；
   `learning.ts` 接 api 实现并登记领域。
5. 前端：hook 的键与 mutation；资源表单与删除入口。
6. 文档：架构 §2/§3/§4/§5/§6、`GLOSSARY.md`、前端 README 用例数。

**回滚**：`alembic downgrade -2` 回到只有项目/账号/会话表的状态；前端把
`VITE_OT_DATA_SOURCE` 改回 `mock` 即可，后端与数据不受影响。

## Open Questions

- 资源分类（`category`）是否需要在后端做枚举约束？当前设计是自由文本，由数据自身派生筛选选项。
  若产品要求固定分类，后续加一张字典表。
- 列表是否需要在数据库层分页？当前与项目列表一致，一次返回全部；数据量大时再引入。
