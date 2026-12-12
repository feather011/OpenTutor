# OpenTutor 后端基座（backend-foundation）

本文描述 `backend/` 工程的当前形态：工程结构、配置项、数据模型、迁移、启动与测试命令。
文中每条命令都在 `backend/` 目录下原样执行通过。

对应 OpenSpec 变更：`openspec/changes/archive/2026-12-03-backend-foundation/`（已归档，56/56 任务完成）。

---

## 1. 边界

本阶段后端只做三件事：

1. 提供 OpenTutor 自有的 FastAPI 根应用与统一错误契约；
2. 提供 LearningProject 的持久化与业务 API；
3. 为后续资源/知识结构/评估等业务表预留一致的迁移与隔离机制。

**不做**：不接入 AgentScope Runtime（Agent Runtime 以子应用形式预留挂载点）、
不建 Resource/KnowledgeNode/Evidence 等业务表、不改前端。

---

## 2. 工程结构

```
backend/
├── pyproject.toml          # 依赖与工具配置（pytest / ruff / mypy）
├── alembic.ini             # Alembic 配置；连接串不写在这里，由 env.py 从应用配置读取
├── .env.example            # 本地配置模板（复制为 .env 后按需修改，.env 不入库）
├── alembic/
│   ├── env.py              # OpenTutor 自有的迁移环境：独立 MetaData + ot_alembic_version
│   └── versions/
│       ├── 0001_baseline.py        # 只建版本表，不建任何业务表
│       ├── 0002_learning_projects.py  # 建 learning_projects 表
│       ├── 0003_users.py           # 建 users 表（账号）
│       ├── 0004_sessions.py        # 建 sessions 表（登录会话）
│       ├── 0005_sessions_expires_at_index.py  # 为 sessions.expires_at 建索引
│       ├── 0006_resources.py       # 建 resources 表
│       ├── 0007_resource_projects.py  # 建资源 ↔ 项目关联表
│       ├── 0008_tasks.py           # 建 tasks 表（学习任务）
│       ├── 0009_knowledge.py       # 建知识结构四张表（章节 / 知识点 / 两张关系表）
│       ├── 0010_assessments.py     # 建评估四张表（评估 / 题目 / 作答 / 知识点关联）
│       ├── 0011_activities.py      # 建 activities（学习活动，project_id 有意不加外键）
│       ├── 0012_plan_entries.py    # 建 plan_entries（学习计划：任务引用 + 安排日期）
│       └── 0013_mentor.py          # 建 mentor_sessions / mentor_messages / mentor_credentials
├── app/
│   ├── main.py             # ASGI 入口：uvicorn app.main:app
│   ├── __main__.py         # 命令行入口：python -m app [seed-account <用户名>]
│   ├── cli/
│   │   └── seed_account.py # 账号 provisioning 命令（密码只从终端/标准输入读）
│   ├── core/
│   │   ├── app.py          # 根应用工厂 create_app()（身份解析器可注入）
│   │   ├── config.py       # 环境变量配置（含 OT_AUTH_*）
│   │   ├── errors.py       # 统一错误契约与异常处理器（401 带 WWW-Authenticate）
│   │   ├── health.py       # 健康探针注册表
│   │   ├── identity.py     # 身份解析（session / header 两种模式，可注入）
│   │   ├── passwords.py    # PBKDF2 密码哈希（标准库）
│   │   ├── session_tokens.py  # 会话令牌签发与摘要、过期判定
│   │   └── time.py         # UTC 时间工具与严格递增时间戳
│   ├── db/
│   │   ├── base.py         # DeclarativeBase + 独立 MetaData
│   │   ├── session.py      # 异步引擎、会话工厂、session_scope()
│   │   └── health.py       # 数据库连通性 / 表结构探针
│   ├── models/             # SQLAlchemy ORM 模型（只读领域，不是领域模型）
│   │   ├── learning_project.py
│   │   ├── user.py         # users
│   │   ├── session.py      # sessions
│   │   ├── resource.py     # resources
│   │   ├── resource_project.py  # resource_projects（资源 ↔ 项目）
│   │   ├── task.py         # tasks（学习任务）
│   │   ├── knowledge.py    # 章节、知识点、节点↔资源、节点前置关系
│   │   ├── assessment.py   # 评估、题目、作答、评估↔知识点
│   │   ├── activity.py     # activities（学习活动）
│   │   ├── plan_entry.py   # plan_entries（学习计划：任务引用 + 安排日期）
│   │   └── mentor.py       # mentor_sessions / mentor_messages / mentor_credentials
│   ├── domain/             # 业务规则：不含 HTTP，也不含 ORM 细节
│   │   ├── projects.py             # 项目服务层
│   │   ├── project_relations.py    # 关系派生的唯一入口
│   │   ├── accounts.py             # 账号开通（幂等 + 孤儿行认领）
│   │   ├── auth.py                 # 凭据校验、会话签发/撤销/解析
│   │   ├── resources.py            # 资源 CRUD 与项目关联
│   │   ├── tasks.py                # 任务 CRUD、状态流转、删项目时清理任务
│   │   ├── knowledge.py            # 章节 / 知识点 CRUD、资源与前置关系、归属校验
│   │   ├── assessments.py          # 评估 CRUD、提交评分、结果视图
│   │   ├── evidence.py             # 学习证据投影与掌握度规则（唯一入口）
│   │   ├── activities.py           # 活动的写入与查询（与业务写入同事务）
│   │   ├── plan.py                 # 学习计划：区间视图、安排/移动/取消、摘要
│   │   ├── mentor.py               # 导师会话/消息、运行锁、stale 恢复、项目删除编排
│   │   ├── mentor_credentials.py   # 加密凭据生命周期
│   │   ├── mentor_context.py       # 只注入当前项目基础信息
│   │   ├── mentor_tools.py         # 8 个只读工具（学习数据 + 选中资料原文）
│   │   ├── resource_text.py        # TXT/Markdown 确定性段落切分与可核验引用
│   │   ├── mentor_exercises.py      # 出题：受限原文、一次性提示词、严格校验
│   │   └── mentor_events.py        # OpenTutor SSE 事件契约
│   ├── schemas/            # Pydantic 请求/响应契约（camelCase）
│   │   ├── base.py         # camelCase 契约基类
│   │   ├── projects.py
│   │   ├── resources.py
│   │   ├── tasks.py
│   │   ├── knowledge.py
│   │   ├── assessments.py
│   │   ├── activities.py
│   │   ├── plan.py
│   │   ├── mentor.py
│   │   └── auth.py
│   ├── api/                # 路由：只做解析身份、校验入参、映射响应
│       ├── health.py
│       ├── auth.py         # login / logout / me
│       ├── projects.py     # 工厂：create_projects_router(identity_resolver)
│       ├── resources.py    # 工厂：create_resources_router(identity_resolver)
│       ├── tasks.py        # 工厂：create_tasks_router(identity_resolver)
│       ├── knowledge.py    # 工厂：create_knowledge_router(identity_resolver)
│       ├── assessments.py  # 工厂：create_assessments_router(identity_resolver)
│       ├── activities.py   # 工厂：create_activities_router(identity_resolver)
│       ├── plan.py         # 工厂：create_plan_router(identity_resolver)
│       └── mentor.py       # 工厂：create_mentor_router(identity_resolver)
│   └── mentor/             # AgentScope 薄适配器（仅 agentscope_runtime 导入 AgentScope）
└── tests/                  # pytest 用例，每个用例独立的临时 SQLite 库
```

分层约定：

| 层 | 允许依赖 | 禁止 |
| --- | --- | --- |
| `app/api/` | `app/domain/`、`app/core/`、`app/schemas/` | 直接写 SQL、直接改 ORM 对象 |
| `app/domain/` | `app/models/`（只用于读写）、`app/core/` | 依赖 FastAPI / 请求上下文 |
| `app/models/` | SQLAlchemy | 业务规则 |

---

## 3. 配置项

全部来自环境变量，`.env`（本地开发）优先。每项都有默认值，非法值在构造配置时直接报错，
不静默回落。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` / `OT_DATABASE_URL` | `sqlite+aiosqlite:///./var/opentutor.db` | 数据库连接串；PostgreSQL 用 `postgresql+asyncpg://...` |
| `OT_API_PREFIX` | `/api` | 业务路由前缀 |
| `OT_HOST` | `127.0.0.1` | 开发服务器监听地址 |
| `OT_PORT` | `8020` | 开发服务器监听端口 |
| `OT_AUTH_MODE` | `session` | 身份模式：`session`（服务端会话）或 `header`（开发开关，仅本地） |
| `OT_AUTH_SESSION_TTL_SECONDS` | `604800` | 会话绝对有效期（7 天），不做滑动续期 |
| `OT_AUTH_PBKDF2_ITERATIONS` | `600000` | 密码哈希迭代次数；测试用低值必须**显式**配置 |
| `OT_AUTH_COOKIE_NAME` | `opentutor_session` | 承载会话令牌的 Cookie 名 |
| `OT_AUTH_COOKIE_SECURE` | `false` | Cookie 是否带 `Secure`；本地 HTTP 开发必须关，生产 HTTPS 必须开（非环回绑定且为 `false` 时启动告警） |
| `OT_AUTH_TRUSTED_ORIGINS` | 空 | CSRF：允许携带会话 Cookie 的额外来源，逗号分隔。空 = 不做 Origin 校验 |
| `OT_MENTOR_ENABLED` | `false` | 导师总开关；关闭时不注册 mentor 路由 |
| `OT_MENTOR_CREDENTIAL_KEY` | 空 | 凭据 AES-256-GCM 密钥（base64 32 字节）；启用时必填，失败即启动失败 |
| `OT_MENTOR_FAKE_RUNTIME` | `false` | 仅开发/E2E：确定性假 Runtime，不调用模型 |
| `OT_MENTOR_MAX_MESSAGE_CHARS` | `8000` | 单条用户消息上限 |
| `OT_MENTOR_HISTORY_MESSAGE_LIMIT` / `OT_MENTOR_HISTORY_CHAR_LIMIT` | `20` / `12000` | 回放历史预算 |
| `OT_MENTOR_HEARTBEAT_SECONDS` / `OT_MENTOR_RUN_STALE_SECONDS` / `OT_MENTOR_STALE_SWEEP_SECONDS` | `15` / `60` / `30` | 运行心跳、stale 阈值与周期扫描 |
| `OT_MENTOR_CANCEL_TIMEOUT_SECONDS` | `5` | 项目删除等待运行结束的上限 |

> 本机 8020 端口被占用时，用 `OT_PORT=8031 uv run python -m app` 换一个端口。
> 数据库只通过连接串切换，不在 `app/` 里写方言分支。
> `OT_AUTH_MODE=header` 会在启动日志里打警告——它没有鉴权，不能部署到可被他人访问的环境。

---

## 4. 数据模型

### 4.1 `learning_projects`

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | `String(36)` | 主键 | UUID4 字符串 |
| `name` | `String(200)` | 非空 | 项目名（去首尾空白后不得为空） |
| `goal` | `Text` | 非空，默认 `""` | 学习目标 |
| `description` | `Text` | 非空，默认 `""` | 描述 |
| `subject` | `String(200)` | 非空，默认 `""` | 学科 |
| `status` | `String(20)` | 非空，默认 `active` | `active` / `paused` / `completed` |
| `user_id` | `String(100)` | 非空，**建索引** | 归属用户；所有查询都按它过滤 |
| `created_at` | `DateTime(timezone=True)` | 非空 | UTC |
| `updated_at` | `DateTime(timezone=True)` | 非空 | UTC，严格递增 |

**表上没有任何关系 id 列表列**。项目的 `resourceIds` / `knowledgeNodeIds` / `taskIds` /
`assessmentIds` / `mentorSessionIds` 都是派生值，唯一读取入口是
`app/domain/project_relations.py` 的 `derive_project_relations()`。

### 4.2 关系可查询状态（`relationsAvailability`）

`relationsAvailability` 是一个**对象**，按关系类型**逐项**给出状态，一项对应一种关系：

| 键 | 对应的关系列表字段 |
| --- | --- |
| `resourceIds` | `resourceIds`（学习资源） |
| `knowledgeNodeIds` | `knowledgeNodeIds`（知识节点） |
| `taskIds` | `taskIds`（学习任务） |
| `assessmentIds` | `assessmentIds`（评估） |
| `mentorSessionIds` | `mentorSessionIds`（导师会话） |

每个键的取值是 `available` 或 `unavailable`。资源、知识节点、评估与导师会话关系
都已落库（`resource_projects` / `knowledge_nodes` / `assessments` / `mentor_sessions`），
因此这四项是 `available`；`taskIds` 是一个例外——任务已经落库（`tasks`），但项目的
这个派生字段尚未扩展，仍按 `unavailable` 返回（界面读的是按 `projectId` 过滤的任务
列表，见 §4.7）：

```json
"relationsAvailability": {
  "resourceIds": "available",
  "knowledgeNodeIds": "available",
  "taskIds": "unavailable",
  "assessmentIds": "available",
  "mentorSessionIds": "available"
}
```

`unavailable` 表示"暂时查不到"，`available` 表示"确实没有关系（空列表）"。
两者必须可区分，否则前端会把"还没持久化"渲染成"该项目没有任何资源"。

**为什么按类型分别表达**：五类关系的持久化进度在后续分组里是**分别**推进的
（先有资源表、后有评估表）。如果只有一个总开关，前端无法判断"资源查得到但评估查不到"
这种情况，只能整体当成"都查不到"，或者整体当成"都没有"——两种都是错的信息。

### 4.3 进度语义

进度是**派生值**，不是存储列：

- `percent = 0`、`basis = "estimated"`；
- `evidenceCount` = 该项目下**已完成**的评估数（真实作答形成的事实）；
- `progress.updatedAt` 等于 `createdAt`（没有新证据就不重新测量，更新项目字段也不推进它）；
- `basis` **永远不会是** `mock`——业务 API 不产生演示数据；
- 摘要：没有已完成评估时是「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」；
  有评估时说明「已记录 N 次评估，但项目进度汇总规则尚未接入评估证据，进度仍按 0 计入。」
  ——百分比汇总规则（是否按节点掌握度平均、是否计入任务）需要单独的产品决定，
  这里不随手发明。

### 4.4 时间戳规则

- 一切时间都是带时区的 UTC。SQLite 读回来是 naive 的，由 `app/core/time.py` 的
  `ensure_utc()` 统一按 UTC 解释。
- API 输出 `2026-11-10T08:30:00.000Z` 这种形状，与前端 `Date#toISOString()` 一致。
- `updated_at` 必须**严格大于**上一次的 `updated_at`（不只是大于 `created_at`）。
  由 `next_updated_at()` 保证：同一微秒内的连续更新、系统时钟回拨，都落在正确的一侧。

**保证范围（重要）**：

- 严格递增的精度是**微秒**，不是毫秒。API 输出的 ISO 字符串只到毫秒
  （`.000Z`），因此**连续两次更新在毫秒精度下可能渲染成同一个字符串**。
  需要区分时必须用原始字段而不是展示字符串。
- 严格递增覆盖的是**顺序更新**（sequential updates）：一个项目上的更新是
  一个接一个发生时，后一次一定比前一次新。它**不保证**跨项目的可比较性
  （两个不同项目的 `updatedAt` 谁大谁小没有意义），也**不保证**毫秒级互不相同。
- 若将来前端需要"毫秒级严格递增"，需要改的是**序列化精度**
  （输出微秒而不是毫秒），而不是事务语义。

### 4.5 账号与会话（`users` / `sessions`）

| 表 | 列 | 约束 |
| --- | --- | --- |
| `users` | `id` `String(36)` / `username` `String(100)` / `password_hash` `String(255)` / `created_at` | 主键 `id`（UUID4 字符串）；`username` 唯一 |
| `sessions` | `id` `String(36)` / `user_id` `String(36)` / `token_hash` `String(64)` / `created_at` / `expires_at` | 主键 `id`；`user_id` 外键 → `users.id`（级联删）；`token_hash` **唯一索引** |

- 身份模式下解析出的 `user_id` 就是 `users.id`；`learning_projects.user_id` 的列型与语义不变，
  只是取值从"客户端可伪造的自由文本"变成"服务端签发的账号标识"。
- `password_hash` 格式 `pbkdf2_sha256$<iterations>$<salt_b64>$<hash_b64>`，每账号 16 字节随机 salt。
- `sessions` 只存令牌的 SHA-256 摘要（64 位十六进制），**不存令牌本身**；登出即删行。
- 会话是**绝对过期**（`expires_at`），不做滑动续期，也不做刷新令牌轮换。

---

### 4.6 学习资源（`resources` / `resource_projects`）

| 表 | 列 | 约束 |
| --- | --- | --- |
| `resources` | `id` `String(36)` / `user_id` `String(100)` / `title` `String(200)` / `type` `String(20)` / `category` `String(100)` / `source_name` `String(300)` / `source_url` `Text` / `source_chapter` `String(200)` / `source_page` `Integer` / `model_summary` `Text` / `source_excerpt` `Text` / `summary_basis` `String(20)` / `keywords` `JSON` / `created_at` / `updated_at` | 主键 `id`；`user_id` 与 `updated_at` 建索引 |
| `resource_projects` | `resource_id` `String(36)` / `project_id` `String(36)` | 复合主键；两侧外键级联删；两侧各建索引 |

- 资源是**独立实体**，不强制关联项目；一个资源可关联多个项目，关联可随时修改。
- **关系的权威侧**在 `resource_projects`：资源的 `projectIds` 与项目的 `resourceIds`
  都是从这里派生的镜像（见 §5.4）。
- `source_chapter` / `source_page` 可空，**只在确实有来源信息时填写**；服务端不会生成它们。
- `summary_basis` 取 `recorded` / `estimated` / `mock` / `none`。真实资源没有模型生成的摘要，
  此时是 `none`，界面显示"暂无摘要"，不把人工内容说成模型产出。
- `keywords` 是 JSON 数组；PostgreSQL 上的行为按 §10.1 的清单验证。
- SQLite 默认不开启外键约束，因此**删除资源时业务层显式删除关联行**，不依赖级联。

---

### 4.7 学习任务（`tasks`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | `String(36)` | 主键 | UUID4 字符串 |
| `user_id` | `String(100)` | 非空，索引 | 归属账号（服务端解析） |
| `project_id` | `String(36)` | 非空，索引，外键 → `learning_projects.id`（级联删） | **必须**归属一个学习项目 |
| `title` | `String(200)` | 非空 | 去首尾空白后不得为空 |
| `detail` | `Text` | 非空，默认 `""` | 任务描述 |
| `status` | `String(20)` | 非空 | `todo` / `in-progress` / `done` |
| `priority` | `String(10)` | 非空 | `low` / `normal` / `high` |
| `due_date` | `Date` | 可空 | 只有日期，没有时刻；可显式清空 |
| `estimated_minutes` | `Integer` | 非空，默认 0 | 预计投入；非负、上限 100000 |
| `created_at` / `updated_at` | `DateTime` | 非空 | `updated_at` 严格递增 |
| `completed_at` | `DateTime` | 可空 | 完成时间；重新打开时清空 |

- 状态只有三种，切到 `done` 写 `completed_at`，从 `done` 切回其它状态清空它；
  状态不变时保持原值（重复提交幂等）。
- 项目的 `taskIds` **仍是 `unavailable`**：任务接口已存在，但项目响应里的关系派生
  尚未扩展到任务（见 §4.2）。界面上「项目任务页签」用的是按 `projectId` 过滤的任务
  列表，不是项目响应里的 `taskIds`。
- 删除项目时业务层**显式删除**该项目下的任务（SQLite 不启用外键级联），
  其他项目的任务不受影响。
- 任务的写操作（创建 / 编辑 / 完成 / 重新打开 / 删除）会产生活动记录，见 §4.10；
  活动与业务写入在同一个事务里，失败的操作不会留下记录。

---

### 4.8 知识结构（`knowledge_chapters` / `knowledge_nodes` / 两张关系表）

| 表 | 列 | 约束 |
| --- | --- | --- |
| `knowledge_chapters` | `id` `String(36)` / `user_id` `String(100)` / `project_id` `String(36)` / `title` `String(200)` / `description` `Text` / `position` `Integer` / `created_at` / `updated_at` | 主键 `id`；`user_id` 与 `project_id` 建索引；`project_id` 外键 → `learning_projects.id` |
| `knowledge_nodes` | `id` `String(36)` / `chapter_id` `String(36)` / `title` `String(200)` / `objective` `Text` / `position` `Integer` / `created_at` / `updated_at` | 主键 `id`；`chapter_id` 建索引 + 外键 → `knowledge_chapters.id` |
| `knowledge_node_resources` | `node_id` / `resource_id` | 复合主键；两侧外键；两侧索引 |
| `knowledge_node_prerequisites` | `node_id` / `prerequisite_id` | 复合主键；两侧外键；两侧索引 |

- **章节必须归属学习项目**；知识点**只存 `chapter_id`**——章节已经带项目与账号，
  节点再存一份就是同一份归属的第二处写法（§4.7 的任务不同：任务没有章节这一层）。
- 排序只用 `position`，相等时按 `id` 兜底（后端、Mock 与前端使用同一条规则）；
  界面上的「上移 / 下移」是交换相邻两项的 `position`（两次 PATCH）。
- **资源关联的权威侧在节点**：`PATCH /api/knowledge/nodes/{id}` 的 `resourceIds`
  提供即全量替换；资源详情页按差集对相关节点发 PATCH，同一张关系表只有一条写路径。
- 关联资源必须**属于当前账号且已挂在该知识点所在项目下**（否则 404 / 422）；
  前置知识点必须在同一项目内、且不能是自己。
- 删除章节连带删除其知识点；删除知识点会清掉资源关联与指向它的前置引用；
  删除资源会断开知识点的引用。**资源本身永远不因为知识结构被删而删除。**
- `mastery` **只在有评估证据时出现**：由已完成评估推导（§4.9）；没有证据时
  字段缺省，界面显示「未评估」，不补一个假的等级。

---

### 4.9 评估与学习证据（`assessments` / `assessment_questions` / `assessment_answers` / `assessment_nodes`）

| 表 | 列 | 约束 |
| --- | --- | --- |
| `assessments` | `id` / `user_id` / `project_id` / `title` / `description` / `kind` / `status` / `score` / `max_score` / 时间戳 / `completed_at` | 主键 `id`；`user_id`、`project_id` 索引；`project_id` 外键 |
| `assessment_questions` | `id` / `assessment_id` / `position` / `kind` / `prompt` / `options` JSON / `correct_index` / `points` | 主键；`assessment_id` 外键 + 索引 |
| `assessment_answers` | `id` / `assessment_id` / `question_id` / `selected_index` / `is_correct` / `points_awarded` / `answered_at` | 主键；`(assessment_id, question_id)` 唯一 |
| `assessment_nodes` | `assessment_id` / `node_id` | 复合主键；两侧外键与索引 |

- **只支持可客观判定的题型**（单选 / 判断）；两者存储同构（选项 + 正确项下标），
  评分是算术：`points_awarded = 选中项 == 正确项 ? points : 0`。主观题不在本阶段，
  也不会给一个假分数。
- 生命周期：`draft`（可编辑）→ 提交（每题恰好一次）→ `completed`（冻结）。
  重复提交与编辑已完成的评估都返回 **409 `conflict`**。
- **作答视图不下发正确答案**；`GET /api/assessments/{id}/result` 才给出正确答案与本人选择。
- **学习证据是投影**：已完成的、覆盖某知识点的评估各产生一条证据（来源、得分、时间、
  评估 id），由 `app/domain/evidence.py` 统一推导，不另建证据表，也不生成解释性文字。
- **掌握度规则**：`percent = round(总得分 / 总满分 * 100)`；`<60` 学习中、`60–84` 熟悉、
  `>=85` 掌握；**没有已完成评估覆盖时不返回 `mastery`**（界面显示「未评估」）。
  多次评估全部汇总，不只看最近一次。
- 删除评估清掉题目、作答与知识点关联；删除知识点只断开关联；删除项目连带删除评估。

---

### 4.10 学习活动（`activities`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | `String(36)` | 主键 | UUID4 字符串 |
| `user_id` | `String(100)` | 非空，索引 | 归属账号 |
| `project_id` | `String(36)` | **可空**，索引，**无外键** | 项目删除后活动必须保留 |
| `project_name` | `String(200)` | 非空 | 发生时的项目名快照 |
| `kind` | `String(20)` | 非空 | `project` / `resource` / `task` / `knowledge` / `assessment` |
| `title` / `detail` | `String(200)` / `Text` | 非空 | 发生了什么、改了什么 |
| `outcome` | `String(200)` | 可空 | 结果（例如评估得分） |
| `related_id` | `String(36)` | 可空 | 被操作对象的 id；**不解析**，对象删除后不影响展示 |
| `occurred_at` | `DateTime` | 非空，索引 | 发生时间 |

- 活动由**业务服务在提交前**调用 `record_activity()` 写入，与业务变更同一个事务：
  业务失败则活动一起回滚；只读、失败与无变化的 PATCH 不写活动。
- `kind` 只做图标/标签分类；具体动作写在 `title` / `detail` 里，枚举值不随动作膨胀。
- **项目删除后历史活动保留**：`project_id` 无外键、项目名是快照，前端在项目不存在时
  显示快照名且不渲染链接。
- 查询按 `occurred_at DESC, id DESC`；`GET /api/activities` 支持 `?projectId=` `?limit=`
  （1–100，默认 20）。`DELETE /api/activities/{id}` 只用于回收自己的历史记录。

---

### 4.11 学习计划（`plan_entries`）

| 列 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | `String(36)` | 主键 | UUID4 字符串 |
| `user_id` | `String(100)` | 非空，索引 | 归属账号 |
| `task_id` | `String(36)` | 非空，外键 `tasks.id`（`ondelete CASCADE`） | 被安排的任务 |
| `planned_date` | `Date` | 非空，索引 | 安排到哪一天（**只有日期，没有时刻**） |
| `created_at` / `updated_at` | `DateTime` | 非空 | 时间戳 |

- **一个账号一份隐式计划**：不建"计划"头表；「计划」就是当前账号的全部 `plan_entries`。
- **一个任务最多安排一次**：`UniqueConstraint(user_id, task_id)` 在数据库层生效，
  重复安排由领域层先查、冲突再由 `IntegrityError` 兜底，两种情况都映射成 **409**。
- **计划只存任务引用与安排日期**：标题、状态、优先级、截止日期、预计时长与完成时间
  全部读 `tasks` 侧（联表派生），计划不保存副本；完成任务就是完成那个任务。
- **安排日期与截止日期互不同步**：移动安排不改任务，改截止日期也不改安排。
- **生命周期**：删除任务时在**同一事务**里删掉它的安排；删除项目时一并清理该项目下
  任务的安排。取消安排只删 `plan_entries` 行，任务保留。

`GET /api/plan` 的区间视图：

- `from` / `to` 必填，`from <= to`，跨度上限 **62 天**（超过 422）；
- `today` 可选：服务端用它区分「已到日期」与「未来」，缺席时用服务器当天；
- `asOf = min(today, to)`，摘要只统计 `planned_date <= asOf` 的安排，
  未来安排只计入 `futurePlanned`，**不进完成率分母**；分母为 0 时 `completionRate` 是 `null`；
- 完成率用整数 half-up 取整（`(n*200+d)//(2*d)`），与掌握度同一口径；
- 排序：安排日期 → 未完成在前 → 截止日期（无截止的靠后）→ 创建时间 → id；
- `unscheduledTasks` 是「未完成且没有安排」的任务，标题与项目名按任务侧派生。

### 4.12 AI 导师（`mentor_sessions` / `mentor_messages` / `mentor_credentials`）

| 表 | 关键列 | 说明 |
| --- | --- | --- |
| `mentor_sessions` | `id` / `user_id` / `project_id`（无外键）/ `project_name` 快照 / `title` | 一个会话绑定一个学习项目；项目删除后历史保留 |
| `mentor_messages` | `session_id` / `role` / `content` / `status` / `error_code` / `tool_calls` / `client_message_id` / `heartbeat_at` / `answer_focus_resource_id` / `answer_focus_paragraph_id` / `answer_context_has_resource` | 消息事实源；`status` 为 complete/streaming/interrupted/failed；focus 记录选段提问以便重试 |
| `mentor_credentials` | `user_id` 唯一 / `provider` / `model` / `parameters` / 加密信封 / 版本 | 一账号一凭据；只存认证密文 |

- 凭据使用 AES-256-GCM，密钥来自 `OT_MENTOR_CREDENTIAL_KEY`（base64 32 字节），
  缺失/非法在启用时启动失败；API 只返回元数据。Provider 类型由 AgentScope
  `CredentialFactory` 校验，但绝不使用 AgentScope app 的凭据存储。
- Runtime 只在一个薄适配器中构造 AgentScope `Agent`，调用 `reply_stream`；
  不挂载 AgentScope app，不使用其身份、Session 或消息存储。
- 历史只回放完整轮次（complete user + complete assistant）；`AgentState` 不落库，
  每轮重建。默认上下文只有项目基础信息；任务、知识点、掌握度、评估摘要由只读工具获取。
- 每条消息分页按 `(created_at, id)`；同一会话同时只允许一个运行。
- 运行中周期刷新 partial content 与 `heartbeat_at`；stale 恢复只处理心跳超时的
  `streaming` 消息，启动/周期/惰性检查幂等，不误伤仍存活运行。
- 项目删除流程先设置 guard、取消并等待运行结束，再删除项目；历史会话/消息保留，
  后续发送/重试返回 `409 project_unavailable`。
- MVP 限定 **单 Worker**；多进程互斥需要后续分布式 lease。

---

## 5. HTTP 接口

业务前缀默认 `/api`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/login` | 凭据换会话 Cookie（httpOnly）；响应体只有 `userId` / `username`，**无令牌** |
| `POST` | `/api/auth/logout` | 撤销当前会话并清除 Cookie（幂等，无会话也返回 204） |
| `GET` | `/api/auth/me` | 报告当前会话对应的账号；无会话 401 |
| `POST` | `/api/projects` | 创建项目，成功返回 201 |
| `GET` | `/api/projects` | 列出当前用户的项目，可用 `?status=paused` 过滤（**单值**，暂不分页） |
| `GET` | `/api/projects/{id}` | 取单个项目 |
| `PATCH` | `/api/projects/{id}` | 更新项目（未提供的字段保持不变） |
| `DELETE` | `/api/projects/{id}` | 删除项目及其项目关联（204）；**资源本身保留** |
| `GET` | `/api/resources` | 列出当前账号的资源，支持 `?projectId=` `?category=` `?type=` `?q=` |
| `POST` | `/api/resources` | 创建资源（成功 201）；只有 `title` 必填 |
| `GET` | `/api/resources/{id}` | 取单个资源 |
| `GET` | `/api/resources/{id}/text?projectId=` | 按顺序取全文段落；TXT/Markdown 无页号，文本 PDF 带物理页号与提取覆盖信息；段落带 `continues`，标记被 2000 字符硬切后由下一段续接 |
| `GET` | `/api/resources/{id}/segments/{paragraphId}?projectId=` | 取可核验段落；PDF 同时返回物理页号 |
| `PATCH` | `/api/resources/{id}` | 更新资源；`projectIds` 提供即**全量替换**关联 |
| `DELETE` | `/api/resources/{id}` | 硬删除资源及其项目关联（204） |
| `GET` | `/api/tasks` | 列出当前账号的任务，支持 `?projectId=` `?status=` |
| `POST` | `/api/tasks` | 创建任务（成功 201）；`projectId` 与 `title` 必填 |
| `GET` | `/api/tasks/{id}` | 取单个任务 |
| `PATCH` | `/api/tasks/{id}` | 更新任务；`dueDate: null` 表示**清空**截止日期，不提供表示不改；显式传 `projectId` 一律 **422**（任务不能在项目之间搬家） |
| `DELETE` | `/api/tasks/{id}` | 硬删除任务（204） |
| `GET` | `/api/knowledge/chapters` | 列出章节，支持 `?projectId=` |
| `POST` | `/api/knowledge/chapters` | 创建章节（201）；`projectId` 与 `title` 必填 |
| `GET` | `/api/knowledge/chapters/{id}` | 取单个章节（含派生的 `nodeIds`） |
| `PATCH` | `/api/knowledge/chapters/{id}` | 改 `title` / `description` / `position`；`projectId` 不可改 |
| `DELETE` | `/api/knowledge/chapters/{id}` | 删除章节及其知识点（204）；资源保留 |
| `GET` | `/api/knowledge/nodes` | 列出知识点，支持 `?projectId=` `?chapterId=` `?resourceId=` |
| `POST` | `/api/knowledge/nodes` | 创建知识点（201）；`chapterId` 与 `title` 必填 |
| `GET` | `/api/knowledge/nodes/{id}` | 取单个知识点（含 `resourceIds` / `prerequisiteIds`） |
| `PATCH` | `/api/knowledge/nodes/{id}` | 改字段与两类关系（提供即全量替换）；`chapterId` 只允许同项目内移动 |
| `DELETE` | `/api/knowledge/nodes/{id}` | 删除知识点（204）；资源保留 |
| `GET` | `/api/assessments` | 列出评估，支持 `?projectId=` `?status=` |
| `POST` | `/api/assessments` | 创建草稿（201）；`projectId`、`title` 与至少一道题必填 |
| `GET` | `/api/assessments/{id}` | 详情（题目与选项，**不含正确答案**） |
| `PATCH` | `/api/assessments/{id}` | 编辑（仅草稿；已完成返回 409） |
| `DELETE` | `/api/assessments/{id}` | 删除评估与作答（204） |
| `POST` | `/api/assessments/{id}/submit` | 提交作答并返回结果；漏答/重复作答 422 |
| `GET` | `/api/assessments/{id}/result` | 结果视图；未提交返回 409 |
| `GET` | `/api/activities` | 列出活动，支持 `?projectId=` `?limit=`（1–100） |
| `DELETE` | `/api/activities/{id}` | 删除自己的一条历史活动（204；前端不暴露） |
| `GET` | `/api/plan` | 计划区间视图：`?from=` `?to=`（必填，跨度 ≤62 天）`?today=`；返回安排、摘要与未安排候选 |
| `POST` | `/api/plan/entries` | 安排任务（201）；`taskId` 与 `plannedDate` 必填；已完成 422、重复安排 409 |
| `PATCH` | `/api/plan/entries/{id}` | 移动安排日期（只改 `plannedDate`） |
| `DELETE` | `/api/plan/entries/{id}` | 取消安排（204）；**任务保留** |
| `GET` | `/api/mentor/sessions` | 导师会话列表（`?projectId=` `?limit=`） |
| `POST` | `/api/mentor/sessions` | 创建项目绑定会话（201） |
| `GET` | `/api/mentor/sessions/{id}` | 会话摘要与项目可用性 |
| `GET` | `/api/mentor/sessions/{id}/messages` | 消息分页 |
| `POST` | `/api/mentor/sessions/{id}/messages` | 发送消息并返回 SSE；并发 409 |
| `POST` | `/api/mentor/sessions/{id}/messages/{messageId}/retry` | 重试失败助手消息 |
| `POST` | `/api/mentor/sessions/{id}/interrupt` | 停止生成（202） |
| `DELETE` | `/api/mentor/sessions/{id}` | 删除会话与消息（204） |
| `GET` | `/api/mentor/credentials` | 凭据列表与 `activeId`（不返回 secret） |
| `POST` | `/api/mentor/credentials` | 新增凭据 |
| `PATCH`/`DELETE` | `/api/mentor/credentials/{id}` | 更新/删除凭据 |
| `POST` | `/api/mentor/credentials/{id}/activate` | 切换 active |
| `POST` | `/api/mentor/credentials/test` | 最小真实请求测试凭据，返回耗时或可读错误（不落库） |
| `GET` | `/api/mentor/credentials/providers` | AgentScope Provider，归一化为 `{type, title, fields}` |
| `GET` | `/api/mentor/credentials/models` | AgentScope 模型目录（离线 YAML，含状态与上下文） |
| `GET` | `/api/health` | 健康探针（数据库连通性与表结构） |

**删除语义**：`DELETE /api/projects/{id}` 删除项目自身、`resource_projects` 里的关联行
**以及该项目下的全部任务**；资源本身不删除（资源可以独立存在）。跨账号删除一律 404。
任务的删除会同时清理它的计划安排（同一事务）；安排条目本身跨账号读取/修改/删除一律 404。

**任务排序**（`GET /api/tasks`）：未完成在前 → 截止日期升序（无截止日期的排在后面）
→ 创建时间倒序。前端不再二次排序，两种数据源都按这一条规则执行。

### 5.1 身份

身份解析集中在**一个**入口（`app/core/identity.py`），由 `OT_AUTH_MODE` 决定来源：

| 模式 | 身份来源 | 该头的行为 |
| --- | --- | --- |
| `session`（默认） | 服务端会话 Cookie（`opentutor_session`，httpOnly） | `X-User-ID` **不被接受**；无有效会话时一律 401 |
| `header`（仅开发期） | `X-User-ID` 请求头 | 该头是**唯一**身份来源；同一请求的会话凭证不被采纳 |

两条硬规则：

- 解析出的身份先过形状校验（长度 ≤100、字符集 `[A-Za-z0-9._-]`，非法 → 422），
  再交给业务处理；**解析优先于校验**——拿不到身份时是 401，不是 422。
- 归属用户由服务端从身份解析结果填充，请求体里的 `userId` / `user_id` 一律被忽略。

解析器是 `create_app(..., identity_resolver=...)` 的注入参数（与 `probes` /
`database_factory` 同构），projects 路由由 `create_projects_router(resolver)` 按解析器
构造——**替换认证机制是装配层的一次传参**，业务处理代码零改动。

### 5.2 错误契约

错误响应固定包含 `code` 与 `message`（有时附带 `details`）：

| 状态码 | `code` | 场景 |
| --- | --- | --- |
| 401 | `authentication_required` | 缺少或无法识别身份（无有效会话、`header` 模式下缺请求头） |
| 401 | `invalid_credentials` | 提交的账号或密码不正确（登录端点） |
| 403 | `csrf_rejected` | 写请求的 `Origin` 不在受信列表（仅配置了 `OT_AUTH_TRUSTED_ORIGINS` 时出现） |
| 404 | `not_found` | 项目不存在 **或属于别的用户** |
| 409 | `conflict` | 目标当前状态不允许该操作（重复提交或编辑已完成的评估） |
| 422 | `invalid_input` | 名称为空、状态取值不支持、身份形状非法等 |
| 500 | `internal_error` | 未预期的服务端错误 |

两个 401 错误码的**产品动作不同**：`authentication_required` 是"你还没登录"，
`invalid_credentials` 是"密码错了，就地重试"。前端按 `code` 分流，不解析 message。

凭据错误的文案对"账号不存在"与"密码错误"**逐字相同**，且账号不存在时也做一次
等价的 PBKDF2 计算，消除按时间差枚举账号的侧信道。

`WWW-Authenticate` 只挂在 **401** 上（`Session realm="opentutor"`）；404 / 422 / 500
一律不带，否则客户端与监控看到 422 却带着认证质询会误判。

跨用户访问一律按 **404** 处理，不返回 403——不泄露"这个 id 存在但不是你的"。

**422 的两种来源，形状并不相同**：

| 来源 | `message` | `details` |
| --- | --- | --- |
| 请求模型校验失败（pydantic） | 笼统的「请求参数不满足接口约束」 | `errors: [{ type, loc, msg }]` |
| 领域层校验失败（`InvalidInput`） | 具体措辞，如「项目名称不能为空」 | **没有** `details` |

字段级错误**只保留 `type` / `loc` / `msg`**：pydantic 原始结构里的 `input` 会原样回显请求体
（登录请求里就是明文密码），而且非 JSON 请求体（form / text）时它是 `bytes`，`json.dumps`
序列化失败会把 422 变成 500。两者都由同一个出口消掉，非 JSON 请求因此仍返回统一的
422 `invalid_input`。

前端在 **API 客户端边界上把两者翻译**成同一套规范措辞
（`frontend/src/domain/project-rules.ts` 是这套措辞的唯一来源，
`details.errors` 统一为 `{ field, message }`），翻译不出来的原样透传。
翻译之后，Mock 与 API 对同一份非法输入给出**逐字相同**的错误体——
后端契约本身没有因此改变。

**长度按原始字符串计算**：请求模型的 `max_length=200` 量的是**未经裁剪**的原始
字符串，领域层再对裁剪后的结果检查一次。前端两条都要满足，因此"首尾带空白 +
裁剪后刚好 200"在原始长度 201 时必须被拒绝。

**长度按 Unicode 码点计**：pydantic 的 `max_length` 用 Python `len`，
量的是**码点数**；JS 的 `String.length` 数的是 **UTF-16 码元**，对 emoji 一类
星平面字符会多算。前端因此按码点计数（`[...value].length`），否则会比后端更严
（150 个 emoji 后端放行、前端拒绝），同一份输入在两种数据源下结论相反。

**判定顺序与后端一致**：后端的 HTTP 路径先过请求模型（按**原始**长度拦），
再进领域层（裁剪后判空）；前端同样先判长度、后判空。否则"201 个空格"在 Mock 下
会被说成「项目名称不能为空」，而后端说的是「项目名称不能超过 200 个字符」。

**表单也复用同一套规则**：项目表单（`frontend/src/components/project/
ProjectFormDialog.tsx`）**不自己维护**长度上限，直接调用领域层的
`checkProjectName()`，因此 Mock、API、表单、后端四处对同一份输入给出同一个
结论与同一句提示。表单的 200 上限按**码点**计，所以名称输入框**不能**加
`maxLength`——浏览器按 UTF-16 码元计，会把 200 个 emoji 截成 100 个。

**用户可见提示由一处决定**：`describeApiError()`
（`frontend/src/api/domain/errors.ts`）把错误翻译成界面上的措辞——
已知错误（`ApiRequestError`）用**它自带的**措辞（后端返回的 422 因此原样展示，
不再被空 `catch {}` 吞成一句「保存失败，请重试」）；不是已知错误时返回 `null`，
调用方落一句通用提示并**留痕**（`console.error`），不把异常文本抛给用户。
两类已知错误**不**原样展示：

| `code` | 处理 | 原因 |
| --- | --- | --- |
| `http_error` | 只给状态码（`请求失败（HTTP 502），请重试。`）；拿不到状态码时退化成一句不带状态码的提示 | `message` 里嵌了最多 200 字的**原始响应体**（代理可能返回 HTML 错误页），不外泄 |
| `invalid_response` | 返回 `null`，落到通用提示 | `message` 是开发者口径（「后端响应不符合契约：progress.basis 取值非法」），会泄露内部字段名，用户也无从处理 |

此外，已知错误但 `message` 为空时同样返回 `null`——没有措辞可展示，交给调用方
落通用提示并留痕。

**保存成功必须有可见反馈**：成功时给一句成功提示、关闭对话框、把保存结果交给
调用方的回调。回调自己抛错**不算**保存失败——否则用户会同时看到「项目已创建」
和「保存失败」两条互相矛盾的提示，因此回调的错误就地记录、不往上抛。

### 5.3 响应体

项目响应 = 前端领域类型 `LearningProject`（`frontend/src/domain/learning.ts`）的 15 个字段，
外加本阶段新增的 `relationsAvailability`：

```json
{
  "id": "86350f15-fd7a-41d6-ad8d-195718edf6ee",
  "name": "线性代数",
  "goal": "", "description": "", "subject": "",
  "status": "active",
  "createdAt": "2026-11-10T15:45:57.259Z",
  "updatedAt": "2026-11-10T15:45:57.259Z",
  "progress": {
    "percent": 0,
    "basis": "estimated",
    "updatedAt": "2026-11-10T15:45:57.259Z",
    "evidenceCount": 0,
    "summary": "暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。"
  },
  "resourceIds": [], "knowledgeNodeIds": [], "taskIds": [],
  "assessmentIds": [], "mentorSessionIds": [],
  "relationsAvailability": {
    "resourceIds": "available",
    "knowledgeNodeIds": "available",
    "taskIds": "unavailable",
    "assessmentIds": "available",
    "mentorSessionIds": "available"
  }
}
```

`relationsAvailability` 是**对象**，按关系类型逐项表达状态（见 §4.2）。

创建时**只有 `name` 必填**，其余字段取默认值（`goal`/`description`/`subject` 为 `""`，
`status` 为 `active`）。

**列表顺序**：服务层按 `created_at DESC, id DESC` 排序。前端**不直接沿用**这个次序——
`frontend/src/domain/project-rules.ts` 定义了统一的列表规则
（创建时间倒序；创建时间相同时按 **id 升序**），Mock 实现与 API 客户端都按它排序，
因此换数据源不会改变列表顺序。API 客户端会对后端返回的列表**重新排序**，
前端看到的顺序因此与后端的原始次序可能不同（仅在创建时间完全相同的情况下）。

---

## 6. 迁移

Alembic 使用 OpenTutor 自有的 `MetaData`（`app.db.base.Base`）与版本表
`ot_alembic_version`，与 AgentScope 的 `alembic_version` 互不干扰。
连接串从应用配置读取，不写在 `alembic.ini` 里。

| 修订 | 作用 |
| --- | --- |
| `0001_baseline` | 只建立版本表，不建任何业务表 |
| `0002_learning_projects` | 建 `learning_projects` 表与 `ix_learning_projects_user_id` 索引 |
| `0003_users` | 建 `users` 表与 `uq_users_username` 唯一约束 |
| `0004_sessions` | 建 `sessions` 表、`ix_sessions_token_hash` 唯一索引与 `ix_sessions_user_id` 索引 |
| `0005_sessions_expires_at_index` | 为 `sessions.expires_at` 建索引，供过期会话清理使用 |
| `0006_resources` | 建 `resources` 表与 `ix_resources_user_id` / `ix_resources_updated_at` 索引 |
| `0007_resource_projects` | 建 `resource_projects` 关联表、复合主键与两侧索引 |
| `0008_tasks` | 建 `tasks` 表、`ix_tasks_user_id` / `ix_tasks_project_id` 索引与外键 |
| `0009_knowledge` | 建 `knowledge_chapters` / `knowledge_nodes` / 两张关系表与索引、外键 |
| `0010_assessments` | 建 `assessments` / `assessment_questions` / `assessment_answers` / `assessment_nodes` |
| `0011_activities` | 建 `activities` 与三条索引（`project_id` **不加外键**） |
| `0012_plan_entries` | 建 `plan_entries`、`uq_plan_entries_user_task` 唯一约束与 `user_id` / `planned_date` 索引 |
| `0013_mentor` | 建 mentor 三表、索引与 `(session_id, client_message_id)` 唯一约束 |

**身份层的三条迁移只增表与索引，不改 `learning_projects`**：列、类型与索引与 `0002` 之后完全一致
（`tests/test_migrations.py::test_learning_projects_schema_is_unchanged_by_the_auth_migrations`
逐字段断言）。回滚时 `alembic downgrade -3` 才回到只有 `learning_projects` 的状态——
逐条回退的顺序是"删过期索引 → 删 `sessions` → 删 `users`"。

常用命令（在 `backend/` 下执行）：

```bash
uv run alembic upgrade head      # 升级到最新版本
uv run alembic downgrade base    # 回滚到空库（只留版本表）
uv run alembic current           # 查看当前版本
```

在空库上做一次完整往返：

```bash
rm -f var/opentutor.db
DATABASE_URL="sqlite+aiosqlite:///./var/opentutor.db" uv run alembic upgrade head
DATABASE_URL="sqlite+aiosqlite:///./var/opentutor.db" uv run alembic downgrade base
DATABASE_URL="sqlite+aiosqlite:///./var/opentutor.db" uv run alembic upgrade head
```

> 应用**不会**在启动时建表或改表。表结构只由 Alembic 迁移产生。

---

## 7. 启动

先确定端口。默认是 `8020`；**如果 8020 已被占用，就换一个空闲端口**（本机 8020 目前被占用，
可用 8031）。下文用 `$PORT` 表示它。

```bash
uv sync                          # 安装依赖（首次）
uv run alembic upgrade head      # 建库（首次）

PORT=8020                        # 端口被占用时改成 8031
export PORT
```

启动开发服务器（两种写法等价）：

```bash
OT_PORT=$PORT uv run python -m app
```

```bash
OT_PORT=$PORT uv run uvicorn app.main:app --host 127.0.0.1 --port $PORT
```

冒烟验证（默认 `session` 模式：先登录拿 Cookie，再访问业务端点）：

```bash
# 1. 开通本机测试账号（按提示输入密码，不回显；下面的 $DEMO_PASSWORD 用同一密码）
uv run python -m app seed-account demo

# 2. 登录，把会话 Cookie 存进 curl 的 cookie jar
curl -c /tmp/ot.cookies -X POST http://127.0.0.1:$PORT/api/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"demo\",\"password\":\"$DEMO_PASSWORD\"}"

# 3. 带上 Cookie 访问业务端点
curl -b /tmp/ot.cookies http://127.0.0.1:$PORT/api/auth/me
curl -b /tmp/ot.cookies -X POST http://127.0.0.1:$PORT/api/projects \
  -H "Content-Type: application/json" -d '{"name":"demo"}'
curl -b /tmp/ot.cookies http://127.0.0.1:$PORT/api/projects

# 4. 登出（撤销服务端会话）
curl -b /tmp/ot.cookies -X POST http://127.0.0.1:$PORT/api/auth/logout
```

**开发期捷径**（明确放弃鉴权，仅限本机）：

```bash
OT_AUTH_MODE=header uv run python -m app    # 启动日志会打警告
curl http://127.0.0.1:$PORT/api/projects -H "X-User-ID: demo"
```

`header` 模式必须让前端 `VITE_OT_AUTH_MODE` 也设成 `header`，否则前端全部 401。

交互式文档：<http://127.0.0.1:8020/docs>（按实际端口替换）

### 7.1 前端联调（Vite 代理与身份模式）

前端永远请求**同源**的 `/api`（见 `frontend/src/api/domain/learning.api.ts` 的
`API_BASE_PATH`）。开发环境由 Vite 开发服务器把 `/api` 转发给 FastAPI，
浏览器因此不涉及跨域，后端也不需要放开 CORS。

代理定义在 `frontend/vite.config.ts`：

```ts
server: {
  proxy: {
    '/api': { target: apiTarget, changeOrigin: true },
  },
}
```

- **不改写路径**：客户端请求 `/api/projects`，后端路由也是 `/api/projects`
  （业务前缀 `OT_API_PREFIX` 默认 `/api`），因此不需要 `rewrite`；
- **目标可配**：`OT_API_TARGET` 环境变量决定转发到哪台后端，默认
  `http://127.0.0.1:8020`（与后端 `OT_PORT` 的默认值一致）；
- **不是生产配置**：默认值只指向本机回环，生产环境由反向代理承担同样的职责。

**前后端端口必须一致**。后端端口由 `OT_PORT` 决定，代理目标由 `OT_API_TARGET`
决定，两边要对上：

```bash
# 后端（backend/ 下）
OT_PORT=8031 uv run python -m app

# 前端（frontend/ 下）
OT_API_TARGET=http://127.0.0.1:8031 npm run dev
```

或写成 `frontend/.env.local`（模板见 `frontend/.env.example`）：

```bash
OT_API_TARGET=http://127.0.0.1:8031
VITE_OT_DATA_SOURCE=hybrid
VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities
```

#### 三种数据源模式

| 模式 | `VITE_OT_DATA_SOURCE` | 行为 |
| --- | --- | --- |
| 演示 | `mock` | 全部领域使用演示数据，**不发任何网络请求**（默认） |
| 全量真实 | `api` | 全部领域走真实后端；尚无 API 实现的领域**显式报错**，不回落演示数据 |
| 分流 | `hybrid` | `VITE_OT_HYBRID_DOMAINS` 列出的领域走真实后端，其余走演示数据 |

当前推荐 `hybrid` +
`VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities`：
这六个领域已经接了后端，其余领域仍用演示数据。领域取值见
`frontend/src/api/domain/source.ts`。
模式在**模块加载时**一次性解析并冻结，改环境变量后需要重启前端开发服务器。

#### 来源判定：按**领域**判，不是按页面判

界面上「这份数据从哪来」由**两级判定**得出，判定逻辑全在前端，**不在页面里
硬编码**：

**第一级 · 静态可用性**（`domainAvailability`，`@/api/domain/learning` 导出）
在**模块加载时**算好并冻结，三档：

| 取值 | 判定规则 | 界面文案 |
| --- | --- | --- |
| `mock` | `resolveSource(domain) === 'mock'` | 演示数据 |
| `api` | 该领域在 `API_BACKED_DOMAINS` 里（当前是 `projects` / `resources` / `tasks` / `knowledge` / `assessments` / `activities`） | 真实数据 |
| `not-implemented` | 配置要求走真实后端，但该领域**没有** API 实现 | 尚未接入后端 |

关键区分：**"配置要求走真实后端"不等于"这个领域真的有接口"**。少掉
`not-implemented` 这一档，api 模式下没有接口的领域会先被标成「真实数据」，
而它一个字也取不到——界面在撒谎。

后端新增领域接口时必须同时登记进 `API_BACKED_DOMAINS`
（`frontend/src/api/domain/learning.ts`），否则界面会说「尚未接入后端」，
而实际上接口已经在了；前端有漂移护栏用例会用实际分派行为反推这张表。

**第二级 · 运行期错误叠加**：`resolveDomainDisplayState(availability, error)`
（`frontend/src/components/common/source-state.ts`）把两者合成一个可贴标签的
状态，共四档：

| 结果 | 条件 | 界面文案 | 给不给「重试」 |
| --- | --- | --- | --- |
| `mock` / `api` | 无错误 | 演示数据 / 真实数据 | — |
| `not-implemented` | 错误是 `ApiNotImplementedError` | 尚未接入后端 | ❌ 不给（重试也不会成功） |
| `error` | 其它错误 | 未能载入 | ✅ 给 |

**错误优先于静态可用性**：配置为 `api` 的领域这次取数失败，界面必须说
「未能载入」，而不是继续挂着「真实数据」。

**布尔值不算错误**：TanStack Query 的 `isError` 是布尔、`error` 才是异常对象。
把 `isError` 当 `error` 传进来会让一个健康的领域显示成「未能载入」——比不标注
更糟。因此判定函数显式排除布尔值，`QueryErrorState` / `SourceNotice` 的
`error` prop 也从 `unknown` 收窄为 `Error | null`，让同类误用在编译期暴露。

#### 错误状态与三态渲染

页面对每个领域按三态渲染，互斥，且**失败不伪装成空**：

| 态 | 判据 | 呈现 |
| --- | --- | --- |
| 加载态 | 查询进行中 | 「正在加载…」 |
| 错误态 | 抛了异常 | `QueryErrorState`：未接入 →「该领域尚未接入真实后端，当前无法提供数据。」（**不给重试**，重试也不会成功）；已知错误 → 用 `describeApiError()` 给出的措辞（`http_error` 只带状态码，如「请求失败（HTTP 500），请重试。」；`invalid_response` 与空 message 返回 `null`）；来路不明的异常 → 通用提示「数据加载失败，请重试。」+「重试」按钮 |
| 空态 | 取数成功且结果为空 | 「暂无数据」类空态提示 |
| 数据态 | 取数成功且非空 | 正常内容 + 页面底部的 `SourceNotice` 来源标注 |

来源标注由 `summarizeDomainStates` 汇总成徽标：全部同态用该态文案，混合时用
「部分演示数据」或「部分数据不可用」，并逐领域列出
「项目：真实数据 · 导师会话：尚未接入后端」。

**跨领域隔离**是这套机制的核心约束：一个领域取不到数，既不会抹掉别的领域的
真实数据，也不会把「这个领域没有接口」说成「这次没取到」。因此错误条件
**按领域分别判断**，不合并成一个 `aError || bError`；取不到时显示「—」
（没查到 ≠ 实测为 0），而不是显示 0 或把整块内容替换成错误提示。
「—」的判据是 `query.isError || query.isLoading`——**加载中**同样显示「—」，
不给用户一个还没确定是不是 0 的数字。

阶段 B 的浏览器端到端证据（187 条断言、36 张截图）见
`.scratch/group5-integration/verification-log.md`，以及
`openspec/changes/archive/2026-12-03-backend-foundation/tasks.md` §5.4 ~ §5.6。

#### 身份与登录态

**默认（`session`）**：前端登录后靠 httpOnly 的会话 Cookie 认证，业务请求**不发**
`X-User-ID`。会话由服务端签发，前端只能通过 `GET /api/auth/me` 知道"我是谁"。

**开发期（`header`）**：后端 `OT_AUTH_MODE=header` **且**前端
`VITE_OT_AUTH_MODE=header` 时，前端把 `localStorage['opentutor.user-id']` 的值作为
`X-User-ID` 请求头发出，缺省 `dev-user`；每次请求重新读取，因此运行期间切换用户立即生效：

```js
// 在浏览器控制台执行，然后刷新页面（**仅 header 开发模式**）
localStorage.setItem('opentutor.user-id', 'another-user');
```

后端在该模式下按该头做用户隔离：用户 B 读不到用户 A 的项目（按"资源不存在"返回 404，
不是 403）。`session` 模式下这个 localStorage 键**不生效**——缓存维度取服务端签发的账号标识。

> **`header` 模式是开发开关，不是鉴权。** 请求头没有任何密码学保证，谁都能伪造。
> 它在启动日志里会打警告，不能部署到可被他人访问的环境。默认模式下带该头而无会话
> 一律 401（**拒绝**而不是静默忽略）；有会话时该头被忽略，永远无法覆盖已验证身份。

---

## 8. 测试与检查

```bash
uv run pytest                        # 全部用例
uv run pytest tests/test_projects_api.py -v
uv run pytest tests/test_real_constraint_failures.py -v   # 真实数据库异常
uv run ruff check .                  # 静态检查
uv run ruff format --check .         # 格式检查
uv run mypy app tests                # 类型检查（strict）
```

用例约定：

- 每个用例使用独立的 `tmp_path` SQLite 文件，**开发库文件在整个测试过程中不被读写**；
- 需要真实迁移结构的用例走 `alembic upgrade head` 后的库（`migrated_*` 系列 fixture）；
- 业务规则用例只依赖 `app/domain/`，不依赖 HTTP。

### 8.1 真实数据库异常测试

事务行为不能只靠 monkeypatch 制造异常来验证——那只能证明"代码路径被走到"，
证明不了"数据库真的拒绝了这次写入"。因此
`tests/test_real_constraint_failures.py` 用**真实的数据库约束**制造失败：

| 用例 | 真实失败来源 | 验证点 |
| --- | --- | --- |
| 真实约束冲突触发回滚且不留残留记录 | 临时表上的 SQLite `CHECK` 约束 | 整笔事务回滚，合法行也不残留 |
| 真实约束冲突后同一个会话仍然可用 | 同上 | 回滚后同一 `Session` 能查询、写入、提交 |
| 真实约束冲突后数据库仍然可用 | 同上 | 全新会话能正常读写 |
| 业务表主键冲突同样回滚且不留残留 | `learning_projects` 主键冲突 | 生产写入路径在真实唯一键冲突下回滚 |
| 接口遇到真实数据库错误时不留下脏数据且服务继续可用 | 业务表上的 SQLite 触发器 | 500 `internal_error`，无脏数据，服务继续可用 |

那张带 CHECK 约束的临时表用裸 SQL 建在**测试库**里，不是业务表，
不进入 `app.db.base.Base.metadata`，因此不会污染 Alembic 的 autogenerate
（业务表结构只能由迁移产生）。

> **PostgreSQL 路径同样未经真实运行验证**：以上全部在 SQLite 上执行。
> 上线前必须用真实 PostgreSQL 跑一遍迁移与这些约束场景。

---

## 9. 事务

事务边界由**业务层**显式控制：`get_session` 依赖在成功时不提交，
需要落库的写操作由服务层调用 `await session.commit()`。

这样安排的原因是：FastAPI 的依赖清理代码在响应**发出之后**才执行，
若把提交放在那里，提交失败对客户端是不可见的。

`Database.session_scope()` 是另一条路径：成功即提交，异常即回滚。
两种用法都在 `tests/test_project_transactions.py` 里有覆盖，包括
**回滚之后同一个 Session 与数据库仍可正常使用**；
真实数据库异常（CHECK 约束、主键冲突、触发器）的覆盖见 §8.1。

---

## 10. 已知限制

| 限制 | 现状 | 何时处理 |
| --- | --- | --- |
| 列表**不分页** | `GET /api/projects` 一次返回当前用户的全部项目 | 用户数据量变大时（几百个以上）再引入 |
| `status` 过滤只支持**单值** | `?status=paused` 可以，`?status=paused,completed` 不行 | 需要多状态视图时再引入 |
| `updatedAt` 毫秒精度下可能相同 | 严格递增只保证到微秒 | 前端需要区分时改序列化精度 |
| PostgreSQL 未真实验证 | 只在连接串与配置层面预留；新增的 `users` / `sessions` 迁移同样只在 SQLite 上跑过 | 生产上线前用真实 PostgreSQL 跑一遍（见下方清单） |
| `header` 开发模式没有鉴权 | 请求头没有任何密码学保证；仅靠"默认关闭 + 启动警告 + 文档"约束 | 不部署到可被他人访问的环境；生产只用 `session` 模式 |
| 任务列表**不分页** | `GET /api/tasks` 一次返回当前账号的全部任务，与项目列表同一口径 | 与项目列表一起引入分页 |
| 任务**不能在项目之间搬家** | `projectId` 创建后不可修改；需要换项目只能新建 | 有真实需求时另开变更 |
| Mock 模式**不产生活动** | 演示数据是静态的；只有 API 模式下真实操作才写活动 | 演示数据只用于展示结构 |
| 知识结构**没有静态掌握度** | 掌握度由已完成评估推导（`app/domain/evidence.py`），没有证据时不返回 `mastery` | 已由评估与证据体系落地 |
| 评估**没有主观题** | 只支持单选 / 判断；主观题需要"待评价"状态，不伪造分数 | 有客观批改方案时另开变更 |
| 评估**不能重考** | 一次评估提交后冻结；重新评估请新建一次，旧证据保留 | 需要尝试对比时再引入 attempt |
| 项目进度**只有证据计数** | `evidenceCount` 是真实评估数；百分比仍按 0 / 估算，汇总规则未定 | 单独的产品决定 |
| 活动**没有独立页面 / 筛选 / 统计** | 只有工作台、项目概览与项目卡片三处展示 | 有明确需求时再设计活动中心 |
| Mock 写操作**不产生活动** | 演示数据保持静态；API 模式才由真实操作产生记录 | 演示数据只用于展示结构 |
| 活动的 `related_id` **不解析** | 对象删除后仅按标题 / 说明展示，不出现断链 | 需要跳转时再引入 |
| 项目卡片的最近活动取自**最近 100 条**账户活动 | 超过 100 条时，某项目更早的活动不会出现在卡片上 | 需要时再加"每项目最近一条"的专用接口 |
| 多项目共享的资源只记在一个项目下 | 活动只带一个 `project_id`（第一个关联项目） | 需要按项目各记一条时再调整 |
| 章节**不能在项目之间搬家** | `projectId` 创建后不可修改 | 有真实需求时另定搬家规则 |
| 知识点**没有父子层级** | 只有「章节 → 知识点」一层；Mock 里的 `parentId` 从未使用，未引入 | 需要树形知识结构时再加自引用列与校验 |
| 资源侧关联是**逐节点 PATCH** | 一次「管理关联」按差集对多个节点各发一次 PATCH | 节点数量级变大时再加批量端点 |
| 项目的 `taskIds` 仍是 `unavailable` | 任务接口已存在，但项目响应的关系派生还没扩展到任务 | 项目详情需要「项目自身声明的关系」时再扩展 |
| 学习计划**只有一份隐式计划** | 一个账号的全部安排就是它的计划；没有多计划、周期任务、提醒或拖拽 | 有明确需求时再设计计划头表与调度 |
| 计划**不记录实际学习时长** | 摘要里的分钟数是任务上的**预计值**，不是实测 | 需要实测时先引入计时/学习会话 |
| 计划**不做 AI 自动排期** | 安排完全由用户决定；Agent 不参与排期 | 有可靠的排期策略与评估后再考虑 |
| 计划区间**一次最多 62 天** | 更长的区间需要分次查询；这是防止一次拉全量的边界 | 分页或按需聚合后再放开 |
| 导师只支持**单 Worker** | 进程内运行锁；stale 恢复靠心跳（默认 60s） | 多进程部署前加分布式 lease |
| 导师不持久化 AgentState | 每轮只回放完整 user/assistant 消息，工具调用细节不跨轮重放 | 需要跨轮工具上下文时再评估 |
| 真实 Provider 未在默认 CI 验证 | E2E 使用确定性 Fake Runtime；真实模型需配置凭据单独联调 | 人工验收阶段执行 |
| 不做会话列表/设备管理 | 一个账号可以有多条会话，但没有"查看/踢掉其它设备"的界面 | 有多设备需求时另开变更 |
| 不做找回密码/改密码 | 密码只能由 provisioning 命令在开通时设置 | 有自助需求时另开变更 |

### 10.1 上线前的 PostgreSQL 验证清单

本组新增了三条迁移，本地只在 SQLite 上验证过。部署到 PostgreSQL 前必须逐项确认：

- [ ] `alembic upgrade head` 在 PostgreSQL 上跑通（`users` / `sessions` 建表成功）
- [ ] `sessions.token_hash` 的唯一索引与 `user_id` 外键存在（`\d sessions`）
- [ ] `sessions.expires_at` 索引存在（`\d sessions`），过期清理不会全表扫
- [ ] `users.username` 唯一约束存在（`\d users`）
- [ ] `learning_projects` 的列、类型与索引与迁移前**逐字段一致**（对比 `\d learning_projects`）
- [ ] `tasks` 表、`ix_tasks_user_id` / `ix_tasks_project_id` 索引与 `project_id` 外键存在（`\d tasks`）
- [ ] `plan_entries` 表、`uq_plan_entries_user_task` 唯一约束、`user_id` / `planned_date` 索引与 `task_id` 外键存在（`\d plan_entries`）
- [ ] mentor 三表、`uq_mentor_credentials_user` / `uq_mentor_messages_client_message` 唯一约束与索引存在（`\d mentor_sessions` / `\d mentor_messages` / `\d mentor_credentials`）
- [ ] 知识结构四张表、索引与外键存在（`\d knowledge_chapters`、`\d knowledge_nodes`、
      `\d knowledge_node_resources`、`\d knowledge_node_prerequisites`）
- [ ] `alembic downgrade -3` 能逐条回退过期索引、`sessions` 与 `users`，且 `learning_projects` 不受影响
- [ ] 超长 `user_id` 在解析层被 422 拦下（不再落到数据库层变成 500）
- [ ] `OT_AUTH_COOKIE_SECURE=true`，且入口是 HTTPS（启动日志不再出现明文 Cookie 告警）
- [ ] 若前后端不同源：`OT_AUTH_TRUSTED_ORIGINS` 已设为前端的确切来源，且跨站写请求返回 403

**Cookie 的生产要求**：会话令牌是 7 天有效的 bearer 凭证。生产环境必须走 HTTPS 并设置
`OT_AUTH_COOKIE_SECURE=true`；绑定到非环回地址却保持 `false` 时，服务启动会打警告
（`OT_AUTH_COOKIE_SECURE=false 且监听地址 ... 不是环回`）。

---

## 11. Agent Runtime 挂载时的身份收敛约束

`agentscope/` 是独立的上游仓库。它的 `src/agentscope/app/deps.py` **自带一条
`X-User-ID` 依赖**，是 OpenTutor 之外的第二条身份注入路径。

挂载 Runtime 子应用时**必须**：

- 由中间件**剥掉外部传入的 `X-User-ID`**，再用 OpenTutor 已验证的身份重新注入；
- 让 OpenTutor 与 `agentscope` 的 `deps.py` 解析出**同一个** `user_id`；
- Runtime 的下载令牌绑定同一个 `user_id`。

否则上游那条依赖会重新变成身份来源——**等于把刚建好的鉴权拆掉**。
实施归 Runtime 挂载组；本组只登记约束。

### 11.1 收敛必须做在 ASGI 层，不能只替换依赖

AgentScope 的身份**不只有一条入口**：

| 入口 | 位置 | 能否用 `dependency_overrides` 覆盖 |
| --- | --- | --- |
| `get_current_user_id` 依赖 | `agentscope/src/agentscope/app/deps.py:35` | 能（绝大多数路由走它） |
| 下载端点的**路由参数** | `agentscope/src/agentscope/app/_router/_workspace.py:526`、`_knowledge_base.py:877` | **不能**：`x_user_id: str \| None = Header(default=None)` 直接读请求头，`elif x_user_id:` 兜底 |

只做依赖替换会在这两个下载端点上留下**静默的洞**——它们不报错，只是继续接受客户端伪造的头。
因此收敛点必须是 **ASGI 层**：在子应用挂载之前剥离外部 `X-User-ID`，再用已验证身份重新注入。

### 11.2 `download_secret` 必须两侧共享

AgentScope 的下载令牌密钥默认是**进程内随机**的：
`agentscope/src/agentscope/app/_app.py:359` 的
`app.state.download_secret = download_secret or secrets.token_urlsafe(32)`。

不显式传入时，每次进程启动、每个副本都会得到不同的密钥：一侧签发的下载令牌，另一侧无法验证；
重启后旧令牌全部失效。挂载时必须由 OpenTutor 通过 `download_secret=...` 传入一个
**跨进程、跨重启共享**的配置值（多副本部署中必须一致）。本仓目前没有这项配置，
因为 Runtime 尚未挂载。

### 11.3 `sub_apps` 现在只是裸 mount

`create_app(..., sub_apps=...)` 的实现是：

```python
for prefix, sub_app in sub_apps:
    app.mount(prefix, sub_app)
```

只有一个挂载点，没有中间件槽位、没有身份参数。这意味着：

- **路由转发是免费的**；
- **身份收敛不是免费的**——挂载组必须先给 `create_app` 增加中间件能力，或自己在子应用外层
  包一层 ASGI 中间件；
- 在加这层之前直接挂载，等于把上游的 `X-User-ID` 依赖原样暴露给客户端。

这三条是 Runtime 挂载组的开工前置条件，不是"以后再说"的备注。

