# Tasks

> 实施方式：按组推进，**每一组都先解释设计、再实施、再执行真实测试**；一组没跑通真实测试不进入下一组。
> 每一组自带自己的测试与文档，不把测试与文档堆到最后。

## 1. 后端工程基座与配置

- [x] 1.1 创建 `backend/` Python 工程骨架（`pyproject.toml`、`app/__init__.py`、`app/main.py`、
      pytest 配置、依赖：fastapi / uvicorn / sqlalchemy[asyncio] / aiosqlite / alembic /
      pydantic-settings / pytest / pytest-asyncio / httpx），验证：在 `backend/` 下执行
      `python -m pytest` 能成功启动且无收集错误
- [x] 1.2 实现配置模块 `app/core/config.py`：从环境变量读取 `DATABASE_URL`、`OT_API_PREFIX`
      （默认 `/api`）、`OT_HOST`、`OT_PORT`（默认 `8020`），每项都有默认值，且非法值在启动时
      报错而非静默回落；验证：pytest 用例断言「零环境变量可构造出配置」与「非法 DATABASE_URL
      抛配置错误」
- [x] 1.3 实现根应用工厂 `app/core/app.py`：创建 FastAPI 实例、挂载 `/api` 前缀、统一异常
      处理器；验证：pytest 用例断言应用可创建，且路由表中所有业务路由都以 `/api` 开头
- [x] 1.4 实现身份解析依赖 `app/core/identity.py`：从 `X-User-ID` 读取当前用户，缺失即拒绝；
      验证：pytest 用例断言「带身份返回该 id」与「缺失身份返回 401 且业务处理未被调用」
- [x] 1.5 实现统一错误响应契约 `app/core/errors.py`：错误体固定包含 `code` 与 `message`，
      区分认证失败（401）、资源不存在（404）、输入非法（422）；验证：pytest 用例分别断言
      三类错误的 HTTP 状态码与响应体字段

## 2. 数据库引擎、LearningProject 模型与迁移

- [x] 2.1 实现异步引擎与会话工厂 `app/db/session.py`：默认 `sqlite+aiosqlite`，配置
      `postgresql+asyncpg` 时同样可用；验证：pytest 用例断言两种 URL 都能构造出异步引擎，且
      应用代码中不出现按方言分支的判断
      （第 2 组已交付：`app/db/session.py` 提供 `create_database()`、`Database.session_scope()`、
      `get_session` 依赖；`tests/test_db_session.py` 断言两种 URL 都能构造异步引擎，并用 AST
      扫描保证 `app/` 下没有方言分支）
- [x] 2.2 定义 `learning_projects` 表模型 `app/models/learning_project.py`：列为 `id`
      （UUID4 字符串，String(36)）、`name`、`goal`、`description`、`subject`、`status`、
      `user_id`（非空）、`created_at`、`updated_at`，且**不包含**任何资源 id 列表列；
      验证：pytest 用例断言列集合与 `user_id` 的非空约束
      （第 3 组已交付：`app/models/learning_project.py` + `app/models/__init__.py` 导出；
      `tests/test_learning_project_model.py` 断言列集合恰好等于规格集合、`user_id` 非空且建索引，
      并断言表上**不存在**任何资源/知识节点/任务/评估/导师会话 id 列表列）
- [x] 2.3 配置独立 Alembic（`backend/alembic/`、独立 `MetaData`、版本表 `ot_alembic_version`），
      验证：在一个空库上执行 `alembic upgrade head` 与 `alembic downgrade base` 往返成功
      （第 2 组已交付：`backend/alembic.ini` + `backend/alembic/`，使用 `app.db.base.Base` 的
      独立 `MetaData` 与 `ot_alembic_version`；真实 CLI 往返已在空 SQLite 库上验证通过）
- [x] 2.4 生成并执行首个迁移；验证：迁移后 SQLite 中存在 `learning_projects` 与
      `ot_alembic_version` 两张表，且对已是最新版本的库再次执行 `upgrade head` 不产生变更
      （第 3 组已交付：`0002_learning_projects`（`down_revision = 0001_baseline`）创建
      `learning_projects` 表与 `ix_learning_projects_user_id` 索引；真实 CLI 在空库上
      `upgrade head` → `downgrade base` → `upgrade head` 往返成功，两张表齐备，重复执行无额外变更；
      `tests/test_migrations.py` 另用迁移 API 断言同样的往返与列集合）
- [x] 2.5 建立测试装置 `backend/tests/conftest.py`：每个测试用例使用独立的临时数据库；
      验证：pytest 用例断言测试库路径与开发库路径不同，且整轮测试跑完后开发库文件未被读写
      （第 2 组已交付：每个用例独立的 `tmp_path` SQLite 文件 + 会话级断言「整轮测试期间开发库
      文件既未被创建也未被修改」）

## 3. LearningProject 业务 API 与用户隔离

- [x] 3.1 实现项目服务层 `app/domain/projects.py`：创建（进度 0、`basis` 为 `estimated`、
      `evidenceCount` 为 0、`resourceIds` 为空、**摘要文案描述"目前没有学习证据"，不依赖项目
      创建时间**）、按当前用户列出（支持按 `status` 过滤）、按 id 获取、更新（未提供的字段保持
      不变）；验证：pytest 用例断言创建结果与 `frontend/src/api/domain/learning.ts` 中 Mock 版的
      初始进度语义逐字段一致
      （第 3 组已交付：`app/domain/projects.py` + `app/domain/project_relations.py` +
      `app/core/time.py`。**决策 A1**：进度摘要改为
      「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」，不再出现"项目刚创建"这类
      与创建时间挂钩的措辞，改名/改状态之后这句话依然成立；
      **决策 B1**：关系只有 `app/domain/project_relations.py` 一个派生入口，本阶段关系表尚未
      持久化，因此每类关系都报告 `relationsAvailability = unavailable`，
      与"确实没有关系"（`available` + 空列表）严格区分；`relationsAvailability` 是**对象**，
      按关系类型（`resourceIds` / `knowledgeNodeIds` / `taskIds` / `assessmentIds` /
      `mentorSessionIds`）**逐项**表达状态；
      **决策 C1**：只有 `name` 必填，其余字段取默认值（`goal`/`description`/`subject` 为 `""`、
      `status` 为 `active`），空白名称按 422 拒绝；
      **额外修正**：`updated_at` 必须**严格大于**上一次的 `updated_at`（不只是大于 `created_at`），
      由 `next_updated_at()` 保证，同一微秒内连续更新与时钟回拨下都严格递增；
      精度为**微秒**、保证范围为**顺序更新**（两次顺序更新在毫秒精度下可能显示相同）；
      `tests/test_projects_service.py` 逐字段断言初始进度与 Mock 一致，并单独覆盖摘要不依赖
      创建时间、`basis` 永远不是 `mock`、时间戳严格递增三项修正）
- [x] 3.2 实现 HTTP 路由 `app/api/projects.py`：`POST /api/projects`、`GET /api/projects`、
      `GET /api/projects/{id}`、`PATCH /api/projects/{id}`；验证：pytest 用例断言响应 JSON 的
      字段与前端领域类型 `LearningProject`（`frontend/src/domain/learning.ts`）一一对应
      （第 3 组已交付：`app/api/projects.py` + `app/schemas/projects.py`（camelCase 别名 +
      `IsoDatetime` 序列化）。响应字段 = 前端 `LearningProject` 的 15 个字段，外加本阶段新增的
      `relationsAvailability`。**规格没有要求 `DELETE`，因此不实现删除路由**：
      `specs/learning-project-api/spec.md` 只要求创建、列表、取回、更新四条语义，
      删除不在其中，不擅自扩张范围；`tests/test_projects_api.py` 用 405 断言把这个边界钉住）
- [x] 3.3 实现用户隔离：所有查询带 `user_id` 过滤，命中不到行时按「资源不存在」返回 404 而
      非 403；验证：pytest 用例断言用户 B 既读不到也改不了用户 A 的项目，且 A 的项目未被改动
      （第 3 组已交付：归属用户由服务端从身份解析结果填充，客户端提交的 `userId` / `user_id`
      一律忽略（`ProjectDraft` 里根本没有归属用户字段）；`tests/test_projects_service.py` 与
      `tests/test_projects_api.py` 双向断言读不到、改不了、改不动）
- [x] 3.4 实现 `GET /api/health` 并报告数据库连通性；验证：pytest 用例在数据库可达与不可达
      两种情况下分别断言整体状态与数据库组件状态（第 1 组已按本轮指令提前实现）
- [x] 3.5 编写 `docs/architecture/backend-foundation.md`：工程结构、配置项清单、数据模型、
      迁移命令、启动与测试命令；验证：文档中列出的每条命令都能原样执行成功
      （第 3 组已交付：`docs/architecture/backend-foundation.md` 覆盖工程结构与分层约定、
      配置项清单、`learning_projects` 数据模型与关系可查询状态、进度与时间戳规则、
      HTTP 接口与错误契约、迁移命令、启动命令、测试命令、事务边界。
      文中命令已逐条实跑：`uv sync`、`alembic upgrade head` / `current` / `downgrade base`、
      `python -m app` 启动 + curl 冒烟、`pytest`（147 通过）、`ruff check .`、
      `ruff format --check .`、`mypy app tests`）
- [x] 3.6 事务行为用**真实数据库异常**验证：SQLite `CHECK` 约束、`learning_projects` 主键
      冲突、业务表触发器制造 `IntegrityError`；验证：断言事务回滚、无残留记录、同一个 Session
      仍可使用、数据库仍可正常读写
      （**设计审查补充项**：`tests/test_real_constraint_failures.py` 共 5 个用例。
      临时约束表用裸 SQL 建在测试库中，不进入 `app.db.base.Base.metadata`，
      不影响 Alembic autogenerate（业务表结构只能由迁移产生）；
      原有 `tests/test_project_transactions.py` 的 monkeypatch 用例保留，
      两者互补：前者证明"代码路径被走到"，后者证明"数据库真的拒绝了写入"。
      **PostgreSQL 路径继续标记为未真实验证**，文档 §10 已记录）

## 4. 前端数据源切换与真实 API 接入

- [ ] 4.1 把现有 Mock 实现整体迁移到 `frontend/src/api/domain/learning.mock.ts`，导出名与
      行为保持不变；验证：`npm run typecheck` 与 `npm run lint` 通过
- [ ] 4.2 实现 `frontend/src/api/domain/source.ts`：解析 `VITE_OT_DATA_SOURCE`
      （`mock` / `api` / `hybrid`，默认 `mock`）与 `VITE_OT_HYBRID_DOMAINS`，导出
      `resolveSource(domain)` 与 `getDataSourceMode()`，非法模式在模块加载时报错；
      验证：vitest 用例覆盖 mock / api / hybrid 三种模式的解析结果与非法模式的报错
- [ ] 4.3 实现 `frontend/src/api/domain/learning.api.ts`：真实 HTTP 客户端，统一带
      `X-User-ID` 请求头，后端 404 映射为 `null`（不是 `undefined`）；验证：vitest 用例断言
      404 被解析为 `null`，且请求头包含用户标识
- [ ] 4.4 把 `learning.ts` 改为按 `resolveSource(domain)` 分派到 mock 实现或 API 实现：
      `api` 模式下没有 API 实现的领域显式抛错，**不回落**到 mock；验证：vitest 用例断言
      「`api` 模式 + 未实现领域」抛出明确错误，且「`api` 模式 + 已实现领域」不会去读 mock 数据
- [ ] 4.5 配置 Vite 代理把 `/api` 转发到 `http://localhost:8020`；前端从
      `localStorage['opentutor.user-id']` 取用户标识（缺省 `dev-user`）并随请求发出；
      验证：启动前后端后，浏览器中 `/api` 请求被代理到后端且请求头存在
- [ ] 4.6 引入 vitest 到前端 devDependencies，并更新 `frontend/src/api/README.md` 与
      `frontend/src/api/domain/README.md`，写明三种数据源模式与推荐用法（第一阶段用
      `hybrid`，仅 `projects` 走 API）；验证：文档中的模式名与 `source.ts` 的取值完全一致

## 5. 跨组集成验证

- [ ] 5.1 端到端跑通 `hybrid` 模式：后端起在 8020，前端以
      `VITE_OT_DATA_SOURCE=hybrid VITE_OT_HYBRID_DOMAINS=projects` 启动，在浏览器中打开项目
      列表页，确认列表来自后端（初始为空），新建一个项目后刷新页面该项目仍在（持久化生效）；
      验证：用 playwright 实际执行并留存截图
- [ ] 5.2 验证用户隔离在前端可见：切换 `localStorage['opentutor.user-id']` 为另一个用户后
      刷新，项目列表变回为空；验证：用 playwright 实际执行并留存截图
- [ ] 5.3 验证演示数据标注未受影响：切回 `VITE_OT_DATA_SOURCE=mock` 后，资源与知识结构页
      仍把 `mock` 证据来源显示为「演示数据」，且后端返回的进度从不显示为「演示数据」；
      验证：浏览器中分别检查两种模式下的标签文案

## Workflow follow-up

- 归档顺序：先归档 `product-workspace-foundation`（生成 `product-data-foundation` 主规范），
  再归档 `backend-foundation`；否则该能力的 delta 同步会被判定为 blocked（见 design.md D15）。
- 归档本变更，并确认 `openspec/specs/` 下生成了 `backend-service-baseline`、
  `learning-data-persistence`、`learning-project-api` 三个主规范。
