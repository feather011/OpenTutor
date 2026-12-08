# mentor-teaching-approaches 验证记录

## 2026-12-09 — 第 1 组：现有闭环基线（HEAD `79481a1`，未改产品代码）

环境：隔离 SQLite `C:/Users/ffff1/AppData/Local/Temp/opentutor-v2-claude-baseline.db`，迁移至 `0035`，只创建 `bob`/`demo`；后端 8021 使用 `tests.e2e_web_server:app` + Fake Runtime + 受控网页连接；前端 5181 指向该后端。

### 1.1 阅读页流程

命令：

```bash
cd frontend
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/learning-mainline.spec.ts -g "桌面主线" --reporter=list
```

结果：**1 passed (8.4s)**。覆盖阅读选段 → 导师回答与引用核验 → 引用回跳 → 首页继续阅读 → 阅读页“练两题”（当前资料直接进入作答页，无草稿/确认）→ 一错一对 → 错题加入复习。

### 1.2 工作区流程

现有浏览器主线没有工作区“生成练习”（草稿预览/确认）；该流程由 ScriptedRuntime 的后端测试与组件测试覆盖：

| 命令 | 结果 |
| --- | --- |
| `uv run pytest tests/test_mentor_exercise_api.py tests/test_mentor_exercise_confirm.py tests/test_mentor_exercises.py -q` | 40 passed |
| `node scripts/run-tests.mjs run src/components/mentor/MentorExerciseDialog.test.tsx --maxWorkers=2` | 6 passed |

限制：未在浏览器中运行工作区出题；Fake Runtime 不生成练习草稿，浏览器基线需另配 ScriptedRuntime，本轮未做。

### 1.3 复练提交与刷新恢复

在 `frontend/e2e/learning-mainline.spec.ts` 的桌面主线末尾新增：进入题库条目后选择选项、提交复练、断言 `practice-attempt` 出现、刷新后记录仍在；回首页断言今天的复习条目消失，再次刷新仍消失。

结果：与 1.1 同一次运行 **1 passed**。证明提交复练会落库、刷新可恢复，且当天复习周期完成；原用例只进入条目，未覆盖这些行为，现已补上。

### 1.4 建议与无证据分支

命令：

```bash
uv run pytest tests/test_mentor_suggestions_api.py tests/test_mentor_suggestions.py tests/test_mentor_scope_api.py -q
```

结果：**40 passed**。现有用例覆盖 `suggestion_only` 固定建议、`composite` 无证据固定回答并附建议块、普通无证据回答、重试生成新建议块。

限制：现有用例未单独断言“`general` 范围纯建议会调用模型”；该分支由代码条件推导（`suggestion_only` 要求 scope 非 `general`），已列入第 3 组新增测试，不在本轮以推断替代实测。

### 服务与数据

隔离后端 8021、前端 5181 与临时 SQLite 数据库在本组结束时保留，供后续切片浏览器验收；未使用共享数据库、未 push/merge。
