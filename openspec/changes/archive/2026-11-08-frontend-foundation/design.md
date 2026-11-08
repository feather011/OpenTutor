# Design

## Context

见 proposal.md 的动机。此处只记录影响方案选择的现状与约束：

- 上游唯一的前端实现在 `agentscope/examples/web_ui/frontend`，是一个 pnpm workspace 下的
  React 应用，其信息架构以 Agent / Session 为中心，路由与导航直接对应 AgentScope 的功能域
  （schedule / channel / credential / mcp / skill / knowledge）。
- 上游存在三类与 AgentScope 的耦合：npm 包 `@agentscope-ai/agentscope`；`api/chat.ts`、
  `api/knowledgeBase.ts` 中硬编码的 REST 路径；以及组件对 Agent / Session / Team 等运行时语义的
  直接使用。
- 经导入面审计，`components/ui/`（40 个文件）与 `components/markdown/` 的外部依赖只有
  `radix-ui`、`class-variance-authority`、`clsx`、`tailwind-merge`、`lucide-react`、
  `@shadcn/react`、`react-day-picker`、`react-resizable-panels`、`vaul`、`sonner`、
  `next-themes`、`streamdown` 与 `@streamdown/*`，**零 AgentScope 引用**，因此可以安全迁移。
- 上游 `pnpm-lock.yaml` 已固定全部解析版本，可直接作为版本来源，无需联网核对。
- 目标环境是 Windows + Node 24.13.1 + npm 11.8.0；上游使用 pnpm，但仓库根目录不是 Git 仓库。
- OpenTutor 后端尚不存在，本轮没有任何可对接的 API。

## Goals / Non-Goals

**Goals:**

- 建立一个可以独立安装、校验、构建和启动的前端工程。
- 让「Learning Domain 与 Agent Runtime 隔离」这条架构原则在代码结构上可见、可检查，
  而不是只写在文档里。
- 在不重写通用资产的前提下复用上游成果，保证行为一致、后续同步成本低。
- 为后续接入后端与 Runtime 预留清晰边界，但不提前实现。

**Non-Goals:**

- 不实现任何学习业务能力（学习项目、资源、任务、评估、证据）。
- 不实现 Chat、不接入 AgentScope、不引入 `@agentscope-ai/agentscope`。
- 不迁移上游的业务页面、上传流程、SSE 会话 hook、tool renderer 注册表与 i18n 体系。
- 不做主题品牌化设计，不引入 UI 自动化测试框架。
- 不执行 Git 初始化、不提交、不推送。

## Decisions

### D1：独立工程，而不是改造或复制上游示例应用

**选择**：在仓库根目录新建 `frontend/`，自建构建与工程配置，只按需迁入通用资产。

**备选与取舍**：
- *在 `agentscope/examples/web_ui/frontend` 内原地改造*：改动最小，但把 OpenTutor 的前端
  永久绑死在 AgentScope 仓库的示例目录里，未来必须记得把改动搬走，且上游 `git checkout`
  会直接覆盖（上游的端口修改至今未提交，已经证明了这类风险）。
- *整体复制上游前端再改造*：起步最快，但会把 Chat、Session、Knowledge、MCP 等整套
  AgentScope 业务界面一并引入，与 CLAUDE.md 的领域分离原则冲突，清理成本高于重写。
- *独立工程 + 受控抽取*：初期工作量最大，但换来的边界是永久性的，且能明确区分
  「可直接复用」与「必须重写」的资产。

### D2：通用资产逐字迁移，业务资产一律不迁

**选择**：`components/ui/`、`components/markdown/`、`lib/utils.ts`、`lib/query-client.ts`、
`hooks/use-mobile.ts` 逐字复制；其余一律不迁。

**理由**：逐字复制保证组件行为与上游完全一致，后续同步上游时可直接 diff；这批资产的
导入面已被审计为零 AgentScope 依赖。重写通用组件会引入与产品无关的差异和回归风险。
不迁业务资产则保证本轮结束时工程里不存在任何 AgentScope 语义。

**代价**：上游 UI 文案是英文硬编码（如 `Toggle Sidebar`、`Close`）。本轮保留原样，
以便与上游 diff 对齐；引入 i18n 是后续独立决策。

### D3：依赖精确锁定版本，锁文件入库

**选择**：所有依赖写成精确版本（无 `^` / `~`），并提交 `package-lock.json`。

**理由**：上游以范围声明（`^19.2.6`）加 lockfile 的方式固定版本，但本工程的 lockfile
在首次安装前并不存在；把范围直接收敛成精确版本，可以让"上游 lockfile 解析结果"
与"本工程声明值"逐项对齐，减少一次推断环节，也让评审者能直接看出对齐结果。

**备选与取舍**：使用范围声明 + lockfile 是生态惯例，但对本工程而言多一层不确定性；
选定精确版本后，若需升级须显式改写版本号——这正是本阶段希望的行为。

### D4：使用 npm 而非 pnpm

**选择**：`frontend/` 使用 npm 独立安装，不并入上游 pnpm workspace。

**理由**：上游 workspace 根在 `agentscope/examples/web_ui/`，属于 AgentScope 仓库；
把 OpenTutor 的前端挂进别人的 workspace 会形成跨仓库耦合，与 D1 的目标冲突。
npm 在目标环境已就绪，且能生成标准 lockfile。

**代价**：与上游包管理器不一致，未来若统一仓库结构需要一次迁移。

### D5：用目录约定表达边界，当前不自动化

**选择**：边界通过目录结构表达，并各附一份说明文档：
`src/domain/`、`src/api/domain/`、`src/api/runtime/`、`src/hooks/`、`src/components/`、
`src/pages/`、`src/lib/`、`src/styles/`。

**理由**：AgentScope 耦合点收敛到 `api/runtime/` 是本设计最需要长期守住的一条线。
目录约定 + 文档足以在当前规模下表达意图；引入 ESLint `no-restricted-imports` 之类的
自动化规则需要先确定最终目录形态，过早固化规则反而可能改错。

**代价**：约束目前靠人工遵守，没有机器强制。这是已知缺口，记入 Open Questions。

### D6：业务组件不直接调用 API 层

**选择**：组件 → hooks → `api/` 的单向调用链。

**理由**：AgentScope 的示例前端里组件直接调用 `api/client.ts`，导致路径常量扩散到
组件树各处；反向的调用链让「谁在用运行时」始终可从 `hooks/` 一眼看出，
替换 Runtime 时改动面被限制在 `api/runtime/`。

### D7：主题收敛到 Token 层，先用中性灰阶

**选择**：把上游的紫色 accent（`rgba(170,59,255,…)`）、暖色 code 底色、暗色模式下的
蓝色 `--sidebar-primary` 全部改为中性灰阶；主色保持近黑。品牌色留白。

**理由**：品牌方向尚未确定，而直接沿用上游的紫色会把 AgentScope 的视觉身份带进
OpenTutor。把品牌决策推迟到 Token 层，意味着将来引入品牌色不需要改任何组件——
这正好也验证了 Token 化是否做到位。

**备选与取舍**：一次性定稿品牌色会更快，但方向未定时的返工成本高，且会污染组件层。

### D8：全局错误处理用「类组件边界 + 路由 errorElement」两层

**选择**：根部用类组件 `GlobalErrorBoundary` 捕获渲染期异常；路由层用 `errorElement`
处理路由加载失败。

**理由**：React 19 仍支持类组件错误边界；渲染异常与路由异常是两类故障，
分开处理能让错误文案与恢复动作（重试 / 返回根路径）各自贴切。

### D9：桌面优先，不做手机端适配

**选择**：外壳只保证桌面浏览器（视口 ≥768px）的可达性，本轮不做手机端布局设计、
不做移动端测试；同时补齐桌面端的侧边栏折叠按钮（`SidebarTrigger`）。

**理由**：产品定位为网页端。补齐折叠按钮不是为了手机，而是因为原实现没有任何可见的
折叠入口（只能靠 `Ctrl+B`），与「可折叠侧边栏」的要求不符。

**已知代价**：视口窄于 768px 时，shadcn `Sidebar` 会切换为 Sheet 覆盖层模式，而打开它的
按钮位于 `Sidebar` 内部、随之不渲染，因此窄窗口下导航不可达。若将来需要支持，把
`SidebarTrigger` 移到内容区顶部（约 7 行）即可，无需改动组件库。

### D10：对比度在 Token 层修正，不动组件

**选择**：把浅色 `--border` 由 `oklch(0.922 0 0)` 调深到 `oklch(0.84 0 0)`、`--input` 调深到
`oklch(0.8 0 0)`、`--text-tertiary` 由 `#a7abb2` 调深到 `#6b7078`；暗色 `--border` 由
`white/10%` 调到 `white/22%`、`--input` 调到 `white/28%`。组件代码零改动。

**理由**：验收时实测发现卡片与按钮描边对底色仅 1.26:1、侧栏底部小字仅 2.23:1。改 Token
即可整体改善，符合 D7「视觉决策收敛在 Token 层」的前提。

**取舍**：描边提升到 1.64:1 而非 WCAG 非文本要求的 3:1——达到 3:1 需要中灰（约 `#868686`），
会呈现线框图的观感，与中性留白的方向冲突。文字对比度则严格达标（4.82:1）。

### D11：组件验收通过 dev-only 展示页完成

**选择**：新增 `src/dev/components-showcase/`，在 `import.meta.env.DEV` 为真时注册 `/dev/components`
路由，以动态 `import` 加载；页面为 40 个组件提供真实渲染示例与可操作入口。

**理由**：迁移的组件在业务页面出现之前没有任何渲染位置，「import 能解析」与「typecheck 通过」
都无法证明变体、交互与主题行为正确。展示页把验收从「文件比对」推进到「真实渲染 + 真实交互」，
同时不把展示代码混入业务组件。

**代价**：展示页代码需要随组件库演进维护；演示用的文案与状态是静态样例。由于路由在
`import.meta.env.DEV` 分支内动态导入，生产构建不包含该模块（已通过构建产物检查确认）。

## Risks / Trade-offs

- **边界约束缺少机器强制** → 目前依赖文档与评审；后续应在 `api/runtime/` 落地时
  同步引入 ESLint `no-restricted-imports` 规则。
- **40 个 UI 组件中约 25 个当前无人使用** → 带来未使用的间接依赖（`react-day-picker`、
  `react-resizable-panels`、`vaul` 等）与维护面。可接受，因为它们是后续学习工作区
  界面必然要用的通用件；若长期未使用再裁剪，届时连同依赖一并移除。
- **上游组件以英文硬编码** → 中文界面会出现混排；i18n 方案待定后统一处理。
- **逐字迁移导致与上游同步需要人工 diff** → 保留上游目录结构原样（不改名、不重排）
  以降低同步摩擦。
- **精确版本锁定使升级需显式操作** → 这是刻意选择，但需在有意的升级窗口集中处理。
- **npm 与上游 pnpm 不一致** → 未来统一包管理器时需要一次迁移。
- **像素级视觉观感尚未复核** → 关键决策已由负责人确认，可量化的排版与对比度已实测；
  但间距、字体渲染、暗色层次的观感判断顺延到第一个真实业务页面（当前只有一个卡片，
  没有可复核的内容）。

## Migration Plan

无部署步骤：本轮前端没有后端可对接，也未接入 AgentScope。

回滚方式为删除 `frontend/` 目录，因其不修改任何既有文件、不改动 `agentscope/` 源码、
不产生跨目录副作用。

## Open Questions

- 包管理器最终是否统一到 pnpm（影响后续工程脚手架约定，不影响当前结构）。
- 是否引入 i18n 方案（影响 UI 文案与组件内部是否需要传 `t` 函数，不影响边界）。
- 品牌色与标识方向（已被隔离在 Token 层，可随时决定）。
- 边界约束是否升级为 ESLint 规则自动化（待 `api/runtime/` 真正落地时决定）。
- 组件级测试框架选型（影响后续质量门禁形态，不影响本轮结构）。
