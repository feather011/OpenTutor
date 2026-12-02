# Tasks

> 本文件为实施计划。完成后据实标记。
> 本轮完成第 1、2、3、4 组；第 5 组及以后尚未开始。
>
> **第一批范围说明**：第 2 组铺开了全部 18 条路由与六组导航，但第 5—9 组的
> 页面（列表、筛选、写入交互）属于后续批次。因此这些路由当前渲染
> `ModulePlaceholder`——它不是空壳：页头说明模块定位，页身列出该模块计划
> 提供的能力，并展示数据层里已经存在的真实记录（数量、章节、来源、页码等）。
> 后续批次实现某模块时替换同名导出即可，路由不需要改动。
> 学习项目（第 4 组）已单独成页，位于 `frontend/src/pages/projects/`。
>
> **已归档说明**：带「已移交 / 未复跑」标记的条目不是本变更的任务，因此没有复选框。
> 移交关系见 `SUPERSESSION.md` 的任务状态移交表。

## 1. 数据层与类型

- [x] 1.1 在 `src/domain/learning.ts` 定义学习领域类型：LearningProject、Resource、KnowledgeNode、
      LearningTask、Assessment、ActivityEvent、MentorSession、ChatMessage、ToolCall、Experiment、
      StudyPlanDay、LearnerProfile —— 验证：类型文件不 import 任何包（除类型自身），无 AgentScope 引用
      → 已完成：`src/domain/learning.ts`，另含 KnowledgeChapter、ProgressSummary、MasterySummary、
      EvidenceRef 与 `EvidenceBasis`（`recorded` / `estimated` / `mock`），用于区分实测证据与演示数据
- [x] 1.2 在 `src/mock/learning-data.ts` 编写样本数据：5 个项目、12 个资源、一棵含 3 章 12 节点的
      知识树、14 个任务、6 条评估记录、6 个会话（含消息与工具调用）、4 个实验、10 条活动、1 份个人设置 ——
      验证：数据满足 domain 类型，`tsc` 通过
      → 已完成：全部派生数值 `basis: 'mock'`；资源页码只在原始资料确实提供时填写
- [x] 1.3 在 `src/api/domain/learning.ts` 实现仓储函数（异步返回 domain 类型，直接读 mock，不发 HTTP）——
      验证：文件内无 fetch/axios/URL 字面量
      → 已完成：全部函数返回 Promise；另有唯一写操作 `completeTask`（写回模块内存副本）
- [x] 1.4 在 `src/hooks/use-learning-data.ts` 用 TanStack Query 封装读取 —— 验证：页面通过 hook 取数，
      组件中无 mock import
      → 已完成：页面与产品组件只 import `@/hooks/use-learning-data`；`@/mock` 的唯一导入方是仓储层
- [x] 1.5 建立外观设置的本地持久化（localStorage + 首屏前置应用）—— 验证：切换主题后刷新仍生效
      → 已完成：`src/lib/appearance.ts` + `src/hooks/use-appearance.ts`；`index.html` 的内联脚本在首屏
      绘制前读取 `opentutor.appearance.theme` 并应用；侧边栏底部提供浅色/深色/跟随系统切换

## 2. 导航、路由与外壳

- [x] 2.1 重写 `AppSidebar` 为分组导航（工作台 / 我的学习 / 知识与资源 / AI 导师 / 学习实验室 / 设置）——
      验证：六组全部渲染，窄屏折叠为图标态仍可用
      → 已完成：`src/components/navigation/nav-config.ts` 为唯一事实来源；浏览器实测六个分组标签全部渲染，
      折叠后宽度 256px → 48px 且导航项仍可点击
- [x] 2.2 导航活动态按"所在分区"计算（项目详情页保持「学习项目」高亮，404 页无高亮）——
      验证：逐路由检查 data-active
      → 已完成：`activeNavEntry()` 取最长匹配前缀。实测 `/projects/:id/tasks` → 仅「学习项目」高亮；
      `/mentor/history` → 仅「历史会话」高亮；`/settings/appearance` → 仅「外观设置」高亮；
      未匹配路由 → 无高亮
- [x] 2.3 在 `App.tsx` 注册 18 条路由（含项目页签、资源/实验详情、设置子页），保留 `/dev/components` 与 404 ——
      验证：逐条直接访问 URL 均渲染正确页面
      → 已完成：18 条路由全部注册并按路由级代码分割（每个路由独立 chunk）；
      浏览器逐条直达全部命中目标页面，无一落到 404
- [x] 2.4 实现面包屑组件并接入项目/资源/实验详情页 —— 验证：面包屑显示上级且可点击返回
      → 已完成：`src/components/layout/Breadcrumb.tsx`；`PageContainer` 新增可选 `breadcrumb` 槽位；
      项目/资源/实验详情页均渲染面包屑，上级「学习项目」可点击

## 3. 工作台

- [x] 3.1 欢迎区（问候、日期、快捷入口）与 4 个统计块 —— 验证：问候语使用设置中的显示名
      → 已完成：问候语按当前时间取「早上好/下午好/晚上好」，显示名取自学习者设置；
      快捷入口为「继续学习 / 查看学习计划 / 打开 AI 导师」；4 个统计块为进行中项目、待办任务、
      本周已完成、学习证据
- [x] 3.2 学习项目概览区（3 张项目卡片 + 查看全部）—— 验证：卡片数据与项目列表一致
      → 已完成：`src/components/project/ProjectCard.tsx`，卡片展示状态、学科、进度条、证据说明、
      任务完成数与证据条数，并链接到项目详情
- [x] 3.3 最近学习活动区（按时间倒序，含项目与结果）—— 验证：条目可点击进入对应项目
      → 已完成：`src/components/common/ActivityList.tsx`，每条活动显示类型、所属项目、结果与相对时间，
      整行链接到所属项目
- [x] 3.4 待办任务区（跨项目，可勾选完成）—— 验证：完成后工作台计数与任务页同步减少
      → 已完成：`src/components/task/TaskList.tsx`；勾选写回仓储层并失效任务/活动/项目查询。
      浏览器实测：待办计数 8 → 7，已完成任务离开待办列表，最近活动新增一条对应记录
- [x] 3.5 学习进度区（按项目的进度条 + 证据说明）—— 验证：进度数值与项目概览页一致
      → 已完成：进度数值直接取自项目记录本身（与项目详情页同源），并附证据条数与「演示数据」标记

## 4. 学习项目

- [x] 4.1 项目列表页：卡片网格、状态筛选、名称搜索、空状态 —— 验证：筛选与搜索组合生效
      → 已完成：`src/pages/projects/ProjectsPage.tsx`。卡片复用 `ProjectCard`（新增可选的
      「最近活动」信息），过滤条含名称搜索 + 状态分段按钮（带计数）；命中数量常驻显示；
      无命中时进入空状态并可一键清除筛选。浏览器实测：全部 5 张 → 已暂停 1 张 →
      已完成 1 张 → 搜索「线性」1 张 → 组合无命中出现空状态 → 清除后恢复 5 张
- [x] 4.2 创建项目入口：Dialog + 表单（名称必填、目标可填）—— 验证：空名称被拒绝；创建后出现在列表与工作台
      → 已完成：`src/components/project/ProjectFormDialog.tsx`。字段为名称（必填）、学习领域、
      学习目标、项目描述、项目状态；空名称提交被拒绝并显示「请填写项目名称」，超长名称同样拒绝。
      创建后跳转到新项目详情，应用内导航回列表可见新卡片，工作台「正在学习什么」也可见
      （工作台改为按最近更新排序，新项目排在最前）。写操作全部经 `api/domain` 的
      `createProject` / `updateProject`
- [x] 4.3 项目详情页骨架：面包屑 + 页头（名称/目标/操作）+ 内部页签（概览/资源/知识结构/任务/评估）——
      验证：页签写入 URL，刷新保持
      → 已完成：`src/pages/projects/ProjectDetailPage.tsx` + `src/components/project/ProjectNav.tsx`。
      页头含状态徽标与操作入口（编辑项目、更多菜单中的三种状态切换）；五个页签写入 URL。
      实测：点击「任务」→ URL 变为 `/projects/p-linear-algebra/tasks`，刷新后仍在该页签且列表完整
- [x] 4.4 概览页签：统计块、学习目标、最近活动、下一步建议（可跳转）—— 验证：进度附证据说明
      → 已完成：`ProjectOverviewSection`。4 个统计块（进度/任务完成/关联资源/评估记录）、
      学习目标、学习进展（进度条 + 证据来源 + 逐条证据清单）、下一步做什么（5 条建议，
      每条跳到执行它的项目区域）、最近活动。实测每条建议均指向对应页签
- [x] 4.5 资源页签：项目内资源列表 + 添加入口（本轮为展示）—— 验证：仅显示本项目资源
      → 已完成：`ProjectResourcesSection` + 新的 `components/resource/ResourceList.tsx`。
      仅列出本项目的 3 个资源；页码只在资料确实提供时显示，其余写「无可靠页码」；
      添加入口打开对话框列出资源库中尚未挂载的资料，并注明归属由资源解析流程确定
- [x] 4.6 知识结构页签：项目内知识树 + 节点详情 —— 验证：仅显示本项目节点
      → 已完成：`ProjectKnowledgeSection` + 新的 `components/knowledge/KnowledgeTree.tsx`。
      左树右详情：章节可展开/收起，节点详情含学习目标、前置知识点（可点击跳转）、
      关联资源（跳资源详情）、掌握度及其证据来源
- [x] 4.7 任务页签：项目内任务列表与状态切换 —— 验证：状态变更反映到任务页与工作台
      → 已完成：`ProjectTasksSection` 复用 `TaskList`，并为 `TaskList` 增加可选的
      `onStatusChange`——状态徽标变成下拉菜单，可在待开始/进行中/已完成之间切换；
      仓储层新增 `setTaskStatus`，与既有 `completeTask` 共用同一条活动记录逻辑。
      实测：切到「进行中」后列表与统计同步变化
- [x] 4.8 评估页签：评估记录列表（知识点、得分、时间、证据来源）—— 验证：记录可追溯到知识点
      → 已完成：`ProjectAssessmentsSection` 用 Table 展示评估名称与类型、知识点（可解析到
      节点标题）、得分、完成时间、证据来源（含证据性质徽标）；页面顶部明确声明得分来自演示题库

## 5. 学习计划与学习任务

- [x] 5.1 学习计划页：本周 7 天视图，今天高亮，选择某天展示当日安排（项目、内容、预计时长）——
      验证：切换日期内容随之变化
      → 已由 `study-plan` 变更交付（主规格已归档）；本变更不再重复实现。
- [x] 5.2 学习任务页：跨项目任务列表 + 状态/项目双筛选 —— 验证：筛选结果与计数正确
      → 已由 `task-domain` 变更交付；筛选写入 URL（`?status=` / `?project=`）。
- [x] 5.3 任务完成操作在两个入口（工作台、任务页）行为一致 —— 验证：任一处完成后另一处同步
      → 已由 `task-domain` 变更交付。

## 6. 知识与资源

- [x] 6.1 资源库：列表（标题/类型/分类/来源/更新时间）、分类筛选、标题搜索 —— 验证：筛选组合正确
      → 已完成：新增 `pages/library/ResourceLibraryPage.tsx`（资源库）与
      `pages/library/ResourceDetailPage.tsx`（资源详情），路由 `/library` 与 `/library/:resourceId`。
      列表展示标题、类型、分类、来源、更新时间与归属项目；分类按钮由数据动态推导（8 类 + 全部），
      搜索同时匹配标题与来源名。
      搜索词与分类写入 URL 查询参数（`q` / `category`），刷新后恢复；分类切换产生历史条目，
      搜索输入用 replace 避免逐键写入历史；浏览器前进/后退可回到上一个筛选状态。
      区分两种空状态：「资源库还是空的」与「没有符合条件的资源」+「清除筛选条件」。
- [x] 6.2 资源详情：文档身份、章节、页码（有则显示）、来源摘录与模型生成摘要的区分标记 ——
      验证：无来源页码的内容不显示页码
      → 已完成：文档身份卡（来源、类型、分类、关键词、更新时间）+「原文摘录」与
      「模型生成摘要」分区展示，摘要区标注 `summaryBasis`（演示数据）。
      来源位置卡只在资料确实提供时显示章节与「第 N 页」；缺失时明确写「无可靠来源信息」，
      页面不出现任何页码数字。关联学习项目与关联知识点分别列出并可跳转。
      仓储层新增只读查询 `listKnowledgeNodesByResource`，由 `useLearningKnowledgeNodesByResource` 提供。
- [x] 6.3 知识结构页：章节树（可展开/收起）+ 节点详情（目标、前置节点、关联资源）+ 按项目筛选 ——
      验证：节点详情中的资源可跳转资源详情页
      → 已完成：新增 `pages/knowledge/KnowledgePage.tsx`，复用既有 `components/knowledge/KnowledgeTree.tsx`
      与共享的 `KnowledgeNodeDetail`。节点选中与项目筛选写入 URL（`node` / `project`），刷新后恢复；
      跨项目的前置知识点会自动退出项目筛选范围以免「点了却看不到」。
      无任何知识节点时显示「还没有知识结构数据」，项目无节点时显示「这个项目还没有覆盖任何知识点」，
      不伪造节点。
- [x] 6.4 数据关系一致性：资源归属以 `Resource.projectIds` 为唯一权威来源 ——
      验证：资源库归属项目、项目资源页签与全局知识页三处口径一致
      → 已完成：仓储层 `listResourcesByProject` 以 `Resource.projectIds` 为准；
      `LearningProject.resourceIds` 不再参与查询。修正了演示数据中资源与项目的关系不一致。
      浏览器实测：项目资源页 3 个资源、项目覆盖 4 个节点，与全局页一致。

### 第 6 组的后续工作（未实现，不得视为已完成）

- [x] 6.5 资料上传：用户上传 PDF / Markdown / 网页到资源库 —— 验证：上传后可解析并进入资源库
      → 已由 `import-resource-files` 变更交付：支持 PDF、UTF-8 TXT 与 Markdown（上限 10 MiB）。
      网页抓取不在该变更范围。
- [x] 6.6 真实文档解析：把上传的文档解析为章节、页码与可引用片段 ——
      验证：解析结果带章节与页码，且页码可回溯到原文位置
      → 已由 `import-resource-files` 交付原文存储与文本提取；页码只在 PDF 确实提供时保留，
      不推断、不编造。
- （已移交，未完成）6.7 向量索引与检索：把资源切块入库，支持语义检索 ——
      验证：检索结果能定位到资源与章节位置
      → **未实现，已移交。** 当前检索是 `backend/app/domain/resource_search.py` 的有界词法检索，
      明确不建立索引、不引入 embedding。语义检索作为独立能力另行提案，不在本变更内实施。


## 7. AI 导师

- [x] 7.1 对话工作区三栏布局（会话列表 / 消息区 / 输入区）—— 验证：窄屏下会话列表收进 Sheet
      → 已由 `mentor-chat-experience` 与 `mentor-session` 交付（`MentorWorkspacePage`）。
- [x] 7.2 消息区使用 MessageScroller + Message/Bubble，支持长会话滚动与回到底部 —— 验证：滚动与按钮行为
      → 能力已交付，但实现与原文不同：消息区使用 `MentorMessageItem` 与原生滚动容器，
      **没有使用 `MessageScroller`**（该组件只存在于 `components/ui` 与组件展示页）。
- [x] 7.3 工具调用展示：消息内显示工具名与状态，可展开看输入与结果摘要 —— 验证：展开/收起
      → 已由 `mentor-chat-experience` 交付。
- [x] 7.4 输入区：多行输入、发送按钮、附件入口（展示态）—— 验证：发送后消息追加并滚动到底部
      → 已由 `mentor-chat-experience` 与 `mentor-session` 交付。
- [x] 7.5 会话与项目关联：工作区头部与历史列表显示所属项目 —— 验证：切换会话时项目随之变化
      → 已由 `mentor-session` 交付。
- [x] 7.6 历史会话页：按项目筛选、按时间排序、打开进入工作区 —— 验证：打开后选中对应会话
      → 已由 `mentor-session` 交付（`MentorHistoryPage`）；归档会话另有 `MentorArchivedPage`。

## 8. 学习实验室（已移交，不在本变更实施）

> 原 8.1–8.3（实验列表、实验详情/交互容器、未实现活动类型）已随
> `specs/learning-lab/spec.md` 一并移除。`/lab` 导航入口与当前占位路由保留；
> 实验空间、工作区、实验 Runtime、Lab AI 与证据全部由
> `openspec/changes/interactive-exploration-lab/` 定义。交接与归档顺序见
> `SUPERSESSION.md`。本变更不得再实现或定义 Lab 行为。

## 9. 设置

- （已移交，未完成）9.1 基础个人设置：显示名、时区、每日目标；校验与保存 —— 验证：非法目标被拒绝；保存后工作台问候更新
      → **未实现，已移交。** 设置页目前只展示显示名、时区与每日目标；仓库内没有更新
      学习者资料的 API 或表单。资料编辑作为独立能力另行提案。
- [x] 9.2 外观设置：浅色 / 深色 / 跟随系统，立即生效并持久化 —— 验证：刷新后保持，首屏无闪烁
      → 已交付：`use-appearance` + localStorage，`index.html` 内联脚本在首屏前应用。

## 10. 验收

- [x] 10.1 `npm run typecheck`、`npm run lint`、`npm run build` 全部通过 —— 验证：实际执行并记录输出
      → 第一批已实测通过（typecheck / lint / build 退出码均为 0）；待全部批次完成后复跑
      → 第二批（第 4 组）复跑通过：typecheck / lint / build 退出码均为 0
      → 第三批（第 6 组）复跑通过：typecheck / lint / build 退出码均为 0
      → 2026-12-03 复跑通过：`npm run lint`、`npm run typecheck`、`npm run build`、`npm test`
      （61 files / 987 tests）全部通过；后端 `pytest` 751 passed。详见
      `.scratch/product-workspace-foundation/verification-log.md`。
- （未在本变更复跑）10.2 浏览器逐页走查：18 条路由全部可达，控制台 0 错误 —— 验证：自动化遍历 + 控制台检查
      → 第一批已实测通过（18 条路由全部命中，控制台 0 错误）；待全部批次完成后复跑
      → 第二批复跑通过：学习项目相关 9 条路由全部命中，36 项断言全通过，控制台 0 错误
      → 第三批（第 6 组）复跑通过：资源库 / 资源详情 / 知识结构 52 项断言全通过，控制台 0 错误
      → 2026-12-03 未在本变更复跑：当前产品的对应验收由 `frontend/e2e/navigation.spec.ts`
      等 E2E 用例承担，需要前后端运行时。本变更不再重复维护一份路由清单。
- （未在本变更复跑）10.3 窄视口（390px）走查：无横向滚动，主要入口可点击 —— 验证：逐页检查 scrollWidth
      → 第一批已实测通过（工作台与资源详情页 scrollWidth = 390）
      → 第二批复跑通过：项目列表、项目概览、知识结构、评估表格页 scrollWidth 均为 390
      → 第三批复跑通过：资源库、资源详情、知识结构页 scrollWidth 均为 390
      → 2026-12-03 未在本变更复跑：`frontend/e2e/navigation.spec.ts` 含 390px 菜单用例，
      由当前 E2E 套件承担。
- [x] 10.4 边界检查：`src/pages` 与 `src/components` 不 import `@/mock`；全仓库无 AgentScope 引用 ——
      验证：grep 结果为空
      → 2026-12-03 复核：`src/pages` 与 `src/components` 无 `@/mock` import；前端无
      `agentscope` 代码依赖。UI 文案与注释中提及 AgentScope 属预期（说明凭据来源），
      原「全仓库无引用」的判据已不再适用。
- [x] 10.5 复用检查：页面中未出现重新实现的 Button/Input/Card 等基础件 —— 验证：抽查各页面 import
      → 2026-12-03 抽查：页面中的原生 `<button>` 用于行内交互（日期切换、引用展开等），
      Button / Input / Card 等基础件仍来自 `src/components/ui`，未发现重复实现。
- （未在本变更复跑）10.6 深色模式逐页检查：无残留浅色背景、文字对比度可读 —— 验证：切换后逐页截图/计算样式
      → 2026-12-03 未在本变更复跑：外观模式由 `use-appearance` 与设计令牌统一控制，
      逐页人工检查留待浏览器验收。

## Workflow follow-up

- 实施完成后归档本变更；`frontend-foundation` 变更已于 2026-11-08 归档到
  `openspec/changes/archive/2026-11-08-frontend-foundation/`。
- 后续能力（真实后端接入、Chat 运行时、评估作答、资源解析）各自独立开变更。
- 已知限制：任务完成状态与新建/编辑的项目保存在模块内存中，**整页刷新即回到初始
  数据**；本轮只把外观偏好写入 localStorage，其余持久化留给接入真实后端时一并解决。
  应用内导航（点击侧边栏、前进后退）不受影响，刷新页面才会重置。
- 已知限制：项目进度数值仍取自演示数据集里的静态值，不随任务完成实时重算——
  重新计算需要真正的证据口径，留到接入真实后端时再做，避免给出没有依据的数字。
- 已知限制：新建项目的进度为 0，`basis` 标为 `estimated` 并写明「暂无学习证据」，
  不伪装成一次真实的进度测量。
- 已知限制：资源库本轮是只读的——没有上传入口、没有真实文档解析、没有向量索引，
  资源集合来自演示数据集。资源详情展示的章节与页码只来自 `Resource.sourceLocation`
  中确实存在的信息，缺失时明确写「无可靠来源信息」，不会推断或编造。
