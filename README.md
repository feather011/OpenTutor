# OpenTutor

OpenTutor 是一个以**学习项目**为中心的 AI 学习工作空间。它把学习资料、导师问答、学习书、练习与复习、学习路径和任务放进同一条流程，并尽量让每个结论都能回到原文或评估记录。

> 这是一个个人项目首版，不是生产级产品。功能经过自动化测试，并用真实资料与真实模型做过一轮小样本验收；不把模型回答、引用数量或任务完成等同于知识掌握。验收细节与限制见[首版验收报告](.scratch/final-acceptance-2026-12-12/report.md)。

## 解决的问题

日常自学常见三个问题：

- 资料、问答、练习和计划分散在不同工具里，学习过程难以回顾；
- AI 回答缺少可核对的原文依据，容易把“说得像”当成“学会了”；
- 进度只能靠自评，完成任务或刷题数量容易被误当成掌握。

OpenTutor 的做法是：用**学习项目**组织资料、知识结构、任务、评估与学习证据；导师围绕项目资料回答并给出可回到原文的引用；掌握度只来自已完成的评估，练习记录和任务完成单独展示。

## 核心流程

```text
资料导入与阅读 → 选段/引用导师问答 → 学习书（大纲/章节/练习）
      → 作答、错题、重练与复习 → 学习路径、任务与只读建议
```

## 已实现能力（含边界）

| 能力 | 当前实现 | 边界 |
| --- | --- | --- |
| 资料与阅读 | 导入 PDF、TXT、Markdown、网页正文快照；段落级阅读、选段、来源与引用回跳 | 网页快照需先预览再确认；真实公网抓取受部署网络与 SSRF 策略约束，见“已知限制” |
| AI 导师 | 真实 Provider；项目范围/选段范围问答；直接解释、先给提示、引导思考；引用展开与回跳 | 教学方式是请求，不保证每次遵循；引用是检索到的原文，不保证充分支持结论 |
| 学习书 | 基于资料与目标生成大纲；预览确认章节；编辑；引用核验；基于章节生成练习 | 模型输出需要审核；真实模型偶发无效 JSON，见“已知限制” |
| 练习与复习 | 评估作答、反馈、解析与原文依据；错题收藏、重练、加入复习 | 练习记录不计入掌握度；首次复练前隐藏答案/解析 |
| 学习路径与任务 | 生成草稿、审核编辑、应用为章节/知识点/任务/计划；执行视图；只读下一步建议 | 建议不会自动改任务、计划或复习日期；应用后不能靠撤销草稿删除正式记录 |
| 学习证据 | 已完成评估 + 知识点覆盖 → 掌握度；任务状态、练习记录分开呈现 | 未评估就是未评估；任务完成不产生掌握度 |

## 界面

阅读与导师引用：选中原文段落后提问，引用可展开并回到原文段落。

![阅读与导师引用](docs/assets/showcase/reading-citation.png)

学习书：大纲确认后逐章生成、预览、编辑，并核验章节引用。

![学习书](docs/assets/showcase/learning-book.png)

项目概览：目标、资源、任务与评估证据在同一个项目里。

![项目概览](docs/assets/showcase/project-overview.png)

练习结果：错题显示正确答案、解析与原文依据。

![练习结果](docs/assets/showcase/assessment-result.png)

学习路径：审核后应用为知识点、任务与计划，并保留执行记录。

![学习路径](docs/assets/showcase/learning-path.png)

## 技术栈与架构

- 前端：React 19、TypeScript、Vite、TanStack Query、Tailwind CSS。
- 后端：Python 3.11+、FastAPI、SQLAlchemy 2、Alembic。
- Agent Runtime：AgentScope 通过独立适配层接入；导师、学习书、学习路径等 AI 能力是可选依赖。
- 存储：默认 SQLite；PostgreSQL 已做定向验证，未做全量兼容验证。
- 测试与规格：pytest、Vitest、Playwright、OpenSpec。

```text
frontend/    页面、领域 API、hooks 与浏览器测试
backend/     业务 API、领域服务、数据库迁移与测试
docs/        架构、ADR、产品与工程文档；docs/assets 存放公开截图
openspec/    已归档的主规格与变更记录
```

关键边界：

- 学习项目、资源、知识结构、任务、评估、证据和会话由 OpenTutor 自己持有；Agent Runtime 只负责推理与工具调用，不拥有业务状态。
- 页面不直接读 mock 或 HTTP；数据从 hooks 进入界面。
- Mock、API、Hybrid 三种数据源明确区分，API 失败不会静默回落成演示数据。

## 本地运行

前置：Python 3.11+、[uv](https://docs.astral.sh/uv/)、Node.js、npm、Git。

以下命令以 bash 为例；PowerShell 可用 `Copy-Item .env.example .env` 复制配置，环境变量用 `$env:OT_PORT='8030'` 这类写法。后端与前端使用**两个独立终端**，命令都从仓库根目录开始。

导师依赖指向独立的 AgentScope 源码目录（不在本仓库内），需要固定版本：

```bash
git clone https://github.com/agentscope-ai/agentscope.git agentscope
git -C agentscope checkout 782bd43f
```

### 终端 1：后端

先准备配置，再启动后端：

```bash
cd backend
uv sync --extra mentor
cp .env.example .env
```

在 `backend/.env` 中启用导师，并填入一个稳定的加密密钥：

```dotenv
OT_MENTOR_ENABLED=true
OT_MENTOR_CREDENTIAL_KEY=<base64 编码的 32 字节随机值>
```

生成密钥（不要把真实值提交到仓库）：

```bash
python -c "import base64,os;print(base64.b64encode(os.urandom(32)).decode())"
```

密钥需要稳定保存；更换或丢失后，已保存的 Provider 凭据可能无法解密。**配置必须在启动前完成；后端启动后再修改 `.env`，需要重启后端才会生效。**不要提交 `.env`、数据库或真实密钥。

```bash
uv run alembic upgrade head
uv run python -m app seed-account alice
uv run python -m app
```

`seed-account` 会交互式提示输入并确认密码（不回显，也不进入命令历史），不需要把密码写进命令。后端默认监听 `http://127.0.0.1:8020`。

### 终端 2：前端

```bash
cd frontend
npm ci
cp .env.example .env.local
# 编辑 .env.local：VITE_OT_DATA_SOURCE=api；OT_API_TARGET 默认指向 8020
npm run dev -- --port 5180
```

访问 `http://localhost:5180`，用刚创建的账号登录。前端默认是演示数据模式；使用真实后端时显式设置 `VITE_OT_DATA_SOURCE=api`。也可以只使用 Mock 数据或关闭导师开关，不影响资料、任务、评估等非 AI 功能。

### 配置真实模型

登录后按界面操作：**设置 → 导师模型 → 填写凭据 → 测试连接 → 保存 → 确认凭据标记为「当前使用中」**。如果已有多条凭据，保存后点击「使用」切换到目标凭据。调用会产生费用；密钥只保存在本地数据库的加密信封中，页面不会回显。

### 运行测试

```bash
cd backend
uv run pytest tests
uv run ruff check app tests
uv run mypy app tests

cd ../frontend
npm run typecheck
npm run lint
npm run build
node scripts/run-tests.mjs run

cd ..
openspec validate --all --strict
```

Playwright 需要独立后端、测试账号和浏览器环境，说明见 [frontend/e2e/README.md](frontend/e2e/README.md)；测试范围选择见 [docs/engineering/testing.md](docs/engineering/testing.md)。

## 已知限制与验证范围

- **真实模型仍属小样本**：首版验收使用 MiniMax-M2.7 走通导师、学习书、练习与路径。期间学习书章节有 2 次、学习路径有 1 次返回非 JSON，界面给出可重试错误；之后章节与路径各重试一次成功。**不能据此声称模型输出长期稳定。**
- **网页导入**：功能已实现，并有受控传输的自动化测试；真实公网验收时本机 DNS 将公网域名解析到 `198.18.x` fake-IP，产品按 SSRF 策略拒绝，未放宽校验；换到正常公网出口后仍需重新验收。
- **引用质量**：引用能回到原文，但检索到的段落不一定充分支持回答；引用数量不是正确率。
- **PostgreSQL**：只在真实 PostgreSQL 上做过定向套件验证，不是全量兼容；SQLite 测试通过不等于 PostgreSQL 通过。
- **阅读位置**：目前只保存在同一浏览器的 localStorage；跨设备/跨浏览器同步未实现、未验证。
- **掌握度**：只来自已完成的评估与评估覆盖的知识点；练习记录、任务完成、学习时长都不会自动变成掌握度。
- **部署**：默认配置面向本地开发；生产需要 HTTPS、会话 Cookie 安全属性、持久化与备份等单独配置。
- **其他未验证**：真实公网网页提取质量、多进程部署、长章节性能、模型长期费用与稳定性。

## 未来计划（未实现）

以下只是待评估方向，不代表已交付：

- 基于真实使用反馈改善学习书、错题重练和学习建议；
- 章节局部修改、批量生成、跨设备阅读位置；
- 闪卡、导图、组卷或试卷诊断；
- 更完整的 PostgreSQL、多进程与真实公网验证。

音视频与复杂多 Agent 教学团队暂不在首版范围内。

## 文档

- [项目进度与能力状态](docs/PROGRESS.md)
- [首版验收报告（含限制与证据）](.scratch/final-acceptance-2026-12-12/report.md)
- [架构说明](docs/architecture/) / [ADR](docs/adr/)
- [产品方向](docs/product/opentutor-v2-roadmap.md)
- [前端说明](frontend/README.md) / [后端说明](backend/README.md)

## 说明

仓库目前没有附带开源许可证文件。公开截图来自本地隔离验收环境，已去除账号与凭据；外部资料只引用来源，不提交原文。
