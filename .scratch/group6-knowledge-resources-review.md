# 第 6 组「知识与资源」实施前技术审查

> 状态：**仅审查，未写任何实现代码**。
> 审查范围：`frontend/src` 学习领域实现 + `agentscope/src/agentscope` RAG 运行时真实接口。
> 约束遵守：未修改 `agentscope/`，未实现后端，未引入向量数据库或任何新依赖，未 commit / push。

---

## 0. 结论摘要

1. **AgentScope 已经具备完整的文档解析 → 切分 → 向量化 → 检索原语**，并且已经在解析产物里
   带上了页码/幻灯片/工作表等定位信息。OpenTutor 不需要自己写 PDF 解析器。
2. **但 AgentScope 提供的是「运行时原语 + 一个参考服务层实现」，不是「学习资源业务服务」**。
   它的粒度是「文档 / chunk / 向量命中」，不是「学习资源 / 章节 / 知识点 / 项目归属」。
   两者之间缺的那一层，正好就是 OpenTutor Learning Domain 该负责的部分。
3. **现有领域模型与真实解析管线之间存在两处形状不匹配**（详见 §7.1），本轮前端可以实现，
   但必须先记录、等接后端时一起处理，否则将来要改类型和 mock。
4. **第 6 组原有 OpenSpec 任务基本够用**，但缺 3 条 URL 状态约束和 1 条「不得展示来源不明页码」
   的正向 requirement；上传/解析/索引则**根本不该在第 6 组**，应另开变更。
5. **Mock 数据存在两处不一致**，本轮第 6 组的页面会正面暴露它，建议同批修掉（需确认）。

---

## 1. 检查一：当前学习领域模型

### 1.1 已有模型（`frontend/src/domain/learning.ts`）

| 类型 | 关键字段 | 与资源/知识相关的部分 |
| --- | --- | --- |
| `Resource` | `id / title / type / category / sourceName / sourceUrl? / updatedAt / projectIds / sourceLocation? / modelSummary / sourceExcerpt? / summaryBasis / keywords` | `sourceLocation?: { chapter?: string; page?: number }`；`summaryBasis: EvidenceBasis` |
| `KnowledgeChapter` | `id / title / description / order / nodeIds` | 只有 `nodeIds`，**没有** `resourceIds` |
| `KnowledgeNode` | `id / chapterId / parentId? / title / objective / prerequisiteIds / resourceIds / mastery` | `mastery: MasterySummary`（含 `EvidenceRef[]`） |
| `LearningProject` | `resourceIds / knowledgeNodeIds / …` | 项目侧的**反向索引** |

### 1.2 已经是正确的部分

- `Resource.sourceLocation` 的注释明确写着「只在原始资料确实提供章节或页码时才填写——宁可没有，
  也不能编造页码」。这与 AgentScope 的 `Section.metadata` 是天然对齐的：**页码是解析器给的事实，
  不是模型给的结论**。
- `modelSummary` / `sourceExcerpt` / `summaryBasis` 三件套已经把「模型生成内容」和「原文摘录」
  在类型层面分开了。第 6 组只需把它们在界面上分开呈现，不需要改模型。

### 1.3 缺口（§7.1 详述）

- `Resource` 没有 `status` / `parseStatus` 字段，无法表达「已上传 / 解析中 / 就绪 / 失败」。
- `Resource.sourceLocation` 是**单值**，无法表达一个文档的多个定位点。
- `Resource.projectIds` 是**数组**，而 AgentScope 的 `metadata_filter` 只支持单值精确匹配。
- `KnowledgeChapter` 没有 `resourceIds`，章节→资源的反向关系查不到。
- 领域层没有「资源 ↔ 知识点」的反向查询函数。

---

## 2. 检查二：三个页面的实际实现情况

三个页面**目前都还是 `ModulePlaceholder` 骨架**（`frontend/src/pages/workspace/module-pages.tsx`），
路由已注册（`/library`、`/library/:resourceId`、`/knowledge`），导航入口已在位。

骨架本身不是空的，已经在做三件事（这部分要保留）：

| 页面 | 骨架里已有的真实统计 |
| --- | --- |
| `ResourceLibraryPage` | 资源总数 / 分类数 / **带页码来源** / 带模型摘要的资源数 |
| `ResourceDetailPage` | 已能区分「页码：第 N 页」与「无可靠来源信息」，并分「模型生成摘要」与「来源摘录」两区 |
| `KnowledgePage` | 章节数 / 节点数 / 有前置关系的节点数 / 关联项目数 |

**第 4 组已产出、可以直接复用、且不应该重写的组件：**

| 组件 | 路径 | 可复用点 |
| --- | --- | --- |
| `ResourceList` | `components/resource/ResourceList.tsx` | 资源列表行：标题（链接 `/library/:id`）、分类·来源·更新时间、模型摘要正文 + `summaryBasis` 徽标、类型徽标、**页码徽标仅在 `sourceLocation.page` 存在时显示，否则显示「无可靠页码」** |
| `KnowledgeTree` | `components/knowledge/KnowledgeTree.tsx` | 章节可展开/收起 + 节点行（标题、`objective`、掌握度等级徽标），`data-testid="knowledge-tree"` |
| `StatTile` / `ActivityList` / `TaskList` | `components/common/`、`components/task/` | 已在用 |

`ResourceList` 与 `KnowledgeTree` 现在的 props 是「给一组资源 / 一组节点」，
**第 6 组只需要给它们补一个「选中项回调」和「高亮当前项」**，不需要另写组件。

---

## 3. 检查三：Mock Repository 的数据关系与缺失能力

### 3.1 现有数据关系

- 12 个资源、3 章、12 个知识节点、5 个项目。
- 资源 → 项目：`resource.projectIds: string[]`（多对多语义）。
- 知识点 → 资源：`node.resourceIds: string[]`。
- 知识点 → 项目：**只能**通过 `project.knowledgeNodeIds` 反查。
- 章节 → 节点：`chapter.nodeIds`；节点 → 章节：`node.chapterId`。

### 3.2 缺失的仓储能力

| 缺失项 | 影响 |
| --- | --- |
| 资源创建 / 上传写入路径 | 第 6 组无法做「上传」，也不该做（见 §6） |
| 章节 / 知识节点的写入路径 | 知识结构只能读，不能改 |
| 「资源 ↔ 知识点」关联的写入路径 | 无法建立新的溯源关系 |
| `listKnowledgeNodesByResource(resourceId)` | 资源详情页无法反向展示「这份资料支撑了哪些知识点」 |
| 按分类 / 按标题的领域级查询 | 目前只能在页面端 `filter`，领域层无此概念 |
| `listResourcesByCategory` / `searchResources` | 同上 |

### 3.3 发现的真实不一致（**本轮页面会暴露出来**）

**(a) `listResourcesByProject` 与 `listKnowledgeNodesByProject` 的口径不同。**

- `listResourcesByProject` 走 `resource.projectIds.includes(projectId)`（资源侧声明）。
- `listKnowledgeNodesByProject` 走 `project.knowledgeNodeIds.includes(node.id)`（项目侧声明）。

两个方向各写一遍，数据一旦不同步就分叉。第 6 组的「知识结构页按项目筛选」正好走后者，
「资源库按项目筛选」走前者，用户会看到同一个项目下资源和节点对不上。

**(b) `r-lab-notes` 的双向索引不一致。**

```
r-lab-notes.projectIds = ['p-tsdb']
p-tsdb.resourceIds     = ['r-prom-doc', 'r-clickhouse-doc']   ← 没有 r-lab-notes
```

而 `p-tsdb` 下的两个节点（`resourceIds: ['r-lab-notes']` 和 `['r-lab-notes','r-prom-doc']`）
又确实引用了它。

后果：项目详情页「资源」页签显示 2 个资源，但「知识结构」页签里的节点指向一份不在资源列表中的
资料。第 6 组的知识结构页若展示节点的关联资源，会出现「点了却不在本项目资源里」的观感。

**(c) `p-academic-writing` 与 `p-k8s-ops` 的 `knowledgeNodeIds` 为空。**

按项目筛选知识结构时这两个项目会筛出空结果。这本身是**诚实的**（这两个项目确实没有知识节点），
空状态文案要写清楚，不能显示成 bug。

---

## 4. 检查四：AgentScope 的真实接口（只读核对）

### 4.1 解析层 `agentscope/rag/_parser/`

```python
class ParserBase(ABC):
    supported_media_types: list[str]
    @classmethod
    def supported_extensions(cls) -> list[str]: ...
    @abstractmethod
    async def parse(self, file: bytes | str, filename: str) -> list[Section]: ...
```

已实现 6 个：`PDFParser` / `WordParser` / `ExcelParser` / `PPTParser` / `TextParser` / `ImageParser`。

解析器的契约是刻意收窄的：**只切自然边界、不做文本切分、不管输出大小**。
PDF 一页一个 `Section`，Markdown 一个一级标题一个 `Section`，TXT/图片整文件一个 `Section`。

### 4.2 `Section` 的 `metadata` —— 页码溯源的真正来源

`agentscope/rag/_document.py`：

```python
class Section(BaseModel):
    content: TextBlock | DataBlock
    source: str
    metadata: dict[str, Any] = Field(default_factory=dict)
```

各解析器实际写入的 key（已逐个核对源码）：

| 解析器 | `metadata` 内容 | 定位语义 |
| --- | --- | --- |
| `PDFParser` | `{"page": page_idx}`，**从 1 开始**，空白页/纯图页也产出 Section | 真实页码 ✅ |
| `PPTParser` | `{"slide": slide_no}`（从 1 开始）；内嵌图片另有 `{"slide", "media_type"}` | 幻灯片号 ✅ |
| `ExcelParser` | `{"sheet": sheet_name}`；内嵌图片另有 `{"sheet", "media_type"}` | 工作表名 ✅ |
| `ImageParser` | `{"media_type": media_type}` | 仅媒体类型 |
| `WordParser` | `metadata={}`（图片 Section 为 `{"media_type": …}`） | **无页码** ⚠️ |
| `TextParser` | `metadata={}` | **无页码** ⚠️ |

> **结论：Word / 纯文本资料天然没有页码。** OpenTutor 的「宁可没有，也不能编造页码」在
> AgentScope 层面是**有物理保证**的——解析器不给，界面就没有。要给 Word 文档加页码，只能靠
> 「转 PDF 后定位」这类额外手段，本轮不做，也不该假装做。

### 4.3 切分层 `agentscope/rag/_chunker/_base.py`

`ChunkerBase` 的契约里有 6 条硬保证，其中 3 条与 OpenTutor 直接相关：

- **不跨 Section 合并** → 每个 Chunk 一定来自唯一一个 Section，因此 `page`/`slide`/`sheet` 不会串。
- **`metadata` 继承** → `Chunk.metadata` 直接复制自父 `Section`。
- **不产生空 chunk** → 空白页不会进检索。
- `chunk_index` 在 `0..N-1` 连续编号，`total_chunks` 全局一致。

`Chunk` 结构：`content / source / chunk_index / total_chunks / metadata`。

### 4.4 向量与检索层 `agentscope/rag/_vdb/`

`VectorStoreBase` 4 个后端：Qdrant / Milvus Lite / Elasticsearch / MongoDB。
数据载体 `VectorRecord{vector, document_id, chunk}`；检索结果 `VectorSearchResult{score, document_id, chunk}`；
文档清单 `DocumentSummary{document_id, source, chunk_count, metadata}`。

**`document_id` 由调用方传入**（`KnowledgeBase.insert_document(chunks, document_id=…)`），
`delete_document(document_id)` 按文档整份删除 → **OpenTutor 可以直接把 `resource.id` 当 `document_id`**，
「删一个资源」= 「删一份文档的全部 chunk」，不需要另建映射表。

### 4.5 `KnowledgeBase` 运行时句柄

```python
KnowledgeBase(name, description, embedding_model, vector_store, collection, metadata_filter)
  .ensure_collection() / .search(queries, top_k) / .insert_document(chunks, document_id, document_metadata)
  .delete_document(document_id) / .list_documents() / .list_chunks(document_id, offset, limit)
```

它的类文档字符串给出了一条**关键的架构分工声明**（原文大意）：

> 这个句柄是**刻意收窄**的。文档解析、切分、凭据解析、维度策略校验、知识库记录的持久化，
> **都属于上一层**：托管部署时是服务层的 `KnowledgeBaseManagerBase`，否则由调用方自己承担。

同时：`metadata_filter` 是纵深防御的隔离手段，**会被强制盖到每一个插入的 chunk 的 metadata 上**，
这样即使解析器写错了 payload，也不可能把记录写进别的作用域。

### 4.6 服务层（参考实现，非领域模型）

`agentscope/app/rag/`：

- `blob_store/`：`BlobStoreBase` / `LocalBlobStore` / `S3BlobStore` — 存原始字节。
- `knowledge_base_manager/_base.py`：`KnowledgeBaseManagerBase` — 知识库生命周期所有者
  （建/列/删 KB、维度策略校验、解析凭据、产出 `KnowledgeBase` 运行时句柄）。
- `index_worker/`：`run_worker(...)` — 独立进程的索引 worker。

`IndexWorker.process()` 的管线（`agentscope/app/_service/_index_worker.py`）：

```
1. Lease   — CAS 抢占处理租约，抢不到就退出（重复派发 / 重复扫描）
2. Throttle— 每 worker 信号量限制在飞解析数
3. Pipeline— parse → chunk → embed + 写向量库，每个阶段前更新状态
4. Finalise— 成功置 ready（带 chunk 数）；失败置 error（脱敏错误信息）
```

文档状态机（`agentscope/app/storage/_model/_knowledge_document.py`）：

```
pending → parsing → chunking → indexing → ready
                                        ↘ error
```

`KnowledgeDocumentData` 持有：`filename / size / content_type / blob_uri / error / chunk_count`。
租约字段 `processing_node / lease_expires_at` 提到 record 顶层，便于 SQL 后端建索引与扫描。

### 4.7 HTTP 接口（12 个端点，`agentscope/app/_router/_knowledge_base.py`）

```
GET    /embedding-models           列出与当前维度策略兼容的 embedding 模型
GET    /chunkers                   列出可用 chunker 与参数 schema
GET    /middleware/params          KB 中间件参数 JSON Schema
GET    /supported-content-types    当前已配置 parser 能吃哪些文件类型
POST   /knowledge-bases            建 KB
GET    /knowledge-bases            列 KB
PATCH  /knowledge-bases/{id}       改 KB（只有 name / description 可改）
DELETE /knowledge-bases/{id}       删 KB
GET    /knowledge-bases/{id}/documents              列文档
GET    /knowledge-bases/{id}/documents/status       批量查索引状态
POST   /knowledge-bases/{id}/documents              上传文档（流式进 blob store，落 pending，派发索引任务）
DELETE /knowledge-bases/{id}/documents/{docId}      删文档
POST   /knowledge-bases/{id}/search                 相似检索
GET    /knowledge-bases/{id}/documents/{docId}/chunks      按顺序浏览 chunk
POST   /knowledge-bases/{id}/documents/{docId}/download-token  签发短时下载令牌
GET    /knowledge-bases/{id}/documents/{docId}/content       取原始上传文件
```

上传接口的注释写得很清楚：**HTTP 只覆盖上传阶段**，解析/切分/向量化在 worker 里异步做，
客户端靠 `documents/status` 轮询。

---

## 5. 检查五：能力归属（Runtime / Learning Domain / 前端）

| 能力 | AgentScope Runtime（已有） | OpenTutor Learning Domain（要做） | 前端展示（要做） |
| --- | --- | --- | --- |
| PDF/Word/PPT/Excel/文本/图片解析 | ✅ `ParserBase` + 6 实现 | 决定「哪种资源走哪条解析策略」 | — |
| 自然边界切分 + 结构元数据继承 | ✅ `ChunkerBase` 契约 | — | — |
| 向量化 / 相似检索 / 4 个向量后端 | ✅ `EmbeddingModelBase` + `VectorStoreBase` + `KnowledgeBase` | 决定检索范围、命中归属到哪个知识点 | — |
| 上传生命周期（pending→…→ready/error）、租约、后台 worker | ⚠️ 有**参考实现**（`IndexWorker` + `KnowledgeBaseManagerBase` + `BlobStore` + HTTP），但那是 AgentScope 的服务层，不是 OpenTutor 的领域模型 | 需要自己的 `Resource` 记录与状态字段 | 上传入口、状态与进度显示 |
| 资源身份（标题 / 分类 / 来源 / 类型 / 关键词） | ❌ | ✅ `Resource` | 列表与详情渲染 |
| 资源归属学习项目 | ❌ | ✅ `projectIds` | — |
| 章节 / 知识点 / 前置关系 | ❌ | ✅ `KnowledgeChapter` / `KnowledgeNode` / `prerequisiteIds` | 树与详情渲染 |
| **章节定位**（Section → 章节） | 提供原料：Section 自然边界 + `metadata` | ✅ 章节检测与归组规则 | — |
| **页码溯源** | 提供原料：`Section.metadata.page/slide/sheet` | ✅ 把原料落成 `Resource.locations`；**禁止编造** | 显示页码；没有可靠来源时显示「无可靠页码」 |
| 模型摘要 vs 原文摘录 | ❌ | ✅ `modelSummary` / `sourceExcerpt` / `summaryBasis` | 视觉区分 + 证据性质徽标 |
| 掌握度与证据 | ❌ | ✅ `MasterySummary` / `EvidenceRef` | 展示证据列表 |
| 检索命中 → 知识点归属 | 提供命中 | ✅ 命中归属判定 | 展示 |

**一句话结论**：
AgentScope 负责「把一份文件变成带页码的可检索片段」；
OpenTutor 负责「这份资料是什么、属于哪个项目、支撑哪些知识点、摘要是模型生成的还是原文的」；
前端负责「把这三者诚实地分开呈现」。

---

## 6. 检查六：上传 → 解析 → 索引 → 章节定位 → 页码溯源 的数据流设计

### 6.1 目标数据流（本轮**不实现**，作为后续变更的设计基线）

```
┌─ 用户上传文件 ──────────────────────────────────────────────┐
│  HTTP multipart                                            │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌─ OpenTutor：资源接入层（自建，属于 Learning Domain）────────┐
│ 1. 原始字节 → BlobStore                                     │
│ 2. 写 Resource 记录：id / title / type / category /          │
│    sourceName / parseStatus='pending'                        │
│ 3. 派发索引任务                                             │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌─ AgentScope：索引管线（可直接复用）──────────────────────────┐
│  ParserBase.parse(bytes, filename) → Section[]               │
│      每段带 metadata: {page|slide|sheet|media_type}           │
│  ChunkerBase.chunk(sections) → Chunk[]                       │
│      metadata 继承自 Section；不跨 Section                    │
│  EmbeddingModelBase.embed(texts) → vectors                   │
│  KnowledgeBase.insert_document(chunks,                       │
│      document_id = resource.id,          ← 绑定点             │
│      document_metadata={filename,media_type,size,...})        │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌─ OpenTutor：回写学习领域状态（自建）─────────────────────────┐
│  Resource.parseStatus = 'ready' / 'error'                    │
│  Resource.locations = [                                      │
│    { page: 12, chapter: '第 2 章 矩阵与线性变换',              │
│      chunkIndex: 37, excerpt: '…' } ]                        │
│  ← 章节定位 = 把连续 Section 按检测到的章节标题归组             │
│  ← 页码溯源 = Section.metadata.page 原样落库，不做任何推断      │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌─ OpenTutor：知识结构 ───────────────────────────────────────┐
│  章节 → 知识点 → 关联资源（KnowledgeNode.resourceIds）        │
│  检索命中 → 归属到具体知识点                                 │
└───────────────────────────┬─────────────────────────────────┘
                            ▼
┌─ 前端 ──────────────────────────────────────────────────────┐
│  资源详情：真实页码 + 「模型生成摘要」/「来源摘录」分栏        │
│  知识结构：章节树 + 节点详情 + 关联资源互跳                    │
└─────────────────────────────────────────────────────────────┘
```

### 6.2 四个关键设计决策

**① `document_id` 必须等于 `resource.id`。**
AgentScope 的 `delete_document` 按文档整份删除，`VectorRecord.document_id` 是删除的原子单位。
两边用同一个 id，删除资源不需要额外的映射表，也不会出现「资源删了 chunk 还在」。

**② collection 的粒度：按用户，不按项目。**
AgentScope 的 `metadata_filter` 只支持 `key == value` **精确匹配，不支持数组 / in 语义**。
而 OpenTutor 的 `Resource.projectIds` 是数组。两种方案：

- 方案 A：一个项目一个 collection。跨项目共享同一份资料时必须复制 chunk，且 `CollectionPerKbManager`
  要为每个项目分配 collection，运维成本随项目数线性增长。
- 方案 B：一个用户一个 collection，用 `metadata_filter` 做**单值**主归属隔离；跨项目引用
  通过领域关系（`KnowledgeNode.resourceIds`）表达，不靠检索层的过滤。

→ **推荐方案 B。** 这也正好体现 CLAUDE.md 的分层要求：**检索层的隔离是技术手段，
业务上的「这份资料服务于哪些知识点」由 Learning Domain 表达**，不要把多对多语义塞进向量库。

**③ 章节定位与页码溯源是两件事，不要混。**
AgentScope 的 Section 是「自然区域」：PDF 每页一个、Markdown 每标题一个。
- **页码**是解析器给的**事实**（`metadata.page`），直接落库。
- **章节**是**归组**出来的（把连续 Section 按检测到的章节标题分组），属于领域层规则。
两者在 `Resource.locations` 里并列存放，章节缺失时页码依然成立。

**④ 绝对禁止用模型生成页码。**
页码只能来自 `Section.metadata`。这不只是产品原则，在 AgentScope 层面有物理保证：
解析器不给就没有。这是 OpenTutor「Never fabricate page numbers or citations」落地时最值钱的一处。

### 6.3 本轮明确**不做**的部分

- 不做上传 UI、不做 blob store、不做 worker、不做向量库、不做 embedding 调用。
- 第 6 组的 OpenSpec 任务里**没有**上传相关内容，这是正确的边界。
- 但要在 `tasks.md` 的遗留事项里显式写明这条链路尚未实现，避免以后被误读为「已完成」。

---

## 7. 检查七：第 6 组原有 OpenSpec 任务是否足够

### 7.1 与 spec delta 逐条对照

`specs/knowledge-resources/spec.md` 有 3 条 requirement：

| spec requirement | 对应 task | 覆盖情况 |
| --- | --- | --- |
| 资源库支持按分类筛选 + 按标题搜索 | 6.1 | ✅ 完全对应 |
| 资源详情保留来源可追溯性（文档身份/章节/页码/生成内容区分） | 6.2 | ✅ 完全对应 |
| 知识结构树 + 节点详情 + 可按项目筛选 | 6.3 | ✅ 完全对应 |

**结论：原有 3 条任务与 spec 一一对应，够用。** 但有 4 处需要补充。

### 7.2 建议补充到 tasks.md 的任务（细化，不扩范围）

| 编号 | 建议补充 | 理由 |
| --- | --- | --- |
| 6.1 增补 | 筛选与搜索状态写入 URL（`/library?q=…&category=…`），刷新与深链接保持 | 第 4 组已确立「页签状态写 URL」原则，第 6 组应统一；spec 的 scenario「显示当前生效筛选的描述」正好对应 |
| 6.2 增补 | 模型摘要区标注摘要来源性质（`summaryBasis` 徽标：真实记录 / 系统推断 / 演示数据） | 现有 `ResourceList` 已有此徽标，详情页应保持一致；也是「不把演示数据当真实结论」的延续 |
| 6.3 增补 | 按项目筛选写 URL（`/knowledge?project=…`），并给出「该项目没有覆盖任何知识点」的空状态 | `p-academic-writing` / `p-k8s-ops` 的 `knowledgeNodeIds` 为空，筛出来就是空，必须是明确文案而不是空白 |
| 6.2 增补 | 无可靠来源时显示「无可靠页码」，**不得**用模型推断补页码 | spec 只在 scenario 里写了否定式；建议提升为一条正向 requirement（见下） |

**建议新增一条 requirement（spec 层）**：

```markdown
### Requirement: Source traceability never inferred

The resource detail view SHALL display page or section references only when they were
present in the original material's own metadata, and SHALL state their absence explicitly.

#### Scenario: Document without page metadata
- **WHEN** the user opens a resource whose source provides no page information
- **THEN** the detail view shows an explicit "no reliable page reference" state
- **AND** no page number is inferred, estimated, or generated by a model
```

理由：CLAUDE.md 把「Never fabricate page numbers or citations」列为硬约束，
spec 里目前只有一句 scenario 里的否定式，不足以作为可验收的 requirement。

### 7.3 需要用户决策的三个点

**① 领域模型是否扩 `Resource.sourceLocation`（单值）→ `locations[]`（数组）？**

- **现状**：`sourceLocation?: { chapter?, page? }` 只能表示一个位置。
- **真实管线**：PDF 一页一个 Section，一个文档有 N 页 → N 个位置。
- **本轮是否必须改**：**否**。前端展示现有单值 + 明确「无可靠页码」文案即可，不影响第 6 组交付。
- **建议**：**本轮不改**，等接真实解析管线时，与 `parseStatus`、`locations[]` 一起改。
  理由是现在改，mock 里也没有真实的多位置数据支撑，等于凭空造形状；而且改类型会牵动
  `ResourceList` / 项目资源页签 / mock 数据三处。
- **需要在 `tasks.md` 遗留事项里登记**：现有模型是「资源级单位置」，真实管线是「位置数组」，
  接后端时必须升级。

**② 筛选 / 搜索状态是否写进 URL？**
→ **建议写**，与第 4 组一致，且 spec 的 scenario 已经隐含要求（刷新后应保持筛选描述）。

**③ 资源详情页是否展示「这份资料支撑了哪些知识点」？**
- 需要新增只读仓储函数 `listKnowledgeNodesByResource(resourceId)`（**不需要写路径**）。
- **建议做**：这是「资源 ↔ 知识结构」闭环的关键一环，也是 `Resource.projectIds` 与
  `node.resourceIds` 双向模型的自然落点。
- **成本**：一个仓储函数 + 一个 hook + 详情页一个区块，不大。
- 但如果认为超出第 6 组范围，也可以推到后续；不影响其余两条任务。

### 7.4 建议登记的遗留事项（写进 `tasks.md` 的 Workflow follow-up）

- 资源上传、解析、索引、章节定位、页码溯源的**真实管线未实现**。AgentScope 已提供全部原语
  （`ParserBase` / `ChunkerBase` / `VectorStoreBase` / `KnowledgeBase` / `IndexWorker` /
  `BlobStore` / HTTP API），但 OpenTutor 的 `Resource` 尚无 `status` 与位置数组，
  接入需另开变更。
- `Resource.sourceLocation` 目前是资源级单位置，真实管线产出的是位置数组。
- Word / 纯文本资料在 AgentScope 层**天然没有页码**（`Section.metadata` 为空），
  界面必须长期支持「无可靠页码」状态。

---

## 8. 第 6 组实施建议

### 8.1 范围（三个批次，都在现有 40 个 UI 组件与现有数据层内完成）

**批次 6-A：领域层 + 资源库页（对应 6.1）**

- 仓储层：新增 `listKnowledgeNodesByResource(resourceId)`（若 §7.3-③ 采纳）。
- 新页面 `src/pages/library/ResourceLibraryPage.tsx`：
  - 页头（标题 / 描述 / 主操作）+ 筛选条（分类分段按钮 + 标题搜索框 + 命中计数）。
  - 复用 `ResourceList` 渲染列表。
  - 空状态两态：无资源 / 筛选无命中（可一键清除）。
  - 筛选与搜索状态写 URL。
- `App.tsx` 路由改为从 `@/pages/library/…` 引入；`module-pages.tsx` 中移除占位实现。

**批次 6-B：资源详情页（对应 6.2）**

- 新页面 `src/pages/library/ResourceDetailPage.tsx`：
  - 面包屑（资源库 → 标题）+ 页头（标题 + 类型徽标 + 来源名）。
  - 「文档身份」区：类型 / 分类 / 来源 / 更新时间 / 关键词 / 关联项目（可跳项目）。
  - 「来源位置」区：有 `sourceLocation.page` 显示「第 N 页」，有 `chapter` 显示章节，
    **都没有时显示「无可靠页码」**（复用 `ResourceList` 的既有口径）。
  - 「内容来源」区：两栏分明 ——「来源摘录」/「模型生成摘要」，模型摘要带 `summaryBasis` 徽标。
  - （可选）「关联知识点」区：列出该资源支撑的知识点，可跳 `/knowledge`。
  - 资源不存在时给明确空态 + 回到资源库入口。

**批次 6-C：知识结构页（对应 6.3）**

- 新页面 `src/pages/knowledge/KnowledgePage.tsx`：
  - 按项目筛选（`Select` 或分段按钮，写 URL）。
  - 左树右详情：复用 `KnowledgeTree`（补「选中高亮」），右侧为节点详情
    ——学习目标、前置知识点（可点）、关联资源（可跳 `/library/:id`）、掌握度与其证据。
  - 节点详情组件从项目知识结构页签里抽出来共用（`ProjectKnowledgeSection` 现在有一份实现），
    避免两份逻辑分叉。
  - 空态：该项目没有覆盖任何知识点（明确文案）。

### 8.2 复用与约束

- 只用现有 40 个 UI 组件；不新写 Button / Input / Card / Badge / Dialog。
- 页面与产品组件**不得** import `@/mock`，只能经 `@/hooks/use-learning-data`。
- 数据只经 `@/api/domain/learning` 读取；本组**不需要新增任何写操作**
  （第 6 组是纯读页面，写能力属于后续的「资源上传」变更）。
- 不新增任何依赖。

### 8.3 验收方式（沿用第 4 组的做法）

1. `npm run typecheck` / `npm run lint` / `npm run build` 退出码为 0。
2. 浏览器自动化脚本（放在 `.scratch/` 下）断言：
   - 资源库：列表渲染 12 条、分类筛选后计数正确、标题搜索命中正确、
     筛选 + 搜索组合无命中时出现空状态、清除后恢复、URL 带筛选参数、刷新后筛选保持。
   - 资源详情：文档身份区完整；**有页码的资源显示页码、无页码的资源显示「无可靠页码」**；
     「来源摘录」与「模型生成摘要」两个区域同时可见且标题不同；`summaryBasis` 徽标可见。
   - 知识结构：章节树渲染 3 章、可展开/收起；点节点右侧出现目标 / 前置 / 关联资源；
     关联资源可跳 `/library/:id` 并正确打开；按项目筛选后树只剩该项目的节点；
     无节点项目显示明确空态。
   - 三条路由（`/library`、`/library/:id`、`/knowledge`）控制台 0 错误。
   - 390px 窄视口无横向滚动。
3. 深色模式逐页截图。

### 8.4 风险与遗留

| 项 | 说明 |
| --- | --- |
| 双向索引不一致 | `r-lab-notes` 与 `p-tsdb` 不一致（§3.3b）；`listResourcesByProject` 与 `listKnowledgeNodesByProject` 口径不同（§3.3a）。**建议本批修**：以 `resource.projectIds` 为唯一事实来源，项目侧资源列表在仓储层按此推导，不再双写；同时把 `listKnowledgeNodesByProject` 的口径对齐。需确认。 |
| 真实管线未实现 | 上传 / 解析 / 索引 / 章节定位 / 页码溯源全部未做，本轮页面展示的仍是演示数据。必须在 `tasks.md` 遗留事项里显式登记。 |
| 数据不持久化 | 与前几批一致：整页刷新回到初始数据（除外观偏好）。 |
| 演示数据 | 全部资源 `summaryBasis` 为 `mock`，界面须保持「演示数据」标记。 |

---

## 9. 等待确认的事项

请就以下四点给出结论，确认后再动代码：

1. **§7.3-①** 领域模型本轮**不改** `Resource.sourceLocation`（等接真实管线再升级为位置数组）—— 是否同意？
2. **§7.3-②** 筛选 / 搜索状态写进 URL —— 是否同意？
3. **§7.3-③** 资源详情页是否展示「关联知识点」（需新增只读仓储函数）—— 做还是推到后续？
4. **§8.4** 是否在本批顺手修掉 mock 的双向索引不一致（改 `listKnowledgeNodesByProject` 的口径 + 项目资源列表改为推导）—— 做还是单独开一次数据整理？
