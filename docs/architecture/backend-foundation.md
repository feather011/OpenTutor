# OpenTutor 后端基座（backend-foundation）

本文描述 `backend/` 工程的当前形态：工程结构、配置项、数据模型、迁移、启动与测试命令。
文中每条命令都在 `backend/` 目录下原样执行通过。

对应 OpenSpec 变更：`openspec/changes/backend-foundation/`（第 1～3 组已交付，第 4～5 组待做）。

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
│       └── 0002_learning_projects.py  # 建 learning_projects 表
├── app/
│   ├── main.py             # ASGI 入口：uvicorn app.main:app
│   ├── __main__.py         # 开发服务器入口：python -m app
│   ├── core/
│   │   ├── app.py          # 根应用工厂 create_app()
│   │   ├── config.py       # 环境变量配置
│   │   ├── errors.py       # 统一错误契约与异常处理器
│   │   ├── health.py       # 健康探针注册表
│   │   ├── identity.py     # 身份解析（X-User-ID）
│   │   └── time.py         # UTC 时间工具与严格递增时间戳
│   ├── db/
│   │   ├── base.py         # DeclarativeBase + 独立 MetaData
│   │   ├── session.py      # 异步引擎、会话工厂、session_scope()
│   │   └── health.py       # 数据库连通性 / 表结构探针
│   ├── models/             # SQLAlchemy ORM 模型（只读领域，不是领域模型）
│   │   └── learning_project.py
│   ├── domain/             # 业务规则：不含 HTTP，也不含 ORM 细节
│   │   ├── projects.py             # 项目服务层
│   │   └── project_relations.py    # 关系派生的唯一入口
│   ├── schemas/            # Pydantic 请求/响应契约（camelCase）
│   │   └── projects.py
│   └── api/                # 路由：只做解析身份、校验入参、映射响应
│       ├── health.py
│       └── projects.py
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

> 本机 8020 端口被占用时，用 `OT_PORT=8031 uv run python -m app` 换一个端口。
> 数据库只通过连接串切换，不在 `app/` 里写方言分支。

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

每个键的取值是 `available` 或 `unavailable`。本阶段关系表尚未持久化，因此五项一律
`unavailable`：

```json
"relationsAvailability": {
  "resourceIds": "unavailable",
  "knowledgeNodeIds": "unavailable",
  "taskIds": "unavailable",
  "assessmentIds": "unavailable",
  "mentorSessionIds": "unavailable"
}
```

`unavailable` 表示"暂时查不到"，`available` 表示"确实没有关系（空列表）"。
两者必须可区分，否则前端会把"还没持久化"渲染成"该项目没有任何资源"。

**为什么按类型分别表达**：五类关系的持久化进度在后续分组里是**分别**推进的
（先有资源表、后有评估表）。如果只有一个总开关，前端无法判断"资源查得到但评估查不到"
这种情况，只能整体当成"都查不到"，或者整体当成"都没有"——两种都是错的信息。

### 4.3 进度语义

进度是**派生值**，不是存储列：

- `percent = 0`、`basis = "estimated"`、`evidenceCount = 0`；
- `progress.updatedAt` 等于 `createdAt`（没有新证据就不重新测量，更新项目字段也不推进它）；
- `basis` **永远不会是** `mock`——业务 API 不产生演示数据；
- 摘要文案是「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」，
  描述的是"目前没有证据"，不依赖项目创建时间。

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

---

## 5. HTTP 接口

业务前缀默认 `/api`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/projects` | 创建项目，成功返回 201 |
| `GET` | `/api/projects` | 列出当前用户的项目，可用 `?status=paused` 过滤（**单值**，暂不分页） |
| `GET` | `/api/projects/{id}` | 取单个项目 |
| `PATCH` | `/api/projects/{id}` | 更新项目（未提供的字段保持不变） |
| `GET` | `/api/health` | 健康探针（数据库连通性与表结构） |

**没有 `DELETE`**：规格只要求创建、列表、取回、更新四条语义，删除不在其中。

### 5.1 身份

所有业务接口都要求请求头 `X-User-ID`。缺失即 401。

归属用户由服务端从身份解析结果填充，请求体里的 `userId` / `user_id` 一律被忽略。

### 5.2 错误契约

错误响应固定包含 `code` 与 `message`（有时附带 `details`）：

| 状态码 | `code` | 场景 |
| --- | --- | --- |
| 401 | `authentication_required` | 缺少 `X-User-ID` |
| 404 | `not_found` | 项目不存在 **或属于别的用户** |
| 422 | `invalid_input` | 名称为空、状态取值不支持等 |
| 500 | `internal_error` | 未预期的服务端错误 |

跨用户访问一律按 **404** 处理，不返回 403——不泄露"这个 id 存在但不是你的"。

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
    "resourceIds": "unavailable",
    "knowledgeNodeIds": "unavailable",
    "taskIds": "unavailable",
    "assessmentIds": "unavailable",
    "mentorSessionIds": "unavailable"
  }
}
```

`relationsAvailability` 是**对象**，按关系类型逐项表达状态（见 §4.2）。

创建时**只有 `name` 必填**，其余字段取默认值（`goal`/`description`/`subject` 为 `""`，
`status` 为 `active`）。

---

## 6. 迁移

Alembic 使用 OpenTutor 自有的 `MetaData`（`app.db.base.Base`）与版本表
`ot_alembic_version`，与 AgentScope 的 `alembic_version` 互不干扰。
连接串从应用配置读取，不写在 `alembic.ini` 里。

| 修订 | 作用 |
| --- | --- |
| `0001_baseline` | 只建立版本表，不建任何业务表 |
| `0002_learning_projects` | 建 `learning_projects` 表与 `ix_learning_projects_user_id` 索引 |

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

冒烟验证：

```bash
curl http://127.0.0.1:$PORT/api/health
curl -X POST http://127.0.0.1:$PORT/api/projects \
  -H "X-User-ID: demo" -H "Content-Type: application/json" \
  -d '{"name":"demo"}'
curl http://127.0.0.1:$PORT/api/projects -H "X-User-ID: demo"
```

交互式文档：<http://127.0.0.1:8020/docs>（按实际端口替换）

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
| PostgreSQL 未真实验证 | 只在连接串与配置层面预留 | 生产上线前用真实 PostgreSQL 跑一遍 |
| `X-User-ID` 不是鉴权 | 请求头没有任何密码学保证 | 接入登录系统时替换后端的身份解析点 |

