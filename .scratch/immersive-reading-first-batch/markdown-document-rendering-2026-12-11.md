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
  - 以 2000 字符硬切产生的续段用空字符串连接（不插入空行）；该数值对应后端 `MAX_PARAGRAPH_CHARS`，注释已标明来源。
- 单元内保留全部原始 `ResourceTextParagraph`；`markdown` 只用于显示。
- `paragraphIdForSelection(unit, selectedText)` 在分组单元内用规范化文本唯一定位原段落；定位不到（例如跨段选择）返回 `null`。
- `stripRelativeResourceLinks(markdown)` 只处理围栏外、行内代码外的内联链接：相对链接保留文字、去掉目标；`#`、`http(s)`、`mailto:`、`tel:` 保留。参考式链接定义与 HTML 不处理。

`frontend/src/pages/reading/ReadingPage.tsx`：

- Markdown 资源使用 `buildReadingUnits(...).map(renderUnit)`；PDF/TXT 仍逐段渲染。
- 每个单元仍是 `[data-paragraph-id]` 元素：单段单元与原来一致；分组单元以内联 `data-paragraph-ids` 列出全部段落 ID，`paragraphRefs` 为每个 ID 指向同一节点，引用回跳、高亮和位置恢复继续按原 ID 工作。
- 选段：同一单元内选择；单段单元直接使用 `data-paragraph-id`；分组单元用 `paragraphIdForSelection` 映射，映射失败或选区跨单元时提示“请只在单个段落内选择文字。”
- 新增截断提示：`text.truncated=true` 时显示“原文超过单次可读段落上限，只显示了前面的段落；完整内容请下载原件。”，不与“完整文档”混淆。

`frontend/src/components/markdown/index.tsx`：

- 默认 `urlTransform=safeResourceUrl` 作为兜底：只放行 `#` 与 `http(s)`/`mailto`/`tel`，其余 href 丢弃，避免把资料相对链接拼到 OpenTutor 站点。

## 3. 已知格式限制

- 分组单元内的选段必须落在某一个服务端段落内；跨段选择按既有规则拒绝，不会把整段代码块伪装成单段证据。
- 参考式链接（`[x][ref]` + 定义）和原始 HTML 链接不经 `stripRelativeResourceLinks`，仍由 `urlTransform` 兜底丢弃 href。
- 相对图片显示为替代文字；不加载原文档目录下的资源。
- 硬切续段依赖“上一段长度恰为 2000”这一服务端硬切特征；若自然段落恰好 2000 字符且后接空行分段，会与下一段直接拼接。后端常量变化时需同步 `PARAGRAPH_CHAR_LIMIT`。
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
