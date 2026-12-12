# OpenTutor 后端

OpenTutor 用 FastAPI 提供学习项目、资料、导师、学习书、评估、题库、学习路径和计划等 API。SQLAlchemy 管理业务数据，Alembic 管理表结构。AgentScope 通过可选适配器提供模型推理与工具调用，账号、会话、引用和学习记录由 OpenTutor 管理。

## 本地启动

需要 Python 3.11+、uv 和 Git。以下命令使用 PowerShell，从 OpenTutor 仓库根目录开始。前端连接方法见[前端说明](../frontend/README.md)。

[pyproject.toml](pyproject.toml) 将 AgentScope 配置为本地路径依赖。首次检出时，在 `backend/` 旁准备与 [CI](../.github/workflows/ci.yml) 一致的上游源码。已有独立检出时先核对版本，保留自己的修改。

```powershell
git clone https://github.com/agentscope-ai/agentscope.git agentscope
git -C agentscope checkout 782bd43f9f61788a1901fcc4e5486758491d387f
Set-Location backend
uv sync --all-groups --extra mentor
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

默认使用 SQLite 和会话登录，导师默认关闭。要使用导师和学习书，请在启动前设置 `.env` 中的 `OT_MENTOR_ENABLED=true`，并将下面命令生成的值填入 `OT_MENTOR_CREDENTIAL_KEY`。已有加密密钥时请继续使用原值，否则可能无法解密已保存的凭据。

```powershell
uv run python -c "import base64,os; print(base64.b64encode(os.urandom(32)).decode())"
```

确认数据库连接指向预期的开发库后执行迁移。首次使用时创建账号，按提示输入并确认密码。已有账号可跳过第二行。

```powershell
uv run alembic upgrade head
uv run python -m app seed-account alice
uv run python -m app
```

应用启动时不会自动建表。修改 `.env` 后需重启服务。另开终端执行 `Invoke-RestMethod http://127.0.0.1:8020/api/health` 可查看健康状态。接口详情见本机的 [Swagger UI](http://127.0.0.1:8020/docs)。

启用导师后，在前端「设置 → 导师模型」填写 Provider 凭据、测试连接并保存，确认该条凭据显示「当前使用中」。测试连接会发送真实模型请求，可能产生费用。Provider 的 API Key 和服务端用于加密凭据的密钥用途不同。

## 代码导航

| 入口 | 职责 |
| --- | --- |
| [app/main.py](app/main.py) → [app/core/app.py](app/core/app.py) | 组装 FastAPI 应用、身份解析、数据库、健康探针与可选运行时 |
| [app/api/](app/api/) 和 [app/schemas/](app/schemas/) | HTTP 路由、请求与响应结构、导师事件流 |
| [app/domain/](app/domain/) | 项目归属、资料检索、练习评分、生成与确认等业务规则 |
| [app/mentor/agentscope_runtime.py](app/mentor/agentscope_runtime.py) | 对话流与一次性生成的模型适配 |
| [app/models/](app/models/)、[app/db/](app/db/) 和 [alembic/versions/](alembic/versions/) | 持久化模型、数据库会话与迁移 |
| [tests/](tests/) | 领域、API、迁移和并发回归 |

## 学习记录如何衔接

- 资料阅读与导师引用共用[段落服务](app/domain/resource_text.py)。服务端校验账号和项目归属，按段落 ID 重新读取。学习书还核对生成时的文本哈希，资料变化或失效后不再将旧引文显示为可核验内容。
- 学习书按项目创建，大纲确认后逐章生成。生成结果先进入预览，确认时复核来源与章节版本。书练习通过独立的草稿确认流程创建评估。
- [评估](app/domain/assessments.py)提交后由服务端评分。只有已完成且关联知识点的评估参与该节点的掌握度汇总。覆盖多个节点的成绩按整份评估计算，题库复练独立保留。
- [路径执行视图](app/domain/learning_path_execution.py)同时呈现任务、计划、评估与练习记录。完成任务不会产生掌握度。[导师建议](app/domain/mentor_suggestions.py)读取项目记录，不自动修改计划。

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

连接串决定数据库。SQLite 写入串行化，PostgreSQL 支持行锁，两者的并发行为不同。默认回归使用 SQLite。真实 PostgreSQL 已定向验证迁移、资源关联、网页确认和学习书并发等场景，尚未在 PostgreSQL 上运行全量套件。

| 环境 | 连接串 |
| --- | --- |
| 开发（默认） | `sqlite+aiosqlite:///./var/opentutor.db` |
| PostgreSQL 示例 | `postgresql+asyncpg://用户:口令@主机:5432/opentutor` |

连接池策略：统一 `NullPool`（每次借出新建、用完即关），避免异步连接跨事件循环复用；
内存库 `sqlite+aiosqlite:///:memory:` 改用 `StaticPool`，否则每次连接都是一个空库。
这个判断只看连接串**指向的目标**，不看驱动名。

文件型 SQLite 的父目录会自动创建（`backend/var/`），首次使用仍需运行迁移。

### 迁移

OpenTutor 有自己独立的 Alembic 环境，与 AgentScope 的迁移链完全无关：

- `alembic/env.py` 使用 `app.db.base.Base` 的独立 `MetaData`；
- 版本表是 `ot_alembic_version`（不是默认的 `alembic_version`）；
- 连接串从应用配置解析（`DATABASE_URL` / `OT_DATABASE_URL`），`alembic.ini` 里不存放地址与凭据。

常用命令（在 `backend/` 下执行）：

```powershell
uv run alembic upgrade head          # 迁移到最新版本
uv run alembic current               # 查看当前版本
uv run alembic history                # 查看迁移历史
uv run alembic revision --autogenerate -m "描述"   # 生成新版本
```

> `--autogenerate` 要求目标库已经处于最新版本（否则 Alembic 报
> `Target database is not up to date`）：先 `upgrade head`，再生成新版本。

迁移 `0036` 在已有教学方式记录时拒绝降级。迁移 `0037` 在存在学习书、章节、生成运行、预览或书练习草稿时也会拒绝降级。升级已有库前先备份。

在独立 PowerShell 终端中指定临时库（确保没有优先级更高的 `DATABASE_URL`，以下环境变量在该终端中持续生效）：

```powershell
$env:OT_DATABASE_URL = "sqlite+aiosqlite:///./var/tmp.db"
uv run alembic upgrade head
```

> `alembic.ini` 必须保持 **纯 ASCII**：Alembic 用系统 locale 编码读取 ini 文件，
> 在中文 Windows（cp936）下写中文注释会导致 `UnicodeDecodeError`。
> 同样地，Windows 控制台打印中文需要 `PYTHONIOENCODING=utf-8`。

## 测试与静态检查

```powershell
# 在 backend/ 下执行
uv run pytest
uv run ruff check .
uv run ruff format --check .
uv run mypy app tests
```

PostgreSQL 定向测试需要 `OT_TEST_POSTGRES_URL` 指向允许创建和删除临时数据库的专用测试实例。未设置时这些测试会跳过。可在配置后运行 `uv run pytest tests/test_learning_books_postgres.py tests/test_resource_link_locks_postgres.py`。

事务回滚测试示例：`tests/test_project_transactions.py` 用模拟异常验证事务边界，
`tests/test_real_constraint_failures.py` 用**真实的数据库约束**
（SQLite `CHECK` 约束、主键冲突、触发器）制造 `IntegrityError`，
验证回滚、无残留记录、Session 可恢复、数据库可继续读写。

## 配置

环境变量与本地 `.env` 提供配置，详见[配置模板](.env.example)。不要提交 `.env` 或密钥。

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
| `database_schema` | 检查版本表 `ot_alembic_version` 是否存在。核对具体版本请用 `uv run alembic current` 与 `uv run alembic heads` |

数据库打不开或还没迁移时，端点如实返回 `unhealthy` 并说明原因，不会假装正常。

## 认证

默认身份模式是 `session`：先 `POST /api/auth/login` 用账号密码换一个 httpOnly 会话
Cookie，之后所有业务请求都靠它认证。账号由运维侧命令开通（无自助注册）：

```bash
uv run python -m app seed-account alice  # 按提示输入并确认密码，不回显
```

`X-User-ID` 请求头是**默认关闭的开发开关**：只有 `OT_AUTH_MODE=header` 时它才是身份
来源，且该模式没有鉴权能力，仅用于本机开发（启动日志会打警告）。

## 业务 API

默认前缀为 `/api`。会话模式下，受保护接口要求有效的账号会话，登录和健康检查可匿名访问。路径中的花括号表示需替换的标识符。参数和响应结构以运行中服务的 `/openapi.json` 为准。

`OT_MENTOR_ENABLED=true` 时才注册 `/api/mentor` 和 `/api/learning-books` 下的路由。关闭时仍注册学习路径和快速练习路由，调用需要模型的生成操作可能返回 503。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 检查服务、数据库连接与版本表 |
| `POST` | `/api/auth/login` | 凭据换会话 Cookie（响应体不含令牌） |
| `POST` | `/api/auth/logout` | 撤销会话并清除 Cookie |
| `GET` | `/api/auth/me` | 当前账号 |
| `POST` | `/api/projects` | 创建项目（成功 201），**只有 `name` 必填** |
| `GET` | `/api/projects` | 列出当前用户的项目，可用 `?status=paused` 过滤（**单值**，暂不分页） |
| `GET` | `/api/projects/{id}` | 取单个项目 |
| `PATCH` | `/api/projects/{id}` | 更新项目，未提供的字段保持不变 |
| `DELETE` | `/api/projects/{id}` | 删除项目并清理项目内的任务、学习书、知识结构、题库、评估、路径及资源关联（204）。资源本身保留 |
| `GET` | `/api/resources` | 列出资源，支持 `?projectId=` `?category=` `?type=` `?q=` |
| `POST` | `/api/resources` | 创建资源（201），只有 `title` 必填 |
| `POST` | `/api/resources/import` | 请求体为原始文件（`application/octet-stream`），查询参数 `filename` 必填，`projectId` 可选 |
| `GET` | `/api/resources/{id}/file` | 下载当前账号的资料原件 |
| `POST` | `/api/resources/web/previews` | 安全抓取并提取一个公开网页，创建短生命周期预览候选；不创建资源/项目关联/活动 |
| `GET` | `/api/resources/web/previews` | 列出本人未过期 pending 预览候选（`?projectId=` 可选），不含完整正文 |
| `GET` | `/api/resources/web/previews/{candidateId}` | 重新打开候选，返回即将保存的完整提取前缀、截断/覆盖与有效期；过期/取消返回 410 |
| `DELETE` | `/api/resources/web/previews/{candidateId}` | 取消 pending 预览（幂等）；confirmed 返回 409 |
| `POST` | `/api/resources/web/previews/{candidateId}/confirm` | 确认候选并原子创建网页资源、不可变快照、项目关联与活动；首次 201，重放 200，资源已删除 410 |
| `GET` | `/api/resources/{id}` | 取单个资源；网页资源带 `webSnapshot` 元数据，不返回快照正文 |
| `GET` | `/api/resources/{id}/text?projectId=` | 按顺序取全文段落，`continues` 表示下一段是本段被长度上限切开后的续段；TXT/Markdown 无页号，文本 PDF 带物理页号，网页快照带 `webCoverage` |
| `GET` | `/api/resources/{id}/segments/{paragraphId}?projectId=` | 取一个可核验的文本/PDF/网页快照段落（引用展开）；PDF 同时返回物理页号；校验账号与项目，不可读返回 422 |
| `POST` | `/api/resources/{id}/quick-practice` | 由当前 TXT 或 Markdown 文件生成两道单选题并直接创建可作答评估（201；同一 `clientRequestId` 重放 200；草稿不暴露给导师审题接口） |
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
| `GET` | `/api/mentor/sessions` | 列出导师会话，可按 `projectId`、`limit` 和 `status` 查询，默认 `active`，归档记录用 `archived` |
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
| `POST` | `/api/mentor/sessions/{id}/archive` | 归档会话，保留历史消息 |
| `POST` | `/api/mentor/sessions/{id}/restore` | 恢复归档会话 |
| `DELETE` | `/api/mentor/sessions/{id}` | 删除会话与消息（204） |
| `GET` | `/api/mentor/credentials` | 列出当前账号的凭据与 `activeId`（只返回元数据） |
| `POST` | `/api/mentor/credentials` | 新增凭据（201）；第一条自动设为 active |
| `PATCH` | `/api/mentor/credentials/{id}` | 更新凭据（重新加密） |
| `POST` | `/api/mentor/credentials/{id}/activate` | 切换当前使用中的凭据 |
| `DELETE` | `/api/mentor/credentials/{id}` | 删除凭据；删除 active 时自动回退 |
| `POST` | `/api/mentor/credentials/test` | 用表单凭据发起一次最小真实请求，返回耗时或可读错误；不落库 |
| `GET` | `/api/mentor/credentials/providers` | AgentScope 支持的 Provider；归一化为 `{type, title, fields}` |
| `GET` | `/api/mentor/credentials/models` | AgentScope 离线模型目录（`?provider=`）：name/label/status/contextSize |

### 学习书

创建时在请求体传入 `projectId`。列表和包含 `{book_id}` 的路由都需要查询参数 `projectId`。草稿读取和确认按草稿 ID 定位并校验归属。请求字段见[学习书 schema](app/schemas/learning_book.py)。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/learning-books` | 列出项目的学习书 |
| `POST` | `/api/learning-books` | 创建书并指定学习目标和资料，每个项目限一本 |
| `GET` | `/api/learning-books/{book_id}` | 读取章节目录、运行状态和待审预览 |
| `DELETE` | `/api/learning-books/{book_id}` | 删除书与附属草稿，已创建的独立评估保留 |
| `PATCH` | `/api/learning-books/{book_id}/sources` | 确认大纲前调整资料选择 |
| `POST` | `/api/learning-books/{book_id}/outline/generate` | 生成大纲，传入 `clientRequestId` 与 `expectedOutlineVersion` |
| `POST` | `/api/learning-books/{book_id}/outline/chapters` | 添加空章 |
| `PATCH` | `/api/learning-books/{book_id}/outline/chapters/{chapter_id}` | 修改章节标题 |
| `PUT` | `/api/learning-books/{book_id}/outline/chapters/order` | 按章节 ID 列表调整顺序 |
| `DELETE` | `/api/learning-books/{book_id}/outline/chapters/{chapter_id}` | 删除空章，查询参数还需 `expectedOutlineVersion` |
| `POST` | `/api/learning-books/{book_id}/outline/confirm` | 确认大纲后可以逐章生成正文 |
| `GET` | `/api/learning-books/{book_id}/chapters/{chapter_id}` | 读取正文、引用和待审预览 |
| `POST` | `/api/learning-books/{book_id}/chapters/{chapter_id}/generate` | 用 `clientRequestId` 与 `expectedChapterVersion` 生成预览，不直接覆盖正文 |
| `PATCH` | `/api/learning-books/{book_id}/chapters/{chapter_id}` | 按章节版本保存标题或正文 |
| `POST` | `/api/learning-books/{book_id}/chapters/{chapter_id}/previews/{preview_id}/confirm` | 校验来源和预期章节版本后替换正文与引用 |
| `POST` | `/api/learning-books/{book_id}/chapters/{chapter_id}/previews/{preview_id}/discard` | 放弃预览，保留已保存正文 |
| `POST` | `/api/learning-books/{book_id}/chapters/{chapter_id}/practice-drafts` | 基于可核验的章节引用生成练习草稿 |
| `GET` | `/api/learning-books/exercise-drafts/{draft_id}` | 读取书练习草稿 |
| `POST` | `/api/learning-books/exercise-drafts/{draft_id}/confirm` | 复核章节和引用，确认后创建评估。重复确认返回同一评估 |

### 数据与错误处理

访问其他账号的项目或资料时返回 404。业务错误使用 `code`、`message` 和可选的 `details`。前端按错误码处理冲突和失效状态。

网页资源不保存 `resource_files` 原文件：正文来自通过确认保存的不可变快照，
`webSnapshot` 只暴露来源 URL、抓取时间、charset、extractor、字符/字节数与截断信息。
再次导入同一 URL 会创建新的资源；旧快照和旧引用保持不变。网页快照暂不支持
`quick-practice`，返回 `practice_unsupported_format`。

任务的排序规则由服务端决定：未完成在前 → 截止日期升序（无截止日期的排在后面）
→ 创建时间倒序。状态只有 `todo` / `in-progress` / `done`；切到 `done` 写
`completedAt`，切回其它状态清空它。

项目响应通过 `relationsAvailability` 说明哪些关联已在响应中提供。资源、知识点、评估和未归档的导师会话可从项目关系读取。当前 `taskIds` 标为 `unavailable`，请用 `GET /api/tasks?projectId=...` 查询任务，不能据此判断项目没有任务。

## 相关文档

- [启动与界面演示](../README.md)
- [后端架构](../docs/architecture/backend-foundation.md)
- [主规格](../openspec/specs/)和[测试说明](../docs/engineering/testing.md)

## AI 导师（Mentor）

- 默认关闭：`OT_MENTOR_ENABLED=false`。启用时必须配置 `OT_MENTOR_CREDENTIAL_KEY`
  （base64 32 字节），缺失或非法会启动失败，不存在明文回退。
- 凭据使用 AES-256-GCM 落库；API 永不返回原始密钥。Provider 类型由 AgentScope
  `CredentialFactory` 校验，但存储完全由 OpenTutor 负责。
- Runtime 只在一个薄适配器（`app/mentor/agentscope_runtime.py`）中使用 AgentScope
  `Agent` / `Toolkit` / `reply_stream`；不挂载 AgentScope App，不使用其身份或 Session 存储。
- [导师工具](app/domain/mentor_tools.py)可查询任务、知识点、掌握度、评估摘要和项目资料列表。读取资料摘录时还会校验资料是否在已选范围内。账号与项目由服务端绑定。
- 会话/消息由 OpenTutor 持久化；`AgentState` 不落库，每轮从最近完整消息重建。
- 首版按**单个后端 Worker**运行；运行心跳与 stale 恢复用于防止永久 `streaming`。
- `OT_MENTOR_FAKE_RUNTIME=true` 只用于隔离测试和 E2E，不调用模型；真实 Provider 需配置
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
