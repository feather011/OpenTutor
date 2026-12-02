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

- [x] 4.1 把现有 Mock 实现整体迁移到 `frontend/src/api/domain/learning.mock.ts`，导出名与
      行为保持不变；验证：`npm run typecheck` 与 `npm run lint` 通过
      （第 4 组第 1 项已交付：`learning.mock.ts` 承接原 `learning.ts` 的全部实现（代码逐行
      相同，仅文件头注释改写），28 个导出名集合与迁移前完全一致；
      `learning.ts` 收敛为公共出口（`export * from './learning.mock'`），
      因此 `@/api/domain/learning` 的导入路径与公共 API 不变，
      页面、组件与 hooks 一行未改；`npm run typecheck`、`npm run lint`、`npm run build`
      均通过。本项**不引入**数据源模式解析与分派——那是 4.2 / 4.4 的事）
- [x] 4.2 实现 `frontend/src/api/domain/source.ts`：解析 `VITE_OT_DATA_SOURCE`
      （`mock` / `api` / `hybrid`，默认 `mock`）与 `VITE_OT_HYBRID_DOMAINS`，导出
      `resolveSource(domain)` 与 `getDataSourceMode()`，非法模式在模块加载时报错；
      验证：vitest 用例覆盖 mock / api / hybrid 三种模式的解析结果与非法模式的报错
      （第 4 组第 2 项已交付：`frontend/src/api/domain/source.ts`（位置依 design.md D10
      放在 `api/domain/` 下，与 `learning.mock.ts` / `learning.api.ts` / `learning.ts` 同级）。
      模块加载时一次性解析配置并冻结结果，运行期间不同模块读到的是同一份配置；
      导出 `getDataSourceMode()`、`getHybridDomains()`、`resolveSource(domain)`、
      `resolveSourceFor(domain, mode, domains)`、`getDataSourceConfig()`，
      其中 `resolveSourceFor` 是唯一的判定规则；配置非法抛 `DataSourceConfigError`
      （模块加载即失败），**不回落** mock；`api` 模式下所有领域都解析为 `api`，
      不存在任何回落分支——"该领域尚无 API 实现"留给 4.4 的分派层显式报错。
      **验证方式**：用本仓库已安装的 vite 把该模块打成 Node 可执行产物，
      在**真实 Vite 环境变量注入**下跑了 9 组场景（未配置默认 mock / mock / api /
      hybrid 空列表 / hybrid 两领域 / hybrid 含重复与空白 / 非法模式 / 非法领域 /
      模式值带大小写与空白），逐项断言模式、领域列表与各领域解析结果；
      非法模式与非法领域两组在**模块加载时**如期抛出 `DataSourceConfigError`。
      **vitest 尚未引入**（属 4.6），本项验证用临时 vite 产物完成，临时目录在仓库外并已删除）
- [x] 4.3 实现 `frontend/src/api/domain/learning.api.ts`：真实 HTTP 客户端，统一带
      `X-User-ID` 请求头，后端 404 映射为 `null`（不是 `undefined`）；验证：vitest 用例断言
      404 被解析为 `null`，且请求头包含用户标识
      （第 4 组第 3 项已交付：`frontend/src/api/domain/learning.api.ts`（位置依 design.md D10）。
      **架构**：单一 `requestJson()` 入口统一负责 URL 拼装、身份请求头、JSON 序列化/反序列化
      与错误转换；错误统一转成 `ApiRequestError`（`status` + `code` + `message` + `details`），
      `code` 直接沿用后端契约（`authentication_required` / `not_found` / `invalid_input` /
      `internal_error`），网络层失败用 `network_error`，响应体不合契约用 `invalid_response`；
      响应反序列化只做「校验 + 搬运」，字段缺失即报错，**不补全、不伪造**。
      **身份**：按 design.md D13 从 `localStorage['opentutor.user-id']` 取用户标识（缺省
      `dev-user`），**每次请求重新读取**（用户可能在运行期间被切换），客户端**不提交
      userId**——归属用户由服务端从请求头填充。
      **404 映射**：`getProject` → `null`（D11：TanStack Query 拒绝 `undefined`）；
      `updateProject` → `undefined`，与 Mock 层「更新不存在的项目没有结果」的语义一致，
      使两种实现可互换；其余错误一律抛出。
      **验证方式**：本机后端起在 8031（8020 被占用），用 vite 把该模块打成 Node 可执行产物，
      对**真实后端**跑了 45 项断言全部通过：五个函数的 HTTP 方法与路径（`GET/POST/PATCH
      /api/projects`、`?status=`）、请求体 camelCase 且不含 userId、响应字段与
      `relationsAvailability` 五类齐全、404 → null/undefined、422（含字段级 `details.errors`
      与服务端 `invalid_input`）、401 → `authentication_required`、网络不可达 →
      `network_error`，以及**换用户后看不到别人的项目**（证明请求头真的被后端采纳）。
      **vitest 尚未引入**（属 4.6），本项验证用临时 vite 产物完成，临时目录在仓库外并已删除；
      验证期间在开发库写入的临时数据已清理）
- [x] 4.4 把 `learning.ts` 改为按 `resolveSource(domain)` 分派到 mock 实现或 API 实现：
      `api` 模式下没有 API 实现的领域显式抛错，**不回落**到 mock；验证：vitest 用例断言
      「`api` 模式 + 未实现领域」抛出明确错误，且「`api` 模式 + 已实现领域」不会去读 mock 数据
      （第 4 组第 4 项已交付：`frontend/src/api/domain/learning.ts` 从「Mock 转发出口」改造成
      **统一数据源分派入口**。**架构**：全部 28 个导出函数都经由唯一的分派原语 `dispatch(domain,
      mockImpl, apiImpl?)`——先问 `resolveSource(domain)`，再决定走 `learning.mock.ts` 还是
      `learning.api.ts`；没有第二个分派点，因此"某个函数忘了判断数据源"不可能发生。
      **api 模式绝不回落 Mock**：某领域尚无 API 实现时抛 `ApiNotImplementedError`
      （`code = api_not_implemented`，带 `domain` 字段），而不是悄悄换成演示数据——
      否则会让人以为自己测的是真实后端。该错误与 `ApiRequestError` 一并从公共出口导出，
      上层不必 import 实现文件即可区分"还没接后端"与"后端报错"。
      **类型统一**：`relationsAvailability`（含 `RelationKind` / `RelationAvailability` /
      `RelationsAvailability`）提升到公共领域类型层 `src/domain/learning.ts`，成为
      `LearningProject` 的必填字段；Mock 的 5 个演示项目与 `createProject` 都带上它
      （Mock 五类关系都真的查得到，故一律 `available`），因此 Mock 与 API 返回同一种类型，
      **分派不会丢字段**。`ProjectDraft` / `ProjectPatch` 同样提到领域类型层，
      Mock 与 API 共用一份创建/更新输入契约（此前两边各定义一份），
      `hooks/use-learning-data.ts` 的更新入参也改为引用 `ProjectPatch`。
      **既有语义保持不变**：`getProject` 不存在返回 `null`、`updateProject` 不存在返回
      `undefined`，Mock 与 API 完全一致。
      **验证方式**：用本仓库已安装的 vite 把仓储层打成 Node 可执行产物（临时目录在仓库外），
      跑 5 组场景共 **254 项断言全部通过**：mock 模式 75 项（5 个演示项目均带
      `relationsAvailability`、28 个导出齐全、全程零网络请求）、api 模式 67 项
      （对**真实后端**（8031，8020 被占用）完成创建/列表/取回/更新，404 → `null` / `undefined`，
      请求带 `X-User-ID`，其余 23 个导出（9 个领域）逐一断言抛出 `ApiNotImplementedError`
      且**没有发出任何网络请求**）、hybrid 模式 41 项（projects 走 API、resources/tasks/
      studyPlan/profile 走 Mock，且 Mock 领域零网络请求）、hybrid 空领域列表 36 项
      （全部走 Mock）、hybrid 指定 `resources` 走 API 但该领域未实现 35 项
      （显式报错，其余领域仍走 Mock）。
      **vitest 尚未引入**（属 4.6）；验证期间在开发库写入的临时数据已清理，
      临时后端已停止）
- [x] 4.5 配置 Vite 代理把 `/api` 转发到 `http://localhost:8020`；前端从
      `localStorage['opentutor.user-id']` 取用户标识（缺省 `dev-user`）并随请求发出；
      验证：启动前后端后，浏览器中 `/api` 请求被代理到后端且请求头存在
      （第 4 组第 5 项已交付：`frontend/vite.config.ts` 增加 `server.proxy['/api']`，
      目标来自环境变量 `OT_API_TARGET`（默认 `http://127.0.0.1:8020`，与后端 `OT_PORT`
      默认值一致），`changeOrigin: true`，**不改写路径**（客户端 `/api/xxx` 与后端路由
      `/api/xxx` 同形，因此不需要 `rewrite`），**不引入跨域绕过**（前端永远请求同源
      `/api`，由开发服务器代转，后端不需要放开 CORS），**不硬编码生产地址**
      （默认值只指向本机回环，生产由反向代理承担同样职责）。
      **身份注入无需改代码**：4.3 的 `learning.api.ts` 已实现
      `getCurrentUserId()`——每次请求重新读 `localStorage['opentutor.user-id']`、
      trim 后为空则退回 `dev-user`，并由唯一的 `requestJson()` 入口统一带上
      `X-User-ID`；后端对缺失或空白的 `X-User-ID` 一律 401（`authentication_required`），
      不做迁就。**文档**：新增 `frontend/.env.example`（`OT_API_TARGET`、
      `VITE_OT_DATA_SOURCE`、`VITE_OT_HYBRID_DOMAINS` + 开发身份不是鉴权的警示），
      `docs/architecture/backend-foundation.md` 新增 §7.1（代理定义、前后端端口必须一致、
      三种数据源模式表、开发身份用法与「不是生产认证」的边界）。
      **验证方式（真实 HTTP + 真实浏览器，非配置检查）**：
      ① 脚本经 Vite 代理打 `/api/health` 返回 200 且响应头 `server: uvicorn`，
      与后端直连响应逐字节一致；
      ② 19 项断言全部通过（创建/列表/取回/更新、A/B 隔离——B 看不到 A 的项目、
      B 按 id 读 A 的项目得 404、B 改 A 的项目得 404 且 A 的数据未被改动、
      401（缺头与空白头两种）、404、422、405 的错误体都是统一契约 `{code,message}`）；
      ③ 浏览器（playwright）实测：请求头 `x-user-id` 随 localStorage 切换而变
      （`ot45-userA-45b` → `ot45-userB-45b`），项目列表随之从 1 个变 0 个；
      ④ 浏览器在 api 模式下经代理完成真实创建（POST 201 → 刷新后项目仍在，持久化生效）；
      ⑤ mock 模式整页零动态请求（仅静态资源），页面正常渲染；
      ⑥ hybrid 模式：projects 来自后端、resources/tasks 仍来自 Mock；
      ⑦ `OT_API_TARGET` 确实生效：指向 8031 而该端口无后端时代理返回 502，
      在 8031 起后端后同一代理返回 200。
      **验证期间写入开发库的临时数据已清理**（仅保留原有 `demo` 行），
      playwright 临时产物已删除；**vitest 尚未引入**（属 4.6））
- [x] 4.6 引入 vitest 到前端 devDependencies，并更新 `frontend/src/api/README.md` 与
      `frontend/src/api/domain/README.md`，写明三种数据源模式与推荐用法（第一阶段用
      `hybrid`，仅 `projects` 走 API）；验证：文档中的模式名与 `source.ts` 的取值完全一致
      （第 4 组第 6 项已交付：
      **依赖**：新增 `vitest@5.1.0`（devDependency），新增 `frontend/vitest.config.ts`
      （`environment: 'node'`、`include: ['src/**/*.test.ts']`、`restoreMocks` /
      `unstubEnvs` / `unstubGlobals` 全开）。**配置与 `vite.config.ts` 分开**：
      后者的 `server.proxy` 只对开发服务器有意义，测试不需要代理也不需要真起后端。
      **命令**：`npm run test`（= `vitest run`）、`npm run test:watch`。
      **用例**（**103** 个，全部离线运行）：
      `src/api/domain/source.test.ts`（32）覆盖模式/领域解析、大小写与空白容错、
      非法模式与非法领域名的报错（**报错信息里带上写错的那个取值**）、
      模块加载时解析与冻结（**加载后再改环境变量不生效**）；
      `src/api/domain/learning.test.ts`（32）覆盖 mock / api / hybrid 三种模式的分派、
      **API 模式绝不回落 Mock**（**23 个未实现领域逐个**断言抛 `ApiNotImplementedError`
      且零网络请求）、**导出清单与领域归属**（28 个导出的领域映射写成一张表逐个断言，
      新增导出未登记即失败）、Mock 写路径（新建插在列表最前、进度记 0 且
      `basis=estimated`、改名不产生新证据、任务完成只追加一条活动且重复提交不重复追加）、
      两种实现同形（404 语义与**含嵌套结构**的字段集合一致）；
      `src/api/domain/learning.api.test.ts`（39）覆盖请求形态（方法/路径/查询参数/请求体）、
      **用户身份注入**（每次请求重读 `localStorage`、空白退回 `dev-user`、
      首尾空白被裁剪、`localStorage` 不可用时退回缺省值）、**404 语义**（`null` / `undefined`）、
      **错误解析**（统一错误契约、422 字段级 details、缺 `code` 退回 `http_error`、
      缺 `message` 退回带状态码的兜底消息、错误体是合法 JSON 但不是对象、
      非 JSON 错误页只保留**至多 200 字符**的片段、网络不可达 `network_error` 并保留 `cause`、
      响应不合契约 `invalid_response`——顶层非对象、`progress` 非对象、`progress.percent`
      非数字、关系 id 列表非数组、列表元素非字符串、`relationsAvailability` 非对象）。
      **隔离**：HTTP 请求由 fetch 替身接管，`localStorage` 由内存实现替身，
      模块加载期配置由 `vi.resetModules()` + 动态 import 复现——**不依赖真实后端**。
      **文档**：两份 README 写明三种模式、十个领域名、第一阶段推荐
      `hybrid` + 仅 `projects`、以及"为什么不要用 `api` 档"；模式名与
      `source.ts` 的 `DATA_SOURCE_MODES` / `DATA_DOMAINS` 逐字一致
      （用例 `source.test.ts` 直接断言这两个常量，避免文档与实现漂移）。
      **Windows 已知坑（已规避）**：Node 的 ESM 缓存按 URL 区分大小写，工作目录
      盘符大小写与 Vite 的规范形式不一致时（Git Bash 下 `d:` vs `D:`），Vitest 会被
      加载成两个模块实例，报 `Vitest failed to find the runner` /
      `Cannot read properties of undefined (reading 'config')`。
      Vitest 4.1.12 与 5.1.0 都会复现，**与测试代码无关**。
      规避方式：`npm test` 改由 `frontend/scripts/run-tests.mjs` 启动，
      以**大写盘符**的绝对路径与工作目录运行 Vitest，两侧 URL 一致后模块实例唯一；
      非 Windows 平台原样启动）
      **覆盖率复审（第二轮）**：对 103 条用例做了一次对抗式覆盖审计（5 个维度并行找缺口 +
      每条发现单独反驳），确认 19 条真实缺口并全部补齐；其中 **16 条是测试缺口**
      （已补），**3 条是实现层缺陷**——按本组"不改业务逻辑"的约束，**未修改实现**，
      留作遗留问题交给验收决策：
      ① `source.ts` 的 `getHybridDomains()` 直接返回模块内部的**可变数组**，
      调用方 `push` 一下就能把某个领域从 `mock` 悄悄切成 `api`（`getDataSourceConfig()`
      反而是冻结副本，两者行为不一致）；
      ② `learning.api.ts` 的 `response.text()` 在 try/catch **之外**，读取响应体失败时
      会漏出原生 `TypeError` 而不是 `ApiRequestError`，与该模块"统一把失败转成
      `ApiRequestError`"的声明不符；
      ③ Mock 与 API 存在行为不对称：Mock 接受空/超长项目名而后端以 422 `invalid_input`
      拒绝；Mock 的 `progress.summary` 文案与后端不同，且改名后仍保留"项目刚创建"；
      列表排序不同（Mock = 数据集顺序，后端 = `created_at` 倒序）。
      **测试环境解耦**：`vitest.config.ts` 用 `test.env` 把 `VITE_OT_DATA_SOURCE` /
      `VITE_OT_HYBRID_DOMAINS` 固定为空串（= 未配置 ⇒ 默认 `mock`），
      避免开发机或 CI 上残留的环境变量让**收集阶段**整体失败。

### 4.6 收尾修复（覆盖率复审确认的三条实现缺陷）

第 4.6 项的对抗式覆盖审计留下三条**实现层缺陷**。本节记录它们的修复。

- [x] 缺陷 1：`source.ts` 的 `getHybridDomains()` 不再暴露模块内部的可变数组。
      模块级解析结果 `hybridDomains` 在加载时 `Object.freeze`，
      `getHybridDomains()` 返回的**就是**这一份冻结对象，
      `getDataSourceConfig()` 也复用同一份（不再另造副本）。
      验证：新增 3 条用例（`source.test.ts`，32 → 35）断言返回的列表被冻结、
      `push` / `splice` / 改 `length` 都抛 `TypeError`，且**分派结果不因调用方
      改动返回值而改变**
- [x] 缺陷 2：`learning.api.ts` 的 `response.text()` 移进 try/catch，读取响应体
      失败时转成 `ApiRequestError`（`status` 为 `0`、`code` 为 `network_error`），
      原始异常以 `cause` 保留，消息里带上真实 HTTP 状态码。
      `status` 取 `0`（而不是响应状态码）是有意为之：404 分支只吞 `status === 404`，
      因此"读不出响应体"不会被误判成"项目不存在"。
      验证：新增 3 条用例（`learning.api.test.ts`，39 → 45）断言抛的是
      `ApiRequestError` 而非原生 `TypeError`、`cause` 被保留、
      `getProject` / `updateProject` 不会把它当成 404 吞掉
- [x] 缺陷 3：Mock 与 API 的业务语义统一。**后端契约一个字都没改**，
      统一规则定义在前端领域层 `frontend/src/domain/project-rules.ts`
      （纯业务层，不含 HTTP 与错误类型），两种实现都调用它：
      ① **名称校验**：空白名称与超过 200 字符的名称都被拒绝，
      Mock 抛 `ApiRequestError`（422 `invalid_input` + `details.errors`），
      与后端响应体同形；API 模式仍由**后端**校验（客户端不做第二套判断，
      否则会盖掉服务端给出的字段级错误）；
      ② **进度摘要**：Mock 新建项目改用与后端**逐字一致**的
      「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」，
      不再出现「项目刚创建」这类与创建时间挂钩的措辞（改名后依然成立）；
      ③ **列表排序**：统一规则为「创建时间倒序、同一时间按 id 升序」，
      Mock 与 API 都按它排序。
      **注意**：后端服务层的排序是 `created_at DESC, id DESC`，
      与任务书要求的"同一时间按 id 升序"不同。因为**不得修改后端**，
      该差异在前端消化——API 客户端对返回的列表按统一规则重新排序，
      因此两种数据源给出同一个顺序。
      验证：新增 8 条用例（`learning.test.ts`，32 → 40）覆盖名称/学科标签校验、
      非法更新不改动原项目、摘要文案、两种数据源的顺序；
      另新增 `frontend/src/domain/project-rules.test.ts`（12 条）
      直接钉住纯规则（含"同一创建时间按 id 升序"这条后端不提供的次序）；
      `learning.api.test.ts` 另加 3 条排序用例
- [x] 收尾检查全部通过：`npm run test`（**132** 条，103 + 29 全通过）、
      `npm run typecheck`、`npm run lint`、`npm run build`、
      `openspec validate backend-foundation --strict`（`Change 'backend-foundation'
      is valid`）

### 4.6 收尾修复 · 第二轮对抗式复审

对第一轮修复做了一次对抗式复审（5 个维度并行找问题 + 每条发现独立反驳），
确认了 4 条真实问题，全部在本节修复；另有 1 条**超出本次授权范围**，只报告不改动。

- [x] 复审发现 ①：Mock 的 `updateProject` 用 `...patch` 展开，值为 `undefined`
      的键也会被复制过去（`{ status: undefined }` 会把状态抹成 `undefined`），
      而 API 实现只提交真正给了值的字段——**同一份输入，两种数据源结果不同**。
      修复：Mock 改为**逐字段赋值**（`patch.x !== undefined ? … : current.x`），
      不做展开。验证：新增 1 条用例断言 `status: undefined` 时状态保持原值
- [x] 复审发现 ②：后端的 422 有两种来源、形状不同——请求模型校验失败
      （pydantic）给的是 `{ type, loc, msg, input }`，领域层校验失败
      （`InvalidInput`）**根本没有 `details`**。Mock 给出的是
      `{ field, message }` 形状，与后端两者都不相同，"与后端响应体同形"的
      说法不成立，API 客户端也只是原样透传，两种数据源因此给出不同的错误体。
      修复（**后端一个字未改**）：把规范措辞收拢到前端领域层
      `frontend/src/domain/project-rules.ts`（`projectInputViolation` /
      `findProjectInputViolation`），API 客户端在**边界上把后端 422 翻译**成
      这套规范违规（`details.errors` 统一为 `{ field, message }`），
      Mock 直接用同一份。翻译不出来的（例如后端新增了前端还不知道的约束）
      **原样透传**，不臆造字段名。
      验证：新增 4 条用例（`learning.api.test.ts`）覆盖 pydantic 形状、
      领域层形状（无 details）、学科标签超长、认不出来的 422 原样透传；
      另加 1 条用例断言 **Mock 与 API 对同一份非法输入给出逐字相同的错误体**
- [x] 复审发现 ③：Mock 的**更新路径**只覆盖了"名称为空"，
      超长名称与超长学科标签在更新时零覆盖——把守卫删掉，测试仍然全绿。
      验证：新增 3 条用例（`learning.test.ts`）覆盖更新时的超长名称 /
      超长学科标签（422 `invalid_input`）与空白名称，断言**原项目未被改动**
- [x] 复审发现 ④：长度语义没有被钉住。现有用例里所有超长输入都不带空白，
      因此 `raw.length` 与 `trim().length` 永远相等，无法区分两条分支；
      而后端 pydantic 的 `max_length` 量的是**原始字符串**，前端必须同样按
      原始长度判断（"首尾带空白 + 裁剪后刚好 200"在原始长度 201 时必须被拒绝）。
      验证：新增 4 条用例（`project-rules.test.ts`）覆盖名称与学科标签的
      "带空白但原始长度超限 / 未超限"两种情形；另加 5 条用例覆盖
      `projectInputViolation` / `findProjectInputViolation` 两个查表函数
- [x] 第二轮收尾检查全部通过：`npm run test`（**152** 条全通过）、
      `npm run typecheck`、`npm run lint`、`npm run build`、
      `openspec validate backend-foundation --strict`（`Change 'backend-foundation'
      is valid`）
- [x] ~~**超出本次授权范围，只报告不改动**~~：`frontend/src/components/project/
      ProjectFormDialog.tsx` 里的 `NAME_MAX_LENGTH = 60` 与后端 / 领域层的
      200 不一致——比后端更严。经 API 或后端创建的 61–200 字符项目在编辑模式下
      会被这个本地闸门判为超长而无法保存（项目在 UI 中变成只读）。
      修复成本极低（改用 `PROJECT_NAME_MAX_LENGTH` / `checkProjectName`），
      但本次任务限定"不擅自修改无关页面、组件或 Hooks"，因此**留待验收决策**。
      另：仓库里有一个未跟踪的调试截图 `frontend/fix-5173-final.png`，
      提交前需要处理，避免被 `git add .` 顺手带进去。
      **→ 已在下一节「第四次定向修复」中按授权修掉并清理截图。**

- [x] 第三轮收尾检查全部通过：`npm run test`（**160** 条全通过）、
      `npm run typecheck`、`npm run lint`、`npm run build`、
      `openspec validate backend-foundation --strict`（`Change 'backend-foundation'
      is valid`）

### 4.6 收尾修复 · 第三轮对抗式复审

第二轮修复后又跑了一轮对抗式复审（5 个维度并行找问题 + 每条发现独立反驳，
共 26 条发现）。绝大多数被驳回或属于已知限制 / 设计取舍 / 超出授权范围，
**2 条成立且落在授权范围内**，都是缺陷 3「统一 Mock / API 业务语义」的漏网分叉；
其余见下面的「已知限制与超出范围项」。

- [x] 复审发现 ①：**长度口径不一致**——后端 pydantic 的 `max_length` 用 Python `len`，
      量的是 **Unicode 码点**；前端 `checkProjectName` / `checkProjectSubject` 用
      JS `String.length`，数的是 **UTF-16 码元**。对星平面字符（emoji）两者不同：
      150 个 emoji（150 码点 / 300 码元）后端放行、前端判为超长——
      **同一份输入在 Mock 与 API 下结论相反**，正是缺陷 3 要消除的那类分叉。
      修复：`frontend/src/domain/project-rules.ts` 新增私有辅助函数按**码点**计数
      （`[...value].length`），两处长度判断改用它。BMP 字符（汉字、字母、空格）
      下两种计数完全等价，因此既有行为不变。
      验证：新增 4 条用例（`project-rules.test.ts`）覆盖 200 个 emoji 合法、
      201 个 emoji 被拒、学科标签同样按码点计、码点与码元的差异本身；
      另加 2 条对拍用例（`learning.test.ts`）断言 201 个 emoji 的名称在 Mock 与 API 下
      给出**逐字相同**的错误体、150 个 emoji 在两种数据源下**都放行**
- [x] 复审发现 ②：**判定顺序与后端相反**——后端 HTTP 路径先过请求模型
      （按原始长度拦），再进领域层（裁剪后判空）；前端先判空、后判长。
      名称为 201 个空格时 Mock 报「项目名称不能为空」，后端报
      「项目名称不能超过 200 个字符」，Mock 与 API 的提示分叉。
      修复：`checkProjectName` 改为**先判原始长度 > 200、后判裁剪后为空**。
      空串长度 0，不触发超长分支，既有「空名 → 不能为空」断言不受影响。
      验证：新增 2 条用例（`project-rules.test.ts`）断言超长空白报「超长」、
      长度未超限的空白仍报「为空」

**已知限制与超出范围项**（本轮不修，如实记录）：

- Mock 的错误体**不是**后端的逐字形状（后端 pydantic 给 `{type, loc, msg, input}`，
  领域层给不出 `details`）。这是**有意设计**：前端领域层是规范措辞的唯一来源，
  API 客户端在边界上翻译，未知约束原样透传。见 `docs/architecture/backend-foundation.md` §5.2。
- 后端将来**新增**输入约束时，Mock 与 API 会再次分叉。假设性风险，已知限制。
- Mock **不校验** `status` 枚举：统一就得前端自造一句后端永远不会产出的措辞，
  反而制造新的分叉；且 TS 类型已挡住绝大多数路径。
- Mock 对**非字符串**入参抛原生 `TypeError`（不是 `ApiRequestError`）：TS 类型已挡，
  当前无调用方依赖 `error.code` 分支。
- `relationsAvailability` 在两种数据源下取值相反：对抗式 verifier 已驳回——
  该字段的语义是「该关系类型在本数据源是否已持久化」，Mock 确实持久化了五类关系，
  `available` 是事实正确的。
- `frontend/src/components/project/ProjectFormDialog.tsx` 的 `NAME_MAX_LENGTH = 60`
  与后端 / 领域层的 200 不一致（第三套上限、第三套措辞），且 `catch` 吞掉统一后的
  422 文案：属无关组件，**超出当时那次授权范围**，只报告不改动。
  **→ 已在下一节「第四次定向修复」中按新授权修掉。**

### 4.6 收尾修复 · 第四次定向修复（项目表单与后端契约不一致）

本轮只处理**项目表单**与后端契约不一致的问题，目标是
`frontend/src/components/project/ProjectFormDialog.tsx`。后端与 AgentScope 一字未改。

- [x] **移除表单内独立维护的 `NAME_MAX_LENGTH = 60`**：表单改为复用领域层
      `frontend/src/domain/project-rules.ts` 的 `checkProjectName()` 与
      `normalizeProjectName()`。规则的措辞（`项目名称不能为空` /
      `项目名称不能超过 200 个字符`）与长度上限（200，按 **Unicode 码点**计）
      因此与 Mock、API、后端**四处一致**，表单不再维护第三套上限与第三套措辞。
      之前 61～200 个字符的合法名称在表单里被判为超长，既不能创建也不能编辑保存。
- [x] **名称输入框不加 `maxLength`**：浏览器按 **UTF-16 码元**计数，
      与后端的码点口径不同；加上去浏览器会把 200 个 emoji 截成 100 个。
      长度校验只在领域层做一次。
- [x] **不再用空 `catch {}` 吞掉已知错误**：`src/api/domain/errors.ts` 新增
      `describeApiError(error)`——`ApiRequestError` 返回它自带的、面向人的措辞，
      其余异常返回 `null`；表单据此 `toast.error(describeApiError(error) ?? '保存失败，请重试')`。
      后端的 422 文案（如「项目名称不能为空」）不再被吞成一句「保存失败，请重试」。
      `describeApiError` 经公共出口 `@/api/domain/learning` 导出，组件仍只依赖
      公共出口，不碰内部模块。
- [x] **编辑目标不存在时给出可见反馈**：数据层把 404 映射成 `undefined`
      （"没有结果"），表单原先**静默 return**——用户点了保存却什么也没发生。
      现在给出与后端一致的提示「LearningProject 不存在」。
- [x] **创建与编辑两个入口共用同一套规则**：校验在 `handleSubmit` 里、
      位于创建 / 编辑分支**之前**，因此两个入口必然一致。
- [x] **新增组件级回归测试** `frontend/src/components/project/ProjectFormDialog.test.tsx`
      （11 条，jsdom 环境）：61 个字符的名称可以创建、200 个码点（emoji）可以创建、
      201 个码点被拒并给出统一提示、空白名称被拒、输入框没有 `maxlength`、
      编辑入口的同三条规则、已知 `ApiRequestError` 原样展示、
      未知异常落到通用提示、编辑目标不存在时可见反馈。
      为此引入 `jsdom` 与 `@testing-library/react` 两个 devDependency，
      `vitest.config.ts` 的 `include` 扩到 `src/**/*.test.tsx`。
      **已验证这些用例对旧实现确实会失败**（临时还原旧的 60 上限 → 7 条失败；
      临时还原空 `catch {}` 与静默 return → 2 条失败）。
- [x] **清理本轮产生的调试截图**：删除未跟踪的 `frontend/fix-5173-final.png`
      （1280×720 的浏览器截图），未动其他用户文件。
- [x] 第四次收尾检查全部通过：`npm run test`（**171** 条全通过）、
      `npm run typecheck`、`npm run lint`、`npm run build`、
      `openspec validate backend-foundation --strict`（`Change 'backend-foundation'
      is valid`）

### 4.6 收尾修复 · 第四次定向修复的复审补强

对第四次定向修复做了一轮对抗式复审（多视角 finder + 反驳 verifier），
下面几条是复审后**确实成立**、并已修掉的问题。后端与 AgentScope 依然一字未改。

- [x] **`describeApiError` 不再原样展示两类不该上界的措辞**：
      - `http_error`：`message` 里嵌了最多 200 字的**原始响应体**（代理可能返回
        HTML 错误页）。现在只给状态码：`请求失败（HTTP 502），请重试。`。
      - `invalid_response`：`message` 是开发者口径（「后端响应不符合契约：
        progress.basis 取值非法」），会泄露内部字段名、用户也无从处理。
        现在返回 `null`，交给调用方落一句通用提示并留痕。
      这两类错误此前**从未**上过界面（空 `catch {}` 把一切都吞了），
      现在是第一次，因此必须先把它们的措辞收敛。
- [x] **保存成功但调用方回调抛错，不再弹一句「保存失败」**：回调的错误原本会
      被 `try` 一起接住，用户会同时看到「项目已创建」和「保存失败」两条互相
      矛盾的提示。回调现在由独立的 `notifySuccess()` 调用，错误就地
      `console.error` 记录、不往上抛。
- [x] **兜底提示必须留痕**：未知异常走通用提示时同时 `console.error`，
      否则线上出问题既没有提示也没有日志，无从定位。
- [x] **补上成功路径与编辑初始态的断言**：之前 11 条用例全部只盯失败路径，
      **创建成功的分支整段删掉也依然全绿**（已用变异验证）。现在新增
      「保存成功后的可见反馈」「编辑入口的初始状态」两组用例，并让创建成功
      那条走**真实的提交按钮点击**（此前一律 `fireEvent.submit(form)`，
      绕开了按钮，按钮的 `type="submit"` 接线断了也不会被发现）。
- [x] **新增 `describeApiError` 的行为测试**（`learning.test.ts`）：已知错误原样透传、
      非 `ApiRequestError` → `null`、空 `message` → `null`、`http_error` 只给状态码、
      `invalid_response` → `null`；并加一条反向护栏——登记在
      `NON_DISPATCH_EXPORTS` 里的名字必须真的被导出，且不能同时出现在取数清单里。
- [x] **依赖版本改为精确锁定**（与仓库既有约定一致）：`@testing-library/react`
      `16.3.3`、`jsdom` `29.1.1`、`vitest` `5.1.0`，并显式声明 peer
      `@testing-library/dom` `10.4.2`；`package-lock.json` 已同步。
- [x] **复审第二轮：补上 `http_error` 无状态码时的兜底覆盖**。原先那条用例
      名叫「http_error 且没有状态码」，实际构造的却是 `network_error`——
      `describeApiError` 的 `status <= 0` 分支**零覆盖**（实测：把该分支改成
      无条件输出状态码，184 条用例依然全绿）。现在拆成两条：`network_error`
      原样透传、`http_error` 且 `status` 为 0 时给「请求失败，请重试。」
      （不说「HTTP 0」）。已用变异验证该分支现在真的会红。
- [x] **复审第二轮：公共出口的契约说明与实现对齐**。`learning.ts` 上
      `describeApiError` 的 JSDoc 原先写「返回 `null` 的情形是代码缺陷或第三方库
      抛出的异常」，遗漏了**已知**错误 `invalid_response` 同样返回 `null`，
      也没提 `http_error` 不原样返回 `message`。组件只允许从公共出口取数，
      只读这份注释的人会被误导。现在与 `errors.ts` 的实际策略逐条对齐。
- [x] **复审第三轮：`describeApiError` 的契约说明与实现逐条对齐**。
      终检发现两处**文档比实现宽松**（行为无缺陷，说法有偏差）：
      - 公共出口 `learning.ts` 的 JSDoc 写「返回 `null` 的情形有**三类**」，
        但第三条 bullet 自己声明 `http_error` **不**返回 `null`——真正的第三类
        是「已知错误但 `message` 为空」。现在三类分别是：非 `ApiRequestError`、
        `invalid_response`、消息为空；`http_error` 移出该列表，单列一段说明
        它**不返回 `null` 但也不原样展示**。
      - `errors.ts` 与三份文档都把 `http_error` 说成「只保留状态码」，而实现
        在 `status <= 0` 时退化成一句**不带状态码**的提示（「请求失败，请重试。」，
        宁可少说也不对用户说「HTTP 0」）。现在四处措辞都补上了这个兜底，
        并补上「已知错误但消息为空 → `null`」这一类。
- [x] 第六次收尾检查全部通过：`npm run test`（**185** 条全通过）、
      `npm run typecheck`、`npm run lint`、`npm run build`、
      `openspec validate backend-foundation --strict`（`Change 'backend-foundation'
      is valid`）

## 5. 跨组集成验证

- [x] 5.1 端到端跑通 `hybrid` 模式：后端起在 8020，前端以
      `VITE_OT_DATA_SOURCE=hybrid VITE_OT_HYBRID_DOMAINS=projects` 启动，在浏览器中打开项目
      列表页，确认列表来自后端（初始为空），新建一个项目后刷新页面该项目仍在（持久化生效）；
      验证：用 playwright 实际执行并留存截图
      交付记录（2026-11-13）：断言 `hyb-1` ~ `hyb-7`、`api-1` ~ `api-13`（脚本
      `assert-hybrid.js` / `assert-api.js`，共 30 条）——初始列表逐字「共 0 个项目」且
      显示空态、界面新建项目后跳转到详情页、硬刷新后项目仍在、列表变「共 1 个项目」。
      截图：`hybrid-06-projects-empty.png`、`hybrid-07-project-detail-mixed.png`、
      `hybrid-08-projects-created.png`、`api-07-projects-empty.png`、
      `api-08-project-detail.png`、`api-09-projects-one.png`。
      逐条清单见 `.scratch/group5-integration/verification-log.md`。
- [x] 5.2 验证用户隔离在前端可见：切换 `localStorage['opentutor.user-id']` 为另一个用户后
      刷新，项目列表变回为空；验证：用 playwright 实际执行并留存截图
      交付记录（2026-11-13）：断言 `hyb-8` / `hyb-9`、`api-12` / `api-13`（共 4 条）——
      切到用户 B 后列表逐字「共 0 个项目」，切回用户 A 后仍是「共 1 个项目」，双向验证。
      另有一条**反向**证据：探针用 `X-User-ID: g5-probe` 创建的项目，在另一个身份下访问
      详情页时显示「项目不存在 / 未找到该项目 / 链接指向的项目不在当前数据集中」，
      隔离在页面层同样生效。截图：`hybrid-09-user-isolated.png`、`api-10-user-isolated.png`。
      已知限制（不修，见 5.7）：**React Query 的 queryKey 不含用户维度**，身份在**不刷新
      页面**时切换不会重新取数，会短暂显示上一个用户的数据。
- [x] 5.3 验证演示数据标注未受影响：切回 `VITE_OT_DATA_SOURCE=mock` 后，资源与知识结构页
      仍把 `mock` 证据来源显示为「演示数据」，且后端返回的进度从不显示为「演示数据」；
      验证：浏览器中分别检查两种模式下的标签文案
      交付记录（2026-11-13）：mock 模式 41 条断言（`assert-mock.js`）逐字比对——
      `/projects`「共 5 个项目」+ 5 张卡片、`/library`「共 12 个资源 · 演示数据」、
      `/knowledge` 描述逐字「章节 → 知识节点 → 前置关系。掌握度必须能追溯到具体证据，
      演示数据会明确标注。」且 5 个节点证据来源逐个为「演示数据」、工作台 4 个统计块 +
      3 张进行中卡片、项目详情 5 个页签（概览 / 任务 / 资源 / 评估 / 知识）。
      api 模式则断言 15 条路由**全部**不含「演示数据」与「暂无数据」
      （`api-20` ~ `api-24`，75 条）。截图：`mock-02` ~ `mock-11`、`api-07` ~ `api-11`。

### 5.4 阶段 B 浏览器验收记录（2026-11-13）

用 playwright 实跑三种模式，每种模式留有截图与逐条断言（截图见
`.scratch/group5-integration/screenshots/`）：

| 模式 | 关键断言 | 结果 |
| --- | --- | --- |
| hybrid | 初始列表「共 0 个项目」+ 空态；界面新建项目 `POST /api/projects → 201`；列表「共 1 个项目」；硬刷新仍「共 1 个项目」 | 通过 |
| hybrid | 切到 `g5-user-b` → 「共 0 个项目」；切回 `g5-user-a` → 「共 1 个项目」；他人直接访问项目详情 → 「未找到该项目」且不出现项目名 | 通过 |
| hybrid | `/library`「共 12 个资源 · 演示数据」、`/knowledge` 证据来源「演示数据」；项目详情「0 条证据 · 系统估算」，页面无「演示数据」字样 | 通过 |
| api | 14 条路由**每条**都渲染 `query-error-state`，标题逐字为「该领域尚未接入真实后端，当前无法提供数据。」；无「暂无数据」、无空列表伪装、无「演示数据」 | 通过 |
| api | 已接入的 `projects` 领域照常出数（「共 1 个项目」），未接入领域逐个标注（徽标「部分数据不可用」） | 通过 |
| mock | 首页 4 个统计块、`/projects`「共 5 个项目」、`/library`「共 12 个资源 · 演示数据」、`/knowledge` 12 个节点证据来源「演示数据」；无任何「未能载入」 | 通过 |
| mock | `/knowledge` 页面描述逐字为「章节 → 知识节点 → 前置关系。掌握度必须能追溯到具体证据，演示数据会明确标注。」；`/library`、`/projects`、工作台的关键文案与统计数字逐字比对无变化 | 通过 |
| api（后端不可达） | 把 `OT_API_TARGET` 指向拒绝连接的端口后，`/projects` 渲染 `query-error-state`「请求失败（HTTP 502），请重试。」并带「重试」按钮；来源标注为「部分数据不可用 项目：未能载入 · 任务：尚未接入后端 · 活动：尚未接入后端。」；无「暂无数据」、无空列表伪装、无「演示数据」 | 通过 |

最后一行专门覆盖阶段 A 四态中的 **`error`（未能载入）**：它与 `not-implemented`
（尚未接入后端）在浏览器里是**两种不同的呈现**——前者给「重试」入口，后者不给。
这一态此前只在单元测试里出现过，本轮补上了浏览器实际证据
（`screenshots/error-01-projects-load-failed.png`）。

验收过程中发现并修掉两处真实缺陷（详见交付报告）：

- `KnowledgePage` / `ResourceDetailPage` 把 TanStack Query 的 `isError`（**布尔**）
  当成 `error`（异常）传下去，导致健康领域被标成「未能载入」，mock 模式凭空出现
  错误提示；
- `resolveDomainDisplayState` 只排除了 `undefined`/`null`，布尔 `false` 仍会被判为错误。
  现已显式排除布尔值，并把 `QueryErrorState` / `SourceNotice` 的 `error` prop
  从 `unknown` 收窄为 `Error | null`，让同类误用在编译期暴露。

测试数据已清理：`backend/var/opentutor.db` 中本次创建的项目行已删除，预置的
`demo` 行保留原样；`backend/` 与 `agentscope/` 零改动。

证据存放说明：截图与探针脚本放在 `.scratch/group5-integration/`（`screenshots/`、
`*.js`、`*.log` 已被 `.gitignore` 排除），因此它们是**本地工作区证据**，
不随仓库提交；上表的断言结论已完整写入本小节，作为可追溯记录。

### 5.5 阶段 B 第二轮：断言化复核与证据补齐（2026-11-13）

第一轮的验证脚本只有「采集」没有「断言」——结论是人读输出后写进上表的。
第二轮把验证改成**脚本自带断言**：任一条不成立就 `throw`，playwright-cli 以
非零退出码结束。逐条清单见 `.scratch/group5-integration/verification-log.md`
（Markdown 票据，随仓库提交）。

断言脚本位于 `.scratch/group5-integration/`（不入库）：
`assert-api.js` / `assert-hybrid.js` / `assert-mock.js` / `assert-error.js`。

| 模式 | 配置 | 断言条数 | 失败 | 覆盖 |
| --- | --- | --- | --- | --- |
| api | `OT_API_TARGET=…:8020`（后端可达） | 94 | 0 | 界面创建项目 → 硬刷新持久化 → 双向用户隔离 → 工作台跨领域表现 → 15 条路由 × 5 类断言（75 条） |
| hybrid | `VITE_OT_HYBRID_DOMAINS=projects` | 25 | 0 | 创建 / 持久化 / 隔离 → `/library`、`/knowledge` 逐字文案与来源标注 → 详情页（含证据来源标注）与工作台 |
| mock | `VITE_OT_DATA_SOURCE=mock` | 41 | 0 | 列表与工作台逐字基线 + 项目详情 5 个页签（概览 / 任务 / 资源 / 评估 / 知识） |
| api（后端不可达） | `OT_API_TARGET=…:8021`（无服务） | 27 | 0 | 「这次请求失败」与「尚未接入后端」两种呈现的区分 |

补齐的证据缺口（第一轮只有数值、没有页面级截图，或根本没访问过）：

- hybrid 的 `/library`、`/knowledge` 页面级截图（`hybrid-10-library.png`、
  `hybrid-11-knowledge.png`）——第一轮只采集了资源数与来源标注；
- mock 模式的**项目详情页**（`mock-07` ~ `mock-11`）——第一轮的 mock 探针
  根本没访问过详情路由，而详情页正是本轮改动最多的页面；
- mock 模式的详情页逐字基线重跑（`mock-20` ~ `mock-41`）。

更正：第一轮记录的「请求失败（HTTP 502）」在本轮实测为 **HTTP 500**
（vite 代理连不上上游时返回 500）。断言已按实测固定为
「请求失败（HTTP 500），请重试。」。

第二轮发现并修掉的两处真实缺陷（比第一轮的两处更贴近核心机制）：

- **工作台的跨领域遮挡**（`frontend/src/pages/workbench/WorkbenchPage.tsx`）：
  「正在学习什么」卡片展示的是**项目的真实数据**，但错误条件写成
  `projectsError || tasksError`——任务领域尚未接入后端时，整张卡片被替换成
  「该领域尚未接入真实后端」，**真实数据被抹掉**。改为只看项目领域的取数结果；
  任务数取不到时显示「—」（没查到 ≠ 实测为 0）。
  回归测试：`frontend/src/pages/workbench/WorkbenchPage.test.tsx`（4 条）。
- **详情页两种失败措辞不分**（`frontend/src/pages/projects/project-sections.tsx`）：
  概览的派生统计块对所有失败一律写「数据未能载入，暂时无法统计。」，与同页
  证据区块的「该领域尚未接入真实后端」互相矛盾——同一个页面对同一个领域给出
  两个诊断。抽出 `frontend/src/components/common/unavailable-text.ts`，
  按 `ApiNotImplementedError` 分派措辞。
  回归测试：`frontend/src/components/common/unavailable-text.test.ts`（4 条）。

两处修复共同的效果：某个领域取不到数，既不会**抹掉别的领域的真实数据**，
也不会把「这个领域没有接口」说成「这次没取到」。

第二轮结束后的检查（均实际执行）：

- `npm test` → 11 个测试文件、233 条用例全部通过；
- `npm run typecheck` → 无输出；
- `npm run lint` → 无输出；
- `backend/` 与 `agentscope/` 零改动；`backend/var/opentutor.db` 只剩预置
  `demo` 行，本轮创建的项目行已删除。

### 5.6 阶段 B 第三轮：终检重跑与票据修正（2026-11-13）

第三轮不再改代码，只做两件事：**在同一份最终代码上重跑全部四套断言**，
以及**修正票据里与实测矛盾的旧数据**。

- 四套断言在最终代码状态上依次重跑，结果：api 94/0、hybrid 25/0、mock 41/0、
  api（后端不可达）27/0，**合计 187 条断言，零失败**。
- hybrid 新增 3 条断言（`hyb-23` ~ `hyb-25`）：详情页不得出现「演示数据」
  （项目数据来自后端）、详情页须含证据来源标注「条证据 · 系统估算」、详情页须含证据条数。
  其中 `hyb-24` 的措辞是按浏览器实测文案确定的——原先按推测写成「已记录」，
  实际页面写的是「0 条证据 · 系统估算」。
- 票据修正：`verification-log.md` 末尾的「api 模式逐路由明细」表原先是**修复前**
  的数据（15 条路由全部标着「演示数据 / 暂无数据 / 空列表 = 是」），
  与第二轮的通过结论自相矛盾；已用第三轮 `assert-api.js` 返回的 `perRoute`
  字段整体重写，现在 15 条路由的「演示数据 / 暂无数据 / 空列表」三列全为「否」，
  `/` 与 `/projects` 各保留 1 张真实项目卡片。
- 顺带修正票据里失效的引用：原先指向 `results/api.json`（该文件已按仓库
  `.gitignore` 约定删除），改为直接转写脚本返回的 `perRoute`。

第三轮结束后的检查（均实际执行）：

- `npm test` → 11 个测试文件、233 条用例全部通过；
- `npm run typecheck` → 无输出；
- `npm run lint` → 无输出；
- `git diff --stat -- backend/ agentscope/` → 空；
- `backend/var/opentutor.db` 只剩预置 `demo` 行；
- `frontend/.env.local` 还原为 `OT_API_TARGET=http://127.0.0.1:8020` +
  `VITE_OT_DATA_SOURCE=mock`。

### 5.7 遗留问题清单（阶段 C 记录，不在本组修复）

以下六项是阶段 B 验收过程中**确认存在、但本组不修**的问题。逐项记录
「问题是什么 / 是否影响当前产品 / 是否需要后续处理 / 建议安排在哪个阶段」，
供后续分组排期参考。本组收口不以这些问题为阻塞项。

#### 5.7.1 hybrid 下 Mock ID 与后端 UUID 不相交（**风险，需明确记录**）

- **问题是什么**：两套 id 空间**完全不相交**——
  - 演示数据的项目 id 是 `p-linear-algebra` / `p-ml-basics` / `p-tsdb` /
    `p-academic-writing` / `p-k8s-ops`（Mock 运行时新建的项目是 `p-local-<n>`），
    见 `frontend/src/mock/learning-data.ts`；
  - 后端项目 id 是 `str(uuid.uuid4())`，见 `backend/app/models/learning_project.py`。
  - hybrid 模式下 `projects` 领域走真实后端，而任务 / 资源 / 评估 / 活动仍走
    Mock；Mock 的这些实体按 `projectId` / `projectIds` 关联 `p-*` 项目。
    于是**真实项目（UUID）的详情页子页签里，演示数据一条都关联不上**——
    演示数据成了孤儿。
- **是否影响当前产品**：**影响，且不止"显示不出来"。** hybrid 下真实项目
  （UUID）的详情页有四处可见后果：
  1. **空列表**：「任务 / 关联资源 / 评估记录 / 知识点」页签恒为空列表
     （**不是错误态**），演示数据不再出现。用户**无法区分**"真的没有关联"与
     "关联不上"——这是本项的核心风险。
  2. **错误的完成断言**（本轮核实补记，初稿漏记）：任务统计块在"查询成功但
     0 条"时走 `pendingTasks > 0 ? … : '任务已全部完成'` 这一支，显示
     **`0/0` + 「任务已全部完成」**，下一步提示写「本项目的任务都已完成，
     可以复盘评估记录。」；任务页 4 个统计块显示 0 / 0 / 0 / **0 分钟**，
     导航页签计数全为 0。这与项目 CLAUDE.md「**没查到 ≠ 实测为 0**」的原则
     直接相悖——用户拿到的是与事实相反的结论。
  3. **连来源标注都没有**：任务 / 资源 / 知识三个页签**根本没有** `SourceNotice`
     （`project-sections.tsx` 全文只有一处 `SourceNotice` 使用）；评估页签的
     `SourceNotice` 排在空态 `return` **之后**，因此"还没有评估记录"页签上
     也不渲染任何「演示数据」徽标。用户既看到空态，又无从知道这是演示数据
     过滤失败的结果。
  4. **暴露内部 id**：`/library` 的资源卡「归属项目」在 hybrid 下找不到 UUID
     对应的项目名，会**回退显示原始 id**（如 `p-linear-algebra`）。

  阶段 B 的 hybrid 断言正是在这个状态下通过的（`hyb-23` ~ `hyb-25` 断言的正是
  "详情页不出现『演示数据』"），因此断言通过**不等于**该问题不存在。
  根因是 hybrid 的分派单位是**领域**而不是**项目**：只有 `projects` 走 API，
  `resources` / `knowledge` / `tasks` / `assessments` / `activities` 仍走 Mock，
  而 Mock 的归属字段按 `p-*` 项目 id 写死；仓库里**没有任何** mock ↔ 后端 id 映射实现
  （全仓检索 `mock_id` / `id_map` / `external_id` 零命中）。
  该误报**只在 hybrid 下出现**：纯 mock 模式下 mock 项目自带任务，"全部完成"为真；
  全量 api 模式下 `tasks` 领域抛 `ApiNotImplementedError`，走错误态显示
  「该领域尚未接入真实后端」，不会误报。
- **是否需要后续处理**：**需要**。在子领域接入后端之前，至少要让 Mock 数据能按
  真实项目 id 关联（把真实 id 写进 Mock 的关联字段，或按当前项目动态生成），
  否则 hybrid 的子页签在用户看来永远是空的，且会持续给出"任务已全部完成"的
  错误结论。
- **建议安排在哪个阶段**：与「资源 / 任务 / 评估的后端表与 API」同一组
  （第 6 组或之后第一个领域接入时）处理。**在此之前有一个成本更低的最小修法**：
  不引入 mock ↔ 真实 id 映射表，而是让 hybrid 下**项目级的非 projects 领域**
  显示「该领域尚未接入真实后端」而不是空态——即把"按领域分派"这一事实
  在项目详情页上也如实呈现出来。这条修法改动只在 `frontend/src/pages/`，
  建议在第 6 组开工前先做掉，让 hybrid 不再输出错误结论。

#### 5.7.2 查询键缺少用户维度（**风险，需明确记录**）

- **问题是什么**：`frontend/src/hooks/use-learning-data.ts` 的 `learningKeys` 里
  `projects: ['learning', 'projects']`、`resources: ['learning', 'resources']`、
  `tasks: ['learning', 'tasks']` 等**不含用户标识**；配合
  `LOCAL_STALE_TIME = Number.POSITIVE_INFINITY`（缓存永不过期），
  React Query 在**不刷新页面**时切换 `localStorage['opentutor.user-id']`
  **不会重新取数**，会继续显示上一个用户的数据。
- **是否影响当前产品**：**影响用户体验，不影响数据安全。** 后端隔离本身是有效的
  ——阶段 B 的 `hyb-8` / `hyb-9` / `api-12` / `api-13` 都是**带页面导航**切换身份的，
  因此全部通过；漏掉的只是"不导航、直接改 localStorage"这条路径。
  这是**前端缓存层**的问题，不是后端隔离的问题。
  暴露窗口是「同一会话内改写 localStorage 而**不刷新页面**」——整页刷新会重建
  `QueryClient`，重新取数时就拿到新身份的数据。
  **影响范围比字面窄**：`API_BACKED_DOMAINS` 目前只有 `projects`，其余领域在
  api / hybrid 模式下一律抛 `ApiNotImplementedError`（永远进不了缓存），
  mock 模式的数据本身与用户无关——因此**今天真正可能跨用户串号展示的只有
  `projects` 领域**（列表 + 详情）。风险随真实鉴权与多用户接入放大。
- **是否需要后续处理**：**需要**。一旦接入真正的登录态，"换账号"就是常态操作，
  必须在接入登录态之前修掉。
- **建议安排在哪个阶段**：第 6 组（身份与鉴权）。修法二选一：把用户 id 纳入
  `queryKey`，或在身份变化时 `queryClient.clear()`。

#### 5.7.3 后端没有 DELETE 端点

- **问题是什么**：后端已实现的 HTTP 端点一共 **5** 条——`POST /api/projects`、
  `GET /api/projects`、`GET /api/projects/{project_id}`、
  `PATCH /api/projects/{project_id}`、`GET /api/health`；**没有 `DELETE`**，
  也没有 `PUT`（写操作有 POST 与 PATCH 两条）。用户无法删除自己创建的项目；
  阶段 B 的测试数据也只能靠直接操作 SQLite 清理。业务表同样只有
  `learning_projects` 一张（资源 / 知识 / 任务 / 评估 / 证据的表都不在本阶段）。
- **是否影响当前产品**：**目前不阻塞**（数据量还到不了"必须清理"的规模），
  但"删除项目"是迟早要有的基础操作；每次验证都手工清库也会掩盖真实问题
  （例如外键残留、级联行为）。
- **是否需要后续处理**：**需要**。
- **建议安排在哪个阶段**：第 6 或第 7 组（项目 CRUD 补全），
  与前端的项目列表删除入口一起做。

#### 5.7.4 `X-User-ID` 是开发开关，不是鉴权

- **问题是什么**：见架构文档 §10。请求头没有任何密码学保证，任何人都能伪造身份
  读写他人的项目。当前的"多用户"只是**数据隔离**，不是**权限**。
  身份解析集中在唯一入口 `backend/app/core/identity.py` 的 `get_current_user_id`
  （设计依据 design.md D3：将来换 JWT / 会话时只替换这一个实现），缺失或空白
  `X-User-ID` 一律 401 `authentication_required`（**仅对四条业务路由成立**，
  `GET /api/health` 不要求身份）；归属用户由服务端从身份解析结果填充，
  客户端提交的 `userId` / `user_id` 被**忽略**——机制是 pydantic 的默认
  `extra='ignore'`，属**静默丢弃**而非 422 拒绝（后端有测试覆盖）。
  也就是说：数据隔离成立，**权限**不成立。
  另有一条尚未打通的隐患：上游 agentscope 自带的 web_ui 客户端也自行注入
  `X-User-ID`，与 OpenTutor 前端是**两条独立的身份注入路径**。当前 `backend/`
  未挂载任何 sub_app（`create_app` 的 `sub_apps` 参数未传），所以两者尚未
  产生冲突；但接入 AgentScope 子应用时会出现第二套实现，需要统一收敛到
  `app/core/identity.py`。
- **是否影响当前产品**：**不阻塞开发期联调**，但决定了该后端**不能对外暴露**。
- **是否需要后续处理**：**需要**（接入登录态时替换后端的身份解析点）。
- **建议安排在哪个阶段**：第 6 组（身份与鉴权）。

#### 5.7.5 Mock / API 仍存在的分叉族

- **问题是什么**：五条残余分叉：
  1. **Mock 不校验 `status` 枚举**——后端 pydantic 用 `ProjectStatus`（`active` /
     `paused` / `completed`）校验，Mock 直接 `draft.status ?? 'active'` 存下；
     非法值在 Mock 下被接受、在 API 下被 422 拒绝（`type: 'enum'`）。
  2. **非字符串入参抛原生 `TypeError`**——`name` / `subject` 不是字符串时，
     Mock 走 `[...value].length` / `raw.trim()` 抛原生 `TypeError`，API 侧是
     pydantic 的 422 `invalid_input`。
  3. **显式 `null` 的语义相反**——Mock 的 `updateProject` 对 `patch.name === null`
     同样送进名称校验，抛 `TypeError`；后端 `name: str | None = None` 把显式
     `null` 当作「不提供」，保留旧值。
  4. **目标 / 描述只有客户端上限**——表单里的 `GOAL_MAX_LENGTH = 200` /
     `DESCRIPTION_MAX_LENGTH = 500` 是纯前端规则，后端 `goal: str = ""` /
     `description: str = ""` 没有对应约束；且 `maxLength` 按 UTF-16 码元计数，
     比后端更严（emoji 会被提前截断）。这是同一产品内**第三套长度口径**
     （名称按码点、目标/描述按码元），且 Mock / API 两条路径都受它影响。
  5. **未识别的 422 是「一有一无」，不是「形状不同」**——`learning.api.ts` 的
     `kindFromValidationType` 只认 `string_too_long` / `string_too_short`，
     `enum` / `string_type` 落到 `null` → 走「原样透传」，API 路径最终保留
     pydantic 原始 `details`；Mock 路径对同一类输入**根本不产生错误体**
     （无错通过）。只有已覆盖的违规（名称空 / 超长、学科超长）才存在
     「翻译后两侧逐字一致」的情形（有对拍断言）。
  6. **后端将来新增约束时 Mock 不会自动跟上**（未知 422 按设计原样透传，
     不臆造字段名）。
- **是否影响当前产品**：**目前不影响**。TypeScript 类型挡住了绝大多数路径，
  项目表单用固定下拉框与受控输入，正常产品使用碰不到；这是"同一份输入在两种
  数据源下结论相反"这一类问题的残余面。第 1 条的现实表现比"显示未知状态"更轻：
  `projectStatusLabels` 是 `Record<ProjectStatus, string>`，非法键取值
  `undefined`，`ProjectCard.tsx` 渲染出来是**一个空标签（空徽章）**，不是
  「未知状态」文案。第 4 条（目标 / 描述上限）严格说不是 Mock/API 分叉，
  而是**前端比后端更严**的第三套口径——同一产品内名称按码点、目标 / 描述按码元，
  两处上限数值也只有前端有。
- **是否需要后续处理**：**部分需要**。第 1、2、3 条可在后端新增字段 / 枚举时
  一并补齐（或选择"在 Mock 里显式拒绝非法 status"来对齐）；第 4 条需要与后端
  约束对齐后再定（改后端约束属 `backend/` 改动，须另开 OpenSpec）；第 5 条要
  真正逐字一致，得扩充 `kindFromValidationType` 支持 `enum` / `string_type`，
  或调整后端错误体契约——同样属于 `backend/` 改动；第 6 条是**设计取舍**，
  靠每次新增后端约束时同步 Mock 来兜，不单独立项。
- **建议安排在哪个阶段**：随对应领域的后端接入（第 6 组起）逐条收敛；
  第 4、5 条需要 `backend/` 改动，须走独立的 OpenSpec 变更。

#### 5.7.6 后端列表不分页 / `status` 过滤只支持单值 / PostgreSQL 未真实验证

- **问题是什么**：架构文档 §10 已记录的三条限制：`GET /api/projects` 一次返回
  当前用户的全部项目（不分页）、`?status=` 只支持单值、PostgreSQL 路径
  **只在连接串与配置层面预留，从未真实运行验证**。
- **是否影响当前产品**：前两条在当前数据量与视图需求下无影响；
  **PostgreSQL 未验证是上线前的硬前提**——所有迁移与约束场景目前只在 SQLite 上跑过。
- **是否需要后续处理**：**需要**，但触发条件明确。
- **建议安排在哪个阶段**：数据量变大（几百个以上）或需要多状态视图时再引入；
  PostgreSQL 单独安排一次上线前验证（不必挤进第 6 组）。

### 5.8 阶段 C 收口记录（2026-11-13）

阶段 C 只做**文档收口**，不改业务代码：

- **OpenSpec**：5.1 / 5.2 / 5.3 补齐交付记录与证据指向；5.5 的 hybrid 断言条数
  22 → 25；新增 5.6（终检重跑与票据修正）、5.7（遗留问题清单）、5.8（本小节）。
- **API README**（`frontend/src/api/README.md`）：更新测试数量
  （`api/domain/` 144 条 / 前端合计 233 条，新增分位置表）；新增
  「来源标注与错误处理机制」一节——按领域判定来源的两级机制、四态显示状态、
  三态渲染与跨领域隔离；补 Windows 大写盘符注意事项。
- **Domain README**（`frontend/src/api/domain/README.md`）：新增
  「Mock / API 分派规则与领域可用性」一节——唯一分派点 `dispatch()`、
  模块加载时冻结的语义、`domainAvailability` 三档判定与 `API_BACKED_DOMAINS`
  的登记义务、可用性与显示状态的区别（错误优先、布尔不算错误）。
- **架构文档**（`docs/architecture/backend-foundation.md` §7.1）：新增
  「来源判定：按**领域**判，不是按页面判」与「错误状态与三态渲染」两小节。
- **验证票据**：`.scratch/group5-integration/verification-log.md` 保留（随仓库提交）。

阶段 C 另跑了一轮**对抗式核实**：6 个独立 agent 各领一个维度去查证 5.7 六项
（hybrid mock-id / querykey-user / domain-availability / backend-routes /
auth-identity / mock-api-split），只读取证、不改代码；每条发现再派一个**专门
反驳**的 verifier 去尝试推翻它（默认不确定即判"不成立"）。共 12 个 agent、
零错误。

**6 份核实结论与本记录的独立取证一致，6 个反驳结论全部 `real: True`——
没有一条被推翻**，但收紧了若干措辞，并补出三处初稿漏记的事实：

- **5.7.1 漏记了用户可见的误报**：hybrid 下真实项目的任务统计块在"查询成功
  但 0 条"时显示 `0/0` + 「**任务已全部完成**」，下一步提示写「本项目的任务
  都已完成，可以复盘评估记录。」——与项目 CLAUDE.md「没查到 ≠ 实测为 0」直接
  相悖；且这些页签**连来源标注都没有**（任务 / 资源 / 知识页签根本没有
  `SourceNotice`，评估页签的 `SourceNotice` 排在空态 `return` 之后）。已补入
  5.7.1，并记下一个成本更低的最小修法（hybrid 下项目级的非 projects 领域
  显示「尚未接入真实后端」而不是空态）。
- **5.7.5 补出三条残余分叉**：显式 `null` 的语义相反（后端 `str | None` 把
  显式 null 当"不提供"、Mock 抛 `TypeError`）、目标 / 描述只有客户端上限
  （`GOAL_MAX_LENGTH = 200` / `DESCRIPTION_MAX_LENGTH = 500`，后端无对应约束，
  且按 UTF-16 码元计，比后端更严——第三套长度口径）、未识别的 422 是
  「一有一无」而非「形状不同」。
- **5.7.2 收窄了影响范围**：`API_BACKED_DOMAINS` 只有 `projects`，其余领域在
  api / hybrid 下抛 `ApiNotImplementedError` 进不了缓存，mock 数据与用户无关——
  **今天真正会跨用户串号的只有 `projects` 领域**。
- **两处初稿判断被推翻并已纠正**：`ProjectFormDialog` 早已不存在第三套
  `NAME_MAX_LENGTH`（名称改用共享规则 `checkProjectName`，输入框刻意不加
  `maxLength`），catch 分支也没有吞掉统一后的 422 文案。
- **文档措辞随之修正**：已知错误的提示是 `describeApiError()` **给出**的措辞
  （`http_error` 只带状态码、`invalid_response` 与空 message 返回 `null`），
  不是"错误自带的措辞"；「—」的判据是 `query.isError || query.isLoading`，
  **加载中**也显示「—」。架构文档 §7.1 与 `frontend/src/api/README.md` 两处
  表格已同步。

阶段 C 结束后的终检（均实际执行）：

- `npm test` → **11 个测试文件、233 条用例全部通过**；
- `npm run typecheck` → 无输出；
- `npm run lint` → 无输出；
- `npm run build` → 成功（仅既有的 >500 kB chunk 警告，`index` 586 kB）；
- `openspec validate backend-foundation --strict` → `Change 'backend-foundation' is valid`；
- `git diff --stat -- backend/ agentscope/` → **空**（后端与 AgentScope 零改动）。

## Workflow follow-up

- 归档顺序：先归档 `product-workspace-foundation`（生成 `product-data-foundation` 主规范），
  再归档 `backend-foundation`；否则该能力的 delta 同步会被判定为 blocked（见 design.md D15）。
- 归档本变更，并确认 `openspec/specs/` 下生成了 `backend-service-baseline`、
  `learning-data-persistence`、`learning-project-api` 三个主规范。
