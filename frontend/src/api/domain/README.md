# `src/api/domain/` — Learning Domain API 客户端

调用 OpenTutor 自有后端的 Learning Domain 接口：学习项目、资源、任务、评估、证据等。

## 约束

- **不得依赖 AgentScope**：不 import AgentScope 的 SDK、类型或路径常量。
- 路径与数据模型以 OpenTutor 的后端契约为准，与 AgentScope 的接口保持独立。
- 只做传输与类型转换，业务规则留在 `src/domain/`。

## 文件职责

| 文件 | 职责 | 是否可被业务代码直接引用 |
| --- | --- | --- |
| `source.ts` | 解析数据源模式与领域列表（模块加载时解析一次） | ❌ 走 `learning.ts` |
| `learning.ts` | **公共出口 + 数据源分派** | ✅ 唯一入口 |
| `learning.mock.ts` | 演示数据实现 | ❌ 内部模块 |
| `learning.api.ts` | 真实后端 HTTP 客户端 | ❌ 内部模块 |
| `errors.ts` | 传输层错误契约（`ApiRequestError`、输入违规的错误体构造、已知错误的提示解析） | ❌ 内部模块 |
| `test-support.ts` | 测试专用替身（环境、fetch、契约样本） | ❌ 仅测试 |

页面、组件与 hooks **只能**从 `@/api/domain/learning` 取数。直接引用
`learning.mock.ts` / `learning.api.ts` 会绕过分派，让"换数据源"这件事失效。

## 三种数据源模式与推荐用法

| 模式 | 行为 |
| --- | --- |
| `mock` | 所有领域都走演示数据 |
| `api` | 所有领域都走真实 API；**尚无 API 实现的领域显式抛 `ApiNotImplementedError`，不回落演示数据** |
| `hybrid` | 逐领域独立选择：命中 `VITE_OT_HYBRID_DOMAINS` 的走 API，其余走演示数据 |

配置来自环境变量：

| 变量 | 取值 | 默认 |
| --- | --- | --- |
| `VITE_OT_DATA_SOURCE` | `mock` / `api` / `hybrid` | `mock` |
| `VITE_OT_HYBRID_DOMAINS` | 逗号分隔的领域名 | 空（全部走演示数据） |

领域名（大小写敏感）：`projects`、`resources`、`knowledge`、`tasks`、`assessments`、
`activities`、`mentorSessions`、`experiments`、`studyPlan`、`profile`。

**推荐配置**：已接后端的是 `projects`、`resources`、`tasks`、`knowledge`、
`assessments`、`activities`、`studyPlan`、`mentorSessions` 八个领域，因此用 `hybrid` 且只列这八个：

```bash
VITE_OT_DATA_SOURCE=hybrid
VITE_OT_HYBRID_DOMAINS=projects
```

配置非法时立即抛 `DataSourceConfigError`，不静默回落到 `mock`；并且是在**模块
加载时**失败，不会等到第一次取数才暴露。

## Mock / API 分派规则与领域可用性

### 分派点只有一个

`learning.ts` 的 `dispatch(domain, mockImpl, apiImpl?)` 是**唯一**的分派点，
所有导出函数都必须经过它：

```ts
export async function listProjects(): Promise<LearningProject[]> {
	return dispatch('projects', mock.listProjects, api.listProjects);
}
```

- `apiImpl` **省略** = 该领域还没有 API 实现。API 模式下抛
  `ApiNotImplementedError`，**不回落 Mock**；
- 两种实现返回同一种类型（`@/domain/learning` 的 `LearningProject` 等），
  换数据源不丢字段，"取不到就是 `null` / `undefined`"的既有语义也不变。

`source.ts` 的 `resolveSource(domain)` 独家决定"走哪条数据源"，
`learning.ts` 只负责执行。两者的分工是刻意的：**配置**与**实现**分开，
配置错了是配置的事，实现没跟上是实现的事。

### 配置在模块加载时冻结

`source.ts` 在**模块加载时**一次性解析 `VITE_OT_DATA_SOURCE` 与
`VITE_OT_HYBRID_DOMAINS`，之后所有模块读到的是同一份结果：

- 运行期间不存在"这个模块读到 mock、那个模块读到 api"的可能；
- 改环境变量不会影响已加载模块的判定结果——**改完要重启前端开发服务器**；
- `getHybridDomains()` 返回的是**冻结数组**，调用方 `push` / `splice` 都会抛
  `TypeError`；否则一次 `push` 就能把某个领域从 `mock` 悄悄切成 `api`。

### 领域可用性（`domainAvailability`）

「配置要求走真实后端」与「这个领域真的有后端接口」是**两件事**。因此可用性比
数据源多一档：

| 取值 | 判定规则 | 含义 |
| --- | --- | --- |
| `mock` | `resolveSource(domain) === 'mock'` | 这个领域走演示数据 |
| `api` | 该领域在 `API_BACKED_DOMAINS` 里 | 这个领域有后端接口，取到的是真实记录 |
| `not-implemented` | 配置要求走真实后端，但该领域不在 `API_BACKED_DOMAINS` 里 | **没有后端接口**，取数会显式失败 |

`domainAvailability` 与数据源快照一样，在**模块加载时**算好并 `Object.freeze`，
运行期不变。少掉 `not-implemented` 这一档的后果是：api 模式下没有接口的领域会
先被标成「真实数据」，而它一个字也取不到——界面在撒谎。

`API_BACKED_DOMAINS` 必须与 `dispatch` 的 api 实现**一一对应**：

- 表里有、`dispatch` 没传 api 实现 → 取数抛 `ApiNotImplementedError`；
- `dispatch` 传了 api 实现、表里没有 → 界面标成「尚未接入后端」，同样是谎话。

后端新增领域接口时**必须**同时登记到这里；忘记登记会被 `learning.test.ts`
的漂移护栏用例拦下（它用实际分派行为反推这张表）。

### 可用性与显示状态是两件事

可用性是**加载时**定下来的，"这一次取数失败了"是**运行期**才知道的。
把两者合成一个可以贴标签的状态，由
`@/components/common/source-state.ts` 的 `resolveDomainDisplayState()` 完成：

```ts
resolveDomainDisplayState(availability, error) → 'mock' | 'api' | 'not-implemented' | 'error'
```

- **错误优先**：`ApiNotImplementedError` → `'not-implemented'`（尚未接入后端），
  其它错误 → `'error'`（未能载入）；
- **布尔值不算错误**：TanStack Query 的 `isError` 是布尔、`error` 才是异常对象。
  把 `isError` 当 `error` 传进来会让健康的领域显示成「未能载入」——比不标注更糟，
  因此判定函数显式排除布尔值，调用方的 `error` prop 也收窄为 `Error | null`。

## HTTP 客户端约定（`@/api/http`）

- 基址：`/api`；后端业务前缀默认 `/api`（`OT_API_PREFIX`）。
- **唯一入口**：学习领域与认证领域都走 `requestJson()`，**不存在第二个 `fetch`
  调用点**（`auth.ts` 也必须复用它）。身份处理、401 分流、序列化与错误转换
  只有一份实现。
- **身份按模式分流**（`VITE_OT_AUTH_MODE`，须与后端 `OT_AUTH_MODE` 对齐）：
  - `session`（默认）：**不发送** `X-User-ID`，依赖浏览器随请求携带的会话
    Cookie（`credentials: 'same-origin'`）；
  - `header`（仅开发期）：发送 `X-User-ID`，取值来自 `@/auth/session` 的
    开发身份（`localStorage['opentutor.user-id']`，缺省 `dev-user`，
    **绝不发送空身份**）。
  归属用户由服务端解析，客户端**不**在请求体里提交用户标识。
- **401 按错误码分流**：`authentication_required`（会话失效）清空当前身份；
  `invalid_credentials`（凭据被拒）**不清身份、不清缓存**，原样交给登录页。
  500 与网络错误不转成未登录态。
- **404 语义**：`getProject` → `null`，`updateProject` → `undefined`，
  与 Mock 实现完全一致（TanStack Query 拒绝 `undefined` 作为查询结果）。
- **空响应体**：`204` 或空响应体返回 `null`（登出端点即此形状），不报
  `invalid_response`。
- **错误契约**：后端统一错误体 `{ code, message, details? }` 解析为
  `ApiRequestError`（`status` / `code` / `message` / `details`）；错误体不是
  JSON（例如代理的 HTML 错误页）时退回 `http_error`；网络不可达、或**响应体
  读取失败**时是 `network_error`（`status` 为 `0`，保留原始 `cause`）；响应体
  不符合契约时是 `invalid_response`——**不补全、不伪造字段**。
- **响应体读取失败也算失败**：读不出响应体（例如连接被中断、响应体被截断）时
  抛 `ApiRequestError`（`network_error`），而不是漏出原生 `TypeError`。此时
  `status` 归零，**因此不会被 404 分支吞掉**——传输层失败不等于"资源不存在"。
- **不回落**：`api` 模式下所有领域都解析为 `api`。"该领域尚无 API 实现"由
  分派层显式抛 `ApiNotImplementedError`（`code` 为 `api_not_implemented`，
  带 `domain` 字段），而不是悄悄返回演示数据。

## 查询键必须带用户维度

**任何接入后端的领域，其 React Query `queryKey` 必须包含当前身份**：

- 列表键：`['learning', <domain>, <userId>]`
- 详情键：`['learning', <domain>, <userId>, <id>]`

用户维度段放在**公共前缀之后、资源 id 之前**，因此列表键仍然是详情键的
**前缀**——多处 `invalidateQueries` 依赖这个不变式，才能一次刷新列表与详情。

身份来源按模式：`session` 模式取服务端签发的账号标识（`GET /api/auth/me`），
`header` 模式取本地开发身份。**绝不**用客户端手写的自由文本当缓存维度。

身份变化时 `App` 的 `IdentityCacheBoundary` 会按 `['learning']` 前缀丢弃
上一个身份的缓存。护栏用例见 `src/hooks/use-learning-data.test.tsx`：把
`API_BACKED_DOMAINS` 里任一领域的键模板改成不含用户维度，它就会失败。

新领域接入后端时**必须同时**改两处：把领域加进 `API_BACKED_DOMAINS`，并让它的
键模板带上用户维度段。

## 换用户

- **`session` 模式（默认）**：换账号重新登录（`/login`）。
  `localStorage['opentutor.user-id']` 在该模式下**不生效**——缓存维度取服务端签发的
  账号标识，客户端手写的自由文本不能当身份。
- **`header` 模式（仅开发期）**：改 `localStorage['opentutor.user-id']`
  （**仅 header 开发模式**，该键是开发身份的唯一来源；缺省 `dev-user`），刷新页面即可。

两种模式都必须让前端 `VITE_OT_AUTH_MODE` 与后端 `OT_AUTH_MODE` **对齐**，
否则全部请求 401。

## 业务语义统一（`@/domain/project-rules`）

Mock 与 API **共用**领域层的同一份业务规则（`src/domain/project-rules.ts`），
因此换数据源不会改变「同一份输入得到同一个结论」：

| 规则 | 取值 | 后端对应 |
| --- | --- | --- |
| 项目名称 | 裁剪后非空、长度 ≤ 200 | `_require_name` + 请求模型 `max_length` |
| 学科标签 | 可为空、长度 ≤ 200 | `_require_subject` + 请求模型 `max_length` |
| 无证据摘要 | 「暂无学习证据：还没有评估记录或已完成任务，进度按 0 计入。」 | `NO_EVIDENCE_SUMMARY` |
| 列表排序 | 创建时间倒序；创建时间相同时按 id 升序 | 服务层排序 + 前端统一规则 |

- **校验**：Mock 与 API 都不做本地"第二套"判断。API 模式由**后端**校验并返回
  422 `invalid_input`；Mock 没有服务端，但按**同一份契约**（422 +
  `invalid_input` + `details.errors`）拒绝，错误体形状一致，因此上层不用写
  两套错误处理。
- **422 翻译**：后端的 422 有两种来源、形状不同——请求模型校验失败（pydantic）
  给的是 `{ type, loc, msg, input }`，领域层校验失败则**根本没有** `details`。
  API 客户端在**边界上把它们翻译**成领域层的规范违规（`src/domain/project-rules.ts`
  是这套措辞的唯一来源），消息与 `details` 都变成前端的统一形状
  `{ errors: [{ field, message }] }`。翻译不出来的（例如后端新增了前端还不知道的
  约束）**原样透传**，不臆造字段名。翻译之后，Mock 与 API 对同一份非法输入给出
  **逐字相同的错误体**。
- **长度按原始字符串计算**：后端请求模型用 pydantic 的 `max_length=200`，量的是
  **未经裁剪**的原始字符串；领域层再对裁剪后的结果检查一次。前端两条都要满足，
  因此"首尾带空白 + 裁剪后刚好 200"在原始长度 201 时必须被拒绝。
- **长度按码点计**：pydantic 的 `max_length` 用 Python `len`，量的是 **Unicode 码点**；
  JS 的 `String.length` 数的是 **UTF-16 码元**，对 emoji 一类星平面字符会多算。
  前端因此按码点计数——否则会比后端更严（150 个 emoji 后端放行、前端拒绝），
  同一份输入在两种数据源下结论相反。
- **判定顺序与后端一致**：后端先过请求模型（按原始长度拦），再进领域层（裁剪后判空）；
  前端同样先判长度、后判空。否则"201 个空格"在 Mock 下会被说成「不能为空」，
  而后端说的是「不能超过 200 个字符」。
- **摘要**：Mock 新建项目使用与后端**逐字一致**的摘要文案，不再出现
  「项目刚创建」这类与创建时间挂钩的措辞（改名之后依然成立）。
- **排序**：统一规则定义在前端领域层，Mock 与 API 都按它执行——后端的
  `created_at DESC, id DESC` 会在前端被重新排序为 id 升序的稳定次序，
  因此两种数据源的列表顺序完全一致。
- **未提供的字段保持原值**：更新时值为 `undefined` 的字段不被写入（Mock 与
  API 一致），因此"只改名字"不会把状态抹掉。

## 测试

```bash
npm run test          # 单次运行
npm run test:watch    # 监听模式
```

测试全部离线运行：HTTP 请求由 fetch 替身接管，`localStorage` 由内存实现替身，
**不依赖真实后端**。`api/domain/` 四个文件共 **265** 条：

| 文件 | 条数 | 覆盖 |
| --- | --- | --- |
| `source.test.ts` | 35 | 模式/领域解析的取值与报错信息、非法配置、模块加载时解析并冻结、**领域列表不可变** |
| `learning.test.ts` | 103 | mock / api / hybrid 三种模式的分派、API 不回落 Mock、导出清单与领域归属、Mock 写路径、两种实现同形、**业务语义统一**、**`describeApiError` 的提示策略** |
| `learning.api.test.ts` | 117 | 请求形态（session 模式下**不带** `X-User-ID`）、404 语义、错误解析、**422 归一化**、**响应体读取失败**、响应校验、**统一排序** |
| `auth.test.ts` | 10 | 登录后用服务端签发的 `userId` 覆盖身份、凭据错误不清身份、登出成功/失败的状态、启动时确认会话、header 模式不调用 `/api/auth/me` |

与领域可用性相关的用例分布在别处（前端合计 **603** 条）：

| 文件 | 条数 | 覆盖 |
| --- | --- | --- |
| `src/components/common/source-state.test.ts` | 12 | 静态可用性与运行期错误叠加出的**显示状态**判定（错误优先、`ApiNotImplementedError` 与其它错误分派、布尔值不算错误） |
| `src/components/common/SourceNotice.test.tsx` | 9 | 来源标注渲染：真实数据 / 演示数据 / 尚未接入后端 / 未能载入四种措辞 |
| `src/components/common/unavailable-text.test.ts` | 4 | 未接入与未载入两句提示的分派 |
| `src/components/common/QueryErrorState.test.tsx` | 4 | 错误态渲染与「重试」入口的出现条件 |
| `src/components/common/ActivityList.test.tsx` | 6 | 活动列表：项目链接、删项目后快照名且不可点击、结果描述、新领域标签、空态 |
| `src/pages/workbench/WorkbenchPage.test.tsx` | 4 | **跨领域错误隔离**：别的领域失败不遮挡本领域的真实数据 |
| `src/pages/projects/ProjectsPage.test.tsx` | 11 | 项目列表页的错误态 / 空态 / 来源标注 |
| `src/domain/project-rules.test.ts` | 28 | 名称/学科标签校验、**原始长度语义**、**码点口径**、**判定顺序**、**规范违规查表**、排序（含同一创建时间按 id 升序）、摘要文案 |
| `src/components/project/ProjectFormDialog.test.tsx` | 17 | 表单的**名称规则**（复用领域层）、创建 / 编辑两个入口一致、**已知错误原样展示**、未知错误落到通用提示（jsdom 环境） |
| `src/pages/tasks/TasksPage.test.tsx` | 20 | 任务页三态（加载不闪现空态、失败不谎报 0）、状态/项目筛选、新建/编辑/删除、来源标注 |
| `src/pages/knowledge/KnowledgePage.test.tsx` | 10 | 知识结构页三态、章节/知识点写操作、掌握度缺省、资源关联 |
| `src/components/knowledge/ResourceNodesDialog.test.tsx` | 4 | 资源侧知识点关联：候选过滤、差集写入、未挂项目与跨数据源说明 |
| `src/components/assessment/AssessmentFormDialog.test.tsx` | 3 | 评估表单：新建提交题目结构；编辑只改标题不提交题目；改题才提交 |
| `src/pages/assessment/AssessmentPage.test.tsx` | 8 | 评估作答与结果：逐题作答、提交载荷、结果对错、未找到与失败态 |
| `src/pages/projects/ProjectAssessmentsSection.test.tsx` | 5 | 项目评估页签：空态、错误态、草稿/已完成入口、删除确认 |
| `src/pages/projects/ProjectOverviewSection.test.tsx` | 4 | 项目概览的活动展示、加载/错误态与来源标注 |
| `src/pages/projects/ProjectTasksSection.test.tsx` | 4 | 项目任务页签：新建默认归属当前项目、编辑/删除入口、删除确认 |
| `src/pages/plan/PlanPage.test.tsx` | 25 | 计划页：日/周视图、URL 状态、三态、摘要口径、安排/移动/移除、来源标注 |
| `src/pages/plan/PlanEntryRow.test.tsx` | 10 | 计划条目：状态由任务派生、安排晚于截止的提示、完成/移动/移除动作 |
| `src/pages/plan/date-utils.test.ts` | 9 | 本地日期键、跨月跨年、周一为一周之首、非法输入不造日期 |
| `src/pages/mentor/MentorWorkspacePage.test.tsx` | 7 | 导师工作区三态、工具调用、发送/停止、项目删除 |
| `src/pages/mentor/MentorHistoryPage.test.tsx` | 3 | 历史会话列表与项目删除标记 |
| `src/pages/mentor/MentorSettingsPage.test.tsx` | 2 | 凭据提交与元数据展示 |
| `src/components/plan/ScheduleTaskDialog.test.tsx` | 6 | 安排对话框：空候选、按项目分组、提交载荷、409 原因展示 |

其余用例（`src/api/http.test.ts`、`src/auth/`、`src/hooks/`、`src/components/auth/`、
`src/pages/login/`、`src/components/layout/SessionMenu`）见 `src/api/README.md` 的完整分项表。

几条值得单独说明的断言（它们护住的是**设计意图**，不是实现细节）：

- **API 模式绝不回落 Mock**：5 个尚无 API 实现的导出**逐个**断言抛
  `ApiNotImplementedError`（`code` / `domain` / 消息），并断言全程零网络请求。
- **导出清单与领域归属**：`learning.ts` 里 50 处领域名是手写字面量，写错一处
  在 hybrid 模式下只会表现为"配了却不生效"。测试把映射写成一张表，逐个断言
  归属领域；新增导出若没登记，用例会直接失败。
- **配置在模块加载时冻结**：改环境变量不会影响已加载模块的判定结果。
- **领域列表不可变**：`getHybridDomains()` 返回冻结数组，`push` / `splice` 都会
  抛 `TypeError`；断言分派结果**不会**因为调用方改动返回值而改变。
- **响应体读取失败**：读不出响应体时抛 `ApiRequestError`（`network_error`，
  `status` 为 `0`，保留原始 `cause`），而不是漏出原生 `TypeError`，也不会被
  404 分支吞掉——**包括后端真的回了 404 的那次**（状态码归零，所以
  `getProject` 不返回 `null`、`updateProject` 不返回 `undefined`）。
- **业务语义统一**：Mock 拒绝空白 / 超长名称与超长学科标签（422
  `invalid_input`，`details.errors` 与后端同形），新建项目的摘要与后端**逐字
  一致**，两种数据源的列表顺序一致；Mock 的**更新路径**同样校验名称与学科
  标签，非法输入不改动原项目。
- **同一份非法输入，两个数据源同一个错误体**：Mock 与 API 的 `status` /
  `code` / `message` / `details` 逐项相等（含超长的星平面字符名称）。
- **长度按码点计**：200 个 emoji 合法、201 个被拒；150 个 emoji 在 Mock 与 API 下
  **都放行**（按 UTF-16 码元计就会多算，导致 Mock 比后端更严）。
- **判定顺序**：201 个空格的名称报「不能超过 200 个字符」（与后端 pydantic 先判长度一致），
  而不是「不能为空」。
- **未提供的字段保持原值**：更新时 `status: undefined` 不会把状态抹掉
  （Mock 与 API 一致）。
- **Mock 写路径**：新建项目插在列表最前、进度记 0 且 `basis` 为 `estimated`、
  改名不产生新证据；**Mock 写操作不产生活动**（演示数据是静态的，只有 API 模式
  下的真实操作才写活动，见 `openspec/changes/activity-domain/`）。
- **表单复用同一套规则**：项目表单（`src/components/project/ProjectFormDialog.tsx`）
  不自己维护长度上限，直接调用领域层的 `checkProjectName()`；后端返回的 422
  由 `describeApiError()` 取出自带的措辞展示，**来路不明**的异常才落到一句
  通用提示（不把异常文本抛给界面）。表单的 200 上限按**码点**计，
  因此**不能**给名称输入框加 `maxLength`——浏览器按 UTF-16 码元计，
  会把 200 个 emoji 截成 100 个。
- **`describeApiError()` 的提示策略**：已知错误（`ApiRequestError`）原样展示它自带的
  措辞；**不是**已知错误时返回 `null`，交给调用方落一句通用提示并留痕。
  三类已知错误**不**原样展示：`http_error` 只给状态码（原始响应体不外泄，
  拿不到状态码时退化成一句不带状态码的提示），`invalid_response` 返回 `null`
  （开发者口径的措辞会泄露内部字段名），已知错误但 `message` 为空也返回 `null`
  （没有措辞可展示）。

> Windows 注意：`npm test` 通过 `scripts/run-tests.mjs` 启动，用大写盘符的
> 工作目录运行 Vitest。原因是 Node 的 ESM 缓存按 URL 区分大小写，工作目录的
> 盘符大小写与 Vite 的规范形式不一致时，Vitest 会被加载成两个模块实例，
> 表现为 "Vitest failed to find the runner"。

## 网页快照导入

网页预览只在 `resources` 领域解析为真实 API 时可用；mock/hybrid 未选中
`resources` 时会显式抛 `web_import_unavailable`，不伪造演示网页数据。

| 导出 | 后端路径 | 说明 |
| --- | --- | --- |
| `createWebPreview({url, projectId?})` | `POST /resources/web/previews` | 抓取、提取并创建候选；不建正式资源 |
| `listWebPreviews(projectId?)` | `GET /resources/web/previews` | 本人未过期 pending 列表，不含正文 |
| `getWebPreview(candidateId)` | `GET /resources/web/previews/{id}` | 重新打开并读取即将保存的完整前缀 |
| `confirmWebPreview(candidateId)` | `POST .../confirm` | 原子创建网页资源与快照；重放返回同一资源 |
| `cancelWebPreview(candidateId)` | `DELETE .../{id}` | 显式取消；关闭对话框不会取消候选 |

响应解析是严格的：候选状态、URL、摘录、计数、coverage、有效期和资源
`webSnapshot` 缺字段或类型错误时抛 `invalid_response`。页面通过
`@/api/domain/learning` 的公共出口调用，不直接引用 `learning.api.ts`。
