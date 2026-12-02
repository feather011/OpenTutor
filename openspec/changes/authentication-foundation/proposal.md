# Proposal

## Why

后端当前的身份来源是 `X-User-ID` 请求头——它是一个**开发期开关，不是鉴权**：任何人可以伪造
任意 `user_id` 去读写他人的学习项目。这条结论在 `docs/architecture/backend-foundation.md` §10 与
`openspec/changes/backend-foundation/tasks.md` §5.7.4 里已经写死：**数据隔离成立，权限不成立**，
因此后端目前只能跑在本机、不能对外提供服务。

同时，第 5 组遗留的 5.7.2（React Query 的 `queryKey` 不含用户维度 + `staleTime=Infinity`）今天
只是一条低概率体验问题，因为"换账号"目前不是常规操作。一旦换成真实登录态，"换账号"变成
日常动作，这条缺陷就从"体验瑕疵"升级为"必然读到上一个用户的数据"。

现在做这一组的理由是**改动面最小**：身份解析已经收敛在唯一入口（`backend/app/core/identity.py`），
路由侧只有一处绑定，领域层的 `user_id` 语义（服务端填充、客户端提交被忽略、按 `(id, user_id)`
过滤、越权按 404）不需要任何改动。换句话说，替换位已经留好，现在填进去的成本远低于以后再换。

## What Changes

- **身份来源从可伪造的请求头换成可验证的登录态**：服务端会话 + `httpOnly` Cookie，令牌只存
  哈希、可即时撤销、进程重启后仍有效。密码哈希与令牌生成**只用 Python 标准库**
  （`hashlib.pbkdf2_hmac` + `secrets`），**不引入任何新依赖**。
- **新增两张业务表** `users` / `sessions` 与对应 Alembic 迁移；`learning_projects` 的表结构、
  `user_id` 列型、索引与语义**一律不动**。
- **新增四个认证端点**：`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`、
  以及一个**一次性 CLI 命令**用于创建预置账号（`python -m app seed-account`）。本组**不做自助
  注册**。
- **新增错误码 `invalid_credentials`**，用于区分"凭据错误"与"身份缺失"；**不引入 403**，越权
  仍按 404 处理（403 会泄露"该 id 确实存在"）。
- **`X-User-ID` 保留为默认关闭的开发开关**（`OT_AUTH_MODE=header`）。真实凭证永远优先，
  该头**永远不能覆盖已验证身份**；在非开发模式下携带该头而无可用会话时**返回 401 拒绝**，
  而不是静默忽略——否则它就是一个鉴权后门。
- **身份解析改为根应用可注入的单一入口**（`create_app(..., identity_resolver=...)`，与既有的
  `probes` / `sub_apps` / `database_factory` 同构），并让身份契约出现在 OpenAPI 中
  （`X-User-ID` 进入 schema；会话模式下的身份来源在文档中自解释）。
- **补 `user_id` 长度/字符集校验**：超长在解析层返回 422 `invalid_input`，而不是落进
  PostgreSQL 的数据库异常 → 500 `internal_error`（SQLite 通过、PostgreSQL 变 500 的方言差异）。
- **前端把身份收敛为单一来源**：新增独立的身份/会话模块（**不放在** `@/hooks/use-learning-data`，
  因为两个页面测试用封闭 `vi.mock` 工厂替换它）、登录页、登出入口，以及**按错误码分流**的
  401 处理（会话失效 → 未登录态；凭据被拒 → 原样交给登录页）；session 身份模式下前端
  **停止发送 `X-User-ID`**，开发身份模式下才发送；**身份来源按模式分流**：session 模式下缓存维度
  取服务端签发的 `userId`（启动时经 `GET /api/auth/me` 确认），开发身份模式下取本地开发身份值、
  启动时**不**调该端点（它在 header 模式下恒 401，调了会把开发模式永久登出）。
- **修 5.7.2**：把用户维度纳入 React Query 的 `queryKey`，并在身份变化时失效缓存；同时登记
  "任何新领域接入后端时其 `queryKey` 必须带用户维度"这条约束，并补一条自动化护栏用例。
- **BREAKING**：后端在默认配置下不再接受仅凭 `X-User-ID` 的请求——现有的手工联调与浏览器
  验证票据需要改为登录。若要继续用开发开关，后端须设 `OT_AUTH_MODE=header` **且**前端须设
  `VITE_OT_AUTH_MODE=header`（两侧必须对齐，否则前端全部 401）；该开关只用于开发期。
- **存量开发数据归属一次性迁移**：provisioning 命令在创建**第一个账号**时，把
  `learning_projects` 中归属不到任何账号的行改归属到该账号（幂等、一次性，不做反向迁移）；
  为第二个及以后的账号执行时**不改归属**。
- **本组不挂载 Agent Runtime**，但把"挂载前必须让两侧解析出同一个 `user_id`"写成设计约束
  （上游 `agentscope/src/agentscope/app/deps.py` 自带 `X-User-ID` 依赖，是第二条独立注入路径）。

## Capabilities

### New Capabilities

- `authentication`: 用户身份与登录会话——账号的开通与凭据存储、密码哈希、会话的签发与校验与
  撤销、会话载体（`httpOnly` Cookie）、凭据错误与身份缺失的可区分语义，以及前端"当前身份"的
  单一来源与切换后缓存失效的规则。

### Modified Capabilities

- `backend-service-baseline`: 「Request identity is resolved in exactly one place」这条需求要
  改写——身份不再固定取自请求头，而是默认取自已验证的会话；请求头降级为默认关闭的开发开关，
  且在非开发模式下被拒绝。**「身份解析集中在唯一入口、替换时业务处理代码零改动」这条不变式
  保留**。另补两条新需求：解析出的身份在使用前必须先做形状校验（超长/非法字符 → 422，
  不落到数据库层），以及身份契约必须出现在 OpenAPI 里。

## Impact

- **新增目录**：`backend/app/api/auth.py`、`backend/app/domain/auth.py`、
  `backend/app/models/user.py` 与 `session.py`、`backend/app/core/passwords.py`、
  `frontend/src/auth/`（身份/会话模块）、`frontend/src/api/domain/auth.ts`（认证客户端）。
- **新增数据表**：`users`、`sessions`（各一条 Alembic 迁移）。`learning_projects` 表结构不变，
  但**存量行的 `user_id` 会被一次性改写**（见「存量开发数据归属一次性迁移」）。
- **新增依赖**：**无**。密码哈希用标准库 `hashlib.pbkdf2_hmac`，令牌用 `secrets.token_urlsafe`，
  令牌哈希用 `hashlib.sha256`。
- **新增运行时配置**：`OT_AUTH_MODE`（默认 `session`）、`OT_AUTH_SESSION_TTL_SECONDS`、
  `OT_AUTH_PBKDF2_ITERATIONS`、`OT_AUTH_COOKIE_SECURE`、`OT_AUTH_COOKIE_NAME`；
  前端新增 `VITE_OT_AUTH_MODE`（默认 `session`，须与后端 `OT_AUTH_MODE` 对齐）。
- **改动的既有测试**：后端 `tests/test_identity.py`（5 条）、`tests/test_projects_api.py` 的
  身份相关用例、`tests/test_project_transactions.py` 与 `tests/test_real_constraint_failures.py`
  的身份常量；前端 `api/domain/learning.api.test.ts` 的"用户身份注入"整块（7 条）与"请求形态"
  （1 条）、`api/domain/learning.test.ts` 的 api 模式（1 条）。这些必须在本组内一次性改完，
  否则测试套件会长期红着、掩盖真实回归。
- **归档顺序约束**：本变更对 `backend-service-baseline` 写的是 `MODIFIED` delta，而该能力的
  主规范目前**不存在**于 `openspec/specs/`（它只存在于未归档的 `backend-foundation` 变更里）。
  按 OpenSpec 的同步契约，只有 `ADDED` 需求能凭空创建主规范，`MODIFIED` 必须有被修改的现存
  版本可依。因此归档顺序只能是
  `product-workspace-foundation` → `backend-foundation` → 本变更。
  **本变更可以先写、先实施，但归档必然排在最后。** 详见 design.md。
- **不触碰上游**：`agentscope/` 是独立 Git 仓库，本变更不修改其任何源码；身份收敛只以
  OpenTutor 侧的设计约束记录，实施归 Runtime 挂载组。
