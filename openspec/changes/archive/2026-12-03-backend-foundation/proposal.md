# Proposal

## Why

OpenTutor 目前完全没有服务端：学习项目、资源、知识结构、任务、评估全部只存在于前端的 Mock
内存数据里。这些数据没有持久化、没有用户隔离、没有服务端校验，也没有可回溯的来源，因此在
「学习进度必须基于可观察证据」这条产品原则下暂时无法成立。

AgentScope 提供了现成的 Agent Runtime，但它自带的 Storage 是固定服务于 AgentScope 自身
记录模型（agent / session / credential / knowledge_base 等）的抽象，不是通用键值存储，其
Alembic 链的 `target_metadata` 也钉死在上游 `_Base.metadata` 上，无法在不修改上游源码的
前提下扩展出 OpenTutor 的学习领域表。因此业务数据层必须独立建设，而不是寄生在 Runtime 之上。

本变更先把「业务数据层可靠」这件事单独做完：建立独立的 Python 后端工程、业务数据库、
用户隔离与 LearningProject 的完整持久化闭环，并给前端留出显式的数据源切换接口。Agent
Runtime 的挂载留到后续变更，避免同时调试两个系统。

## What Changes

- 新增 `backend/` Python 工程：包结构、`pyproject.toml`、配置管理、日志、测试装置，
  由 OpenTutor 自己的根 FastAPI 应用承载业务路由（前缀 `/api`）。
- 新增独立的业务数据库与迁移链：SQLAlchemy 2.0 async + aiosqlite（开发），
  Alembic 作为独立迁移工具，使用与 AgentScope 不同的版本表，两者互不干扰。
  生产环境预留 PostgreSQL + asyncpg，但本阶段不为了双数据库做额外抽象。
- 新增 LearningProject 的业务表：每张业务表都带 `user_id`，所有查询与写入按当前用户隔离，
  写操作强制由服务端填充 `user_id`，不接受客户端指定。
- 新增 LearningProject 的业务 API：创建、列表、详情、更新；进度与证据语义（`basis`、
  `summary`、`evidenceCount`）与现有 Mock 实现保持一致；`resourceIds` 作为读时派生的
  关联结果，而不是存储列，避免与资源侧的归属关系分叉。
- 前端领域 API 模块新增**显式**的数据源开关：`mock`（全部 Mock）/ `api`（全部真实 API）/
  `hybrid`（明确指定哪些领域走 API）。数据源在模块顶层一次性解析并暴露给调用方，
  Repository 内部不得按域偷偷混用数据源。
- **本阶段不接入 AgentScope Runtime**（不挂载、不建 AgentScope 相关表），不建资源与知识
  结构表，资源与知识点继续使用 Mock；不改动前端页面结构。

## Capabilities

### New Capabilities

- `backend-service-baseline`: OpenTutor 自己的后端应用外壳——工程结构、配置、根 FastAPI
  应用与生命周期、统一错误响应契约、健康检查、测试装置，以及「不挂载 AgentScope Runtime」
  这一阶段的边界。
- `learning-data-persistence`: 业务数据的持久化基座——SQLAlchemy 2.0 async 模型、SQLite
  开发库与 PostgreSQL 生产库的边界、独立 Alembic 迁移链、事务边界，以及按 `user_id`
  的用户隔离约束。
- `learning-project-api`: LearningProject 的业务接口契约——创建 / 列表 / 详情 / 更新、
  进度与证据的语义、未找到语义，以及 `resourceIds` 作为派生关联的规则。

### Modified Capabilities

- `product-data-foundation`: 「Replaceable data source」需求补充显式数据源开关与
  「不得静默混用」的约束；「No invented backend endpoints」场景改为「学习领域端点只在数据
  源开关背后被声明，演示数据不发起任何请求」。

## Impact

- **新增目录**：`backend/`（Python 包、迁移脚本、测试），以及 `backend/var/`（本地运行数据，
  已在 `.gitignore` 中排除）。
- **新增依赖**：Python 侧 `fastapi`、`uvicorn`、`sqlalchemy[asyncio]`、`aiosqlite`、
  `alembic`、`pydantic-settings`、`pytest`、`pytest-asyncio`、`httpx`。不引入 ORM 之外的
  数据访问层，不引入额外的服务或框架。
- **前端改动**：`frontend/src/api/domain/learning.ts` 拆分为「Mock 实现」与「API 实现」
  两个模块，加上一层显式的数据源解析；页面与组件不改动。
- **不触碰上游**：`agentscope/` 是独立 Git 仓库，本变更不修改其任何源码，也不纳入
  OpenTutor 版本管理。
- **新增运行时配置**：`DATABASE_URL`、`OT_DATA_SOURCE`、`OT_HYBRID_DOMAINS`、
  `OT_USER_ID`（开发期默认用户），均有默认值。
- **归档顺序约束**：本变更修改的 `product-data-foundation` 目前只存在于**未归档**的
  `product-workspace-foundation` 变更中，`openspec/specs/` 下尚无对应主规范。
  因此 `product-workspace-foundation` 必须先归档、`product-data-foundation` 主规范先生成，
  本变更才能归档；否则该能力的同步会被阻塞。详见 design.md。
