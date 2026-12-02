# Design

## Context

现状（本变更开始前）：

- 后端身份来源是 `backend/app/core/identity.py` 里的 `get_current_user_id` 依赖，从
  `X-User-ID` 请求头取值；缺失或空白一律 401，**不允许任何默认兜底用户**。这是 BF 的 D3
  刻意留下的替换位，但它的文档字符串同时写死了两条硬约束——身份不能为空、**不能用任何默认
  固定用户 ID 兜底**。
- 该依赖目前是**模块级单例**：路由 `backend/app/api/projects.py:41` 直接 `Depends`
  它，而 `backend/app/core/app.py` 的 `create_app(settings, *, probes, sub_apps,
  database_factory)` 已经支持参数注入，**唯独身份不可注入**。D3 承诺的"只替换这一个实现"
  目前只做到了"改一个文件"，没有做到"换一个实现"。
- 身份隔离只成立在数据层：`learning_projects.user_id` 非空建索引、写入由服务端填充、
  客户端提交的 `userId`/`user_id` 被 pydantic 的 `extra='ignore'` 丢弃、查询按
  `(id, user_id)` 双条件过滤、越权一律按 404。**权限不成立**——`X-User-ID` 可以随便伪造。
  这条结论写在 `docs/architecture/backend-foundation.md` §10 与 BF `tasks.md` §5.7.4。
- 错误契约只有一个出口 `backend/app/core/errors.py` 的 `ErrorCode`，当前 6 个值：
  `authentication_required` / `not_found` / `invalid_input` / `method_not_allowed` /
  `http_error` / `internal_error`——**没有 forbidden、没有 expired、没有"凭据错误"**。
- 前端身份是 `frontend/src/api/domain/learning.api.ts` 里每次请求重读 localStorage 的
  `getCurrentUserId()`（空白退回 `DEFAULT_USER_ID = 'dev-user'`），由全仓唯一的 fetch 点
  `requestJson()` 拼进 `[USER_ID_HEADER]`。**身份在界面上完全不可见**，也没有写入方。
- 前端 15 个 React Query `queryKey` 模板**全部不含用户维度**，且 `LOCAL_STALE_TIME =
  Infinity`。今天是低概率体验问题（"换账号"不是常规操作），换成真实登录态后就是必然串号。
  这是 BF 遗留的 5.7.2。
- 前端数据源有三种形态（`mock` / `api` / `hybrid`），当前阶段 C 的推荐演示配置是
  `hybrid` + 仅 `projects` 走 API。
- 依赖现状：`backend/pyproject.toml` 只有 fastapi / uvicorn / sqlalchemy / aiosqlite /
  asyncpg / alembic / pydantic-settings（dev 组另有 pytest / httpx / ruff / mypy）。
  **`argon2`、`bcrypt`、`passlib`、`jwt` 一个都没装**；`hashlib.pbkdf2_hmac`、
  `hashlib.scrypt`、`secrets.token_urlsafe` 全部可用。
- `agentscope/` 是独立的上游 Git 仓库，不在 OpenTutor 版本管理内。其
  `src/agentscope/app/deps.py` **自带一条 `X-User-ID` 依赖**，是 OpenTutor 之外的第二条
  身份注入路径。
- OpenSpec 归档顺序被机制锁死：`openspec/specs/` 目前只有 `frontend-foundation` 与
  `frontend-shell`；`product-data-foundation` 主规范不存在，而 BF 对它是 MODIFIED-only
  delta、PWF 对它有 ADDED。只有 ADDED 需求能凭空创建主规范，MODIFIED 必须有现存主规范可依，
  否则 `openspec archive` 抛硬阻断。因此顺序只能是 **PWF → BF → 本变更**。

## Goals / Non-Goals

**Goals**

- 把"数据隔离成立、权限不成立"变成"权限成立"：调用方必须出示服务端能验证的凭证。
- 身份解析仍然是**唯一入口**，且这一次把它做成**可注入**的，让"换一个认证机制"从此是
  装配层的事，而不是改代码的事。
- 领域层与服务层的 `user_id` 语义、`learning_projects` 表结构与越权语义**零改动**——
  本组只换身份来源，不碰业务规则。
- 前端把身份收敛为**单一来源**，并且让缓存跟着身份走，换账号不会串数据。
- 零新增依赖：密码哈希与令牌生成只用 Python 标准库。

**Non-Goals**

- 不做 RBAC、角色、权限矩阵、管理后台——当前只有一个可区分的角色，RBAC 会是空壳。
- 不做第三方登录（OAuth / 微信 / GitHub）、不做邮箱验证、不做找回密码、不做修改密码、
  不做验证码、不做登录失败锁定与限流——没有邮件通道、没有风控需求，且这些都会引入新依赖
  或新流程。
- 不做"记住我"、不做刷新令牌轮换、不做会话列表/设备管理——只做单一有效期的会话。
- 不做自助注册、不引入"新用户空态"产品形态。
- 不引入多租户/组织/团队/共享空间。
- 不挂载 Agent Runtime，不改 `agentscope/` 任何源码，不设计它的挂载方案。
- 不把 `profile` 领域接进 `API_BACKED_DOMAINS`，不顺手接入资源/知识/任务/评估域。
- 不改 pydantic 的 `extra='ignore'`（会连带让前端任何多余字段直接 422，属另一次取舍）。
- 不手写 `openspec/specs/` 下的主规范。
- 不处理 BF 遗留 5.7.1（hybrid 模式下的 Mock/真实 id 不相交）——它是**独立小步**，先于本组
  单独落地，避免把一个产品文案修复混进鉴权组的验收口径。

## Decisions

### D1：认证形态选服务端会话 + httpOnly Cookie

**选择**：服务端持久化会话，Cookie 携带不透明的随机令牌。

**理由**：前后端同源（Vite 代理 `/api`），没有跨域与第三方客户端的需求；Cookie 可以立刻
撤销（登出即删服务端记录），而 JWT 无法在不引入黑名单的前提下做到这一点；Cookie 的
`httpOnly` 让前端拿不到令牌本身，XSS 偷不到长期凭证。

**备选方案**：
- JWT bearer —— 无状态，但要"可即时撤销"就得再引入一张黑名单表，等于把会话表换个名字；
  且需要 `jwt` 依赖或自造签发/验签，本仓明确不引自研加密实现。
- 不可伪造的签名头（如 HMAC）—— 不需要新表，但把密钥分发、轮换、撤销三个问题一次性带进来，
  而本组的目标恰恰是"少做"。

### D2：账号只由运维侧一次性命令开通，且命令幂等

**选择**：提供一个**显式的 provisioning 命令**（如 `python -m app seed-account`）创建账号，
不提供任何自助注册端点。命令幂等：同名账号已存在时直接报告并退出。**密码只从交互式终端提示
（`getpass`）或标准输入读取，不接受命令行参数、也不接受环境变量**——命令行参数会把明文写进
shell history 与进程表（`ps`），环境变量会把明文写进 `.env` 文件，两者都是本组要消除的形态。

**理由**：用户已拍板"仅预置种子账号"。预置意味着账号是**已知集合**，不需要处理"注册时
用户名被占用""注册后没有任何数据""密码找回"这一整条产品流程。做成命令而不是"启动时自动
生成随机账号"，是因为自动生成的账号密码必须打印到日志或文件里才能被人拿到，落到 CI 日志
里就是凭据泄露；命令让"谁在什么机器上用什么密码建的账号"这件事是显式的人为动作。

**备选方案**：
- 启动时自动生成随机账号并打印 —— 省一条命令，但凭据会进日志。
- 环境变量里写死 `OT_AUTH_SEED_USERNAME` / `OT_AUTH_SEED_PASSWORD` —— 更简单，但把明文
  密码放进环境变量文件正是本组要消除的形态。
- 自助注册 —— 用户已否决。

### D3：密码哈希用标准库 `hashlib.pbkdf2_hmac`，迭代次数可配置

**选择**：PBKDF2-HMAC-SHA256，存储格式 `pbkdf2_sha256$<iterations>$<salt_b64>$<hash_b64>`，
salt 每账号 16 字节随机，迭代次数默认 600000，由 `OT_AUTH_PBKDF2_ITERATIONS` 覆盖。

**理由**：`argon2` / `bcrypt` / `passlib` **当前一个都没装**，引入它们要动依赖清单、锁文件
与部署环境；PBKDF2-HMAC-SHA256 是 NIST 认可的标准 KDF，OWASP 密码存储清单在列，且只需要
标准库。迭代次数可配置是为了让测试套件不必每次登录都付 600k 迭代的成本——**默认值仍是
生产值，测试用低值是显式配置而非默认值**。

**备选方案**：
- `hashlib.scrypt` —— 同样是标准库且抗 GPU 更强，但参数（n/r/p）需要按机器调内存，
  默认值在受限环境里容易踩坑，且不像 PBKDF2 那样有一份公认的迭代次数口径。
- 引入 `argon2` —— 抗 GPU 最强，但违反"引入依赖前先解释实际收益"：本组只有种子账号、
  单机开发与内部使用，PBKDF2 的 600k 迭代已足够。

### D4：会话令牌用 `secrets.token_urlsafe(32)`，库里只存 SHA-256 哈希

**选择**：签发 43 字符随机令牌（256 位熵），数据库只存 `sha256(token)` 的十六进制摘要。

**理由**：令牌是 bearer 凭证，一旦落库被读出就等于凭据被读出。只存摘要后，读库拿到的是
不可直接使用的值；服务端校验时对来令牌做一次 SHA-256 比对，不需要任何可逆加密，也不需要
签名密钥——所以撤销就是删行，不需要密钥轮换。

**备选方案**：
- 明文存库 —— 查一次即泄露。
- HMAC 签名令牌（无状态）—— 撤回时服务端无法判定令牌是否被撤销，撤销又变成黑名单问题。

### D5：会话载体是 httpOnly + SameSite=Lax 的 Cookie，有效期为单一绝对过期

**选择**：Cookie 名 `opentutor_session`（可配 `OT_AUTH_COOKIE_NAME`），属性 `HttpOnly` +
`SameSite=Lax` + `Path=/`；`Secure` 由 `OT_AUTH_COOKIE_SECURE` 控制（默认关，本地 HTTP
开发需要）；`Max-Age`（与 `Expires` 同步）取 `OT_AUTH_SESSION_TTL_SECONDS`，与服务端记录的绝对
过期时间一致。会话记录带绝对过期时间，默认 7 天（`OT_AUTH_SESSION_TTL_SECONDS`），到期即失效。

**理由**：`SameSite=Lax` 挡掉大部分 CSRF（跨站表单提交不带 Cookie），`HttpOnly` 让前端 JS
读不到令牌。**不做刷新令牌、不做滑动过期**：单一绝对过期意味着"会话什么时候死"是可预测的，
排查和测试都简单；滑动过期会让"7 天没登录就被登出"这种直觉失效。**Cookie 必须带 `Max-Age`**：
浏览器对没有 `Max-Age`/`Expires` 的 cookie 一律按会话 cookie 处理（关闭浏览器即删），那样服务端的
7 天绝对过期形同虚设，"一周内不用再登录"的预期会静默失效。

**备选方案**：
- `SameSite=Strict` —— 更严，但会打断从外部链接跳回前端的场景。
- 滑动过期 —— 体验更"无感"，但会话实际寿命不可预测。

### D6：身份解析改为根应用可注入的单一入口

**选择**：`create_app(settings, *, probes, sub_apps, database_factory, identity_resolver=None)`，
缺省时由 `OT_AUTH_MODE` 构造解析器——`build_identity_resolver(auth_mode, session_reader=…,
cookie_name=…)`；`get_current_user_id` 只是 **header 模式**的解析实现，**不再是默认入口**
（默认 `session` 模式的入口是带会话查询的那个依赖）。路由侧不再直接 `Depends` 模块级函数，
而是通过应用装配绑定解析器。**落地机制**：`backend/app/api/projects.py` 导出工厂函数
`create_projects_router(identity_resolver)`，由它构造路由并把解析器绑定到依赖上；
`backend/app/core/app.py` 在装配时调用
`app.include_router(create_projects_router(resolver), prefix=resolved.api_prefix)`，
**模块级单例 router 不再被 include**。

**理由**：D3 承诺"只替换这一个实现"，但现状是替换点散在 `identity.py` 与
`app/api/projects.py:41` 两处，且**不可注入**——测试无法替换出一个替身身份解析器来证明
"换实现时业务代码零改动"。把解析器做成与 `probes`/`database_factory` 同构的注入参数后，
"替换实现"就是装配层的一次传参，D3 的承诺从约定变成可测试的机制。**领域层与服务层仍然
零改动**。

**关键约束**：FastAPI 的路由依赖在**装饰期**被固定，所以"只给 `create_app` 加参数"并不足以
改变路由实际使用的依赖——必须让 router 本身变成按解析器构造的工厂函数。这条如果漏做，
注入参数就是形同虚设，验收也无从判定。

**备选方案**：
- 保留模块级单例，测试用 FastAPI `dependency_overrides` —— 更小改动，但"可替换"只存在于
  测试里，生产装配仍是硬编码，且 `X-User-ID` 与会话两种模式仍要靠模块内分支。
- 中间件解析并写 `request.state` —— 可行，但 FastAPI 依赖更能直接表达"缺失即拒绝"，
  与 BF 的 D3 保持同构。

### D7：`X-User-ID` 降级为默认关闭的开发开关，非开发模式下**拒绝**而不是忽略

**选择**：新增 `OT_AUTH_MODE`（默认 `session`，可选 `header`）。

`session` 模式（默认）：
- 有有效会话 → 用会话身份；即使同时带了 `X-User-ID` 也**忽略**该头（真实凭证优先，
  该头永远不能覆盖已验证身份）。
- 无有效会话但带了 `X-User-ID` → **401 拒绝**。
- 无会话也无该头 → 401。

`header` 模式（**显式开启的开发开关**）：
- 带非空 `X-User-ID` → 用该头的值；**同一请求里的会话凭证不被采纳**（此模式下会话不是身份
  来源，避免浏览器里残留的旧 Cookie 让开发头"选择不了身份"）。
- 不带头 → 401。

**前端侧必须同步有一个开关**：新增 `VITE_OT_AUTH_MODE`（默认 `session`，可选 `header`），
取值必须与后端 `OT_AUTH_MODE` 一致。`session` 模式下前端不发 `X-User-ID`、依赖 Cookie；
`header` 模式下前端发 `X-User-ID`、不依赖 Cookie。**两侧不一致时前端必然全 401**
（后端 header 模式 + 前端 session 模式 → 前端无身份；后端 session 模式 + 前端 header 模式
→ 前端无会话）。这条写进 `frontend/.env.example` 与两份 README。

**理由**：静默忽略是最危险的一种处理：调用方以为自己在用某个身份，实际上后端在用另一个，
或者后端其实在拒绝而调用方看成了"这个身份没有数据"。**明确拒绝**把"我带了头但没生效"
变成一个响亮的 401。同时"真实凭证优先"这条规则保证该头在任何情况下都不可能**提升**权限
——最坏情况只是被忽略，不会被当成身份来源。

**备选方案**：
- 直接删掉该头 —— 最干净，但会打断现有的手工联调与阶段 C 的浏览器验证票据，
  调试成本高。本组选择保留为显式开关，`header` 模式是**开发期便利，不是生产方案**。
- "有会话优先、没会话回落到该头" —— 等于开后门，被否决。
- 非开发模式下静默忽略 —— 被否决（理由同上）。
- **不提供前端开关、把 `header` 模式限定为"仅 curl / 外部 HTTP 客户端"** —— 这条也可行
  （更小改动），但会让"后端打开 header 模式、前端继续跑本地联调"这条既有工作流直接断掉，
  且现有 `frontend/.env.example` 里"改 localStorage 换用户"的说明无从替换。本组选择**提供
  前端开关**，代价是多一个必须两侧对齐的配置项。

### D8：新增错误码 `invalid_credentials`，不引入 403，越权仍按 404

**选择**：`ErrorCode` 增加 `invalid_credentials`；凭据错误与身份缺失可区分，但两者的**提示
文案对"账号不存在"与"密码错误"完全一致**，避免账号枚举。**账号不存在时也要对一个固定的哑哈希
做一次同参数的 PBKDF2 校验再返回**，避免"账号不存在"比"密码错误"快几十到几百毫秒这一时间侧信道。
**不新增 forbidden/403**：越权访问他人资源仍按 404 处理。

**理由**：BF 的 D4 已经论证过"403 会泄露该 id 确实存在"，本组不能自己推翻它。凭据错误
需要与"没带身份"区分开，是因为这两者的**产品动作不同**：前者是"密码错了，去登录页重试"，
后者是"你还没登录"。同时给 **401** 响应补 `WWW-Authenticate` 头：当前 `ApiError` 处理器不写
headers，而 StarletteHTTPException 处理器只转发异常自带的 headers（本仓两条 401 路径目前都
不会产生 `WWW-Authenticate`），本组为 401 显式补上该头。**该头只属于 401**——404/422/500
响应一律不带，否则客户端与监控看到 422 却带着认证质询会误判。

**备选方案**：
- 复用 `authentication_required` 表示凭据错误 —— 前端无法区分"该去登录页"还是"该提示密码
  错误"，失去分型的意义。
- 越权改 403 —— 被 D4 否决。

### D9：`user_id` 只做长度与字符集校验，不强制 UUID 格式

**选择**：解析层校验长度 ≤ 100（对齐 `learning_projects.user_id` 的 `String(100)`）与字符集
（`[A-Za-z0-9._-]`）；不合法 → 422 `invalid_input`。

**理由**：超长目前会一路走到数据库层：SQLite 上宽松通过，PostgreSQL 上抛数据库异常 →
500 `internal_error`。这是一处真实的方言差异，校验前置顺手消掉。同时**不收紧为 UUID**：
既有测试与探针用的值包括 `user-a` / `user-b` / `dev-user` / `g5-probe`，收紧会破坏它们。
真实会话的 `user_id` 由服务端从 `users.id` 生成（UUID4 字符串，天然满足该字符集），
**不受这里的格式约束**——这层校验的实际风险面是开发开关传入的自由文本，但校验本身作用
于**解析点产出的每一个身份**（含会话身份），以免将来新增别的身份来源时又漏掉这一层。

**备选方案**：
- 强制 UUID —— 会破坏既有测试与探针数据，收益仅是"看起来更规范"。
- 不校验 —— 保留 PostgreSQL 下的 500 方言差异，被否决。

### D10：`users.id` 用 UUID4 字符串，`username` 唯一，`learning_projects.user_id` 存 `users.id`

**选择**：`users(id String(36) PK, username 唯一, password_hash, created_at)`；
`sessions(id, user_id FK, token_hash 唯一, created_at, expires_at)`。会话模式下解析出的
`user_id` 就是 `users.id`。

**理由**：对齐 BF 的 D5（UUID4 字符串主键 + UTC ISO 8601），SQLite 与 PostgreSQL 共用同一份
模型定义。`learning_projects.user_id` 的**列型与语义完全不动**，只是从"客户端可伪造的
自由文本"变成"服务端签发的 `users.id`"。`sessions.token_hash` 建唯一索引，让"按令牌查会话"
是一次索引命中而不是全表扫。

### D11：前端身份模块独立于 `@/hooks/use-learning-data`

**选择**：新建 `frontend/src/auth/session.ts`（当前身份的唯一读写方）+ `useSession()` hook，
用 `useSyncExternalStore` 订阅变化；API 层从它取身份。**会话模块里存的是服务端签发的账号标识**
（登录成功后由 `GET /api/auth/me` 返回、应用启动时再确认一次），不是 localStorage 里手写的自由
文本；localStorage 只在**开发身份模式**下用于存放开发身份值。

**理由**：两个页面测试（`ProjectsPage.test.tsx:61-68`、`WorkbenchPage.test.tsx:62-71`）用
**没有 `importOriginal` 的封闭 `vi.mock('@/hooks/use-learning-data')`** 替换整个模块。
如果把会话 hook 加进那个文件，这两个测试会直接因"mock 上没有该导出"报错。独立模块既避开
这个陷阱，也顺带满足"所有 learning 领域共用同一前缀"的既有约定。

**为什么必须是服务端签发的标识**：Cookie 是 httpOnly，前端 JS 读不到令牌，只能靠
`GET /api/auth/me` 拿到账号标识。若缓存维度仍取自客户端可写的 localStorage 自由文本，那么两个
不同账号在同一浏览器里会得到同一个缓存维度，"换账号后读到上一个账号的列表"这个本组要消灭的
5.7.2 后果就会原样复现——只是从"改 localStorage"变成"换账号登录"。

**开发身份模式的例外**：`header` 模式下**没有**会话，`/api/auth/me` 恒 401，因此开发身份模式下
当前身份**就是** localStorage 里的开发身份值，缓存维度也取它——此时没有服务端签发的标识可用，
开发模式本来就接受"身份是客户端自选"这一事实（它只在本地开发期存在）。因此"缓存维度必须是
服务端签发的标识"这条只约束 **session 模式**；开发身份模式下前端**不**在启动时调
`/api/auth/me`，且该端点的 401 **不**按会话失效处理（否则开发模式会被永久登出）。

**备选方案**：
- Redux / Zustand —— 为一个字段引入新的状态库与心智模型，被否决。
- React Context + `useReducer` —— 可行，但需要一个 Provider 挂载点，而身份需要在 API 层
  （非组件内）也能读到；`useSyncExternalStore` 的极简 store 更适合"模块级单一来源"。

### D12：5.7.2 采用 A-lite + B 组合修法

**选择**：
- **A-lite**：今天唯一会串号的 `projects` 域的 2 个 `queryKey` 模板（`projects` 与
  `project(projectId)`）带上用户维度，连同它们的 6 处引用点（2 处 query 键 + 4 处
  `invalidateQueries` 前缀）一起改；其余 13 个模板暂不动——它们的领域还没接后端，Mock
  数据与用户无关。**键形状写死**：列表键 `['learning','projects',<userId>]`、详情键
  `['learning','projects',<userId>,<projectId>]`——用户维度段放在**公共前缀之后、项目 id 之前**，
  这样 `learningKeys.projects(userId)` 仍然是 `learningKeys.project(userId, id)` 的**前缀**，
  4 处 `invalidateQueries` 才能同时刷新列表与详情（这是现有代码里明写的依赖）。用户维度段的
  **取值来源按身份模式**：session 模式取服务端签发的 `userId`（D11），header 模式取本地开发
  身份值——键的**形状**两种模式完全一致，变的只是填进去的值。
- **B**：身份变化时失效缓存（`queryClient.clear()` 或按前缀移除）。
- **护栏**：加一条自动化用例，断言"任何登记为后端支撑的领域，其 `queryKey` 模板必须包含
  用户维度段"；并把"新领域接入后端时必须同时带上用户维度"写成架构约束。

**理由**：A 消除根因、B 保证"即使将来漏改某个键模板也不会串号"，两者成本都很低
（`use-learning-data.ts` 的 6 处引用点 + 2 个模板）。**不做 15 个模板的全量重构**：那会
让其余 13 个纯 Mock 模板也按用户重复取数，收益为零、回归面很大。

**备选方案**：
- 只做 B —— 对"同标签页 devtools 直改 localStorage"无效（storage 事件只跨标签页触发），
  而本仓的验证工作流恰恰是"改完刷新"。只做 B 不够。
- 全量 A（15 个模板） —— 收益极低、回归面大，被否决。
- 用 `LOCAL_STALE_TIME` 调小来"缓解" —— 缩小窗口但不消除问题，且给所有 learning 查询
  带来无谓重取，被否决。

### D13：前端的 401 处理与 mock 模式边界

**选择**：`requestJson()` 收到 401 时**按错误码分流**：
- `code === 'authentication_required'`（会话缺失/过期/撤销）→ 转成"未登录"状态（清空当前身份、
  失效缓存），页面进入"请先登录"态并提供进入 `/login` 的入口。
- `code === 'invalid_credentials'`（登录凭据被拒）→ **原样抛给调用方**，不清身份、不清缓存，
  由登录页展示后端文案。

其他状态码与网络错误**不**转成未登录态。新增 `/login` 路由页（登录表单）与登出入口。
**纯 Mock 数据源下不拦截 401**（不会有 401），也不要求登录。

**开发身份模式下的例外**：`header` 模式下前端**不**调 `/api/auth/me`（后端该端点要求会话，
恒 401），因此这条分流规则对开发身份模式没有适用对象——若误调并按 `authentication_required`
处理，开发模式会被永久清空身份。开发身份模式下业务请求本身也不带会话凭证，带的是开发头，
后端在 `header` 模式下按头归属，不会返回 401。

**理由**：401 是**会话层**的信号，不是某个页面的错误。只在个别页面处理 401 会让"会话过期"
在不同页面表现不一致。集中处理需要一个"当前身份"状态，这就是 D11 的模块。但**两类 401 的
产品动作不同**：会话失效是"你还没登录，去登录页"，凭据被拒是"密码错了，就地重试"——若一律
按 401 转未登录态，登录页会显示"请先登录"而不是"密码错误"，并把当前身份与缓存一并清掉，
spec 里"凭据错误与身份缺失可区分"这条需求在实现层就被抹平了。

**唯一 HTTP 入口**：认证客户端 `frontend/src/api/domain/auth.ts` 必须复用与 `learning.api.ts`
相同的请求入口（把 `requestJson()` 导出，或把请求与错误解析抽到 `frontend/src/api/http.ts`
供两者共用），**不得出现第二个 fetch 调用点**——否则 401 分流与错误解析会出现两份实现，
登录页与其它页面的 401 语义必然不一致。

**备选方案**：
- 只做错误横幅、不跳登录页 —— 改动更小，但用户会停留在一个永远加载失败的页面上。
- 引入全局"受保护路由"概念 —— 交互更完整，但会与 Mock 模式打架（Mock 下永远没有身份，
  守卫会挡住全部演示）。本组选择"未登录态 + 入口"这种弱守卫。

### D14：领域层、服务层与业务表结构零改动

**选择**：`app/domain/projects.py`、`app/services/`、`learning_projects` 表结构与索引**一行
不改**。归属用户的填充、客户端提交被忽略、按 `(id, user_id)` 过滤、越权按 404，全部保持。

**理由**：本组换的是"身份从哪来"，不是"身份怎么用"。BF 的 D4 已经把这些语义钉死并有测试
覆盖；任何"顺手改一下"的冲动都会扩大回归面。

### D15：存量开发数据归属漂移由 provisioning 命令一次性改归属

**选择**：`learning_projects` 里那些 `user_id` 为 `demo` / `dev-user` 之类、解析不到任何账号
的行，在 provisioning 命令创建**该安装中的第一个账号**时，**一并改归属到该账号**（幂等、
一次性）。**只有第一个账号触发**：为第二个及以后的账号执行 provisioning 时**不改归属**，
否则开发者 B 的开通动作会把开发者 A 的演示数据转移走——那是一次静默的破坏性数据改动。
判定规则：**孤儿行 = `user_id` 不存在于 `users.id` 的行**；命令在报告里打印被改归属的**行数**，
不打印行内容。

**理由**：这些行是开发期的假数据，改归属后它们立刻变成"某个真实账号的项目"，本地开发
能立刻看到有内容的界面，而不是一个空列表。**保留孤儿行**（不处理）会让本地开发每次都看到
空列表；**直接清空开发库**会丢掉开发者自己造的数据。

**前提说明**：改归属只在 **session 模式**下有意义——`header` 模式的身份是自由文本
（`dev-user` 等），改归属到 UUID 账号后这些行在 header 模式下永远读不到。这是刻意取舍：
`header` 模式是开发期便利，本地开发要用有内容的界面时走 session 模式 + 真实账号。

**备选方案**：
- 清空开发库 —— 破坏开发者本地数据。
- 保留孤儿行 —— 本地开发看到空列表，等于新功能"看起来没生效"。

### D16：OpenSpec 归档顺序锁定为 PWF → BF → 本变更

**选择**：本变更**可以先写、先实施**，但归档必然排在 `product-workspace-foundation` 与
`backend-foundation` 之后。因为本变更对 `backend-service-baseline` 写的是 MODIFIED delta，
而该能力的主规范目前**不存在**——只有 ADDED 需求能凭空创建主规范。

**理由**：这是 OpenSpec 的同步契约决定的硬顺序，不是偏好。BF 对 `product-data-foundation`
是 MODIFIED-only delta，而 PWF 对它有 ADDED，所以 PWF 必须先归档；BF 归档后
`backend-service-baseline` 主规范才存在，本变更的 MODIFIED 才有被修改的对象。

**备选方案**：
- 只写 ADDED、把身份来源的变化完全收进新能力 `authentication` —— 可以规避归档阻断，但代价是
  `backend-service-baseline` 的主规范会继续写着"身份取自请求头"，与实际行为**永久矛盾**。
  本组选择写完整的 MODIFIED delta（内容正确），并把归档阻断显式登记在 `tasks.md` 的
  「Workflow follow-up」里。

### D17：Agent Runtime 的身份收敛本组只落约束，不实施

**选择**：记录约束——挂载 Agent Runtime 子应用时，必须由中间件**剥掉外部传入的
`X-User-ID`** 并用已验证身份重新注入，使 OpenTutor 与 `agentscope` 的 `deps.py` 解析出
同一个 `user_id`；Runtime 的下载令牌也必须绑定同一 id。实施归 Runtime 挂载组。

**理由**：`agentscope/` 是独立上游仓库，不在 OpenTutor 版本管理内，本组不改它的任何源码。
但如果不把这条约束写下来，Runtime 挂载那天很容易直接把 OpenTutor 的 Cookie 透传给上游，
让上游那条 `X-User-ID` 依赖重新变成身份来源——**那等于把刚建好的鉴权拆掉**。

### D18：既有测试必须改写而非删除

**选择**：受影响的既有用例（后端身份相关、前端"用户身份注入"整块）在本组内**一次性改写**，
不允许删用例或放宽断言来"让它变绿"。

**理由**：BF `tasks.md` 的遗留里已经出现过"用改断言消掉失败"的先例。删掉的断言就是消失的
回归保护，改宽的断言会掩盖真实缺陷。

## Risks / Trade-offs

- **`X-User-ID` 成为鉴权后门** → 默认关闭 + 非开发模式下 401 拒绝 + "真实凭证优先、头不可
  覆盖"三条规则各自有测试锁定（后者只约束默认 session 模式；`header` 模式是显式开启的开发
  开关，此时头是唯一身份来源、会话不被采纳）；`header` 模式在启动日志里打**警告**；文档里
  写明"不是生产方案"。
- **前后端鉴权模式配置不一致** → 后端 `OT_AUTH_MODE` 与前端 `VITE_OT_AUTH_MODE` 必须对齐，
  不一致时前端全部 401。写进 `frontend/.env.example` 与两份 README，并在前端启动时把当前
  身份模式打进控制台，便于一眼看出错配。
- **越权语义被"标准化"成 403** → spec 明确写"越权仍按 404"，并保留 BF 已有的 404 用例，
  新增"会话 A 访问会话 B 的项目 → 404 且响应体不含该项目名"的用例。
- **存量 SQLite 数据归属漂移** → provisioning 命令一次性幂等改归属（D15）；若仍有解析不到
  账号的行，读写时按"不存在"处理，不报错。
- **打破既有测试**（后端 `tests/test_identity.py` 5 条、`test_projects_api.py` 身份相关、
  `test_project_transactions.py`、`test_real_constraint_failures.py`；前端
  `learning.api.test.ts` 7+1 条、`learning.test.ts` 1 条） → 集中在"后端身份"与"前端身份"
  两个批次里改写，每批结束跑全套；用例数只增不减地记账。
- **封闭 `vi.mock` 工厂隐藏耦合** → 身份模块独立于 `use-learning-data`（D11）；但这意味着
  页面测试要**显式** mock 身份模块，若忘记会出现"测试里没有登录态"的隐性失败——
  用一条"页面在未登录态下渲染登录入口"的用例兜住。
- **PostgreSQL 迁移面扩大（放大 BF 5.7.6 的未验证风险）** → 本组新增两条迁移
  （`users`、`sessions`），必须写进上线前的 PostgreSQL 验证清单；本地只跑 SQLite。
- **缓存串号在新会话场景复现** → A-lite + B 双重修法 + 护栏用例（D12）。
- **错误契约双写**（`ApiError` 与 StarletteHTTPException 两个处理器行为不一致） → 本组顺手
  对齐 `WWW-Authenticate`，但**不合并两个处理器**，避免一次性改动影响面过大。
- **PBKDF2 600k 迭代拖慢测试** → 迭代次数可配置，测试套件用低值配置（显式，非默认值）。
- **范围膨胀** → 不做清单已写进 proposal 与本文件的 Non-Goals；任何新想法另开变更。
- **归档顺序硬阻断** → 已在 D16 与 `tasks.md` 显式登记；归档前必须先归档 PWF 与 BF。

## Migration Plan

1. **前置独立小步**：先单独落地 BF 遗留 5.7.1 的最小修法（hybrid 下项目级非 projects 领域
   显示"尚未接入真实后端"），改动只在 `frontend/src/pages/`，需重跑阶段 C 浏览器层并改写
   `hyb-20` / `hyb-22` 两条断言。**这是独立变更，不在本变更内。**
2. **后端 · 身份层**：`create_app` 增加 `identity_resolver` 注入参数；实现
   `session` / `header` 两种模式；补 `user_id` 长度与字符集校验（422）；`X-User-ID` 进
   OpenAPI。**第 2 步与第 4 步必须同一次交付上线**：`session` 模式依赖第 4 步的登录端点，
   中间态（只有 `session` 模式、没有登录端点）不发布，否则没有任何办法拿到会话。
3. **后端 · 数据层**：新增 `users` / `sessions` 表与两条 Alembic 迁移；新增密码哈希与会话
   工具模块；新增 provisioning 命令。
4. **后端 · 端点**：`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`；
   新增 `invalid_credentials` 错误码；补 `WWW-Authenticate`。
5. **前端 · 身份层**：新增 `frontend/src/auth/session.ts` 与 `useSession()`；新增前端身份模式
   开关 `VITE_OT_AUTH_MODE`（默认 `session`，须与后端 `OT_AUTH_MODE` 对齐）；API 层在
   session 模式下停止发送 `X-User-ID`、改为携带 Cookie；401 按错误码分流处理。
6. **前端 · 缓存**：projects 域 `queryKey` 加用户维度（形状 `['learning','projects',<userId>]` /
   `['learning','projects',<userId>,<projectId>]`）；身份变化时失效缓存；加护栏用例。
7. **前端 · 界面**：`/login` 路由页与登出入口。
8. **收口**：`OT_AUTH_MODE` 默认关闭（`session`）；`header` 模式启动时打警告日志；更新
   `docs/architecture/backend-foundation.md` 的 §2/§3/§4/§5.1/§5.2/§6/§7/§7.1/§10、
   `backend/README.md`、`frontend/.env.example`、两份前端 README、`vite.config.ts` 注释，
   并**创建**仓库根目录的 `GLOSSARY.md`（用户 / 会话 / 身份词条）。

**部署与回滚**

- 后端迁移只增不自动删：`alembic upgrade head` 建 `users` / `sessions`；
  `alembic downgrade -2`（或 `alembic downgrade base`）可回退掉 `sessions` 与 `users` 两条迁移，
  回到只有 `learning_projects` 的状态；**只回退一条会留下 `users` 表**。
- **BREAKING**：后端在默认配置下不再接受仅凭 `X-User-ID` 的请求——现有的手工联调与浏览器
  验证票据需要改为登录。若要用开发开关，后端须设 `OT_AUTH_MODE=header` **且**前端须设
  `VITE_OT_AUTH_MODE=header`（两侧必须对齐，否则前端全部 401）；该开关只用于开发期。
- 前端回滚：把 `VITE_OT_DATA_SOURCE` 改回 `mock` 并重启即可，后端与数据库不受影响。
- 数据回滚：改归属是幂等的一次性操作，不做反向迁移（本地开发数据不值得维护反向路径）。

## Open Questions

- 会话默认有效期 7 天是本设计的取值，尚未与产品口径对齐；若要更短（如 1 天）或更长
  （30 天），只影响 `OT_AUTH_SESSION_TTL_SECONDS` 的默认值与对应用例，不改变规格与结构。
- provisioning 命令的最终形态（`python -m app seed-account` 还是独立脚本）属于实现细节，
  待 `backend/app` 的 CLI 组织方式确定后再定；但**密码通道已定死**：只从交互式终端提示或
  标准输入读取，不接受命令行参数、也不接受环境变量。
- `GET /api/auth/me` 的响应体字段集收敛为**至少 `userId` 与 `username`**（本组只保证"能回答
  当前是谁"）；是否后续加显示名，留待前端设置页的展示需求确定后再定。
- 生产环境 PostgreSQL 的迁移执行方式与验证窗口（BF 5.7.6 的清单）随部署形态确定后再排。
