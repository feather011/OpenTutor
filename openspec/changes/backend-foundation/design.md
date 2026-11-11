# Design

## Context

现状（本变更开始前）：

- 前端有完整页面外壳与 Mock 数据层：`src/domain/learning.ts` 定义了领域类型，
  `src/api/domain/learning.ts` 是唯一知道"数据从哪来"的模块，内部持有
  `structuredClone(mockLearningData)`；`src/mock/learning-data.ts` 是演示数据。
- 后端不存在。仓库里没有任何 Python 工程，没有数据库，也没有 API 契约。
- `agentscope/` 是独立的上游 Git 仓库，**不在** OpenTutor 版本管理内（根 `.gitignore` 排除
  `/agentscope/`）。其 `create_app()` 返回一个 FastAPI 实例并自带 19 个路由，**不接受调用方
  自定义路由**；其 `StorageBase` 是服务于 AgentScope 自身记录模型的抽象，配套 Alembic 链的
  `target_metadata` 钉死在上游 `_Base.metadata` 上。
- AgentScope 的身份识别沿用 `X-User-ID` 请求头（`agentscope/src/agentscope/app/deps.py`，
  其 docstring 明确写着这是临时方案，未来换 JWT）。
- 前端没有测试运行器（`frontend/package.json` 只有 dev/build/lint/typecheck/preview）。

## Goals / Non-Goals

**Goals**

- 一个可独立启动、可独立测试的 OpenTutor 业务后端：自己的根应用、自己的数据库、自己的迁移。
- LearningProject 这一个业务实体跑通完整闭环：建表 → 迁移 → API → 前端真实读取 → 真实测试。
- 用户隔离在**数据层**成立：每张业务表带 `user_id`，读写一律按用户过滤，越权访问按"不存在"处理。
- 前端把"数据从哪来"变成一次显式配置，而不是散落在各处的隐式判断。

**Non-Goals**

- 不接入 AgentScope Runtime：不挂载它的应用、不建它的表、不写它的适配层。
- 不建资源、知识结构、任务、评估、证据的表——这些域在第一阶段继续使用 Mock。
- 不做登录/鉴权系统，不做 RBAC，不做多租户。
- 不引入 ORM 之外的数据访问层，不引入 Repository 框架、DI 容器、事件总线。
- 不为"同时支持 SQLite 与 PostgreSQL"设计额外抽象层。
- 不改前端页面结构与视觉，不改现有 40 个 UI 组件。

## Decisions

### D1：业务路由挂在 OpenTutor 自己的根应用上，AgentScope 应用不被挂载

**选择**：后端由 `backend/` 内的 FastAPI 根应用承载全部业务路由（前缀 `/api`）。本阶段**不**
创建 AgentScope 应用，也不在根应用上 `mount` 任何子应用。

**理由**：`agentscope/src/agentscope/app/_app.py` 的 `create_app()` 不接受自定义路由参数——业务
路由没有别的落点，只能在调用方的根应用上注册。这与上游推荐的 `root.mount("/agentscope", app)`
模式方向相反：我们才是根，Runtime 将来才是挂载进来的子应用。同时，用户明确要求"先把业务数据层
做可靠，再将 Runtime 挂载到同一个根应用，避免同时调试两个系统"。

**备选方案**：
(a) 现在就把 AgentScope 应用挂到 `/agentscope` —— 被否决：同时调试两个系统，且上游 Storage
需要额外的 AgentScope 表，与"业务数据独立"的边界混在一起。
(b) 把业务路由注册进 AgentScope 的应用实例 —— 被否决：`create_app()` 不支持，且这会让业务
代码依赖上游私有结构，违反"不修改上游"与"可替换 Runtime"的约束。

### D2：业务表有自己的 metadata、自己的 Alembic 链、自己的版本表

**选择**：`backend/` 内定义独立的 SQLAlchemy `Base`（独立 `MetaData`）、独立的 Alembic 配置
（`backend/alembic/`）、独立的版本表 `ot_alembic_version`。

**理由**：AgentScope 的 `StorageBase` 持有的是它自己的记录模型（agent / session / credential /
knowledge_base 等），不是通用 KV 存储；它的 `_alembic/env.py` 把 `target_metadata` 钉在
`_Base.metadata` 上，要加业务表就必须改上游源码——这是本项目明令禁止的。独立的版本表名还
避免了将来"业务库与 Runtime 库共库"时 `alembic_version` 表名冲突。

**备选方案**：
(a) 把业务表塞进 AgentScope 的 `AsyncSQLAlchemyStorage` —— 被否决：需要改上游。
(b) 用同一个数据库但同一套迁移 —— 被否决：迁移链会互相污染，回滚无法定位。

### D3：身份解析集中在单一依赖点

**选择**：根应用提供一个 `get_current_user_id` 依赖，从 `X-User-ID` 请求头取值；缺失即 401。
所有业务处理代码只依赖这个依赖，**不允许**自己读请求头。

**理由**：用户要求"业务用户身份需要提前留接口"。把身份解析做成单一 FastAPI 依赖，将来换
JWT/会话时只替换这一个实现，业务代码零改动。同时这也与 AgentScope 当前的临时方案保持一致
的取值方式，减少心智负担。

**备选方案**：用中间件解析并注入 `request.state` —— 可行，但 FastAPI 依赖是更地道的做法，
且能直接表达"缺失即拒绝"。

### D4：`user_id` 强制、由服务端填充、越权按"不存在"处理

**选择**：每张业务表都有非空 `user_id` 列；写入时由服务端从 D3 的身份解析结果填充，客户端传入的
同名字段被忽略；所有查询带 `WHERE user_id = :current`；更新/删除命中不到行时返回 404 而不是 403。

**理由**：用户明确要求"不能因为暂时没有登录系统，就把所有项目放在同一个用户空间"。服务端强制
填充 + 全量过滤，使"用户空间"从第一行代码起就是真实约束。403 与 404 混用会泄露"该 id 存在"这一
事实，所以按 404 处理。

### D5：ID 用 UUID4 字符串，时间用 UTC ISO 8601

**选择**：主键 `id` 为 `String(36)` 存 UUID4 字符串；时间列为带时区的 UTC，API 输出 ISO 8601 字符串。

**理由**：前端领域类型的 `id` 就是 `string`，字符串主键无需前端改造。SQLite 不原生支持 UUID
类型，用 `String(36)` 可以在 SQLite 与 PostgreSQL 上共用同一份模型定义，而无需类型分支。
带时区 UTC 避免本地时区歧义。

### D6：SQLite 开发 / PostgreSQL 生产，只通过连接串区分

**选择**：开发用 `sqlite+aiosqlite:///./var/opentutor.db`，生产用
`postgresql+asyncpg://...`。同一套 ORM 模型、同一套迁移脚本、同一份数据访问代码。

**理由**：用户的要求是"不要为了支持两种数据库而过度抽象，先保证 SQLite 下的模型、事务和迁移
正确"。因此本阶段只保证 SQLite 路径正确，PostgreSQL 仅保留配置入口，不写任何兼容分支，也不
引入 `db_dialect` 之类的抽象层。等生产环境真正要上线时，再用真实 PostgreSQL 跑一遍迁移来暴露
差异。

**备选方案**：现在就写一套数据库方言适配层 —— 被否决：为尚未存在的生产环境付出抽象成本。

### D7：第一阶段只建 `learning_projects` 一张表

**选择**：业务库中只有 `learning_projects` 一张表。资源、知识结构、任务、评估、证据、活动、
导师会话全部保留 Mock。

**理由**：用户明确要求"第一阶段只验证 LearningProject、项目基础 CRUD、数据持久化、前端真实
API 接入；资源和知识结构先保留 Mock"，并且"不要一次性把所有领域表都建出来"。空表的建模没有
可验证的行为，只会提前锁死还没想清楚的关系。

**代价**（已在 spec 中如实体现）：`resourceIds` 在第一阶段恒为空；`progress` 只能是
`estimated` + `evidenceCount = 0`。这两条规则的**完整**语义（共享资源、证据支撑的 recorded
进度）随资源表与证据表在下一阶段落地。

### D8：`resourceIds` 是派生值，不是存储列

**选择**：`learning_projects` 表不保存资源 id 列表；API 组装项目负载时通过"项目 → 资源关系"
的查询得到 `resourceIds`。

**理由**：`frontend/src/api/domain/learning.ts` 已经把权威关系定在 `Resource.projectIds`，
`LearningProject.resourceIds` 只是镜像、不参与查询。如果后端把它存成一列，就会出现两处写法
分叉的经典 bug——尤其是一份资料被多个项目共享时（现有 Mock 数据里 12 份资料都只属于一个项目，
这条规则目前没有被数据真正触发，所以更容易写错）。派生是唯一不会分叉的写法。

### D9：前端的"数据源"是一次显式配置，不是运行时判断

**选择**：前端新增一个数据源解析模块，模式来自 Vite 环境变量：

| 变量 | 取值 | 含义 |
| --- | --- | --- |
| `VITE_OT_DATA_SOURCE` | `mock` / `api` / `hybrid` | 默认 `mock` |
| `VITE_OT_HYBRID_DOMAINS` | 逗号分隔的领域名 | `hybrid` 时哪些领域走 API |

解析在**模块顶层**完成一次，导出 `resolveSource(domain): 'mock' | 'api'` 与
`getDataSourceMode()`。`hybrid` 模式下未列出的领域走 mock；`api` 模式下**没有**后端实现的领域
直接抛出明确错误（"该领域尚无 API 实现"），**绝不**回落到 mock。

**理由**：用户明确要求"不建议让两个数据源长期混用"且"不要在 Repository 内部悄悄混合数据源"。
把选择收敛到一个可配置、可查看、可测试的点上，混用就是一次显式的配置决定，而不是散落在各个
函数里的隐式判断。`api` 模式下的显式报错尤其重要——它把"这个领域还没接后端"变成启动即知的事实。

### D10：按领域拆成 mock 实现与 api 实现，`learning.ts` 只做分派

**选择**：

```
frontend/src/api/domain/
├── source.ts        # 数据源模式解析（唯一知道模式的地方）
├── learning.mock.ts # 现有 Mock 实现，行为与现在完全一致
├── learning.api.ts  # 真实 HTTP 客户端
└── learning.ts      # 公共导出：按 resolveSource(domain) 分派到上面两者
```

`learning.ts` 保留现有的全部导出函数名与签名，页面与 hooks **不需要改动**。

**理由**：现有 `learning.ts` 既是公共 API 又是实现。拆开后，"接后端"这件事变成"多一个实现 +
一行分派"，符合 `src/api/README.md` 里"替换实现，上层不动"的既有约束。

### D11：后端 404 在前端映射为 `null`，不是 `undefined`

**选择**：`getProject` 在后端返回 404 时解析为 `null`。

**理由**：React Query v5 中 query function 返回 `undefined` 会直接抛
"Query data cannot be undefined"；`null` 才是合法的"没有这条数据"。这是本项目已经踩过一次并
修好的坑，必须在 API 客户端里保持一致。

### D12：开发环境用 Vite 代理 `/api`，后端监听 8020

**选择**：后端开发端口 `8020`（避开已被占用的 8000/8001/3001/5175/5180）；前端 `vite.config.ts`
把 `/api` 代理到 `http://localhost:8020`；前端请求基准路径写死为 `/api`（同源）。

**理由**：同源代理免除 CORS 配置，前端 fetch 不需要知道后端端口；生产环境由反向代理承担同样
职责，前端代码不变。

### D13：前端用户标识暂存在 localStorage，便于验证隔离

**选择**：前端从 `localStorage['opentutor.user-id']` 读取用户标识（缺省 `dev-user`），随每个
请求以 `X-User-ID` 发出。

**理由**：这不是登录系统，只是把 D4 的隔离能力变成**可当场验证**的东西——改一个值就能看到
另一个用户的项目为空。真实登录将来替换 D3 的解析点即可，前端这一层改动很小。

### D14：后端用 pytest，前端补 vitest

**选择**：后端 `backend/tests/` 用 pytest + pytest-asyncio + httpx（ASGITransport 直连应用，
不起真实端口）；前端新增 vitest 作为 devDependency，用于验证数据源解析与分派。

**理由**：用户要求"每一组都要求先解释设计、再实施、再执行真实测试"。前端目前没有任何测试运行器，
而数据源切换恰恰是最需要被钉死的行为（尤其是"不静默混用"）。用 ASGITransport 直连应用，
测试不需要端口、不需要后台进程，符合"离线运行"的测试要求。

**备选方案**：前端只用 `tsc` + ESLint 做静态检查 —— 被否决：静态检查证明不了"不会静默回落"。

### D15：OpenSpec 归档顺序约束

`product-data-foundation` 这个能力目前**只存在于未归档的** `product-workspace-foundation`
变更的 delta 里，`openspec/specs/` 下还没有对应主规范。本变更对它写的是 `MODIFIED` delta。

**约束**：归档时，`product-workspace-foundation` 必须先归档、`product-data-foundation` 主规范
先生成，本变更才能归档；否则该能力的同步会被判定为 blocked。

**理由**：OpenSpec 的同步契约规定，只有 `ADDED` 需求可以凭空创建主规范；`MODIFIED` 必须有
被修改的现存版本可依。

**备选方案**：把前端数据源另起一个全新能力 —— 被否决：能力边界会与
`product-data-foundation` 重复（后者正是"产品如何获取数据"的能力），且留下一条已知失效的
"No invented backend endpoints" 场景不管。

### D16：第 3 组（LearningProject 持久化与 API）确认的实现取舍

以下五条在设计审查中确认，写在这里以免它们只存在于实现里。

**1. 创建时只有 `name` 必填。** 其余字段取默认值：`goal`/`description`/`subject` 为 `""`，
`status` 为 `active`。空白名称按 422 拒绝。
理由：前端现有 Mock 的创建表单只有名称是用户真正填的，其余字段可以后补；把全部字段设为必填
会在第一次使用时就把人挡在门外。

**2. 进度摘要描述"目前没有证据"，不描述"刚刚创建"。**
文案是「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」，
不含"项目刚创建"这类与创建时间挂钩的措辞。
理由：摘要是项目**当前状态**的描述。改名、改状态、过了很久之后再读，它都必须依然成立；
否则同一句话会随着时间悄悄变成假话。

**3. `updatedAt` 必须严格大于上一次的 `updatedAt`**，不只是大于 `createdAt`。
由 `next_updated_at()` 保证：`max(现在, 上一次 + 1µs)`，同一微秒内的连续更新与系统时钟回拨
都落在正确的一侧。理由：前端用它做缓存失效与排序，"不严格递增"会漏掉"同一时刻的两次更新"。
**保证范围**：精度到**微秒**，覆盖**顺序更新**——后一次顺序更新一定比前一次新。API 输出只到
毫秒，因此两次顺序更新在毫秒精度下**可能显示相同**；需要区分时必须用原始字段而不是展示字符串。
（若将来需要毫秒级严格递增，要改的是序列化精度，不是事务语义。）

**4. 关系可查询状态显式暴露为 `relationsAvailability`。**
它是一个**对象**，按关系类型**逐项**给出状态，键为 `resourceIds` / `knowledgeNodeIds` /
`taskIds` / `assessmentIds` / `mentorSessionIds`，每项取值 `available` / `unavailable`。
本阶段关系表尚未持久化，五项一律 `unavailable`。
理由：D8 只决定了"关系是派生值"，没解决"空列表有几种含义"。空列表至少有两种：
"确实没有关系"与"关系还没持久化"。如果不区分，前端会把"暂时查不到"渲染成"该项目没有任何资源"，
用户据此做出的判断是错的。按类型分别表达，是因为五类关系的持久化进度在后续分组里是分别推进的
（先有资源表、后有评估表），一个总开关无法表达"资源查得到但评估查不到"。
等关系表落地后，只需在 `derive_project_relations()` 里把对应项改成 `available`，
调用方不需要改动。

**5. 不实现 `DELETE`。** 原规格（`learning-project-api`）只要求创建、列表、取回、更新四条语义，
删除不在其中，因此不擅自扩张范围。`tests/test_projects_api.py` 用 405 断言把这个边界钉住，
避免后续误以为"删除只是没接线"。

**6. 列表只支持单值 `status` 过滤，且暂不分页。** 审查确认这是可接受的当前限制，
不引入额外复杂度。理由：本阶段一个用户的学习项目数量在两位数以内，分页带来的
参数解析、游标维护与前端合并逻辑得不偿失；多状态过滤同理——真实需求出现时再改，
改动面局限在 `ProjectService.list_projects()` 与查询参数解析。
**已知限制**记录在 `docs/architecture/backend-foundation.md` §10。

**7. 事务行为必须由真实数据库异常验证，不能只靠 monkeypatch。**
`tests/test_real_constraint_failures.py` 用真实的 SQLite `CHECK` 约束、`learning_projects`
主键冲突与业务表触发器制造 `IntegrityError`，验证四件事：事务回滚、无残留记录、
同一个 Session 可继续使用、数据库可继续正常读写。
理由：monkeypatch 只能证明"代码路径被走到"，证明不了"数据库真的拒绝了这次写入"，
更证明不了"回滚之后数据库没有被弄坏"。临时表用裸 SQL 建在测试库里，不进入
`app.db.base.Base.metadata`，因此不污染 Alembic 的 autogenerate。

## Risks / Trade-offs

- **第一阶段 `api` 模式实际不可用**（除项目外的领域尚无后端实现，会显式报错）→ 在
  `src/api/domain/README.md` 与 `docs/architecture/` 中写明第一阶段推荐使用
  `hybrid`（仅 `projects` 走 API）；`api` 模式的报错是设计意图，不是缺陷。
- **业务库与 AgentScope 库短期内是两个库**，Runtime 挂载时会出现"两个库"的运维复杂度 →
  这是刻意的边界，等真正挂载 Runtime 时再决定是否共库（届时只需调整 URL 与版本表名）。
- **`resourceIds` 与 `recorded` 进度在本阶段无法被真实数据驱动**（D7 的代价）→ 相关 spec
  已如实收窄，"共享资源""证据支撑"等完整语义随资源表、证据表在下一阶段补齐，不在本阶段伪造。
- **PostgreSQL 路径未经真实运行验证** → 只在配置与连接串层面预留；上线前必须用真实
  PostgreSQL 跑一遍迁移，届时再决定是否需要方言适配。
- **前端 localStorage 的用户标识不是鉴权** → 后端永远只信任请求头里的身份，但请求头本身没有
  任何密码学保证；这一点在文档中必须写明，避免被误当成安全边界。
- **`X-User-ID` 与 AgentScope 未来换 JWT 的时间点可能不一致** → D3 的单一依赖点就是为此
  预留的替换位置。

## Migration Plan

1. **建工程**：新增 `backend/`（`pyproject.toml`、`app/` 包、`alembic/`、`tests/`），不改任何
   现有目录结构。前端 `src/api/domain/` 拆分，页面与组件不改。
2. **建表**：执行 `alembic upgrade head` 生成 `learning_projects` 表与 `ot_alembic_version`；
   回滚用 `alembic downgrade base`。迁移只增不自动删，开发期允许重建本地库。
3. **启动**：后端 `uvicorn app.main:app --port 8020`；前端 Vite 代理 `/api`。
4. **切换前端数据源**：`VITE_OT_DATA_SOURCE=hybrid VITE_OT_HYBRID_DOMAINS=projects`。
   回滚只需把该变量改回 `mock` 并重启前端，后端与数据库不受影响。
5. **OpenSpec 归档顺序**：先归档 `product-workspace-foundation`（生成 `product-data-foundation`
   主规范），再归档本变更。

## Open Questions

- `progress.summary` 的文案由**服务端**生成（已定，见 D16 第 2 条），且必须描述"目前没有证据"，
  不能依赖创建时间。资源表与证据表落地后需要扩充文案维度时，仍由服务端生成，前端不拼装。
- 生产环境 PostgreSQL 的连接管理与迁移执行方式（应用启动前独立跑迁移 vs CI 里跑）留待部署形态
  确定后再定。
