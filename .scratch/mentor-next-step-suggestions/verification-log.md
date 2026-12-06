# 导师下一步建议验证记录（2026-12-07）

## 环境

- 隔离数据库：`backend/var/e2e-guided-path-final-20261206.db`（迁移到 `0034_mentor_suggestions`）。
- 隔离后端 `127.0.0.1:8021`（`OT_MENTOR_FAKE_RUNTIME=true`）；隔离前端 `127.0.0.1:5181`（hybrid，指向 8021）。
- 测试账号 `bob`；所有项目、任务、凭据、会话按时间戳创建并在 afterEach 清理。
- 未使用真实模型、真实 Provider 或公网搜索。

## 后端

```bash
cd backend
uv run pytest tests -q                 # 839 collected, EXIT=0, 0 FAILED/ERROR
uv run pytest tests/test_mentor_suggestions.py tests/test_mentor_suggestions_api.py tests/test_migrations.py -q
uv run mypy app                        # 106 source files
uv run ruff check app tests
uv run ruff format --check app tests
```

- `test_mentor_suggestions.py`：复习周期（计划日/之后 attempt 完成、次日、改期、未来）、先过滤再截断、truncated、任务/路径映射、共享评估聚合、无节点复习、空项目、跨项目复习隔离、跨账号、只读行数不变。
- `test_mentor_suggestions_api.py`：纯建议无资源、普通无证据回归、selected 空选择纯建议可发/普通问题 422、focus 不产生建议块、复合问题无证据仍返回说明+块、模型冲突正文不改块、非法时区 422、旧客户端无 retry body、SSE 顺序 `message_start → suggestions → text_delta → message_end`、重试生成新消息/新块。
- 迁移 `0034_mentor_suggestions`：升级、降级保护（存在建议数据时拒绝丢数据）和完整迁移套件通过。
- 建议生成只执行 SELECT；测试比较任务/复习/attempt/评估/活动/计划行数前后一致。

## 前端

```bash
cd frontend
node scripts/run-tests.mjs run --maxWorkers=2   # 1025 passed
npm run typecheck                              # 通过
npm run lint                                   # 通过
npm run build                                  # 通过（仅 chunk 体积提示）
```

- 新增建议块组件测试：标题/日期/理由/空态/失败/服务器日期；模型正文与建议块同时显示。
- selected 空选择时仅纯学习建议可发送；普通资料问题仍禁用并提示。
- 消息响应/SSE 解析和刷新恢复复用同一 `suggestions` 字段。

## 浏览器自动化

```bash
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/mentor.spec.ts e2e/mentor-suggestions.spec.ts
# 15 passed (mentor regression)

OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/mentor-suggestions.spec.ts --repeat-each=2
# 8 passed
```

- 无资料项目问“今天做什么”仍得到任务建议，刷新恢复。
- 复合问题无资料证据保留证据不足说明和建议块。
- selected 空选择纯建议可发送。
- 停止生成后建议块保留，刷新不丢失。
- 普通资料问题不继承建议块；`focus` 提问不产生建议块。
- 清理后隔离库 `mentor_sessions/messages/credentials`、项目、任务、活动均为 0。

## 已知限制

- 使用 Fake Runtime；未验证真实模型基于建议块的表述质量。
- 模型正文仅受提示词约束，脚本化冲突测试证明块不变、但用户仍可能看到与块冲突的正文；规格已按“约束”而非绝对保证记录。
- 时区测试覆盖合法/非法 IANA 时区与服务器日期回退；未在真实跨午夜时钟下等待验证，跨午夜逻辑为单元/集成覆盖。
- SQLite only；未验证 PostgreSQL 全量或并发。
- 自动化验收不等于人工审美/产品验收。

## 复核回修（2026-12-07）

复核提出两处问题，已修复：

1. 纯建议正文重复枚举候选。`_suggestion_intro_text` 只输出简短引导，候选仅由服务端建议块展示；`_suggestion_text` 仅用于模型上下文的只读块。
2. 建议读取失败时日期口径被改写。`_suggestion_payload` 现在必须接收本次请求已计算的 `as_of/date_basis`，失败块保留客户端时区日期；新增跨时区失败测试，断言 `dateBasis=client` 且 `asOf` 为 Asia/Shanghai 当日。

验证命令与结果：

```bash
cd backend
uv run ruff format app/domain/mentor.py tests/test_mentor_suggestions_api.py
uv run ruff check app tests              # All checks passed
uv run ruff format --check app tests     # 166 files already formatted
uv run pytest tests/test_mentor_suggestions.py tests/test_mentor_suggestions_api.py -q
# 16 passed
uv run pytest tests -q                   # 840 collected, exit 0, 无失败/错误
uv run mypy app                          # 106 source files, no issues
```

本轮未改前端，未重跑前端与 E2E；前次结果保持原验证范围。
