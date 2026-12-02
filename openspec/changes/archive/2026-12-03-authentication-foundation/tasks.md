# Tasks

## 1. 后端 · 身份解析层改造

- [x] 1.1 把 `backend/app/core/identity.py` 的身份解析拆成可替换实现：保留 `get_current_user_id` 作为默认实现，新增 `OT_AUTH_MODE`（默认 `session` / 可选 `header`）驱动的解析器；`session` 模式下无有效会话一律 401；验证：`uv run pytest tests/test_identity.py` 全绿，且 `session` 模式下不带任何凭证的请求返回 401 `authentication_required`
- [x] 1.2 给 `create_app` 增加 `identity_resolver` 注入参数（与 `probes` / `sub_apps` / `database_factory` 同构）；验证：新增用例——注入一个返回固定 id 的替身解析器后，**路由实际拿到的就是该 id**；断言只能落在**不触碰响应契约**的可观测量上（`ProjectResponse` 没有 `user_id` 字段，加这个字段会污染公开契约且与 `app/schemas/` 零改动冲突）：用 `user-a` / `user-b` 两个替身解析器各建一个项目，断言**替身 A 查替身 B 的项目得到 404**、且**直接查库断言 `LearningProjectRow.user_id` 等于替身返回值**；且 `app/domain/`、`app/services/`、`app/schemas/` **零改动**
- [x] 1.2b 把 `backend/app/api/projects.py` 改为导出工厂函数 `create_projects_router(identity_resolver)`（路由依赖在装饰期被固定，只给 `create_app` 加参数不足以改变路由实际使用的依赖），`backend/app/core/app.py` 在装配时 `app.include_router(create_projects_router(resolver), prefix=resolved.api_prefix)`；模块级单例 router 不再被 include（BF 的"根应用独占路由"要求不变）；验证：新增用例断言 1.2 的替身解析器确实被 projects 路由使用（不是仅参数被接受）
- [x] 1.3 实现两种模式的身份优先级：`session` 模式下有有效会话则忽略 `X-User-ID`，无有效会话但带该头时返回 401（**拒绝而非静默忽略**）；`header` 模式下该头是**唯一**身份来源，同一请求携带的会话凭证不被采纳；验证：新增用例覆盖「session 模式：会话 + 头指向另一用户 → 按会话用户归属」「session 模式：无会话 + 仅带头 → 401」「header 模式：带头 → 按头归属」「header 模式：带头的请求即使同时带有效会话也按头归属」
- [x] 1.4 在解析层补 `user_id` 长度（≤100）与字符集（`[A-Za-z0-9._-]`）校验，超限返回 422 `invalid_input`；验证：新增用例——**在 `OT_AUTH_MODE=header` 下**超长 id 与含非法字符 id 均返回 422 且不落到数据库层；**并在默认 `session` 模式下**补一条用例——带同样非法头但无会话时返回 **401（不是 422）**，确认"拒绝优先于校验"
- [x] 1.5 让身份契约出现在 OpenAPI：`X-User-ID` 以 `Header` 形参声明，并在接口描述里写明会话凭证是默认认证方式、开发头是显式开关；验证：新增用例断言 `app.openapi()` 中含 `X-User-ID` 参数与相关描述文本
- [x] 1.6 改写 `backend/tests/test_identity.py`（现 5 条）与 `tests/test_projects_api.py` 中身份相关用例、`tests/test_project_transactions.py:23`、`tests/test_real_constraint_failures.py:33` 的身份常量，**改写而非删除**；验证：`uv run pytest` 全绿，且改写前后用例总数只增不减
- [x] 1.7 本组后端检查：`uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy app tests`；验证：三条命令均无输出（0 error），把实际输出贴进交付报告

## 2. 后端 · 账号与会话数据层

- [x] 2.1 新增 `users` / `sessions` 两张表的 SQLAlchemy 模型（`users.id` UUID4 字符串、`username` 唯一、`password_hash`；`sessions.token_hash` 唯一索引 + `user_id` + `expires_at`），沿用 BF 的 `String(36)` 主键与 UTC ISO 8601 约定；验证：`uv run pytest tests/test_migrations.py tests/test_learning_project_model.py` 仍全绿，新模型有对应单测
- [x] 2.2 新增两条 Alembic 迁移（`users`、`sessions`）；**不改 `learning_projects` 的表结构、列型与索引**；验证：`alembic upgrade head` 与 `alembic downgrade base` 在 SQLite 上跑通，且 `learning_projects` 的 schema 与迁移前逐字段一致
- [x] 2.3 新增密码哈希工具（`hashlib.pbkdf2_hmac` + 16 字节随机 salt，格式 `pbkdf2_sha256$<iter>$<salt_b64>$<hash_b64>`，迭代次数由 `OT_AUTH_PBKDF2_ITERATIONS` 覆盖，默认 600000）；验证：单测断言「存储值 ≠ 明文」「同密码两次哈希不同」「同密码同 salt 可校验通过」「配置非法迭代次数时启动失败」
- [x] 2.4 新增会话令牌工具（`secrets.token_urlsafe(32)` 签发、`hashlib.sha256` 摘要入库、过期判定）；验证：单测断言「存储的是摘要而非令牌」「令牌 43 字符且每次不同」「过期会话被判定为失效」
- [x] 2.5 新增幂等的账号 provisioning 命令：创建账号；同名已存在时报告并退出；**密码只从交互式终端提示（`getpass`）或标准输入读取，不接受命令行参数、也不接受环境变量**；**仅当这是该安装中的第一个账号时**，把 `learning_projects` 中 `user_id` 不存在于 `users.id` 的孤儿行改归属到该账号，后续创建的账号不触碰存量孤儿行；命令打印被改归属的**行数**，不打印行内容；验证：单测断言「命令跑两次只有一个账号」「首个账号创建时存量孤儿行被改归属」「第二个账号创建时孤儿行归属不变」「以命令行参数传入密码即报错退出」「明文密码不出现在 `sys.argv` 与日志中」
- [x] 2.6 新增运行时配置项 `OT_AUTH_MODE` / `OT_AUTH_SESSION_TTL_SECONDS`（默认 604800）/ `OT_AUTH_PBKDF2_ITERATIONS` / `OT_AUTH_COOKIE_NAME`（默认 `opentutor_session`）/ `OT_AUTH_COOKIE_SECURE`（默认关），非法值导致启动失败；验证：单测断言「无环境变量时用默认值启动」「非法值启动失败并指出是哪一项」

## 3. 后端 · 认证端点与错误契约

- [x] 3.1 新增 `POST /api/auth/login`：凭据正确时建会话、下发 `HttpOnly` + `SameSite=Lax` + `Path=/` + `Max-Age`（与 `OT_AUTH_SESSION_TTL_SECONDS` 一致）的 Cookie（`Secure` 受 `OT_AUTH_COOKIE_SECURE` 控制），响应体**不含令牌**；凭据错误时返回 401 `invalid_credentials` 且文案与"账号不存在"完全一致，**且账号不存在时也对一个固定哑哈希做同参数的 PBKDF2 校验再返回**（消除时间侧信道）；验证：单测覆盖「成功→Cookie 属性正确 + `Max-Age` 与配置 TTL 一致 + 会话行存在」「响应体无令牌」「密码错→401 且不建会话」「未知账号→同一文案」「未知账号路径也执行了密码校验」
- [x] 3.2 新增 `POST /api/auth/logout`：撤销服务端会话记录（同一账号的其它会话不受影响）；验证：单测断言「登出后同一凭证再请求 → 401」「另一会话仍有效」
- [x] 3.3 新增 `GET /api/auth/me`：返回当前会话对应的账号标识（响应体至少含 `userId` 与 `username`），无有效会话返回 401；验证：单测断言「有会话→返回该账号的 `userId` 与 `username`」「无会话→401」
- [x] 3.4 在 `backend/app/core/errors.py` 的 `ErrorCode` 增加 `invalid_credentials`，并让 `ApiError` 处理器**仅在 `status_code == 401` 时**补 `WWW-Authenticate` 头（404/422/500 一律不带），与 StarletteHTTPException 处理器的行为对齐；**不新增 forbidden / 403**；验证：单测断言错误体形状为 `code`/`message`/`details`（`details` 可缺省，与 `error_body()` 一致，**不新增 `status` 字段**）且 `code` 为 `invalid_credentials`；**401** 响应带 `WWW-Authenticate`，**404 / 422** 响应不带该头
- [x] 3.5 保持越权语义不变：会话 A 访问会话 B 的项目仍按 404 处理，且响应体不含该项目名；验证：新增跨会话用例断言 404 + 无项目名
- [x] 3.6 断言会话在进程重启后仍有效（会话记录持久化，不在进程内存里）；验证：新增用例——重建应用实例后同一凭证仍被接受
- [x] 3.7 本组后端检查：`uv run pytest`、`uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy app tests`；验证：全部无输出/全绿，把实际输出与用例总数贴进交付报告

## 4. 前端 · 身份单一来源与 API 层

- [x] 4.1 新增 `frontend/src/auth/session.ts`（当前身份的唯一读写方：读写 localStorage、`subscribe` 通知、`useSession()` hook 用 `useSyncExternalStore`），**不放进 `@/hooks/use-learning-data`**；验证：新增单测覆盖「写入后订阅者收到通知」「无值时为未登录态」
- [x] 4.1a 把 `learning.api.test.ts`「用户身份注入」7 条中属于**身份读取语义**的断言（trim、空白退回、每次重读、localStorage 不可用时退回）**迁移**到新增的 `frontend/src/auth/session.test.ts`，覆盖身份模块的同一组语义；`learning.api.test.ts` 侧只保留"请求头里没有 `X-User-ID`"与"身份来自 `@/auth/session`"两类断言；验证：两处用例总数之和只增不减（D18）
- [x] 4.2 `frontend/src/api/domain/learning.api.ts` 的 `requestJson()` 在 **session 身份模式**下**不再发送 `X-User-ID`**，改为依赖浏览器携带的会话 Cookie（`credentials: 'same-origin'`）；验证：改写 `learning.api.test.ts` 的「用户身份注入」7 条与「请求形态」1 条，断言请求头里没有 `X-User-ID`
- [x] 4.2b 新增前端身份模式开关 `VITE_OT_AUTH_MODE`（默认 `session`，可选 `header`，取值须与后端 `OT_AUTH_MODE` 对齐）：`header` 模式下 `requestJson()` 从 `@/auth/session` 取开发身份并发送 `X-User-ID`、不依赖会话 Cookie；解析方式沿用 `frontend/src/api/domain/source.ts` 的既有约定（**模块加载时解析一次**，非法取值**直接抛错、不静默回落**），并把当前身份模式打进启动日志便于发现前后端错配；验证：新增单测断言「`session` 模式不发该头」「`header` 模式发该头」「非法取值抛错」，并在 `frontend/.env.example` 写明两侧必须对齐
- [x] 4.3 新增 `frontend/src/api/domain/auth.ts`（登录 / 登出 / 当前身份的客户端），**必须复用与 `learning.api.ts` 相同的 HTTP 入口**（把 `requestJson()` 导出，或把请求与错误解析抽到 `frontend/src/api/http.ts` 供两者共用），**不得出现第二个 fetch 调用点**；并让 `learning.api.ts` 的身份读取改从 `@/auth/session` 取，全仓只保留这一个身份来源；验证：`grep` 全仓 `opentutor.user-id` 只有 `@/auth/session` 一处写入；单测断言「auth.ts 与 learning.api.ts 走同一请求入口」「API 层取到的身份与会话模块一致」；`grep` 断言 `src/` 下只有一个 fetch 调用点
- [x] 4.4 在 API 层统一处理 401，但**按错误码分流**：`code === 'invalid_credentials'`（登录凭据被拒）**原样抛给调用方**，不清身份、不清缓存；`code === 'authentication_required'`（会话缺失/过期/撤销）才转成"未登录"状态（清身份、清缓存）并给出 `/login` 入口；与网络错误、其他 4xx 明确区分；验证：新增单测断言「401 `invalid_credentials` → 错误原样抛出且身份/缓存未清」「401 `authentication_required` → 未登录态」「500/网络错误 → 错误态而非未登录态」
- [x] 4.5 改写 `frontend/src/api/domain/learning.test.ts` 中 api 模式的 1 条身份相关用例；验证：`npm test` 全绿，用例总数只增不减
- [x] 4.6 前端检查：`npm run typecheck`、`npm run lint`；验证：两条命令均无输出
- [x] 4.7 身份来源按模式分流：**session 模式**下，登录成功后、以及应用启动时调用 `GET /api/auth/me`，用响应中的 `userId` 覆盖 `@/auth/session` 的当前身份，缓存键的用户维度只取该服务端签发的标识，**不取用户手写的 localStorage 自由文本**；**header 模式**下**不调用** `/api/auth/me`，当前身份就是本地开发身份值，且该端点的 401 **不按会话失效处理**（不清身份、不清缓存）；验证：新增单测断言「session 模式：登录成功后当前身份被服务端返回的 `userId` 覆盖」「session 模式：缓存键用的是该标识而不是 localStorage 自由文本」「session 模式：启动时调用 `/api/auth/me`」「header 模式：启动时**不**调用 `/api/auth/me`」「header 模式：`/api/auth/me` 返回 401 时身份与缓存都不被清除」

## 5. 前端 · 缓存与身份维度（收掉 BF 5.7.2）

- [x] 5.1 把 `projects` 域的 2 个 `queryKey` 模板带上用户维度段，并同步它们的 6 处引用点（2 处 query 键 + 4 处 `invalidateQueries` 前缀）；**键形状写死**：列表键 `['learning','projects',<userId>]`、详情键 `['learning','projects',<userId>,<projectId>]`——用户维度段放在公共前缀之后、项目 id 之前，**列表键必须仍是详情键的前缀**（4 处 `invalidateQueries` 依赖这个不变式才能同时刷新列表与详情）；用户维度段的**取值来源按身份模式**：session 模式取服务端签发的 `userId`，header 模式取本地开发身份值；验证：新增单测断言「同一资源在两个身份下产生两个不同的键」「`learningKeys.projects(uid)` 是 `learningKeys.project(uid,id)` 的前缀」
- [x] 5.2 实现身份变化时失效缓存：身份切换后重新加载 `projects` 列表与详情，拿到的必须是新身份的数据；验证：新增单测断言「切换身份后列表不是上一个身份的数据」
- [x] 5.3 加**护栏用例**：断言"登记为后端支撑的领域，其 `queryKey` 模板必须含用户维度段"；验证：新增用例在把某个模板改成不含用户维度时失败
- [x] 5.4 把"新领域接入后端时必须同时带上用户维度"写进 `frontend/src/api/domain/README.md`；验证：README 里能检索到这条约束
- [x] 5.5 前端检查：`npm test`、`npm run typecheck`、`npm run lint`；验证：全部通过，把实际输出与用例总数贴进交付报告

## 6. 前端 · 登录页、登出入口与未登录体验

- [x] 6.1 新增 `/login` 路由页（用户名 + 密码表单、提交、失败文案与后端一致）；验证：新增组件测试覆盖「提交成功→跳回原页面」「凭据错误→显示 `invalid_credentials` 的文案」
- [x] 6.2 在应用外壳加当前身份展示与登出入口（登出后回到未登录态）；验证：新增组件测试覆盖「登出→身份态清空」
- [x] 6.3 受影响页面的测试显式 mock 会话模块（避免真实网络请求），并补一条"未登录时呈现登录入口"的用例；验证：`ProjectsPage.test.tsx`、`WorkbenchPage.test.tsx` 与新增用例全部通过
- [x] 6.4 跑一次真实浏览器端到端，**用两个账号**验证跨账号隔离与缓存不串号：先 provisioning 账号 A / B；用 A 登录并建一个项目 → 登出 → 用 B 登录，断言 B 的项目列表为空且直接访问 A 的项目详情返回 404 → 再用 A 登录，断言 A 的项目仍在且列表是重新取回的（不是 B 的缓存条目）；验证：把截图与断言记录到 `.scratch/authentication-foundation/verification-log.md`
- [x] 6.5 在 `frontend/.env.example` 与 `frontend/src/api/domain/README.md` 中改写"换用户"的说明，**必须按身份模式分写**：session 模式写"换用户 = 换账号重新登录"（`localStorage['opentutor.user-id']` 在该模式下不再生效）；header 模式写"换用户 = 改 `localStorage['opentutor.user-id']`（**仅 header 开发模式**，该 localStorage 键是开发身份的唯一来源）"；两种模式都要写明 `OT_AUTH_MODE=header` 只用于开发期、且需与 `VITE_OT_AUTH_MODE` 对齐；验证：两份文档里都**不得**把"改 localStorage"描述成 session 模式下的换用户方式（session 模式的段落里检索不到该 localStorage 说明），同时 header 模式的段落里**必须**保留该说明并带"仅开发模式"标注——不得为了"检索不到旧说明"而把 header 模式唯一的开发身份途径删掉

## 7. 收口 · 文档与全量验证

- [x] 7.1 更新 `docs/architecture/backend-foundation.md` 的 §2（工程结构：`identity.py` 注释）、§3（配置项表：新增 5 个 `OT_AUTH_*`）、§4（数据模型：新增 `users` / `sessions` 两张表）、§5.1（身份）、§5.2（错误契约：新增 `invalid_credentials`）、§6（迁移修订表：新增两条）、§7（启动 curl 示例：改为登录取 Cookie）、§7.1（开发身份：改写为登录态流程 + `OT_AUTH_MODE=header` 开关）、§10（已知限制）；验证：文档中不再出现与实现矛盾的表述
- [x] 7.2 更新 `backend/README.md`（第 14 / 216 行附近的身份描述）、`frontend/.env.example`（新增 `VITE_OT_AUTH_MODE` 与后端对齐说明）、`frontend/src/api/README.md` 与 `frontend/src/api/domain/README.md` 的"身份注入"一节、`frontend/vite.config.ts` 的代理注释（去掉"每次请求发 `X-User-ID`"的表述）；验证：四份文件都检索不到与实现矛盾的表述
- [x] 7.3 **创建**仓库根目录的 `GLOSSARY.md`（按 `.claude/skills/domain-modeling/GLOSSARY-FORMAT.md` 的格式），写入"用户 / 会话 / 身份"三条词条；验证：文件存在且词条能被检索到
- [x] 7.4 `header` 模式下启动时打警告日志；验证：启动日志里出现警告文本
- [x] 7.5 登记"挂载 Agent Runtime 前必须剥掉外部 `X-User-ID` 并用已验证身份重新注入，两侧解析出同一 `user_id`"这条约束；验证：约束写入 `docs/architecture/backend-foundation.md` 或本变更的设计记录
- [x] 7.6 把本组新增的两条迁移写进上线前的 PostgreSQL 验证清单（BF 5.7.6）；验证：清单中能检索到 `users` 与 `sessions`
- [x] 7.7 全量验证：后端 `uv run pytest` / `ruff check` / `ruff format --check` / `mypy app tests`；前端 `npm test` / `npm run typecheck` / `npm run lint` / `npm run build`（注意用大写盘符 `D:/OpenTutor/frontend`）；验证：全部实际执行并把命令与输出摘要贴进交付报告，**未跑的项必须如实标注为未跑**
- [x] 7.8 `openspec validate authentication-foundation --strict`；验证：命令零退出

## Workflow follow-up

- **归档顺序是硬约束**：本变更对 `backend-service-baseline` 写的是 MODIFIED delta，而该能力的主规范目前不存在于 `openspec/specs/`。按 OpenSpec 同步契约，只有 ADDED 需求能凭空创建主规范，因此归档顺序只能是
  `product-workspace-foundation` → `backend-foundation` → `authentication-foundation`。
  **本变更可以先写、先实施，但归档必然排在最后。**
- 归档前确认：`openspec/specs/` 下应存在 `backend-service-baseline/spec.md`（含被本变更改写的
  「Request identity is resolved in exactly one place」）、`authentication/spec.md`、
  以及 PWF 与 BF 各自的主规范。
- **BF 遗留 5.7.1（hybrid 下项目级非 projects 领域显示「0/0 + 任务已全部完成」）是独立小步**，
  应在第 1 组开工前作为单独变更落地：改动只在 `frontend/src/pages/projects/project-sections.tsx`
  与 `ProjectDetailPage.tsx`，需重跑阶段 C 浏览器层并改写 `hyb-20` / `hyb-22` 两条断言。
- BF 遗留 5.7.3（补 DELETE 端点）归 CRUD 组；5.7.5 与 5.7.6 的前两条归后续变更；
  5.7.6 第三条（PostgreSQL 验证清单）已由本组 7.6 间接覆盖。
- Agent Runtime 挂载组开工前必须复核本组 7.5 登记的身份收敛约束。
- **本组对 `backend/` 的改动是被显式授权的**（用户拍板第 6 组方向为"身份与鉴权"，该方向必然
  要改后端）；除此之外仍遵守"`agentscope/` 零改动、不擅自新增业务功能"。
- 复审处置记录（本轮 41 条 confirmed 发现的处理口径）：
  - **已改工件**：401 按错误码分流（原先"一律转未登录态"会抹平"凭据错误 vs 会话失效"的
    可区分性）；`Every request` 需求限定为"业务请求"并显式豁免登录端点与健康端点；错误体
    验收去掉不存在的 `status` 字段；`WWW-Authenticate` 只挂 401；可注入解析器的落地机制改为
    `create_projects_router(identity_resolver)` 工厂（FastAPI 依赖在装饰期固定，只加
    `create_app` 参数不足以真正生效）；header 模式补齐优先级并新增前端开关 `VITE_OT_AUTH_MODE`
    （两侧必须对齐）；补齐 Cookie `Max-Age`、账号枚举的时间侧信道、命令不接受命令行密码、
    改归属只在首个账号触发、`GET /api/auth/me` 进规格、缓存键形状与前缀不变式、
    文档收口范围、`GLOSSARY.md` 为"创建"而非"补词条"。
  - **合并处理**：41 条中有多条指向同一处缺陷（401 分流 4 条、错误体 `status` 3 条、
    header 前端不可用 4 条、存量改归属 4 条、`WWW-Authenticate` 2 条、缓存键形状 2 条、
    "每个请求"范围 3 条、身份维度来源 2 条、密码通道 2 条），按缺陷而非按条数处置。
  - **驳回**：无一条被驳回；上表中的"已改工件"覆盖了全部 41 条。
- 复审处置记录（第二轮对抗式复审：24 条候选 → 4 条 surviving，合并为 3 个缺陷，**三条全部
  成立并已改工件**）：
  - **开发身份模式与"缓存维度必须是服务端签发标识"自相矛盾**（spec 的两条前端身份/缓存需求
    无条件陈述，但 header 模式下没有会话、`/api/auth/me` 恒 401，缓存维度无合法来源、前端被
    永久登出）→ 两条需求加"in the session identity mode"限定；**新增**一条需求写明开发身份
    模式下用本地开发身份作缓存维度、启动时不调 `/api/auth/me`、该端点的 401 不算会话失效；
    401 分流需求补同一条例外；tasks 4.7 / 5.1 按模式拆分断言。
  - **tasks 6.5 会删掉 header 模式唯一的开发身份途径**（原验证要求"检索不到旧说明"，而
    `localStorage['opentutor.user-id']` 正是 header 模式下开发身份的唯一来源）→ 6.5 改为
    **按模式分写**：session 模式写"换账号重新登录"、header 模式保留并标注"仅开发模式"，
    验证改为"不得把改 localStorage 描述成 session 模式的换用户方式"。
  - **tasks 1.2 的验收断言不可满足**（要求断言响应里的 `user_id`，但 `ProjectResponse` 没有
    该字段，且同一任务要求 `app/schemas/` 零改动）→ 改为不触碰响应契约的可观测量：用两个
    替身解析器断言跨身份 404，并直接查库断言 `LearningProjectRow.user_id`。

## 实施记录

- **第 1 组（2026-11-20 完成）**：
  - `app/core/identity.py` 改为 `build_identity_resolver(mode, *, session_reader, cookie_name)`
    工厂；`get_current_user_id` 保留为 **header 模式**的解析实现（向后兼容的单一入口）；
    形状校验 `validate_user_id()` 作用于两种模式产出的每一个身份。
  - **新增接缝 `session_reader`**（tasks 原文未写）：`session` 模式下"令牌 → 用户标识"的
    异步回调。第 1 组装配成"恒无会话"（本安装尚无会话表），第 3 组接上真实查询即可，
    解析层不再改动。有了它，1.3 的会话模式用例测的是**产品分支**而不是替身。
  - `app/core/config.py` 新增 `OT_AUTH_MODE`（`session` / `header`，非法值启动即失败）。
  - `app/api/projects.py` 改为 `create_projects_router(identity_resolver)` 工厂；
    `app/core/app.py` 增加 `identity_resolver` 注入参数并改用工厂装配。
  - **测试装配**：`conftest.py` 的 `app` / `migrated_app` 显式注入 header 模式解析器，
    使既有业务 API 用例（`test_projects_api.py`、`test_project_transactions.py`、
    `test_real_constraint_failures.py`）在被逐用例指定身份时语义不变——**用例零删除**；
    这些文件里的身份头名改为引用 `USER_ID_HEADER`。session 模式自身的语义由
    `tests/test_identity.py`（21 条）与 `tests/test_identity_injection.py`（3 条）覆盖。
  - 结果：`pytest` 166 passed（第 1 组开工前 147）、`ruff check` / `ruff format --check` /
    `mypy app tests` 全部无输出。

- **验收审计修复（2026-11-21）**：独立只读审计发现 3 条 P1 与若干验收口径不一致，已全部处理。
  - **P1-1 / P1-2（同一根因）**：`_sanitize_validation_errors()` 原先保留 pydantic 错误的
    `input` 字段。登录请求缺字段时它会把**明文密码**回显进 422 响应体；非 JSON 请求体时
    它是 `bytes`，序列化失败让 422 变成 500。改为只保留 `type` / `loc` / `msg`，
    两条同时消除。新增 3 条后端用例（不回显提交值、密码不进响应、form/text 仍返回 422）。
  - **P1-3**：`useLearningProjects` / `useLearningProject` 原先无条件 `enabled: Boolean(userId)`，
    在默认的 `mock` + `session` 且没有后端时永远取不到数，页面把"没取数"显示成
    "还没有学习项目"。改为按 `domainAvailability.projects` 判断：`mock` 不需要身份、
    `api` 仍受会话保护、`not-implemented` 显式报错——**任何情况都不静默回落 mock**。
    新增 `use-learning-data.mock-mode.test.tsx`（3 条），并以浏览器实测确认 mock 模式下列表正常。
  - **B1**：`auth/mode.ts` 新增 `logAuthMode()`，应用入口 `main.tsx` 启动时调用；
    日志同时给出"必须与后端 OT_AUTH_MODE 一致"的提示。新增 2 条用例。
  - **B2**：`design.md` D6 改为"缺省由 `OT_AUTH_MODE` 构造；`get_current_user_id` 只是 header
    模式的实现，不再是默认入口"。
  - **B3**：`backend/README.md` 的 API 表格删掉多余的分隔行。
  - **B4**：`SessionMenu` 的登录链接携带当前路径（`state.from`），登录后跳回原页面；
    新增一条用例断言 `location.state.from`。
  - **安全回归测试补齐**：过期会话被 `/me` 与业务端点拒绝、`sessions` 表只存令牌摘要、
    session 模式下跨账号 `PATCH` 返回 404 且目标不变、`IdentityCacheBoundary` 的身份变化
    清缓存行为（组件从 `App.tsx` 抽到 `components/auth/` 以便独立测试）。
  - 结果：后端 `pytest` 241 passed、前端 `npm test` 285 passed；`ruff` / `mypy` /
    `typecheck` / `lint` 全部无输出。

- **加固与收口（2026-11-21）**：处理审计剩余的 A1–A6、B5、C5、D2–D4。
  - **A1**：新增迁移 `0005_sessions_expires_at_index`（`sessions.expires_at` 索引）；
    `AuthService.create_session` 在签发前清理过期会话，另提供 `purge_expired()` 供运维/测试调用。
    真实库验证：插入过期行 → 登录 → 行被删、有效会话保留。
  - **A3**：`passwords.needs_rehash()` + 登录成功后原地升级存储哈希到当前工作因子。
    真实库验证：`pbkdf2_sha256$1000$…` 登录一次后变成 `pbkdf2_sha256$600000$…`。
    迁移窗口（配置变更后、老账号首次登录前）仍在，已在 design 与文档中说明。
  - **A4**：新增可选中间件 `OriginGuardMiddleware` + 配置 `OT_AUTH_TRUSTED_ORIGINS`（默认空 = 不校验）。
    非空时，非安全方法且携带 `Origin` 的跨站请求返回 403 `csrf_rejected`；无 `Origin` 与安全方法放行。
    默认关闭是为了不破坏 Vite 代理下的本地开发。真实 HTTP 验证 403/204/200 四条路径。
  - **A2**：非环回绑定 + `OT_AUTH_COOKIE_SECURE=false` 时启动打警告；`backend/.env.example`
    补齐全部 `OT_AUTH_*` 并在注释里写明生产 HTTPS 要求。
  - **A5**：`logout()` 改为**服务端确认后才清本地身份**；失败时保留身份并由侧边栏 toast 提示。
    本地状态与服务端状态因此一致（不再出现"显示已退出、刷新又回来"）。
  - **A6**：`@/auth/session` 引入身份代际 `getIdentityEpoch()`；`requestJson` 记录发出时的代际，
    401 只在代际未变时清身份。迟到的旧响应不会清掉刚建立的登录态。
  - **B5**：`frontend/src/api/README.md` 与 `domain/README.md` 的用例总数与分项按实测更新
    （前端合计 288 条 / 20 个文件）。
  - **C5**：浏览器验证 `demo` 建项目 → 登出 → `bob` 登录 → 直访项目详情显示"未找到该项目"
    且页面不含项目名；列表为空。记录追加到 `.scratch/authentication-foundation/verification-log.md`。
  - **D2 / D3 / D4**：架构文档 §11 扩写为三小节——为什么收敛必须在 ASGI 层（两个下载端点用
    路由参数直接读 `x_user_id`，依赖替换覆盖不到）、`download_secret` 必须跨进程共享、
    `sub_apps` 目前只是裸 mount 且没有身份槽位。
  - 结果：后端 `pytest` 255 passed、前端 `npm test` 288 passed；四项静态检查与 `build` 全部通过。
