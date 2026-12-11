# 资料阅读 Markdown 文档级渲染 — 实施与验证记录

日期：2026-12-11。范围只限资料阅读页（`/read/:resourceId`）的 Markdown 显示；PDF、TXT、网页快照分支和引用契约未改。

## 1. 服务端契约审计（未修改）

- `backend/app/domain/resource_text.py::_split_paragraphs` 按 `\n\s*\n`（空行）切段并 `strip()`；不按标题、列表或代码围栏切分。
- 单段超过 `MAX_PARAGRAPH_CHARS = 2000` 时按固定长度硬切；总段数超过 `MAX_PARAGRAPHS = 5000` 时截断并返回 `truncated=true`。
- 段落 ID 形如 `pN`，按切分顺序生成；引用、选段提问与阅读位置都使用这些 ID 与原文，服务端不存储 Markdown 结构。
- PDF 按物理页生成段落（`page` 字段），网页快照有独立 `webCoverage`；两者走原有渲染分支。

因此问题只在客户端：空行切分会把跨空行的 fenced code block、loose list 等结构拆成多个 Markdown 片段，逐段渲染时格式丢失。

## 2. 实现

### 显示分组（只影响渲染，不改变引用语义）

`frontend/src/lib/reading-markdown.ts`：

- `buildReadingUnits(paragraphs)` 把服务端段落组合为显示单元：
  - fenced code block 跨段时合并到围栏闭合；
  - 连续列表项段落合并（loose list）；
  - 服务端以 `continues=true` 标记的硬切续段用空字符串连接（不插入空行），不再按文本长度推断。
- 单元内保留全部原始 `ResourceTextParagraph`；`markdown` 只用于显示。
- `paragraphIdForSelection(unit, selectedText)` 在分组单元内用规范化文本唯一定位原段落；定位不到（例如跨段选择）返回 `null`。
- `stripRelativeResourceLinks(markdown)` 只处理围栏外、行内代码外的内联链接：相对链接保留文字、去掉目标；`#`、`http(s)`、`mailto:`、`tel:` 保留。参考式链接定义与 HTML 不处理。

`frontend/src/pages/reading/ReadingPage.tsx`：

- Markdown 资源使用 `buildReadingUnits(...).map(renderUnit)`；PDF/TXT 仍逐段渲染（每段一个单段单元）。
- 每个单元仍是 `[data-paragraph-id]` 元素：单段单元与原来一致；分组单元以内联 `data-paragraph-ids` 列出全部段落 ID，`paragraphRefs` 为每个 ID 指向同一节点，引用回跳、高亮和位置恢复继续按原 ID 工作。
- 选段：同一单元内选择；单段单元直接使用 `data-paragraph-id`；分组单元用 `paragraphIdForSelection` 映射，映射失败或选区跨单元时提示“请只在单个段落内选择文字。”
- 新增截断提示：`text.truncated=true` 时显示“原文超过单次可读段落上限，只显示了前面的段落；完整内容请下载原件。”，不与“完整文档”混淆。

`frontend/src/components/markdown/index.tsx`：

- 默认 `urlTransform=safeResourceUrl` 作为兜底：只放行 `#` 与 `http(s)`/`mailto`/`tel`，其余 href 丢弃，避免把资料相对链接拼到 OpenTutor 站点。

## 3. 已知格式限制

- 分组单元内的选段必须落在某一个服务端段落内；跨段选择按既有规则拒绝，不会把整段代码块伪装成单段证据。
- 参考式链接（`[x][ref]` + 定义）和原始 HTML 链接不经 `stripRelativeResourceLinks`，仍由 `urlTransform` 兜底丢弃 href。
- 相对图片显示为替代文字；不加载原文档目录下的资源。
- 硬切续段依赖服务端 `continues` 字段；缺少该字段的旧服务端按“不续接”处理，显示会分段但不会伪造引用。
- 分组代码块的语法高亮按合并后的语言标记渲染；位置恢复按单元内第一个可见 ID 保存。
- 超过 5000 段的原文只显示前 5000 段；界面已提示，但未提供分段续读。

## 4. 实际执行与结果

隔离环境：SQLite `backend/var/e2e-reading-md-20261211.db`，后端 `127.0.0.1:8022`（Fake Runtime），前端 `127.0.0.1:5182`；未调用付费模型，未使用体验项目或凭据。

- `npx vitest run src/lib/reading-markdown.test.ts` → **10 passed**（跨空段代码块、单段代码块、loose list、单列表项后接表格、硬切续段、围栏内硬切、选段映射、链接剥离、代码内保留、规范化）。
- `node scripts/run-tests.mjs run --maxWorkers=2` → **69 files / 1093 tests passed**。
- `npm run typecheck`、`npm run lint` → 通过。
- `npm run build` → 通过（仅有既有 chunk 体积提示）。
- `OT_E2E_BASE_URL=http://127.0.0.1:5182 npx playwright test e2e/immersive-reading.spec.ts` → **12 passed**：
  - 新增“代码块跨空段、表格与相对链接按整份文档渲染”：标题、行内加粗、跨空段代码块（`data-paragraph-ids=["p2","p3"]`）、列表、表格；分组块内选择映射到 `p3`；整块选择被拒绝；390px 下内容可见且无页面级横向溢出；相对链接只留文字、无 `[blocked]`；远程链接打开确认框并显示原 URL。
  - 新增“段落达到服务端上限时提示只显示了部分原文”：仅覆写文本接口的 `truncated` 标志（5000 段真实文档代价过高），验证提示文案。
  - 既有 Markdown 选段/引用/位置恢复、PDF、扫描件、页数上限、跨资料往返、手机切换等用例保持通过。
- `uv run pytest tests/test_resource_text.py tests/test_resources_api.py -q` → **38 passed**（未改后端）。

一次 `--repeat-each=3` 的既有引用用例集中出现过 1 次高亮未及时出现的间歇失败（“B → A → B …”与“Markdown 阅读…”各在重复轮次中偶发一次）；单独重跑与随后 18/18、12/12 全量均通过，未复现。未定位到与本切片相关的确定性原因，保留为已知测试时序风险。

## 5. 提交

- 代码、E2E、本记录与 `docs/PROGRESS.md` 一次性提交；HEAD 以 `git log -1` 为准。
- 不 push、不 merge；未改动体验环境（8021/5181）、体验数据库、凭据和既有未跟踪资料。

## 6. 回修（2026-12-11，第二提交）

### 键盘选段

- 分组单元内的 Enter 不再把整组内容绑定到首段：优先使用当前 DOM 选区（鼠标或辅助技术/浏览器光标浏览产生的选区），按 `paragraphIdForSelection` 映射到唯一服务端段落；选区跨段或无法唯一映射时显示“请只在单个段落内选择文字”，不发送焦点。
- 分组单元没有选区时按 Enter：清空焦点并提示“这一块包含多个原文段落，请先用鼠标或 Shift+方向键选中其中一段”，不会提交首段 ID。
- 单段单元的 Enter 保持原行为（整段作为选段）。
- Shift+方向键等键盘选区在释放 Shift 时走与鼠标相同的处理；只在 Shift 释放时附加，避免把焦点提前移到输入框而中断选区。
- 浏览器未开启光标浏览时，普通 div 无法用方向键生成选区；此时 Enter 仍按“无选区”处理并明确提示。

### 硬切边界契约

- `GET /api/resources/{id}/text` 的每个段落新增 `continues: boolean`：仅当该段被服务端按 `MAX_PARAGRAPH_CHARS` 硬切、下一段是同一原段落的直接续段时为 `true`。`pN` ID 与原文不变。
- 服务端切分改为 `_split_paragraphs_with_continuation`，按码点切分并记录标记；文本、PDF、网页快照三条读取路径都携带该标记。网页快照存储正文时用 `join_paragraph_chunks` 保留硬切续段相邻，使重新切分得到相同 ID 与标记。
- 兼容性：字段为新增且默认 `false`，旧客户端忽略；新客户端在字段缺失时按不续接处理。前端解析器与 Mock 同步；后端响应 schema、API 端点、前端类型与 Mock 均已更新。
- 不再用“长度恰好 2000”推断：恰好 2000 字符后自然换段保持两段；emoji 等非 BMP 字符按 Python 码点切分（JS UTF-16 长度不同）仍能正确续接；代码块与列表内的硬切续段同样按标记合并。

### 验证（第二提交）

隔离环境：SQLite `backend/var/e2e-reading-md2-20261211.db`，后端 8022（Fake Runtime；网页快照用例使用 `tests.e2e_web_server:app` 的确定性传输），前端 5182；未调用付费模型。

- 后端 `uv run pytest tests/test_resource_text.py tests/test_resources_api.py tests/test_web_snapshot_resource.py -q` → **42 passed**；新增覆盖自然 2000 字符、真实硬切、emoji（码点）与 API `continues` 标记。
- `uv run ruff check app tests`、`uv run ruff format --check app tests`、`uv run mypy app tests` → 通过。
- 前端 `node scripts/run-tests.mjs run --maxWorkers=1` → **1097 passed**；`npm run typecheck`、`npm run lint`、`npm run build` → 通过。
- `OT_E2E_BASE_URL=http://127.0.0.1:5182 npx playwright test e2e/immersive-reading.spec.ts` → **15 passed**，新增：
  - “硬切续段按服务端标记合并，自然两千字符不合并”：真实 2003 个 emoji 与自然 2000 字符文档；
  - “键盘 Enter 使用当前选区，分组块不绑定到首段”：无选区 Enter 提示、单段整段 Enter、跨段选区拒绝、p3 选区提交后焦点显示 p3/选文，发送后引用为第 4 段（p3），segment API 原文一致，回跳高亮该分组单元；
  - “TXT 仍按段落纯文本渲染并可选段引用”。
- `e2e/web-import.spec.ts` **3 passed**、`e2e/resources.spec.ts` **5 passed**（PDF/TXT/网页快照回归）。
- 未验证：真实光标浏览环境下的 Shift+方向键手速操作（测试用程序化选区 + Enter 验证映射）；PostgreSQL、多进程。


## 7. 选区归属改为 DOM 位置（2026-12-12，第三提交）

### 问题

`paragraphIdForSelection` 用“选中文字是否包含在段落文字中”判断归属。跨段选区的文字可能恰好等于另一段（例如列表项 `alpha` + `beta` 连起来等于第三项 `alphabeta`），会被误归属；重复文本则可能因多处命中被错误拒绝或归属。

### 实现

新增 `frontend/src/lib/reading-selection.ts`，按 DOM 位置与经过验证的比例尺判定归属，选中文字不再参与匹配：

- 单段单元：直接返回该段 ID（位置与证据一致）。
- 围栏代码单元：把每段代码内容（去掉首段开始围栏、末段结束围栏）按 `continues` 规则拼接成期望的代码文本（空行分段拼接单个换行；硬切续段直接相接），与 `pre code` 的 `textContent` 完全比对；通过后用 Range 从代码起点量出选区起止字符偏移，按偏移落在哪一段决定归属。起点/终点不在代码体内（如整块选择）视为跨段。
- 列表单元：仅当列表元素数量与段落数量一致时，用选区的 `li` 元素索引映射；否则拒绝。
- 其余多段单元（硬切散文）：仅当元素 `textContent` 与服务端段落按 `continues` 拼接的结果完全一致时，按字符偏移映射；出现 Markdown 语法导致渲染文字变化时拒绝。
- 拒绝时统一清空已有焦点（避免旧焦点被误发），提示“请只在单个段落内选择文字”或“无法确认选文属于哪一段，请缩小到单个段落内的连续文字后重试”。

`ReadingPage` 删除 `paragraphIdForSelection` 调用；`reading-markdown.ts` 不再导出文字匹配函数。服务端契约不变（继续使用 `pN` 与 `continues`）。

### 验证（第三提交）

隔离环境：SQLite `backend/var/e2e-reading-attr-20261212.db`，后端 8022（Fake Runtime），前端 5182；未调用付费模型。

- 新增 `src/lib/reading-selection.test.ts` → **10 passed**：单段、跨段同文、重复代码行、跨代码块边界、硬切散文与硬切代码、渲染文字不一致、列表元素映射、列表数量不符、代码文字不符。
- 前端全量 `node scripts/run-tests.mjs run --maxWorkers=1` → **70 files / 1105 tests passed**；`npm run typecheck`、`npm run lint`、`npm run build` 通过。
- 阅读 E2E → **17 passed**，新增：
  - “选区归属按 DOM 位置判定”：代码块跨 p0/p1 的选区文字为 `alpha\n\nbeta`，规范化后等于 p2 的 `alpha beta`，旧文字匹配会误归属 p2；现按位置拒绝且无焦点。重复代码行 `dup`：鼠标选第一行归 p3，键盘选第二行归 p4；发送后引用为第 5 段（p4），segment API 一致。同一段内重复“重复”选第二次仍归 p5。
  - “硬切续段选区按位置归属”：2000 个 `A` + `BCDE` 的单元中，选 `BCDE` 归 p1；跨切点选区拒绝且清空焦点。
- 既有 Markdown、键盘、TXT、选段/引用回跳、位置恢复、PDF/扫描件/页数上限、跨资料往返、手机切换全部通过；`continues` 自然分段、硬切与 emoji 用例保持通过；后端本轮未改动。
- 未验证：其他浏览器对块级元素 `Selection.toString` 的换行差异（归属使用 Range 偏移，不依赖该字符串）；开启光标浏览后的手工 Shift+方向键。


## 8. 列表选区归属改为结构证明（2026-12-12，第四提交）

### 问题

列表归属只比较了“第一个 `ul/ol` 的子项数”和“服务端段落数”。相邻段落使用不同列表类型时会渲染成多个列表；第一个列表的子项数可能恰好等于段落数（例如 p0 为 `- alpha\n- beta`、p1 为 `1. gamma`），选择 `beta` 会被错误归到 p1。嵌套列表也没有验证。

### 实现

`reading-selection.ts` 的列表归属改为结构证明，任一条件不满足即拒绝（`unverifiable`），不再按数量猜测：

1. 单元内顶层列表（排除嵌套在其他列表中的列表）必须**恰好一个**；
2. 该列表的直接子元素必须全部是 `li`，数量等于段落数；
3. 每个服务端段落必须**恰好贡献一个顶层列表项**：首行是列表标记，后续行不得再出现列表标记（含缩进的嵌套标记）；
4. 选区起止点必须落在该列表的直接 `li` 上；同一 `li` 返回对应段落，跨 `li` 拒绝；嵌套 `li` 或其他位置拒绝。

因此：一个段落含多个列表项、相邻段落使用不同列表类型、嵌套列表都会明确拒绝；每个段落只有一个列表项时按 `li` 顺序映射，重复文字也按元素位置归属。

### 验证（第四提交）

隔离环境：SQLite `backend/var/e2e-reading-list-20261212.db`，后端 8022（Fake Runtime），前端 5182；未调用付费模型。

- `src/lib/reading-selection.test.ts` → **14 passed**，新增：重复列表项按位置映射、单段多列表项拒绝、混合列表类型拒绝、嵌套列表拒绝。
- 前端全量 → **70 files / 1109 tests passed**；`typecheck` / `lint` / `build` 通过。
- 阅读 E2E → **18 passed**，新增“列表选区仅在结构可证明时归属，混合列表类型拒绝”：
  - `- alpha\n- beta` + `1. gamma` 的单元中，选择 `beta` 被明确拒绝（提示“无法确认选文属于哪一段”），不产生焦点，也不会归属 p1；
  - `- dup` 与 `- dup` 两个段落的单元中，鼠标选第一项归 p0，键盘选第二项归 p1；发送后引用为第 2 段（p1），segment API 与回跳高亮一致。
- 既有代码块、硬切、键盘、Markdown、TXT、引用回跳、位置恢复与 PDF/网页回归全部通过；后端与 API 契约本轮无改动。
- 一次全量 E2E 中“键盘 Enter”用例出现 1 次间歇失败，单独重跑与随后 18/18 全量均通过，未复现。

