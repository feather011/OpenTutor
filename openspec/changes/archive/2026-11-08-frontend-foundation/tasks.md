# Tasks

> 状态说明：本变更所描述的实现工作已在本仓库 `frontend/` 中实际执行完毕，以下任务按
> 实际完成状态标记。每个任务均写明其验证方式；已完成的验证对应真实执行过的命令与结果，
> 未执行的验证保持未勾选。

## 1. 工程骨架与工具链

- [x] 1.1 在仓库根目录创建 `frontend/` 并写入 `package.json`（精确版本、无范围声明）、`vite.config.ts`、`tsconfig.json` / `tsconfig.app.json` / `tsconfig.node.json`、`eslint.config.js`、`components.json`、`index.html`、`.gitignore`、`README.md` —— 验证：目录清单与文件内容检查通过
- [x] 1.2 依据上游 `pnpm-lock.yaml` 的解析结果确定全部依赖版本，写入精确版本声明 —— 验证：逐项比对上游 lockfile 的 `packages:` 段，未出现范围声明
- [x] 1.3 执行 `npm install` 生成 `package-lock.json` —— 验证：安装成功（823 个包），lockfile 入库
- [x] 1.4 核验每个声明依赖都有真实引用点，剔除本轮用不到的包（`@agentscope-ai/agentscope`、旧版 `lucide`、`@types/mime-types`、i18n 体系相关包等）—— 验证：逐包 grep 引用点，无未使用依赖

## 2. 边界结构

- [x] 2.1 建立 `src/domain/`、`src/api/domain/`、`src/api/runtime/` 目录并各写一份约束说明 —— 验证：目录存在且文档写明「domain 与 api/domain 不得依赖 AgentScope」「api/runtime 是唯一耦合点」
- [x] 2.2 核验 `src/domain/` 与 `src/api/domain/` 中不存在任何 AgentScope 引用 —— 验证：grep 结果为空

## 3. 通用资产迁移

- [x] 3.1 迁移 `components/ui/` 全部 40 个 shadcn 组件 —— 验证：与上游目录逐文件名比对，无遗漏、无多余。
      **注意：本项仅证明文件已就位，不等于组件可用；可用性验收见 3.5–3.11。**
- [x] 3.2 迁移 `components/markdown/index.tsx`、`lib/utils.ts`、`lib/query-client.ts`、`hooks/use-mobile.ts` —— 验证：文件存在且导入可解析（见 6.2 类型检查）
- [x] 3.3 将上游 `index.css` 的 Tailwind v4 配置与设计 Token 迁入 `src/styles/index.css`，并修正 `@source` 的相对路径以指向新的 CSS 所在层级 —— 验证：生产构建产出样式表且令牌在浏览器计算样式中生效（见 6.4）
- [x] 3.4 核验迁移资产中不含 AgentScope 业务引用 —— 验证：全量导入面审计为零 AgentScope 依赖，迁移后 grep 亦仅命中边界文档中的文字说明

## 3A. COMPONENT-SHOWCASE：迁移组件的实际渲染与交互验收

> 背景：工程启动、类型检查、Lint 与构建通过，只能证明工程基础成立，不能证明 40 个迁移组件真正可用。
> 因此新增仅开发环境可访问的 `/dev/components` 展示页，用真实渲染与真实交互替代「import 成功即通过」的宽松标准。

- [x] 3.5 审计 40 个组件的导出与外部依赖，按基础 / 表单 / 交互 / 布局 / 数据展示分类，
      并确认每个依赖包都在 `package.json` 的精确版本清单内 —— 验证：脚本逐个提取 `export` 与
      `from '…'`，依赖仅涉及 react / radix-ui / class-variance-authority / lucide-react /
      react-day-picker / react-resizable-panels / vaul / sonner / next-themes / @shadcn/react，
      全部已声明
- [x] 3.6 创建仅开发环境可访问的 `/dev/components` 页面 —— 验证：路由只在 `import.meta.env.DEV`
      为真时注册，采用动态 `import`；生产构建产物仅有单个 JS chunk，且不含 `组件展示` /
      `ComponentShowcase` 字样
- [x] 3.7 为每个适用组件提供真实渲染示例 —— 验证：页面渲染 41 个 `data-showcase` 卡片
      （40 个组件 + Markdown 渲染器），全部非零尺寸；无「不适用展示」的组件
- [x] 3.8 交互组件提供实际操作入口并逐项验证 —— 验证：自动化脚本 44 项断言全部通过，包括
      按钮计数、Dialog / Sheet / Drawer / Popover 打开与 Esc 关闭、Tooltip 悬停、Dropdown 选中回调、
      Collapsible 展开收起、Tabs 切换、Toggle / Switch / Checkbox 状态切换、Select 选择、
      Calendar 选日期、Input / Textarea / InputGroup 输入、Label 聚焦关联、Resizable 拖拽
      （229→109px）、Sidebar 折叠（256→48px）、Sonner toast、Message Scroller 滚动/回到底部
- [x] 3.9 浅色与深色主题验证 —— 验证：页面内主题切换按钮实测，41 个卡片在深色下全部仍渲染、
      卡片底色为 `rgb(22,23,29)`、内部无残留浅色背景
- [x] 3.10 Markdown Renderer 常见内容验证 —— 验证：标题、列表、引用、表格、代码块、行内代码、
      块级公式（KaTeX）、mermaid 流程图均实测渲染成功
- [x] 3.11 Message Scroller 专项验证 —— 验证：长内容可滚动（scrollHeight 4800 > clientHeight 254）、
      初始定位在底部、上滚后出现「回到底部」按钮且点击可回到底部（距离 0px）、空状态无溢出、
      超长单词与 URL 不产生横向溢出
- [x] 3.12 控制台与样式检查 —— 验证：展示页控制台 0 错误 0 警告；Tailwind 样式表已加载
      （按钮圆角 16px、卡片圆角 22.4px）、无依赖缺失提示
- [x] 3.13 展示代码与业务代码隔离 —— 验证：全部示例位于 `src/dev/components-showcase/`，
      业务组件与页面未引入任何 showcase 代码；对 40 个原始组件的修改为零

## 4. 应用外壳与路由

- [x] 4.1 编写 `src/main.tsx`（StrictMode + 全局错误边界 + 样式入口）与 `src/App.tsx`（QueryClientProvider + TooltipProvider + RouterProvider）—— 验证：类型检查通过且浏览器渲染正常
- [x] 4.2 编写 `AppLayout`（SidebarProvider + Sidebar + SidebarInset + Outlet）、`AppSidebar`（仅列出真实存在的路由）、`PageContainer` —— 验证：浏览器快照显示侧边栏、内容区与页面头部分区正确
- [x] 4.3 编写全局错误边界与路由错误页 —— 验证：组件实现存在并被 `main.tsx` 与路由 `errorElement` 引用
- [x] 4.4 编写最小首页与 404 页，不实现任何学习业务页面 —— 验证：路由表仅含首页与通配 404

## 5. 主题中性化

- [x] 5.1 将上游紫色 accent、暖色 code 底色与暗色模式蓝色强调色改为中性灰阶 —— 验证：Token 取值检查无饱和品牌色残留
- [x] 5.2 保留首屏前置的暗色模式脚本，避免浅色闪烁 —— 验证：`index.html` 中主题脚本位于样式加载之前

## 6. 校验与验证

- [x] 6.1 执行 `npm run lint` —— 验证：0 错误 0 警告（首轮报出的 `import-x/order` 顺序问题已修正）
- [x] 6.2 执行 `npm run typecheck` —— 验证：0 错误（首轮暴露的 `className` 解构遗漏与 `SidebarProvider` 属性误用已修复；未通过放宽规则掩盖任何错误）
- [x] 6.3 执行 `npm run build` —— 验证：构建成功并产出 bundle 与样式表
- [x] 6.4 启动开发服务器并做真实浏览器验证 —— 验证：Playwright 打开首页，React 正常挂载、DOM 快照确认侧边栏与页面内容渲染、控制台 0 错误；首次访问的 favicon 404 已补 `public/favicon.svg` 并复验归零
- [x] 6.5 人工确认（原「人工目视复核视觉细节」）—— 2026-11-08 项目负责人逐项确认并据此修改代码：
      **F1 侧边栏**：产品定位为网页端、不做手机端适配；同时补上桌面端原本缺失的折叠按钮（`SidebarTrigger`）；
      **F2 导航高亮**：改为按当前地址判定（`useLocation`），404 页不再高亮；
      **可访问性**：调深 Token —— 卡片/按钮描边 1.26:1 → 1.64:1，侧栏底字 2.23:1 → 4.82:1（达到 AA）；
      **边界约束**：维持目录 + 文档约定，暂不加 ESLint 规则。
      修改后重新执行 typecheck / lint / build（全部通过）并做浏览器复验（折叠 256↔48px、404 无高亮、窄窗口行为已记录）。
      像素级视觉观感（间距、字体渲染、暗色层次）因当前仅一个卡片、无可复核内容，顺延至第一个真实业务页面完成时进行。
- [x] 6.6 核验 `agentscope/` 源码未被改动 —— 验证：`git status` 仅显示迁移前既有的 3 处端口修改

## 7. 文档

- [x] 7.1 编写 `frontend/README.md`（命令、目录结构、依赖来源、当前范围）—— 验证：文件存在且内容与实际工程一致
- [x] 7.2 编写 `src/api/README.md` 与各边界目录的约束说明 —— 验证：约束条款与 design.md 的 D5 / D6 一致

## Workflow follow-up

- 归档本变更：待 `frontend-foundation` 与 `frontend-shell` 两个能力通过评审后执行 `openspec archive`。
- 后续能力（Chat 接入、Learning Domain 数据模型）应各自开独立变更，不在本变更范围内。
