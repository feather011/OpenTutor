# OpenTutor Backend

OpenTutor 学习领域的业务后端。

这一层只承载 OpenTutor 自己的 Learning Domain 业务：**不依赖、不导入 AgentScope**。
Agent Runtime 将来会以子应用的形式挂载到根应用上，但业务逻辑不依赖它。

## 当前阶段

**第 1 组：Backend Service Baseline**

- 独立的 FastAPI 根应用，全部业务路由注册在它上面，前缀 `/api`；
- 统一的运行时配置（环境变量 + 默认值，非法值启动即报错）；
- 统一的用户身份解析依赖（`X-User-ID`，缺失即拒绝，无默认兜底用户）；
- 统一的错误响应契约（`{"code", "message"}` + 可选 `details`）；
- `GET /api/health` 健康检查（组件探针注册表）；
- 离线可运行的 pytest 测试装置。

**第 2 组：Database Foundation**

- SQLAlchemy 2.x 异步引擎，应用级创建、启动时建一次、关闭时释放；
- `AsyncSession` 工厂 + 请求级会话依赖 + 显式工作单元；
- OpenTutor 自有的 Alembic 迁移环境（独立 `MetaData`，版本表 `ot_alembic_version`）；
- SQLite（开发）与 PostgreSQL（生产）只靠连接串切换，应用代码不按方言分支；
- 数据库可达性与迁移状态两个健康探针；
- 数据库不可达、未迁移等异常路径的如实报告。

**第 3 组：LearningProject Persistence & API**

- `learning_projects` 业务表（迁移 `0002_learning_projects`）：归属用户非空并建索引，
  **不保存任何关系 id 列表**；
- 业务服务层 `app/domain/projects.py`：创建、列表（支持按状态过滤）、按 id 取回、更新，
  业务规则不依赖 HTTP，也不依赖 ORM；
- 关系派生的**唯一**入口 `app/domain/project_relations.py`，并用 `relationsAvailability`
  （**对象**，按关系类型逐项给出 `available` / `unavailable`）区分"确实没有关系"与
  "关系尚未持久化"；
- 业务路由 `app/api/projects.py`：`POST/GET /api/projects`、`GET/PATCH /api/projects/{id}`
  （**不提供 `DELETE`**：规格未要求删除）；
- 进度是派生值：`percent = 0`、`basis = "estimated"`、`evidenceCount = 0`，
  摘要描述"目前没有学习证据"、不依赖创建时间；`updatedAt` **微秒级**严格递增
  （保证范围是顺序更新，两次顺序更新在毫秒精度下可能显示相同）。

尚未具备（属于后续分组）：资源与知识结构表、评估与证据表、前端真实 API 接入。

详细的架构说明见 [`docs/architecture/backend-foundation.md`](../docs/architecture/backend-foundation.md)。

## 目录结构

```
backend/
├── app/
│   ├── main.py            # ASGI 入口：app = create_app(...)
│   ├── __main__.py        # python -m app 启动开发服务器
│   ├── core/
│   │   ├── config.py      # 运行时配置
│   │   ├── errors.py      # 统一错误契约与异常处理器
│   │   ├── identity.py    # 身份解析依赖
│   │   ├── health.py      # 健康探针注册表
│   │   ├── time.py        # UTC 时间工具与严格递增时间戳
│   │   └── app.py         # 根应用工厂（含数据库生命周期）
│   ├── db/
│   │   ├── base.py        # OpenTutor 自有的 DeclarativeBase 与 MetaData
│   │   ├── session.py     # 异步引擎、会话工厂、会话依赖
│   │   └── health.py      # 数据库连通性与迁移状态探针
│   ├── domain/
│   │   ├── projects.py             # 项目业务规则与服务层
│   │   └── project_relations.py    # 关系派生的唯一入口
│   ├── schemas/
│   │   └── projects.py    # 请求/响应契约（camelCase）
│   ├── api/
│   │   ├── health.py      # GET /api/health
│   │   └── projects.py    # 学习项目业务路由
│   └── models/            # SQLAlchemy ORM 模型
│       └── learning_project.py
├── alembic/               # OpenTutor 自有的迁移环境
│   ├── env.py             # 迁移入口：复用 app.db.session.create_database
│   ├── script.py.mako
│   └── versions/          # 迁移版本（0001_baseline、0002_learning_projects）
├── alembic.ini            # 迁移配置（连接串由 env.py 从应用配置解析）
├── tests/                 # pytest 用例
├── var/                   # 本地数据库目录（不入库）
├── pyproject.toml
└── uv.lock                # 依赖锁定
```

## 安装

依赖用 [uv](https://docs.astral.sh/uv/) 管理，锁定文件为 `uv.lock`：

```powershell
cd d:\OpenTutor\backend
uv sync --all-groups
```

## 运行

```powershell
cd d:\OpenTutor\backend
uv run python -m app
```

服务默认监听 `http://127.0.0.1:8020`，健康检查：

```powershell
Invoke-RestMethod http://127.0.0.1:8020/api/health
```

首次运行前需要先建好数据库结构（应用启动不会隐式建表，见下文「数据库基础设施」）：

```powershell
uv run alembic upgrade head
```

## 数据库基础设施

### 引擎与会话

引擎属于**应用**，不属于请求：应用启动时创建一次（`app.state.database`），
关闭时释放；绝不按请求创建。会话属于**工作单元**：

| 入口 | 用途 | 事务语义 |
| --- | --- | --- |
| `get_session(request)` | 请求级会话依赖（FastAPI `Depends`） | 处理器抛错时回滚未提交事务，并保证关闭 |
| `Database.session_scope()` | 显式工作单元（脚本、后台任务、迁移） | 正常结束提交，出错回滚，无论如何都关闭 |

事务边界由业务层显式控制：需要落库的写操作由业务代码调用 `await session.commit()`，
「一次业务写入是一个事务」是业务层的责任，数据库层只保证**异常路径不会留下半截状态**。

### SQLite 与 PostgreSQL

两者只通过连接串切换，**没有方言抽象层**：模型定义、查询语句、事务语义完全一致，
应用代码里不存在「当前是哪种数据库」的判断（`tests/test_db_session.py` 用 AST 扫描守住这条）。

| 环境 | 连接串 |
| --- | --- |
| 开发（默认） | `sqlite+aiosqlite:///./var/opentutor.db` |
| 生产 | `postgresql+asyncpg://用户:口令@主机:5432/opentutor` |

连接池策略：统一 `NullPool`（每次借出新建、用完即关），避免异步连接跨事件循环复用；
内存库 `sqlite+aiosqlite:///:memory:` 改用 `StaticPool`，否则每次连接都是一个空库。
这个判断只看连接串**指向的目标**，不看驱动名。

文件型 SQLite 的父目录会自动创建（`backend/var/`），因此全新检出后可以零配置启动。

### 迁移

OpenTutor 有自己独立的 Alembic 环境，与 AgentScope 的迁移链完全无关：

- `alembic/env.py` 使用 `app.db.base.Base` 的独立 `MetaData`；
- 版本表是 `ot_alembic_version`（不是默认的 `alembic_version`）；
- 连接串从应用配置解析（`DATABASE_URL` / `OT_DATABASE_URL`），`alembic.ini` 里不存放地址与凭据。

常用命令（在 `backend/` 下执行）：

```powershell
uv run alembic upgrade head          # 迁移到最新版本
uv run alembic downgrade base        # 回滚到空库
uv run alembic current               # 查看当前版本
uv run alembic history                # 查看迁移历史
uv run alembic revision --autogenerate -m "描述"   # 生成新版本
```

> `--autogenerate` 要求目标库已经处于最新版本（否则 Alembic 报
> `Target database is not up to date`）：先 `upgrade head`，再生成新版本。

指定其它库执行一次迁移：

```powershell
$env:OT_DATABASE_URL = "sqlite+aiosqlite:///./var/tmp.db"
uv run alembic upgrade head
```

> `alembic.ini` 必须保持 **纯 ASCII**：Alembic 用系统 locale 编码读取 ini 文件，
> 在中文 Windows（cp936）下写中文注释会导致 `UnicodeDecodeError`。
> 同样地，Windows 控制台打印中文需要 `PYTHONIOENCODING=utf-8`。

## 测试与静态检查

```powershell
cd d:\OpenTutor\backend
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
```

事务行为的测试分两层：`tests/test_project_transactions.py` 用模拟异常验证事务边界，
`tests/test_real_constraint_failures.py` 用**真实的数据库约束**
（SQLite `CHECK` 约束、主键冲突、触发器）制造 `IntegrityError`，
验证回滚、无残留记录、Session 可恢复、数据库可继续读写。

## 配置

全部通过环境变量或 `.env` 提供（模板见 `.env.example`），配置文件里不存放任何密钥。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` / `OT_DATABASE_URL` | `sqlite+aiosqlite:///./var/opentutor.db` | 业务数据库连接串（`DATABASE_URL` 优先） |
| `OT_API_PREFIX` | `/api` | 业务路由前缀 |
| `OT_HOST` | `127.0.0.1` | 开发服务器监听地址 |
| `OT_PORT` | `8020` | 开发服务器监听端口 |

## 健康检查

`GET /api/health` 报告两个与数据库相关的组件：

| 组件 | 含义 |
| --- | --- |
| `database` | 数据库是否可达（执行一次 `SELECT 1`） |
| `database_schema` | OpenTutor 的迁移是否已应用（版本表 `ot_alembic_version` 是否就位） |

数据库打不开或还没迁移时，端点如实返回 `unhealthy` 并说明原因，不会假装正常。

## 学习项目 API

业务前缀默认 `/api`，所有业务接口都要求请求头 `X-User-ID`（缺失即 401）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/projects` | 创建项目（成功 201），**只有 `name` 必填** |
| `GET` | `/api/projects` | 列出当前用户的项目，可用 `?status=paused` 过滤（**单值**，暂不分页） |
| `GET` | `/api/projects/{id}` | 取单个项目 |
| `PATCH` | `/api/projects/{id}` | 更新项目，未提供的字段保持不变 |

跨用户访问一律按 **404** 处理（不返回 403）。错误响应固定为
`{"code", "message"}`（+ 可选 `details`）。

响应体 = 前端领域类型 `LearningProject` 的 15 个字段，外加 `relationsAvailability`
——一个**对象**，按关系类型（`resourceIds` / `knowledgeNodeIds` / `taskIds` /
`assessmentIds` / `mentorSessionIds`）逐项给出 `available` / `unavailable`，
用来区分"确实没有关系"与"关系尚未持久化"。

> **PostgreSQL 路径尚未真实验证**：目前所有测试与冒烟都在 SQLite 上完成。
> 上线前必须用真实 PostgreSQL 跑一遍迁移。

## 相关文档

- 变更规格：`openspec/changes/backend-foundation/`
- 架构说明：`docs/architecture/backend-foundation.md`
