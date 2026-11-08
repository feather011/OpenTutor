# Proposal

## Why

OpenTutor 需要一个独立的前端工程，但当前唯一的前端实现位于 `agentscope/examples/web_ui/frontend`——
它是 AgentScope 示例应用的一部分，以 Agent / Session 为中心组织信息架构，与 OpenTutor
以 LearningProject 为中心的领域模型不一致；其 API 客户端把 AgentScope 的 REST 路径直接写死在
`api/*` 中，组件也直接调用这些路径。若继续在该应用上演进，AgentScope 将渗透到每一个业务组件，
与「保留替换 Agent Runtime 的可能性」这一架构原则冲突。

因此需要先建立 OpenTutor 自有的前端工程：独立目录、可复现的依赖、与 AgentScope 严格隔离的
模块边界，以及不依赖任何业务的后端契约。AgentScope 的通用资产（UI 组件、Markdown 渲染、设计令牌）
以受控方式迁入，避免重复造轮子，同时不把上游的示例业务代码一并搬过来。

## What Changes

- 新增独立前端工程 `frontend/`，独立于 `agentscope/` 仓库，暂不执行 Git 初始化。
- 工具链基线对齐上游已验证版本：React 19.2.6、Vite 8.0.13、TypeScript 6.0.3、
  Tailwind CSS 4.3.0、shadcn/ui、React Router 7.15.1、TanStack Query 5.102.8。
  所有依赖精确锁定版本并提交 lockfile，保证可复现。
- 建立前端模块边界并写入可执行的约束：
  - `src/domain/` 为纯业务模型与规则，**不得依赖 AgentScope**，也不感知 HTTP。
  - `src/api/domain/` 为 Learning Domain API 客户端，**不得依赖 AgentScope**。
  - `src/api/runtime/` 是**唯一**允许知道 AgentScope 存在的目录。
  - 业务组件不得直接书写 AgentScope 的 API 路径，只能经由 `api/runtime/`。
- 从上游受控迁移通用资产：`components/ui/`（40 个 shadcn 组件）、`components/markdown/`、
  `lib/utils.ts`、`lib/query-client.ts`、`hooks/use-mobile.ts`，以及 Tailwind 与设计 Token 配置。
  迁移保持组件原有行为，不做逐字改写。
- 将品牌主题统一为**中性视觉风格**：移除上游的紫色 accent、暖色 code 底色与暗色模式下的蓝色强调色，
  改为中性灰阶；品牌色留待后续迭代在 Token 层加入。
- 建立自有应用外壳：`main.tsx`、`App.tsx`、路由系统、`AppLayout`、`AppSidebar`、页面容器
  `PageContainer`、全局错误边界与路由错误页。
- 本轮**不实现**任何学习业务页面、不实现 Chat、不接入 AgentScope、不迁移上游示例业务代码。

## Capabilities

### New Capabilities
- `frontend-foundation`: 前端工程基座——构建与校验工具链、依赖可复现性、模块分层与
  AgentScope 隔离约束、全局错误处理边界。
- `frontend-shell`: 前端应用外壳与设计系统——应用布局与导航、页面容器、通用 UI 组件集、
  Markdown 渲染、跨组件设计令牌与中性主题。

### Modified Capabilities

无。项目当前没有任何既有 spec。

## Impact

- **新增目录**：`frontend/`（独立工程，含 `src/` 与构建配置）。`agentscope/` 源码不作任何修改。
- **代码**：新增 40 个迁移的 UI 组件、Markdown 组件、`lib/` 与 `hooks/` 基础件、
  8 个自有代码文件（入口、路由、布局、错误处理、首页、404）、4 个边界约束说明文档。
- **依赖**：新增 26 个运行时依赖与 15 个开发依赖；`package-lock.json` 为新增产物。
- **不影响**：AgentScope 后端与 Python 服务、OpenTutor 后端（尚未存在）、任何既有业务能力。
- **后续影响**：`api/runtime/` 一旦落地即成为替换 Agent Runtime 的唯一改造点；
  依赖 AgentScope SDK 的 npm 包只能在该目录引入。
