# 阅读文本接口批次验证记录

日期：2026-11-29。范围：`GET /api/resources/{id}/text?projectId=`、段落接口 PDF 页号、TXT/Markdown 与文本 PDF 提取上限。未开始 `0022`、选段问答、历史隔离或阅读页。

## 交付

- `ResourceTextService` 返回全文段落 + `kind/pageCount/coverage`；TXT/Markdown 段落 `page=null`，PDF 段落带 1-based 物理页。
- `GET /api/resources/{id}/text?projectId=`：按顺序返回 `{paragraphId,text,page}`，并返回 `pageCount`、`truncated`、`coverage`。
- 现有 `GET /api/resources/{id}/segments/{paragraphId}?projectId=` 增加 `page`；同一 `pN` 在两个接口返回相同文本/页号。
- PDF 上限：200 页、400,000 字符；覆盖字段 `pagesProcessed/textChars/truncated/truncationReason`。
- `pdf_no_text` 仅完整检查全部页且零文本时返回；页数上限先停止且零文本返回 `pdf_extraction_limited`；另含 `pdf_encrypted` / `pdf_invalid`。
- 直接声明 `pypdf>=7.1`，更新 `uv.lock`。

## 自动化测试

| 命令 | 结果 |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest tests -q` | 721 项全部通过 |
| `.venv/Scripts/python.exe -m pytest tests/test_resource_text.py tests/test_resources_api.py -q` | 38 项通过 |
| `.venv/Scripts/python.exe -m ruff check app tests alembic` | 通过 |
| `.venv/Scripts/python.exe -m ruff format --check app tests alembic` | 通过 |
| `.venv/Scripts/python.exe -m mypy app` | 通过（92 文件） |
| `npm run typecheck` / `npm run lint` | 通过（前端 `ResourceSegment.page` 解析） |
| `node scripts/run-tests.mjs run src/api/domain/learning.api.test.ts` | 133 项通过 |
| `node scripts/run-tests.mjs run` | 54 文件 / 949 项通过 |

覆盖用例：

- TXT/Markdown：稳定 `pN`、UTF-8 错误、二进制/空文本、段落接口与全文接口一致。
- 文本 PDF：3 页按序提取；`PAGE-TWO` 段落 `page=2`，段落接口文本/页号与全文接口相同。
- 扫描件：`pdf_no_text`；原文件下载字节完全一致。
- 205 页 PDF：`pagesProcessed=200/pageCount=205`、`page_limit`、不产生第 201 页段落。
- 82 页、511,811 字符 PDF：`textChars=400000`、`char_limit`、`pagesProcessed<pageCount`。
- 加密 PDF：`pdf_encrypted`；损坏 PDF：`pdf_invalid`。
- 页数上限先停止且零文本：`pdf_extraction_limited`，错误 `details.coverage` 返回
  `pageCount=201 / pagesProcessed=200 / textChars=0 / truncated=true / truncationReason=page_limit`；
  全文接口与段落接口错误信息完全一致，原件仍可逐字节下载。
- 跨账号/跨项目/移出项目：`404`；缺 `projectId`：`422`。

## 真实后端复跑

命令：

```bash
cd backend
.venv/Scripts/python.exe ../.scratch/immersive-reading-first-batch/verify_reading_text_api.py
```

结果文件：[api-verification.json](api-verification.json)。摘要：

| 场景 | 结果 |
| --- | --- |
| Markdown 全文 | 200，61 段，全部 `page=null` |
| 3 页文本 PDF | 200，`pageCount=3`；`PAGE-TWO` 在 page 2；段落接口 page 2 且文本相同 |
| 扫描件 | 422 `pdf_no_text`；原件 200 且逐字节相同 |
| 205 页 PDF | 200；`200/205`、`page_limit` |
| 超字符 PDF | 200；`textChars=400000`、`char_limit`、64/82 页 |
| 201 页零文本 PDF | 全文与段落接口均 422 `pdf_extraction_limited`，`details.coverage` 一致：201/200/0/page_limit；原件 200 且逐字节相同 |
| 错误项目 / 移出项目 | 404 / 404 |

脚本创建的项目及其活动在结束时删除；复跑后残留活动数为 0。

## 未验证 / 后续

- 未做 PostgreSQL 定向验证：本批无 schema/迁移变化，资源访问沿用既有查询，PDF 提取与数据库无关；下一批 `0022` 时按迁移要求补 PG。
- 选段问答、历史隔离、引用页号展示、阅读页与浏览器闭环属于后续任务，尚未实现。
- Git 未提交。
