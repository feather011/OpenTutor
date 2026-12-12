# 端到端测试

用 Playwright 驱动**系统安装的 Chrome**，验证那些单元测试覆盖不到的真实路径：登录、Cookie 会话、真实 HTTP 请求、跨账号数据隔离。

## 前置条件

测试不会自己拉起服务，必须先跑起来：

```bash
# 1. 后端
cd backend
OT_MENTOR_ENABLED=true \
OT_MENTOR_FAKE_RUNTIME=true \
OT_MENTOR_CREDENTIAL_KEY="$(python -c 'import base64,os;print(base64.b64encode(os.urandom(32)).decode())')" \
uv run uvicorn app.main:app --host 127.0.0.1 --port 8020

# 2. 前端（projects / resources / tasks / knowledge / assessments / activities / studyPlan / mentorSessions 八个领域都要连真实后端）
cd frontend
VITE_OT_DATA_SOURCE=hybrid \
VITE_OT_HYBRID_DOMAINS=projects,resources,tasks,knowledge,assessments,activities,studyPlan,mentorSessions \
VITE_OT_AUTH_MODE=session \
OT_API_TARGET=http://127.0.0.1:8020 \
npm run dev -- --port 5180
```

数据库里需要两个账号（`python -m app seed-account`）。下表是**本地 E2E 固定测试账号**，只用于本机测试，不是真实用户或生产凭据：

| 账号 | 密码 | 用途 |
| --- | --- | --- |
| `bob` | `bob-password` | 创建项目的账号 |
| `demo` | `dev-password` | 验证跨账号不可见的账号 |

## 运行

```bash
npm run test:e2e
```

地址默认 `http://127.0.0.1:5180`，用 `OT_E2E_BASE_URL` 覆盖：

```bash
OT_E2E_BASE_URL=http://localhost:5180 npm run test:e2e
```

## 覆盖范围

**项目与认证**（`auth-and-projects.spec.ts`、`project-delete.spec.ts`）

- 登录成功：跳转、身份由服务端确认、不再显示登录入口
- 密码错误：显示凭据错误文案，停留在登录页
- 未登录访问受保护页面：给出登录入口
- **真实创建项目**：走表单（不绕过界面）→ 断言落到详情页 → 通过 API 确认已落库且归属当前账号 → 刷新后仍在
- **跨账号隔离**：登出、换 `demo` 登录后看不到该项目
- **删除项目**：取消不删；确认后列表与后端都消失、刷新仍不存在、关联资源保留

**资源管理**（`resources.spec.ts`）

- **完整 CRUD**：界面创建（含分类、来源、页码）→ 列表 → 详情（页码与「暂无模型摘要」）→ 编辑标题 → 删除 → 刷新后不存在（后端 404）
- **项目双向关联**：创建时勾选项目 → 资源详情显示项目 → 项目资源页签列出该资源 → 编辑解除关联 → 两侧同步消失
- **跨账号隔离**：换账号后列表看不到、详情「未找到」、直接调 API 修改/删除都 404
- **边界**：空标题被前端校验拦住；取消删除资源仍在；不存在的详情给出空状态

**学习任务**（`tasks.spec.ts`）

- **完整工作流**：项目任务页签创建 → 进行中 → 勾选完成（`completedAt` 落到后端）→ 刷新后仍在 → 重新打开（`completedAt` 清空）→ 编辑标题 → 删除 → 后端 404
- **三处视图一致**：项目任务页签、项目概览的「已完成/总数」、`/tasks` 的跨项目视图读的是同一份数据
- **筛选**：状态筛选与项目筛选分别生效，计数如实显示「共 N 项 / 当前显示 M 项」；取消删除保留任务
- **跨账号隔离**：换账号后列表看不到，直接调 API 读/改/删都 404，且不泄露标题
- **删除项目**：被删项目的任务一并消失（404），其他项目的任务不受影响

**知识结构**（`knowledge.spec.ts`）

- **完整工作流**：项目知识页签建章节 → 建知识点 → 从知识点侧关联资源 → 资源详情反向可见 → 从资源侧解除 → 编辑标题 → 刷新后仍在 → 删除知识点与章节（资源保留）
- **跨账号隔离**：换账号后按项目筛选看不到，直接调 API 读/改/删章节与知识点都 404，且不泄露标题
- **删除项目**：章节与知识点一并消失，资源本身保留

**评估与学习证据**（`assessments.spec.ts`）

- **完整闭环**：项目评估页签建评估（覆盖知识点 + 单选题）→ 开始作答 → 提交 → 查看结果 → 知识点掌握度变为「掌握 100%」→ 证据可跳到评估结果 → 刷新后仍在 → 删除评估后回到「未评估」
- **答错**：结果标记错误、0 分；掌握度仍是「学习中 0%」（有证据但未答对），不是「未评估」
- **跨账号隔离**：换账号后详情「未找到」，API 读/改/删/提交/结果都 404，且不泄露标题
- **删除项目**：评估与作答一并消失，知识点也随之删除

**学习计划**（`plan.spec.ts`）

- **完整工作流**：日视图安排任务（默认安排到当前日期）→ 重复安排被拒（候选里消失、API 409）→ 跨项目任务出现在同一天 → 周视图 → 移动（截止日期不变）→ 完成（任务侧 `completedAt` 落库）→ 重新打开 → 编辑任务后计划标题跟着变 → 刷新与重新登录后仍在 → 移除后任务保留 → 删除任务/项目后安排一并消失
- **摘要口径**：只统计已到日期，未来安排不进完成率分母；日视图与周视图按各自区间给出 `futurePlanned`
- **跨账号隔离**：换账号后看不到他人的安排，直接安排他人的任务是 404
- **清理**：安排条目在任务之前显式回收；删除任务/项目也会级联清理，连续三轮运行不累积

**AI 导师**（`mentor.spec.ts`）

- **完整工作流**：配置假 Provider 凭据 → 从项目进入导师（预新建页不产生空会话）→ 发送第一条消息才创建会话 → 看到工具调用与真实 SSE 文本 → 刷新恢复 → 历史会话打开 → 删除项目后历史保留、生成返回 409 → 跨账号 404
- **历史会话**：设置 → 历史会话可打开/删除；删除后列表与 API 都不再可见；已删项目的会话仍可在历史页显式删除
- **模型与引用**：输入区模型按钮默认只显示当前模型，展开切换；引用默认收起，展开核验后显示原文，再收起隐藏正文
- **停止与重试**：慢速运行停止后保留部分内容并标记中断；失败消息重试成功且不重复创建用户消息
- **滚动定位**：长会话进入后停在最新消息；切换会话重新定位到底部
- **账号级模型切换**：标题栏展示 active 凭据，切换后发送使用新 active；删除 active 后界面回退；无凭据时提供设置入口
- **运行中切换**：慢速回答途中切换 active，当前回答继续（仍显示旧模型），下一轮使用新模型；向上阅读时不被拉回底部
- **清理**：导师会话必须显式删除（项目删除不会级联删除历史），凭据在用例结束时删除；连续三轮无残留

**学习活动**（`activities.spec.ts`）

- **真实闭环**：建项目 → 加资源 → 建任务并完成 → 建评估并提交 → 项目概览出现活动 → 项目卡片显示最近一条 → 刷新后仍在
- **跨账号隔离**：换账号后看不到别人的活动，API 也不返回该项目活动
- **删除后历史**：删除项目后活动仍可读（带项目名快照），API 保留记录
- **清理**：活动不随业务对象删除，清理函数在业务删除之后按项目 id / `E2E ` 标记回收

**今天页**（`learning-home.spec.ts`）

- 打开短笔记不滚动也能在首页「继续阅读」找回；到期复习可直接开始复练，提交后从首页消失。
- 覆盖最近阅读指针、首页到期复习与完成判定；复习周期本身由 `review-cycle.spec.ts` 覆盖。

 > 任务、知识结构、评估、活动、计划与导师用例要求 `VITE_OT_HYBRID_DOMAINS` 含
> `tasks,knowledge,assessments,activities,studyPlan,mentorSessions`；缺了对应的领域，页面会用演示数据，
> 用例会因为来源标注显示「演示数据」而失败。

**交互实验预览**（`exploration.spec.ts`）

- 开发专用路由 `/dev/exploration`，**不需要后端**；用 `VITE_OT_AUTH_MODE=header` 启动前端即可：

  ```bash
  cd frontend
  VITE_OT_AUTH_MODE=header npm run dev -- --host :: --port 5181
  OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/exploration.spec.ts
  ```

- **数学**：调 a/x 后数值与图像同步变化。
- **物理**：单步、真实 rAF 播放、暂停（暂停后手动单步只前进一步）、重置、参数修改后继续模拟。
- **物理上限**：播放到 `maxSteps` 后状态为 `step_limit`，单步/播放禁用，重置恢复。
- **生物**：假设/限制可见，调通透性后声明式输出更新。
- **窄视口**：900px 下无横向溢出，历史图可滚动到可见位置。
- 同时断言浏览器控制台无错误、无 `/api` 请求、无 AgentScope 模块请求。

**阶段 2 题库与复习**（`question-bank.spec.ts`）

- 两条用例已启用；需要后端以 `OT_MENTOR_FAKE_RUNTIME=true` 启动（出题使用确定性假运行时）。
- `/question-bank` 默认进入复习视图；导入、知识点与日期管理在 `?view=manage`。用例使用管理地址。
- 覆盖：结果页收藏错题（重复只留一条）→ 题库页加入待复习与改期 → 计划页出现并可复练 →
  两次独立尝试、解析与原文 → 移出资料后原文失效 → 刷新恢复 → 跨项目/跨账号隔离。
- 选择器与路由见 `openspec/changes/question-bank-and-review/design.md` D6/D7。

**导航、日期与复习周期**（`navigation.spec.ts`、`calendar-date.spec.ts`、`review-cycle.spec.ts`）

- `navigation.spec.ts`：390 px 打开菜单并导航、长文滚动后菜单仍可打开、管理入口直达地址与设置页链接。
- `calendar-date.spec.ts`：Asia/Shanghai 凌晨默认日期、页面跨午夜不刷新时重新计算、手选日期保持不变。
- `review-cycle.spec.ts`：计划日或之后作答完成本轮；次日不再出现在待复习；改到未来日期重新到期。

**阶段 2 第二批：CSV 导入与知识点关联**（`question-bank-import.spec.ts`）

- 三条用例已启用；使用 `fixtures/question-import-mixed.csv`（有效/重复/空题干/越界正确项）。
- 覆盖：预览分类不写库 → 确认只导入有效行 → 重复导入 0 新增 → 切换项目丢弃旧预览 →
  关联项目知识点并筛选 → 跨项目节点 404 → 删知识点保留题目 → 导入题复练（无原始错答、
  首次提交前隐藏答案）→ 刷新恢复 → 已收藏题参与去重。

**阶段 3 沉浸阅读首批**（`immersive-reading.spec.ts`）

- 使用 `fixtures/reading-long.md`、`reading-multipage.pdf`、`reading-scanned.pdf`、
  `reading-over-limit.pdf`。
- 覆盖：资料详情入口 → Markdown 阅读 → 跨段选择被拒绝 → 选段提问（仅一段证据、一条引用）
  → 引用核对/高亮 → 长文实际 scrollTop 恢复 → 移出项目后阅读页 404/旧引用不可用；
  文本 PDF 第 2 页阅读与页级引用跳转；扫描件无可提取文本提示、禁用选段与原件字节比对；
  205 页 PDF 在 200 页上限处截断并提示覆盖有限；跨资料 A→B 与 B→A→B 往返跳转不刷新。
- 选择器与 PDF 可行性结论见 `openspec/changes/immersive-reading-first-batch/design.md` D5/D6/D8。


## 注意

- 用例**会创建真实数据**（项目名带时间戳），并在每条用例结束后由 `test-data.ts` 的
  `cleanupTestData` **自动删除**自己创建的评估、知识点、章节、计划安排、导师会话、任务、资源、项目与活动
  （顺序：评估 → 知识点 → 章节 → 计划安排 → 导师会话 → 任务 → 资源 → 项目 → 活动）：
  它用创建者账号单独登录后发 `DELETE`，不依赖页面当前的登录态（用例中途可能切换过账号），
  删除失败（如 404）一律忽略。
- 清理只覆盖**本次运行**创建的数据；更早的历史残留不会被自动识别。
- 用例共享后端与账号，`workers: 1` 串行执行。
- `test-results/` 与 `playwright-report/` 已加入 `.gitignore`。

## 为什么单独跑

`npm test`（Vitest）在 jsdom 里跑，`fetch` 是替身；它证明不了"浏览器会不会接受这个 Cookie"——而这正是曾经出过问题的地方。E2E 用真实浏览器补上这一段。
