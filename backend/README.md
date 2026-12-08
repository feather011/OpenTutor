# OpenTutor Backend

OpenTutor 学习领域的业务后端。

这一层只承载 OpenTutor 自己的 Learning Domain 业务：**不依赖、不导入 AgentScope**。
Agent Runtime 将来会以子应用的形式挂载到根应用上，但业务逻辑不依赖它。

## 当前阶段

**第 1 组：Backend Service Baseline**

- 独立的 FastAPI 根应用，全部业务路由注册在它上面，前缀 `/api`；
- 统一的运行时配置（环境变量 + 默认值，非法值启动即报错）；
- 统一且**可注入**的身份解析依赖（默认取自已验证的服务端会话；`X-User-ID` 是默认关闭的开发开关，缺失一律拒绝、无默认兜底用户）；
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
- 业务服务层 `app/domain/projects.py`：创建、列表（支持按状态过滤）、按 id 取回、更新、删除，
  业务规则不依赖 HTTP，也不依赖 ORM；
- 关系派生的**唯一**入口 `app/domain/project_relations.py`，并用 `relationsAvailability`
  （**对象**，按关系类型逐项给出 `available` / `unavailable`）区分"确实没有关系"与
  "关系尚未持久化"；
- 业务路由 `app/api/projects.py`：`POST/GET /api/projects`、`GET/PATCH/DELETE /api/projects/{id}`
  （删除只删项目与它的项目关联，**关联的资源本身保留**）；
- 进度是派生值：`percent = 0`、`basis = "estimated"`、`evidenceCount = 0`，
  摘要描述"目前没有学习证据"、不依赖创建时间；`updatedAt` **微秒级**严格递增
  （保证范围是顺序更新，两次顺序更新在毫秒精度下可能显示相同）。

已具备：资源、学习任务、知识结构（章节 / 知识点 / 资源关联 / 前置关系）、评估与学习证据
（评估 / 题目 / 作答 / 掌握度）以及学习活动（由业务操作自动产生）的真实表与接口；
尚未具备（属于后续分组）：主观题批改、学习计划。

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
│   │   ├── identity.py    # 身份解析（session / header，可注入）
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

迁移 `0036_mentor_teaching_mode` 为导师消息增加可空的教学方式列。降级时若存在任何非空记录会拒绝执行：先导出或显式清除这些用户请求，避免静默删除重试需要保留的数据。发送 `teachingApproach` 的前端应与后端同步部署；旧后端不会在 `message_start` 中报告该字段，新前端会提示“未确认”，不会把缺失当作已生效。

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

## 认证

默认身份模式是 `session`：先 `POST /api/auth/login` 用账号密码换一个 httpOnly 会话
Cookie，之后所有业务请求都靠它认证。账号由运维侧命令开通（无自助注册）：

```bash
printf 'dev-password\n' | uv run python -m app seed-account alice
```

`X-User-ID` 请求头是**默认关闭的开发开关**：只有 `OT_AUTH_MODE=header` 时它才是身份
来源，且该模式没有鉴权能力，仅用于本机开发（启动日志会打警告）。

## 业务 API

业务前缀默认 `/api`，所有业务接口都要求**有效会话**（缺失或过期一律 401）。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/auth/login` | 凭据换会话 Cookie（响应体不含令牌） |
| `POST` | `/api/auth/logout` | 撤销会话并清除 Cookie |
| `GET` | `/api/auth/me` | 当前账号 |
| `POST` | `/api/projects` | 创建项目（成功 201），**只有 `name` 必填** |
| `GET` | `/api/projects` | 列出当前用户的项目，可用 `?status=paused` 过滤（**单值**，暂不分页） |
| `GET` | `/api/projects/{id}` | 取单个项目 |
| `PATCH` | `/api/projects/{id}` | 更新项目，未提供的字段保持不变 |
| `DELETE` | `/api/projects/{id}` | 删除项目、它的资源关联、任务、知识结构与评估（204）；资源本身保留 |
| `GET` | `/api/resources` | 列出资源，支持 `?projectId=` `?category=` `?type=` `?q=` |
| `POST` | `/api/resources` | 创建资源（201），只有 `title` 必填 |
| `POST` | `/api/resources/web/previews` | 安全抓取并提取一个公开网页，创建短生命周期预览候选；不创建资源/项目关联/活动 |
| `GET` | `/api/resources/web/previews` | 列出本人未过期 pending 预览候选（`?projectId=` 可选），不含完整正文 |
| `GET` | `/api/resources/web/previews/{candidateId}` | 重新打开候选，返回即将保存的完整提取前缀、截断/覆盖与有效期；过期/取消返回 410 |
| `DELETE` | `/api/resources/web/previews/{candidateId}` | 取消 pending 预览（幂等）；confirmed 返回 409 |
| `POST` | `/api/resources/web/previews/{candidateId}/confirm` | 确认候选并原子创建网页资源、不可变快照、项目关联与活动；首次 201，重放 200，资源已删除 410 |
| `GET` | `/api/resources/{id}` | 取单个资源；网页资源带 `webSnapshot` 元数据，不返回快照正文 |
| `GET` | `/api/resources/{id}/text?projectId=` | 按顺序取全文段落；TXT/Markdown 无页号，文本 PDF 带物理页号，网页快照带 `webCoverage` |
| `GET` | `/api/resources/{id}/segments/{paragraphId}?projectId=` | 取一个可核验的文本/PDF/网页快照段落（引用展开）；PDF 同时返回物理页号；校验账号与项目，不可读返回 422 |
| `POST` | `/api/resources/{id}/quick-practice` | 由当前资料生成两道单选题并直接创建可作答评估（201；同一 `clientRequestId` 重放 200；草稿不暴露给导师审题接口） |
| `PATCH` | `/api/resources/{id}` | 更新资源；`projectIds` 提供即全量替换关联 |
| `DELETE` | `/api/resources/{id}` | 硬删除资源及其项目关联（204） |
| `GET` | `/api/tasks` | 列出任务，支持 `?projectId=` `?status=` |
| `POST` | `/api/tasks` | 创建任务（201），`projectId` 与 `title` 必填；项目必须属于当前账号 |
| `GET` | `/api/tasks/{id}` | 取单个任务 |
| `PATCH` | `/api/tasks/{id}` | 更新任务；`dueDate: null` 清空截止日期，不提供表示不改；传 `projectId` 一律 422 |
| `DELETE` | `/api/tasks/{id}` | 硬删除任务（204） |
| `GET` | `/api/learning-path/drafts` | 列出学习路径草稿，支持 `?projectId=`；只返回当前账号的数据 |
| `POST` | `/api/learning-path/drafts` | 创建草稿（201）；`projectId` 与 `goal` 必填，生成搜索建议但不创建资源/知识点/任务/计划 |
| `GET` | `/api/learning-path/drafts/{id}` | 取单个草稿；跨账号 404 |
| `GET` | `/api/learning-path/drafts/{id}/execution?today=` | 已应用路径的只读执行视图：步骤、当前任务/计划日期、资料可用性、节点级评估证据与练习记录、可解释建议；`today` 默认服务器日期，非法日期 422；使用只读快照事务 |
| `PATCH` | `/api/learning-path/drafts/{id}` | 修改目标/时间范围/学习投入；`version` 必填，版本冲突 409 |
| `PUT` | `/api/learning-path/drafts/{id}/sources` | 保存选中的项目资料与已验证候选；只接受可读项目资源和已验证候选，版本冲突 409 |
| `POST` | `/api/learning-path/drafts/{id}/generate` | 用选中证据生成结构化步骤；只保存草稿，不创建资源/知识点/任务/计划/评估 |
| `PUT` | `/api/learning-path/drafts/{id}/steps` | 编辑步骤字段/顺序/日期/先修；`version` 必填，来源 ID/段落 ID 只读并由服务端重核验 |
| `POST` | `/api/learning-path/drafts/{id}/apply` | 绑定 `version` 原子应用；同版本重复/并发返回同一组 ID，跨账号 404，旧版本/过期步骤冲突 409 |
| `POST` | `/api/learning-path/drafts/{id}/candidates/links` | 保存用户选中的公开链接为待验证候选；重复链接不重复创建 |
| `POST` | `/api/learning-path/drafts/{id}/candidates/imports` | 取回并验证用户选择的公开 PDF/TXT/Markdown；固定到校验过的公网 IP，10 MB / 20 秒上限 |
| `POST` | `/api/learning-path/drafts/{id}/candidates/files` | 以 `application/octet-stream` 上传 PDF/TXT/Markdown；文件名走 `filename` 查询参数，版本走 `version`，源 MIME 走 `X-File-Content-Type` |
| `DELETE` | `/api/learning-path/drafts/{id}/candidates/{candidateId}?version=` | 删除草稿候选并递增草稿版本 |
| `GET` | `/api/knowledge/chapters` | 列出章节，支持 `?projectId=` |
| `POST` | `/api/knowledge/chapters` | 创建章节（201）；`projectId` 与 `title` 必填 |
| `GET` | `/api/knowledge/chapters/{id}` | 取单个章节 |
| `PATCH` | `/api/knowledge/chapters/{id}` | 改标题 / 说明 / 排序；`projectId` 不可改 |
| `DELETE` | `/api/knowledge/chapters/{id}` | 删除章节及其知识点（204）；资源保留 |
| `GET` | `/api/knowledge/nodes` | 列出知识点，支持 `?projectId=` `?chapterId=` `?resourceId=` |
| `POST` | `/api/knowledge/nodes` | 创建知识点（201）；`chapterId` 与 `title` 必填 |
| `GET` | `/api/knowledge/nodes/{id}` | 取单个知识点 |
| `PATCH` | `/api/knowledge/nodes/{id}` | 改字段与关系；`resourceIds`/`prerequisiteIds` 提供即全量替换 |
| `DELETE` | `/api/knowledge/nodes/{id}` | 删除知识点（204）；资源保留 |
| `GET` | `/api/assessments` | 列出评估，支持 `?projectId=` `?status=` |
| `POST` | `/api/assessments` | 创建草稿（201）；项目、标题与至少一道题必填 |
| `GET` | `/api/assessments/{id}` | 详情（题目与选项，**不含正确答案**） |
| `PATCH` | `/api/assessments/{id}` | 编辑（仅草稿；已完成 409） |
| `DELETE` | `/api/assessments/{id}` | 删除评估与作答（204） |
| `POST` | `/api/assessments/{id}/submit` | 提交作答并返回结果 |
| `GET` | `/api/assessments/{id}/result` | 结果视图（未提交 409） |
| `GET` | `/api/activities` | 列出活动（按时间倒序），支持 `?projectId=` `?limit=` |
| `DELETE` | `/api/activities/{id}` | 删除自己的一条历史活动（204） |
| `GET` | `/api/plan` | 学习计划区间视图（`?from=` `?to=`，跨度 ≤62 天；可选 `?today=`）；含 `reviewEntries` |
| `POST` | `/api/plan/entries` | 安排任务（201）；已完成 422，重复安排 409 |
| `PATCH` | `/api/plan/entries/{id}` | 移动安排日期 |
| `DELETE` | `/api/plan/entries/{id}` | 取消安排（204）；任务保留 |
| `POST` | `/api/question-bank/items` | 收藏已提交评估中的错题（201 新建 / 200 已存在；正确题 422） |
| `GET` | `/api/question-bank/items` | 题库列表，可用 `?projectId=` / `?nodeId=` 过滤（仅本人项目） |
| `GET` | `/api/question-bank/items/{id}` | 题目快照、原始错答（导入题为空）、知识点与复练记录；首次复练前不返回答案/解析/来源 |
| `POST` | `/api/question-bank/items/{id}/attempts` | 提交一次复练，返回独立尝试（201） |
| `PUT` | `/api/question-bank/items/{id}/nodes` | 全量替换题目的知识点关联（仅同项目节点） |
| `POST` | `/api/question-bank/imports/preview` | 预览 CSV（`text/csv`，`?projectId=`）：分类计数与行状态，零写入 |
| `POST` | `/api/question-bank/imports` | 确认导入；只保存有效且不重复的行（有新题 201 / 否则 200） |
| `POST` | `/api/review-items` | 加入待复习（201 新建 / 200 已存在，不移动已改日期） |
| `PATCH` | `/api/review-items/{id}` | 调整复习日期 |
| `GET` | `/api/mentor/sessions` | 列出导师会话，支持 `?projectId=` `?limit=` |
| `POST` | `/api/mentor/sessions` | 创建项目绑定会话（201） |
| `GET` | `/api/mentor/sessions/{id}` | 会话摘要与项目可用性 |
| `GET` | `/api/mentor/sessions/{id}/messages` | 消息分页 |
| `POST` | `/api/mentor/sessions/{id}/messages` | 发送消息，返回 `text/event-stream`；`answerScope` 为 `general` / `project` / `selected`；`teachingApproach` 为 `auto`（默认）/ `direct` / `hint` / `guided`，记录在用户轮并由 `message_start` 回报，重试沿用原轮（旧消息为 `null`，按改版前行为）；可选 `focus {resourceId,paragraphId}` 只使用服务端核验的该段作为证据；可选 IANA `clientTimezone` 用于学习建议的本地日期；建议意图会推送 `suggestions` 块并持久化；并发 409 |
| `POST` | `/api/mentor/sessions/{id}/messages/{messageId}/retry` | 重试失败助手消息；可选 body `{clientTimezone?}`，缺省回退服务器日期；新助手消息重新生成建议块 |
| `POST` | `/api/mentor/sessions/{id}/interrupt` | 停止生成（202） |
| `POST` | `/api/mentor/sessions/{id}/exercise-drafts` | 由选中资料生成两道单选题草稿（201）；只存草稿，不建评估 |
| `GET` | `/api/mentor/exercise-drafts/{id}` | 读取自己的练习草稿（跨账号 404） |
| `POST` | `/api/mentor/exercise-drafts/{id}/confirm` | 确认草稿并创建一份评估；重复/并发确认返回同一份 |
| `PUT` | `/api/mentor/sessions/{id}/resources` | 全量替换本会话选中的资料（仅限本项目、本账号） |
| `DELETE` | `/api/mentor/sessions/{id}` | 删除会话与消息（204） |
| `GET` | `/api/mentor/credentials` | 列出当前账号的凭据与 `activeId`（只返回元数据） |
| `POST` | `/api/mentor/credentials` | 新增凭据（201）；第一条自动设为 active |
| `PATCH` | `/api/mentor/credentials/{id}` | 更新凭据（重新加密） |
| `POST` | `/api/mentor/credentials/{id}/activate` | 切换当前使用中的凭据 |
| `DELETE` | `/api/mentor/credentials/{id}` | 删除凭据；删除 active 时自动回退 |
| `POST` | `/api/mentor/credentials/test` | 用表单凭据发起一次最小真实请求，返回耗时或可读错误；不落库 |
| `GET` | `/api/mentor/credentials/providers` | AgentScope 支持的 Provider；归一化为 `{type, title, fields}` |
| `GET` | `/api/mentor/credentials/models` | AgentScope 离线模型目录（`?provider=`）：name/label/status/contextSize |

跨用户访问一律按 **404** 处理（不返回 403）。错误响应固定为
`{"code", "message"}`（+ 可选 `details`）。

网页资源不保存 `resource_files` 原文件：正文来自通过确认保存的不可变快照，
`webSnapshot` 只暴露来源 URL、抓取时间、charset、extractor、字符/字节数与截断信息。
再次导入同一 URL 会创建新的资源；旧快照和旧引用保持不变。网页快照暂不支持
`quick-practice`，返回 `practice_unsupported_format`。

任务的排序规则由服务端决定：未完成在前 → 截止日期升序（无截止日期的排在后面）
→ 创建时间倒序。状态只有 `todo` / `in-progress` / `done`；切到 `done` 写
`completedAt`，切回其它状态清空它。

响应体 = 前端领域类型 `LearningProject` 的 15 个字段，外加 `relationsAvailability`
——一个**对象**，按关系类型（`resourceIds` / `knowledgeNodeIds` / `taskIds` /
`assessmentIds` / `mentorSessionIds`）逐项给出 `available` / `unavailable`，
用来区分"确实没有关系"与"关系尚未持久化"。

> **PostgreSQL 路径尚未真实验证**：目前所有测试与冒烟都在 SQLite 上完成。
> 上线前必须用真实 PostgreSQL 跑一遍迁移。

## 相关文档

- 变更规格：`openspec/changes/backend-foundation/`、`openspec/changes/task-domain/`、
  `openspec/changes/knowledge-domain/`、`openspec/changes/assessment-domain/`、
  `openspec/changes/activity-domain/`
- 架构说明：`docs/architecture/backend-foundation.md`


## AI 导师（Mentor）

- 默认关闭：`OT_MENTOR_ENABLED=false`。启用时必须配置 `OT_MENTOR_CREDENTIAL_KEY`
  （base64 32 字节），缺失或非法会启动失败，不存在明文回退。
- 凭据使用 AES-256-GCM 落库；API 永不返回原始密钥。Provider 类型由 AgentScope
  `CredentialFactory` 校验，但存储完全由 OpenTutor 负责。
- Runtime 只在一个薄适配器（`app/mentor/agentscope_runtime.py`）中使用 AgentScope
  `Agent` / `Toolkit` / `reply_stream`；不挂载 AgentScope App，不使用其身份或 Session 存储。
- 导师只读当前项目：6 个只读工具（任务、知识点、掌握度、评估摘要），`user_id` 与
  `project_id` 由服务端闭包注入，模型不能指定别的账号或项目。
- 会话/消息由 OpenTutor 持久化；`AgentState` 不落库，每轮从最近完整消息重建。
- MVP 只支持**单个后端 Worker**；运行心跳与 stale 恢复用于防止永久 `streaming`。
- `OT_MENTOR_FAKE_RUNTIME=true` 只用于本地预览/E2E，不调用模型；真实 Provider 需配置
  `OT_MENTOR_CREDENTIAL_KEY` 与账号凭据后单独联调。

错误码（前端按 `code` 分流，不解析 message）：

| 状态 | code | 含义 |
| --- | --- | --- |
| 409 | `mentor_run_conflict` | 同一会话已有运行，本轮未落用户消息 |
| 409 | `mentor_duplicate_message` | 相同 `clientMessageId` 已存在 |
| 409 | `mentor_credential_required` | 未配置或已删除模型凭据 |
| 409 | `project_unavailable` | 会话所属项目已删除，历史可读但禁止生成 |
| 422 | `invalid_credential` | Provider 凭据结构非法（不回显原值） |
| 503 | `mentor_credential_unavailable` | 凭据无法解密（密钥缺失或已轮换） |
| 503 | `mentor_runtime_unavailable` | 导师功能启用但 Runtime 不可用 |
| 503 | `project_deletion_blocked` | 项目删除期间仍有运行在启动，稍后重试 |

SSE 的 `error` 事件使用 `code` 字段区分 `provider_auth_failed`、`rate_limited`、
`provider_error`、`mentor_max_iterations`，`message` 只给通用中文提示。Provider 错误按
HTTP 状态码（401/403 → 认证失败，429 → 限流）与 SDK 异常类型名映射，不回显 Provider 原始文本。
