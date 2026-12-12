# OpenTutor 前端

用 React、TypeScript 和 Vite 构建的学习工作区。围绕同一个项目，用户可以阅读资料、选段问导师、核对原文，也可以生成学习书、作答和安排复习。[仓库首页](../README.md) 有界面截图和完整的前后端启动步骤。

## 本地运行

使用 Node.js 22（与 CI 一致）和 npm。从仓库根目录进入前端，首次安装时复制配置模板。已有 `.env.local` 时保留原文件。

```bash
cd frontend
npm ci
cp .env.example .env.local
```

PowerShell 下可用 `Copy-Item .env.example .env.local`。要使用自己的账号与数据，先按[后端说明](../backend/README.md)完成迁移、创建账号并启动服务，再编辑 `.env.local` 中的对应项。

```dotenv
VITE_OT_DATA_SOURCE=api
VITE_OT_AUTH_MODE=session
OT_API_TARGET=http://127.0.0.1:8020
```

在 `frontend/` 下运行 `npm run dev -- --port 5180`，访问 [本地工作区](http://localhost:5180)。修改环境变量后重启 Vite。开发服务器将 `/api` 代理到 `OT_API_TARGET`。不要将 Provider 密钥或后端加密密钥放入 `VITE_*` 变量。

### 数据来源与保存

| `VITE_OT_DATA_SOURCE` | 行为 |
| --- | --- |
| `mock`（默认） | 供浏览演示数据使用。内存中的演示改动会在刷新后重置。发送和重试导师消息时会提示连接真实后端。 |
| `api` | 从后端读取账号数据。已提交的项目、资料、会话、章节、作答和任务由服务端保存。请求失败时显示错误，不切换到演示数据。 |
| `hybrid` | 按 `VITE_OT_HYBRID_DOMAINS` 指定使用 API 的领域，其余使用演示数据。适合分模块联调。 |

阅读位置保存在当前浏览器的 `localStorage` 中，不随账号跨设备同步。启用真实导师后，在「设置 → 导师模型」填写凭据、测试连接并保存，确认目标凭据显示「当前使用中」。

## 页面与入口

路由定义见 [App.tsx](src/App.tsx)。[项目页签](src/components/project/project-tabs.ts)共有七个，概览使用 `/projects/:projectId`，其余页签在此路径后追加对应的后缀。

| 页面 | 路径或入口 | 可以做什么 |
| --- | --- | --- |
| 工作台与项目 | `/`、`/projects` | 查看近期活动、筛选和创建项目 |
| 项目概览、资源和知识结构 | 项目根路径、`/resources`、`/knowledge` 后缀 | 查看目标与证据，管理关联资料和知识点 |
| 项目任务与评估 | `/tasks`、`/assessments` 后缀 | 管理项目任务，创建和查看评估 |
| 项目学习路径 | `/learning-path` 后缀 | 审核草稿并应用，查看各步骤的任务、计划和证据 |
| 项目学习书 | `/book` 后缀 | 确认大纲、审阅章节预览、保存编辑、核验引用和生成练习 |
| 资料库与阅读 | `/library`、`/library/:resourceId`、`/read/:resourceId` | 导入文件、预览网页、阅读和选段提问 |
| 导师 | `/mentor`、`/mentor/history`、`/mentor/archived` | 选择回答范围和教学方式，查看引用、历史与归档会话 |
| 评估与题库 | `/assessments/:assessmentId`、`/question-bank`、`/question-bank/:itemId` | 作答、看解析、收藏错题、关联知识点、复练和加入复习 |
| 任务与计划 | `/tasks`、`/plan` | 跨项目查看任务，安排日期和查看复习项 |
| 设置 | `/settings`、`/settings/appearance`、`/settings/mentor` | 管理外观与导师凭据 |

阅读页的「练两题」针对支持的文本资料直接进入评估。导师工作区和学习书会先生成练习草稿，确认后再创建评估。知识点掌握度来自覆盖该节点的已完成评估，复练和任务状态单独展示。

## 代码导航

- [领域类型](src/domain/learning.ts)定义前后端交换的数据。页面通过 [TanStack Query hooks](src/hooks/use-learning-data.ts) 读取数据和提交变更。
- [数据源配置](src/api/domain/source.ts)与[领域分派](src/api/domain/learning.ts)决定调用 API 还是演示实现。[HTTP 适配](src/api/domain/learning.api.ts)负责请求、响应校验和导师事件流。
- [学习书](src/hooks/use-learning-book.ts)和[学习路径](src/hooks/use-guided-learning-path.ts)各有独立的查询与变更入口。
- [阅读页](src/pages/reading/ReadingPage.tsx)使用 [Markdown 分组](src/lib/reading-markdown.ts)和[选区归属](src/lib/reading-selection.ts)将渲染后的选文映射回服务端段落。无法唯一确定段落时，请重新选择段内文字。

## 知识与资源

资料库支持文件上传和网页预览确认。普通外部链接只提供跳转，网页导入确认后才保存可读正文快照。阅读页支持 TXT、Markdown、可提取文字的 PDF 和网页快照。扫描件没有可提取文字时会提示原因。

在[知识结构页](src/pages/knowledge/KnowledgePage.tsx)（`/knowledge`）选择项目和知识点后，地址栏的 `project` 与 `node` 参数会保留选择，刷新后可恢复。节点详情展示学习目标、前置知识点、关联资源和掌握度证据。前置知识点可以跨章节，但必须属于同一项目。

## 检查与构建

在 `frontend/` 下执行以下命令。

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

[Playwright 验收说明](e2e/README.md)列出了浏览器、独立后端和测试账号的准备步骤。使用测试运行时的浏览器用例验证交互与数据流，真实模型表现见[首版验收报告](../.scratch/final-acceptance-2026-12-12/report.md)。

开发环境可访问 `/dev/components` 查看组件示例。通用 UI 和 Markdown 组件最初从 AgentScope 的 `examples/web_ui/frontend` 迁入，当前依赖版本见 [package-lock.json](package-lock.json)。
