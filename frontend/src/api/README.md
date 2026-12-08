# `src/api/` — 前后端访问层

OpenTutor 前端的所有后端访问都收敛在这里，按"数据归属"分成两类：

| 目录 | 职责 | 允许依赖 AgentScope |
| --- | --- | --- |
| `api/domain/` | OpenTutor 自身的 Learning Domain API（学习项目、资源、评估、证据等） | ❌ 禁止 |
| `api/runtime/` | Agent Runtime（当前为 AgentScope）的适配层 | ✅ 仅此目录 |

## 约束

1. **业务组件不得直接写 AgentScope 的 API 路径。** 任何 `/agentscope/...`、`/sessions/...`、
   `/chat/...` 之类的字面量只能出现在 `api/runtime/` 内部。
2. **`api/domain/` 不得 import AgentScope 的任何模块**（包括 `@agentscope-ai/agentscope`）。
   Learning Domain 的数据模型与 Agent Runtime 解耦，保证未来可以替换 Runtime。
3. **`src/domain/` 是纯业务模型与业务规则**，不依赖 AgentScope，也不依赖任何 HTTP 细节。
4. 组件通过 hooks（`src/hooks/`）消费数据，hooks 再调用 `api/`；
   组件不直接调用 `api/`。
5. 替换 Agent Runtime 时，只需要替换 `api/runtime/` 的实现，上层不动。

## 三种数据源模式

前端"数据从哪来"是一次**显式配置**，由两个环境变量决定（Vite 只把 `VITE_` 前缀的
变量暴露给前端代码）：

| 变量 | 取值 | 含义 |
| --- | --- | --- |
| `VITE_OT_DATA_SOURCE` | `mock` / `api` / `hybrid` | 数据源模式，默认 `mock` |
| `VITE_OT_HYBRID_DOMAINS` | 逗号分隔的领域名 | `hybrid` 模式下哪些领域走 API |

| 模式 | 行为 |
| --- | --- |
| `mock` | 所有领域都走演示数据（`src/mock/learning-data.ts`） |
| `api` | 所有领域都走真实后端；**尚无 API 实现的领域显式抛错，不回落演示数据** |
| `hybrid` | 逐领域独立选择：列出的领域走 API，其余走演示数据 |

领域名（大小写敏感）：`projects`、`resources`、`knowledge`、`tasks`、`assessments`、
`activities`、`mentorSessions`、`experiments`、`studyPlan`、`profile`。

### 推荐用法

当前已接后端的是 `projects`、`resources`、`tasks`、`knowledge`、`assessments`、
`activities`、`studyPlan`、`mentorSessions` 八个领域，其余仍是演示数据。推荐用 `hybrid`，并且只把这八个列进去：

```bash
# .env.local
VITE_OT_DATA_SOURCE=hybrid
VITE_OT_HYBRID_DOMAINS=projects
```

这样学习项目走真实后端，其余页面继续用演示数据，不会因为"某个领域还没实现"
而整页报错。**不要**用 `VITE_OT_DATA_SOURCE=api`：那一档下未实现的领域会直接抛
`ApiNotImplementedError`，是刻意的设计——避免"以为在测真实后端、实际在读演示数据"。

配置**非法时立刻抛错**（`DataSourceConfigError`），不会静默回落到 `mock`；
非法配置在**模块加载时**就会失败，而不是等到第一次取数。

详见 [`api/domain/README.md`](domain/README.md)。

## 来源标注与错误处理机制

界面上的「这份数据从哪来」由**两级判定**得出，不是在页面里硬编码的。

### 第一级：静态可用性（加载时定下来，运行期不变）

`@/api/domain/learning` 导出 `domainAvailability`，取值三档，**在模块加载时算好
并冻结**：

| 取值 | 判定规则 | 界面文案 |
| --- | --- | --- |
| `mock` | `resolveSource(domain) === 'mock'`（配置要求走演示数据） | 演示数据 |
| `api` | 配置要求走真实后端，**且**该领域在 `API_BACKED_DOMAINS` 里（当前是 `projects` / `resources` / `tasks` / `knowledge` / `assessments` / `activities` / `studyPlan` / `mentorSessions`） | 真实数据 |
| `not-implemented` | 配置要求走真实后端，但该领域**没有** API 实现 | 尚未接入后端 |

关键点：`api` 模式下的"配置要求走真实后端"与"这个领域真的有接口"是两件事。
少一档 `not-implemented` 就会把没有接口的领域先标成「真实数据」，而它一个字也
取不到——那是在撒谎。后端新增领域接口时，必须同时登记进 `API_BACKED_DOMAINS`，
否则界面会说「尚未接入后端」，而实际上接口已经在了。

### 第二级：运行期错误叠加（这一次取数的结果）

`resolveDomainDisplayState(availability, error)`（`@/components/common/source-state.ts`）
把上面两档合成一个**可以直接贴标签**的状态，共四档：

| 结果 | 条件 | 界面文案 | 给不给「重试」 |
| --- | --- | --- | --- |
| `mock` | 无错误 | 演示数据 | — |
| `api` | 无错误 | 真实数据 | — |
| `not-implemented` | 错误是 `ApiNotImplementedError` | 尚未接入后端 | ❌ 不给（重试也不会成功） |
| `error` | 其它错误 | 未能载入 | ✅ 给 |

**错误优先于静态可用性**：一个配置为 `api` 的领域这次取数失败了，界面必须说
「未能载入」，而不是继续挂着「真实数据」。

**布尔值不算错误**：TanStack Query 的 `isError` 是布尔、`error` 才是异常对象。
把 `isError` 当成 `error` 传进来，会让一个健康的领域显示成「未能载入」——
比不标注更糟。因此判定函数显式排除布尔值，`QueryErrorState` / `SourceNotice`
的 `error` prop 也从 `unknown` 收窄为 `Error | null`，让同类误用在编译期暴露。

### 三态渲染

页面对每个领域按三态渲染，互斥且**失败不伪装成空**：

| 态 | 判据 | 呈现 |
| --- | --- | --- |
| 加载态 | 查询进行中 | 「正在加载…」 |
| 错误态 | 抛了异常 | `QueryErrorState`：未接入 →「该领域尚未接入真实后端，当前无法提供数据。」（**不给重试**）；已知错误 → 用 `describeApiError()` 给出的措辞（`http_error` 只带状态码，如「请求失败（HTTP 500），请重试。」；`invalid_response` 与空 message 返回 `null`）；来路不明的异常 → 通用提示「数据加载失败，请重试。」+「重试」按钮 |
| 空态 | 取数成功且结果为空 | 「暂无数据」类空态提示 |
| 数据态 | 取数成功且非空 | 正常内容 + 页面底部的 `SourceNotice` 来源标注 |

来源标注由 `summarizeDomainStates` 汇总成徽标：全部同态用该态文案，混合时用
「部分演示数据」或「部分数据不可用」，并逐领域列出「项目：真实数据 · 导师会话：尚未接入后端」。

**跨领域隔离**：一个领域取不到数，既不会抹掉别的领域的真实数据，也不会把
「这个领域没有接口」说成「这次没取到」。错误条件按领域分别判断，不合并。

## 测试

```bash
npm run test          # 单次运行
npm run test:watch    # 监听模式
```

`api/domain/` 的取数与分派有 **265** 条离线用例（`source` 35 / `learning` 103 /
`learning.api` 117 / `auth` 10），业务规则 `src/domain/project-rules.test.ts` 另有 28 条，
全部由 fetch 替身与内存版 `localStorage` 接管，**不依赖真实后端**。
前端用例合计 **603** 条，分布在 37 个文件：

| 位置 | 条数 | 覆盖 |
| --- | --- | --- |
| `api/domain/`（`source` / `learning` / `learning.api` / `auth`） | 265 | 模式解析与分派、HTTP 契约（项目 / 资源 / 任务 / 知识结构 / 评估 / 活动 / 学习计划）、错误解析、业务语义统一、登录/登出/身份确认 |
| `src/api/http.test.ts` | 11 | 唯一请求入口：身份头按模式分流、401 按错误码分流、迟到 401 的收敛、空响应体 |
| `src/auth/`（`session` / `mode`） | 22 | 当前身份的单一来源与代际、开发身份读取、身份模式解析与启动日志 |
| `src/hooks/`（`use-learning-data` / mock 模式） | 42 | 查询键的用户维度、切换身份后的重新取数、任务 / 知识 / 计划写操作的失效范围、演示数据不依赖登录 |
| `src/components/auth/IdentityCacheBoundary.test.tsx` | 3 | 身份变化时按前缀丢弃学习缓存 |
| `src/domain/project-rules.test.ts` | 28 | 名称/学科标签规则、长度口径、判定顺序、排序、摘要 |
| `src/components/common/`（`source-state` / `SourceNotice` / `unavailable-text` / `QueryErrorState` / `ActivityList`） | 35 | **领域可用性的显示状态**、来源标注措辞、错误态与重试入口、活动列表（已删项目不可点击） |
| `src/components/project/ProjectFormDialog.test.tsx` | 17 | 表单与后端契约的一致性（名称规则复用领域层、已知错误原样展示、保存成功有可见反馈、未知错误落到通用提示并留痕） |
| `src/components/resource/ResourceFormDialog.test.tsx` | 4 | 资源表单：标题必填、提交载荷、编辑预填 |
| `src/pages/tasks/TasksPage.test.tsx` | 20 | 任务页：三态、状态/项目筛选、新建/编辑/删除、来源标注 |
| `src/pages/projects/ProjectTasksSection.test.tsx` | 4 | 项目任务页签：新建默认归属当前项目、编辑/删除入口、删除确认 |
| `src/pages/knowledge/KnowledgePage.test.tsx` | 10 | 知识结构页：三态、章节/知识点写操作、掌握度缺省显示「未评估」、资源关联 |
| `src/components/knowledge/ResourceNodesDialog.test.tsx` | 4 | 资源侧关联知识点：候选按项目过滤、按差集只发变化的节点、未挂项目与跨数据源时说明原因 |
| `src/components/assessment/AssessmentFormDialog.test.tsx` | 3 | 评估表单：新建提交题目结构；编辑只改标题**不提交题目**（避免正确答案被重置）；改题才提交 |
| `src/pages/assessment/AssessmentPage.test.tsx` | 13 | 评估作答与结果：逐题作答、提交载荷、错误提示、结果对错与正确答案、未找到与失败态 |
| `src/pages/projects/ProjectAssessmentsSection.test.tsx` | 5 | 项目评估页签：空态、错误态、草稿/已完成入口、删除确认 |
| `src/components/layout/SessionMenu.test.tsx` | 5 | 侧边栏身份入口：登录链接带来源路径、登出成功/失败的状态 |
| `src/pages/`（`ProjectsPage` / `WorkbenchPage`） | 23 | 列表页与工作台在错误态、空态、混合来源下的渲染；项目卡片与工作台的活动展示 |
| `src/pages/projects/ProjectOverviewSection.test.tsx` | 4 | 项目概览的活动展示、加载/错误态与来源标注 |
| `src/pages/login/LoginPage.test.tsx` | 3 | 登录成功跳回原页面、凭据错误文案、未知错误兜底提示 |
| `src/pages/plan/PlanPage.test.tsx` | 26 | 计划页：日 / 周视图、URL 状态、三态、摘要、安排 / 移动 / 移除、来源标注 |
| `src/pages/plan/PlanEntryRow.test.tsx` | 10 | 计划条目：任务状态派生、安排晚于截止的提示、完成 / 移动 / 移除动作 |
| `src/pages/plan/date-utils.test.ts` | 9 | 本地日期键、跨月跨年、周一为一周之首、非法输入不造日期 |
| `src/pages/mentor/MentorWorkspacePage.test.tsx` | 33 | 导师工作区：会话/消息、回答范围、教学方式（默认自动、发送瞬间捕获、未确认提示）、部分覆盖提示、滚动定位与历史分页、模型切换、发送/停止、项目删除与凭据缺失 |
| `src/pages/mentor/MentorHistoryPage.test.tsx` | 3 | 历史会话列表、空态、项目删除标记 |
| `src/pages/mentor/MentorSettingsPage.test.tsx` | 8 | 多凭据列表/切换/编辑/删除、模型目录与默认 Base URL、测试连接 |
| `src/pages/library/ResourceDetailPage.test.tsx` | 3 | 资源详情「问导师」：无项目时不可用、单项目直接进入、多项目先选项目 |
| `src/components/mentor/MentorCitationList.test.tsx` | 6 | 引用卡片：资料名与段号、展开时带上项目、原文变化提示、不可读时保留资料入口 |
| `src/components/mentor/MentorSourcesPanel.test.tsx` | 6 |
| `src/components/mentor/MentorExerciseDialog.test.tsx` | 6 |
| `src/pages/question-bank/QuestionBankPage.test.tsx` | 7 | 题库页：条目与原始错答、加入待复习、改期、导入徽标与节点关联、CSV 预览/确认、切换项目丢弃预览（含迟到响应） |
| `src/pages/question-bank/QuestionBankItemPage.test.tsx` | 5 | 复练页：提交前隐藏答案、原始错答与尝试、解析/来源、失效来源、导入题无原始错答 |
| `src/domain/mentor-sources.test.ts` | 6 | 「问导师」的选中合并：保留可用旧选择、丢弃失效项、去重 |
| `src/components/plan/ScheduleTaskDialog.test.tsx` | 6 | 安排对话框：空候选、按项目分组、提交载荷、409 原因展示 |

> **Windows 注意**：`npm test` 通过 `scripts/run-tests.mjs` 启动，必须用**大写盘符**
> 的工作目录运行 Vitest（例如 `cd D:/OpenTutor/frontend`）。盘符大小写与 Vite 的
> 规范形式不一致时，Node 的 ESM 缓存会把 Vitest 加载成两个模块实例，表现为
> "Vitest failed to find the runner"。
覆盖重点：

- **API 模式绝不回落 Mock**——尚无 API 实现的领域显式抛
  `ApiNotImplementedError`，而不是悄悄返回演示数据；
- **两种实现同形**——Mock 与 API 返回同一种 `LearningProject`（含嵌套结构），
  换数据源不丢字段，也不改变"取不到就是 `null` / `undefined`"的既有语义；
- **业务语义统一**——名称与学科标签的校验、"暂无学习证据"摘要、列表排序
  三条规则由 `@/domain/project-rules` 统一提供，Mock 与 API 都按它执行；
  长度按 **Unicode 码点**计（与 pydantic 的 `max_length` 一致，不是 UTF-16 码元），
  判定顺序也与后端一致（先长度、后判空）；
  后端 422 在 API 客户端边界上被**翻译**成同一套规范措辞，因此两种数据源
  对同一份非法输入给出**逐字相同**的错误体；
- **身份按模式处理**——唯一入口在 `@/api/http`：`session`（默认）模式下请求
  **不发** `X-User-ID`，靠浏览器携带的会话 Cookie；`header`（仅开发期）模式下
  发 `X-User-ID`，取值来自 `@/auth/session` 的开发身份（缺省 `dev-user`，
  绝不发送空身份）。401 按错误码分流：`authentication_required` 清身份，
  `invalid_credentials` 原样抛给登录页；
- **404 语义**与**错误解析**——`getProject` → `null`，`updateProject` →
  `undefined`；后端错误体解析为 `ApiRequestError`，不合契约的响应体报
  `invalid_response`，不补全、不伪造字段；**读不出响应体**时同样归入
  `ApiRequestError`，且不会被 404 分支误吞。
- **提示策略由一处决定**——`describeApiError()` 把错误翻译成用户可见的提示：
  已知错误由它**给出**措辞，未知错误返回 `null`（调用方落通用提示并留痕）；
  `http_error` 只给状态码（拿不到状态码时退化成一句不带状态码的提示），
  `invalid_response` 不展示开发者口径的措辞；已知错误但消息为空时同样返回 `null`。
