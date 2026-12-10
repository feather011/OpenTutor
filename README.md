# OpenTutor

一个以学习项目为中心的 AI 学习工作空间：把学习资料、导师、学习书、练习和学习计划放在同一条学习流程中，让学习过程及其依据可以回顾。

> 当前处于个人项目迭代阶段。功能已通过自动化测试，真实模型的学习书内容质量和真实公网网页提取仍需进一步验证；不将模型回答或任务完成直接等同于知识掌握。

## 可以做什么

- **资料与阅读**：导入 PDF、TXT、Markdown 或网页正文快照，阅读、选择段落并查看来源。网页快照需先预览、确认后保存。
- **AI 导师**：围绕项目资料提问，查看引用；可选择直接解释、先给提示或引导思考。教学方式是对模型的请求，不保证每次完全遵循。
- **互动学习书**：基于项目资料和目标生成大纲与章节，先预览再确认；支持编辑、来源核验和章节练习。
- **练习与复习**：作答并查看反馈，将错题收录、重练或加入复习。
- **学习路径与计划**：审核导师生成的路径，再应用为知识点、任务与计划；查看已有评估证据及只读的下一步建议。

学习流程：`资料 → 阅读与提问 → 学习书或学习路径 → 练习 → 反馈与复习`。

## 技术结构

- 前端：React、TypeScript、Vite、TanStack Query、Tailwind CSS。
- 后端：Python、FastAPI、SQLAlchemy、Alembic；默认使用 SQLite，PostgreSQL 已进行部分定向验证。
- AI：AgentScope 通过适配层接入，项目领域数据与会话由 OpenTutor 管理。
- 验证：pytest、Vitest、Playwright 与 OpenSpec。

```text
frontend/     前端页面、领域 API 与浏览器测试
backend/      业务 API、领域服务、数据库迁移与测试
openspec/     已归档规格与变更记录
docs/         项目状态、架构和开发说明
```

## 本地运行

需要 Python 3.11、Node.js、npm、Git 和 [uv](https://docs.astral.sh/uv/)。下列命令以 PowerShell 为例，在仓库根目录执行。

后端的可选导师依赖指向独立的本地 AgentScope 源码目录；它不包含在本仓库中。使用导师、学习书等 AI 功能前，先获取固定版本：

```powershell
git clone https://github.com/agentscope-ai/agentscope.git agentscope
git -C agentscope checkout 782bd43f
cd backend
uv sync --extra mentor
uv run alembic upgrade head
```

创建本地账号（密码从标准输入读取；请使用自己的用户名和密码）：

```powershell
Read-Host '输入本地账号密码' | uv run python -m app seed-account alice
```

启用导师需要一个用于加密已保存 Provider 凭据的密钥。将其作为 `OT_MENTOR_CREDENTIAL_KEY` 放入本机环境或未提交的 `backend/.env`，并设置 `OT_MENTOR_ENABLED=true`。密钥应稳定保存；更换或丢失后，已有凭据可能无法解密。配置详情见 [后端文档](backend/README.md#ai-导师mentor)和 [配置模板](backend/.env.example)。启动后端：

```powershell
uv run python -m app
```

另开一个终端，启动使用真实后端的前端：

```powershell
cd frontend
npm ci
$env:VITE_OT_DATA_SOURCE = 'api'
npm run dev -- --port 5180
```

访问 `http://localhost:5180`，用刚创建的账号登录。Vite 将 `/api` 代理到默认后端 `127.0.0.1:8020`。前端默认是演示数据模式；使用真实持久化数据时需显式选择上述 `api` 模式。在应用内配置已支持的模型提供商和凭据后，才能进行真实模型生成；调用可能产生费用。不要把密钥提交到仓库。

以上步骤用于本地开发，生产部署需要根据目标环境配置认证、HTTPS、持久化和备份。更多命令见 [前端文档](frontend/README.md)与[后端文档](backend/README.md)。

## 验证

```powershell
cd backend
uv run pytest tests

cd ../frontend
npm run typecheck
npm run lint
npm run build
node scripts/run-tests.mjs run --maxWorkers=2

cd ..
openspec validate --all --strict
```

Playwright 需要单独准备隔离后端、测试账号和浏览器环境，说明见 [E2E 文档](frontend/e2e/README.md)。最近一次记录的验证范围及跳过项见 [项目进度](docs/PROGRESS.md)。SQLite 全量结果不代表 PostgreSQL 全量兼容；Fake Runtime 不代表真实模型质量。

## 后续方向

以下是待评估方向，不代表功能已经实现或承诺全部开发：

- 基于真实使用反馈改善学习书、错题重练和学习建议。
- 按实际需要评估批量生成、章节局部修改和跨设备阅读位置。
- 根据需求评估闪卡、导图、组卷或试卷诊断；音视频暂缓。
- 在合适的真实环境补充模型质量、网页提取和数据库兼容验证。

详细状态见 [项目进度](docs/PROGRESS.md)，产品方向见 [V2 路线图](docs/product/opentutor-v2-roadmap.md)。
