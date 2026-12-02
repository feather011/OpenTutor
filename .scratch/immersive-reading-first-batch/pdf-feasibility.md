# PDF 可行性实测记录

日期：2026-11-29。范围：文本型多页 PDF 的按页提取、真实 Agent 使用页级证据、浏览器跳页；扫描件的提示与原件下载。未修改产品代码、数据库 schema 或依赖声明。

## 环境与素材

- Windows 11，Python 3.11（backend `.venv`），系统 Chrome（Playwright `channel: 'chrome'`），后端运行于 `127.0.0.1:8020`。
- 生成脚本：[make_pdfs.mjs](make_pdfs.mjs)（Playwright 渲染 HTML → PDF；扫描件为页面截图后再嵌入 PDF，无文本层）。
- 素材：
  - [text-multipage.pdf](fixtures/text-multipage.pdf)：3 页文本 PDF，每页唯一标记 `PAGE-ONE` / `PAGE-TWO` / `PAGE-THREE`；第 2 页含关键句“对称矩阵的特征值全部是实数”。
  - [scanned-image.pdf](fixtures/scanned-image.pdf)：1 页纯图像 PDF，可见文字 `SCANNED-ONLY-PAGE`，无文本层。
- [over-limit.pdf](fixtures/over-limit.pdf)：205 页文本 PDF，每页标记 `OVER-LIMIT-PAGE-001…205`，用于验证页数上限。
- [over-chars.pdf](fixtures/over-chars.pdf)：82 页、511,811 字符，用于验证 400,000 字符上限。

复跑：

```bash
cd frontend
node ../.scratch/immersive-reading-first-batch/make_pdfs.mjs
cd ../backend
PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe ../.scratch/immersive-reading-first-batch/check_pdf_extraction.py
OT_MENTOR_CREDENTIAL_KEY=<same-as-backend> .venv/Scripts/python.exe ../.scratch/immersive-reading-first-batch/probe_real_agent.py
```

## 1. 按页文本提取（pypdf 7.1.1）

```bash
cd backend
PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe - <<'PY'
from pypdf import PdfReader
for name in ['text-multipage.pdf', 'scanned-image.pdf']:
    reader = PdfReader(f'../.scratch/immersive-reading-first-batch/fixtures/{name}')
    print(name, 'pages=', len(reader.pages))
    for i, page in enumerate(reader.pages, 1):
        text = page.extract_text() or ''
        print(i, len(text), [m for m in ['PAGE-ONE','PAGE-TWO','PAGE-THREE','SCANNED-ONLY-PAGE'] if m in text])
PY
```

结果：

| 文件 | 页数 | 每页字符数 | 标记 |
| --- | --- | --- | --- |
| `text-multipage.pdf` | 3 | 47 / 59 / 46 | 第 1/2/3 页分别只含 `PAGE-ONE` / `PAGE-TWO` / `PAGE-THREE` |
| `scanned-image.pdf` | 1 | 0 | 无 |
| `over-limit.pdf` | 205 | 只处理前 200 页（9,092 字符） | `page_limit`，`truncated: true`，第 201–205 页未读取 |
| `over-chars.pdf` | 82 | 64 页，400,000 字符 | `char_limit`，`truncated: true` |

结论：文本 PDF 可按物理页提取并保持页序；扫描件无文本层时提取结果为 0，不会产生伪文本；
205 页夹具在 200 页上限处停止，覆盖计数为 `200/205`。

## 2. 真实 Agent 的页级证据

使用开发库中 `demo` 账号的 active DeepSeek 凭据，经 `AgentScopeRuntime.stream_turn` 调用真实模型（`deepseek_credential` / `deepseek-v4-flash`），以页级证据作为 `answer_scope=selected` 的输入；未写入产品数据库。

- 仅提供第 2 页证据，问“第二页的页码标记是什么？”：
  - 回答：`第二页的页码标记是 **PAGE-TWO**。依据来自资料第 **2** 页（paragraphId 为 page:2）。`
  - 耗时约 6.3 s。证据：[agent-page-citation.json](agent-page-citation.json)。
- 同时提供 1/2/3 页证据，问“对称矩阵的特征值有什么性质？请指出依据在第几页”：
  - 回答：`依据第 2 页：对称矩阵的特征值全部是实数。`
  - 未提及其他页标记，耗时约 1.0 s。证据：[agent-page-selection.json](agent-page-selection.json)。

结论：真实模型能从多页证据中选择正确页并给出页号（两次调用输出措辞不同，但页码与内容均正确）。引用定位仍应由服务端根据证据元数据生成（现有架构），不依赖模型写页码。

## 3. 浏览器跳页

脚本：[check_browser_jump.mjs](check_browser_jump.mjs)。复跑：

```bash
cd .scratch/immersive-reading-first-batch/fixtures
python -m http.server 8765 --bind 127.0.0.1
# 另一个终端
cd frontend
node ../.scratch/immersive-reading-first-batch/check_browser_jump.mjs
```


| 场景 | 结果 | 证据 |
| --- | --- | --- |
| 直接打开 `text-multipage.pdf#page=2`（系统 Chrome） | 工具栏显示 `2 / 3`，正文为第二页与 `PAGE-TWO` | [jump-direct-page2.png](jump-direct-page2.png) |
| 从回答中的链接点击 `…pdf#page=3` | 工具栏显示 `3 / 3`，正文为第三页与 `PAGE-THREE` | [jump-from-link-page3.png](jump-from-link-page3.png) |
| Playwright 自带 Chromium 打开同一 URL | `page.goto` 报 `Download is starting`，不渲染 PDF | 见脚本运行记录 |

结论：系统 Chrome 支持 `#page=N` 跳页；Playwright 自带 Chromium 会把 PDF 当下载。产品阅读页不能依赖原生 PDF 查看器，应渲染提取后的文本页；`#page=N` 只作为“在浏览器打开原件到本页”的增强。

## 4. 实现前的扫描件提示与原件下载（历史基线）

通过真实后端 API（demo 登录）上传两个 PDF，并请求段落与原件；测试后删除项目，未留数据。结果：[pdf-api-result.json](pdf-api-result.json)。

| 文件 | 上传 | 段落读取 | 原文件下载 |
| --- | --- | --- | --- |
| `text-multipage.pdf` | 201 | 422 `resource_unreadable` / `unsupported_format`（当前 PDF 阅读被整体禁用） | 200，字节完全一致 |
| `scanned-image.pdf` | 201 | 422 `resource_unreadable` / `unsupported_format` | 200，字节完全一致 |

结论：实现前所有 PDF 都走“不可读 + 原件可下载”的安全路径；尚不能区分文本 PDF 与扫描件。本批实现已新增 `/text` 接口、`pdf_no_text`、`pdf_encrypted`、`pdf_invalid` 与页/字符上限，结果见 `api-verification.md`。

## 5. 对设计的结论

1. 采用 `pypdf` 作为直接依赖，按页提取；页号为 PDF 物理页（1-based），不推断印刷页码。
2. 文本 PDF 与 TXT/Markdown 共用 `pN` 段落标识；引用额外携带 `page`。
3. PDF 提取设 200 页 / 400,000 字符上限；截断返回 `coverage` 与 `page_limit`/`char_limit`，阅读页提示覆盖有限。只有完整检查全部页且零文本才返回 `pdf_no_text`；上限前零文本返回 `pdf_extraction_limited`。扫描件不 OCR、不编造内容，保留原件下载。
4. 阅读页渲染提取文本而非嵌入 PDF；原生 `#page=N` 仅作为可选的原件入口。
5. Playwright 验收必须使用页面内文本页与 DOM 高亮，不能用自带 Chromium 的 PDF 查看器。

## 限制

- 仅测试了简单单栏文本 PDF；复杂排版、表格、公式的提取顺序可能不稳定，后续可评估版式解析。
- 仅测试一份扫描件；未覆盖带 OCR 文本层的扫描件（若存在文本层会按普通文本 PDF 处理）。
- 真实 Agent 测试使用开发库凭据与外部网络；模型输出存在波动，但本次两次均正确。
