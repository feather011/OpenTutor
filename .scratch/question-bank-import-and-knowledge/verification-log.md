# question-bank-import-and-knowledge 验证记录

日期：2026-11-29。环境：Windows 11，Python 3.11，Node/Vite，SQLite（开发）与 PostgreSQL 18（临时 Docker 容器）。

## 后端

| 命令 | 结果 |
| --- | --- |
| `.venv/Scripts/python.exe -m pytest tests -q` | 711 个用例全部通过（含新增导入、关联、迁移与交错用例） |
| `.venv/Scripts/python.exe -m ruff check app tests alembic` | 通过 |
| `.venv/Scripts/python.exe -m ruff format --check app tests alembic` | 通过 |
| `.venv/Scripts/python.exe -m mypy app` | 通过（92 个源文件）；`tests/` 仍有仓库既有的 typed-test 告警，本轮新增测试文件已保持零告警 |

新增/覆盖的测试：

- `tests/test_question_bank_import.py`：预览分类与零写入、确认/重复导入、BOM、表头错误、
  空选项、多行引号物理行号、未闭合引号、非法 UTF-8/csv.Error 的 422、已收藏题参与去重、
  导入题复练与无原始错答、节点关联/筛选/跨项目/跨账号、删节点与删章节保留题目。
- `tests/test_question_bank_concurrency.py`：并发确认只落一条；项目删除未提交时导入等待并零残留；
  关联在取得写权后复核被删节点，返回 404 且保留其他有效关联；项目删除清理题目、复习、尝试与关联行；
  批次中途失败时整批回滚（SQLite 显式外层写事务）。
- `tests/test_migrations.py`：0021 列表结构、既有题的内容指纹回填、无导入时升降级往返、有导入题时拒绝降级且数据保留。

## PostgreSQL 18（临时容器，端口 55432）

| 检查 | 结果 |
| --- | --- |
| 空库 `alembic upgrade head`（含 0021） | 通过 |
| 0021 → 0020 降级（无导入题） | 通过；节点关联表与三列消失，原始作答列恢复非空 |
| 再升级到 head | 通过 |
| 有导入题时 `alembic downgrade 0020_question_bank` | 按预期拒绝（RuntimeError），版本仍为 0021，数据与列保留 |
| `.scratch/question-bank-import-and-knowledge/pg_verification.py` | 修复后复跑 9/9 PASS：并发导入一条、删除交错零残留、关联等待节点删除后 404 且保留有效关联 |

## 前端

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `node scripts/run-tests.mjs run` | 54 个文件、948 个用例全部通过 |
| `npm run build` | 成功（仅有既有的 chunk 体积提示） |

新增/更新用例：

- `QuestionBankPage.test.tsx`：导入徽标、节点关联保存、CSV 预览与确认结果、
  切换项目丢弃已显示与迟到的旧预览。
- `QuestionBankItemPage.test.tsx`：导入题复练显示“无原始错答”，不渲染原始错答区块。
- `learning.api.test.ts`：导入题可选原始字段、`nodeId` 查询、预览/确认请求、节点 PUT，
  以及上传原始字节（无效 UTF-8 不被前端改写）。
- `learning.test.ts`：公共导出清单登记三个新函数。

## 浏览器验收（Playwright，真实后端 + 前端 dev server）

前置：后端 `OT_MENTOR_ENABLED=true OT_MENTOR_FAKE_RUNTIME=true`，前端 hybrid + session。

| 命令 | 结果 |
| --- | --- |
| `npx playwright test e2e/question-bank-import.spec.ts --workers=1` | 3/3 passed（含切换项目丢弃旧预览） |
| 同上 `--repeat-each=2` | 6/6 passed |
| `npx playwright test e2e/question-bank.spec.ts e2e/question-bank-import.spec.ts --workers=1` | 5/5 passed |
| 重复运行 `question-bank.spec.ts` | 2/2 passed（收藏、复习、跨账号隔离无回归） |

覆盖：混合 CSV 预览零写入与分类、确认只写有效行、重复导入 0 新增、节点关联与筛选、
跨项目节点 404、删节点保留题目、导入题复练与刷新持久化、已收藏题参与去重。

## 未验证 / 待人工验收

- 5.4 人工验收：导入 → 复习 → 复练、节点关联与筛选的真实使用体验。
- 浏览器验收使用开发 SQLite；PostgreSQL 通过上述脚本与迁移检查验证，未跑完整 E2E。
- 临时 PostgreSQL 容器 `ot-pg-verify` 已在复跑后删除，无残留验证数据。

## 复核回修（第二轮）

1. 切换项目丢弃旧预览：`ImportPanel` 以 `projectId` 为 key 重挂载；选择文件时先清空旧预览，
   项目变化后预览与确认按钮不再存在。新增组件用例（含迟到的旧响应）与浏览器用例（切换项目后零提交）。
2. 原始字节上传：前端不再调用 `File.text()`，直接把 `File` 作为 `text/csv` 请求体发送；
   无效 UTF-8 由后端返回 422，而不是被替换字符掩盖。
3. SQLite 整批事务：确认导入在项目锁后先执行一次项目行 no-op 更新，显式开启外层写事务，
   再进入逐行 savepoint；批次中途异常整批回滚。新增“第一行成功后第二行失败”回归。
4. CSV 解析：空选项段不再被跳过（`甲||乙` 判为 `invalid_options`）；用 `reader.line_num`
   计算每条记录的首个物理行号，跨行引号之后的记录行号正确；`csv.Error`（含超长字段）统一
   映射为 422 `invalid_csv`，不再 500。新增对应用例。

## 复核回修（第三轮）

- `csv.reader(..., strict=True)`：未闭合引号触发 `csv.Error`，预览与确认均返回
  `422 invalid_csv`（`reason=malformed_csv`），题库零新增。
- 新增 `test_unclosed_quote_is_rejected_by_preview_and_confirm`，同时保留
  “合法带引号多行字段行号正确”的用例。

## 人工验收（5.4）

2026-11-29：用户复核通过阶段 2 第二批 `question-bank-import-and-knowledge`（导入、去重、知识点关联、删节点/项目边界），
同意勾选 5.4。`tasks.md` 已记录本文件为验收证据。
