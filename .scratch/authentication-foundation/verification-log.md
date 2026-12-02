# 身份与鉴权 · 浏览器端到端验证记录

**日期**：2026-11-20
**对应**：`openspec/changes/archive/2026-12-03-authentication-foundation/tasks.md` 任务 6.4
**结论**：全部断言通过

## 环境

| 项 | 值 |
| --- | --- |
| 后端 | `uv run uvicorn app.main:app --port 8021`，`OT_DATABASE_URL=sqlite+aiosqlite:///C:/tmp/g6/e2e.db` |
| 前端 | `npm run dev -- --port 5180`，`VITE_OT_DATA_SOURCE=hybrid`、`VITE_OT_HYBRID_DOMAINS=projects`、`VITE_OT_AUTH_MODE=session`、`OT_API_TARGET=http://127.0.0.1:8021` |
| 数据库 | 迁移到 `0004_sessions`；`python -m app seed-account` 开通 `alice` 与 `bob`（密码经标准输入传入） |
| 浏览器 | playwright-cli，Chromium |

账号 A = `alice`（服务端签发标识 `542895e7-fc82-4900-ac19-5d940d9d5309`）
账号 B = `bob`（服务端签发标识 `90cd15c6-c96b-48cf-acda-b4d25d900dc6`）

## 步骤与断言

### 1. 未登录时的入口

访问 `/projects`。

- 侧边栏出现「登录」链接，`href=/login` ✔
- 业务请求返回 401；`GET /api/auth/me` 同样 401（浏览器控制台记为网络错误，属预期）

### 2. 用 A 登录并创建一个项目

`/login` 提交 `alice` / `alice-pw`。

- 跳转到 `/`，侧边栏显示服务端签发的 UUID 与「退出」按钮 ✔
- `/projects` 显示空态「还没有学习项目」 ✔
- 新建项目「Alice 的私密项目」→ 落到 `/projects/08191df6-9170-46a9-8cd6-c1519f7e4a5a`，页面含该项目名 ✔

### 3. 登出

点击侧边栏「退出」。

- 侧边栏恢复为「登录」链接，身份文本消失 ✔
- 服务端会话被撤销（旧 Cookie 不再被接受，见 `tests/test_auth_api.py::test_logout_revokes_the_session_on_the_server`）

### 4. 用 B 登录：跨账号隔离

`/login` 提交 `bob` / `bob-pw`，再访问 `/projects`。

- 项目列表为空，页面显示「还没有学习项目」 ✔
- 页面**不含**「Alice 的私密项目」 ✔
- 直接访问 A 的项目详情 `/projects/08191df6-…` → 显示「项目不存在 / 未找到该项目」 ✔（越权按 404，不泄露项目名）

### 5. 换回 A：项目仍在

登出 B、重新用 A 登录，访问 `/projects`。

- 列表**重新取回**「Alice 的私密项目」 ✔
- 侧边栏身份仍为 `542895e7-…`（服务端签发的同一个账号标识） ✔

## 缓存不串号的判断依据

- A 与 B 的查询键分别为 `['learning','projects','542895e7-…']` 与
  `['learning','projects','90cd15c6-…']`，键不同，B 不可能读到 A 的缓存条目
  （单元层见 `src/hooks/use-learning-data.test.tsx`）。
- 身份变化时 `App` 的 `IdentityCacheBoundary` 按 `['learning']` 前缀丢弃上一个身份的缓存。

## 截图

- `e2e-alice-projects.png` —— A 重新登录后，项目列表重新取回「Alice 的私密项目」。

## 未覆盖

- 会话过期的浏览器行为（需要等待 TTL 或手工改库）未在浏览器层验证；
  单元层由 `test_auth_api.py` 与会话工具的过期判定用例覆盖。
- 本记录只用 SQLite 跑通；PostgreSQL 仍需按 BF 5.7.6 的清单在部署前验证。

---

# 加固轮验证（2026-11-21）

## A1 / A3：会话清理与工作因子升级（真实库 + 真实 HTTP）

准备：把 `demo` 账号的哈希手工改写为 `pbkdf2_sha256$1000$…`（模拟"配置升级后尚未登录的老账号"），
并向 `sessions` 插入一条已过期会话（`token_hash = "a"*64`）。

然后通过 HTTP 登录 `demo`（服务配置 `OT_AUTH_PBKDF2_ITERATIONS=600000`）。

| 断言 | 登录前 | 登录后 |
| --- | --- | --- |
| 存储哈希的迭代次数 | `pbkdf2_sha256$1000$` | `pbkdf2_sha256$600000$` ✔ |
| 过期会话行数 | 1 | 0 ✔ |
| 未过期会话 | 保留 | 保留 ✔ |

结论：登录成功会把存储哈希原地升级到当前工作因子（A3），并在签发新会话前清理过期记录（A1）。

## A4：跨站写请求的来源校验（真实 HTTP）

后端以 `OT_AUTH_TRUSTED_ORIGINS=https://app.example,http://localhost:5180` 启动。

| 请求 | 结果 |
| --- | --- |
| `POST /api/auth/logout` + `Origin: https://evil.example` | **403** `{"code":"csrf_rejected","message":"请求来源不在受信列表中"}` ✔ |
| 同上 + `Origin: https://app.example` | 204 ✔ |
| 同上，不带 `Origin` | 204 ✔ |
| `GET /api/health` + `Origin: https://evil.example` | 200（安全方法不校验）✔ |

## C5：跨账号直接访问不泄露缓存（浏览器）

前置：`demo` 与 `bob` 两个账号；`demo` 创建一个项目
`/projects/bcf91c2b-ba2d-4d1c-849b-52d380c361ce`（名称「demo 的私有项目」）。

步骤与断言：

1. `demo` 登录 → 创建项目 → 详情页显示项目名 ✔
2. 登出 → 侧边栏恢复「登录」入口，身份文本消失 ✔
3. `bob` 登录（身份 `bd2c6f22-…`，与 demo 的 `aa262cc3-…` 不同）✔
4. 直接打开 `demo` 的项目详情 URL → 显示「未找到该项目」，
   **页面文本不含「demo 的私有项目」** ✔（证明没有读到 demo 身份的缓存条目）
5. `bob` 的项目列表 → 「共 0 个项目」，不含 demo 的项目 ✔

截图：`e2e-bob-empty-projects.png`。

> 说明：产品没有"不登出直接切换账号"的入口（切换必然经过登出或重新登录），
> 因此浏览器层验证的是"上一次身份的缓存不会出现在下一次会话里"。
> 纯身份 A→B 的切换（`setCurrentIdentity` 直接变化）由单元测试覆盖：
> `use-learning-data.test.tsx`（键随身份变化）与 `IdentityCacheBoundary.test.tsx`（清缓存）。

