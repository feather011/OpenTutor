# 阶段 2 题库与复习 · 设计批次验证

日期：2026-11-28
范围：仅交付设计（proposal / design / spec / tasks）与浏览器验收脚本；未实现业务代码。

## 交付物

- `openspec/changes/archive/2026-12-03-question-bank-and-review/`：proposal、design、`specs/question-bank/spec.md`、tasks。
- `frontend/e2e/question-bank.spec.ts`：两条用例，整组 `test.describe.fixme`，实现后删除标记即可运行。
- 阶段 1 `tasks.md` 的 6.5 已勾选并链接
  `.scratch/mentor-resource-qa-and-exercises/verification-log.md`。
- 路线图阶段 2 增加首个增量链接；明确 CSV 导入与知识点关联留待后续增量。

## 设计要点

- 题库条目是**真实错答的快照**：创建时校验评估归属、已完成、该题作答为错；唯一约束保证重复收藏
  只有一条；评估删除后快照仍可读。
- 复习条目单独建表并投影到计划响应的 `reviewEntries`；任务条目与执行摘要语义不变；重复加入不移动
  已调整的日期。
- 复练复用同一评分函数，写入独立的尝试记录，不改原评估；结果展示两次尝试、解析和按当前项目关联
  重新校验的原文。
- 迁移 `0020_question_bank`；Lab 未实现迁移顺延 0021/0022。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `npx openspec validate question-bank-and-review --strict` | valid |
| `npx openspec validate --changes --strict` | 17 passed / 0 failed |
| `npx playwright test e2e/question-bank.spec.ts --list` | 2 tests listed（fixme） |
| `npm run typecheck` / `npx eslint e2e/question-bank.spec.ts` | 通过 |

## 待评审

- 0.2 人工评审数据模型、计划投影与验收脚本后，再实现首批闭环。
- 浏览器脚本中的选择器（`favorite-question-N`、`review-add`、`practice-*`）随实现落地；如调整需同步脚本。

## 设计复核回修（2026-11-28）

1. **删除语义按 SQLite `PRAGMA foreign_keys=0` 设计**：不依赖 `CASCADE`/`SET NULL`。项目删除在现有事务中
   显式调用 `delete_question_bank_for_project`（尝试 → 复习 → 题库），评估删除调用
   `detach_question_bank_from_assessment` 清空引用；两侧都用「删完后相关表零行」验证。
2. **快照记录原始错答**：题库条目新增 `original_selected_index`/`original_answered_at`；复练界面区分
   「原始错答」与「第 N 次复练」。条目详情在首次复练提交前只返回题干与选项（`revealed=false`），
   提交后才返回正确答案、解析、来源与尝试历史。
3. **验收脚本断言**：计划摘要基线移到加入复习之前；错选/对选由夹具的 `correctIndex` 推导；
   首次提交前断言无解析/来源，提交后断言两次尝试 `[false, true]` 与原始错答选项；
   重复收藏/重复加入用 API 断言同一 id；已收藏按钮不可重复点击；导入的资料登记进清理。
4. 全量 OpenSpec strict 与脚本发现性重新验证（见下）。

## 复核后验证

| 命令 | 结果 |
| --- | --- |
| `npx openspec validate question-bank-and-review --strict` | valid |
| `npx openspec validate --changes --strict` | 17 passed / 0 failed |
| `npx playwright test e2e/question-bank.spec.ts --list` | 2 tests（fixme） |
| `npm run typecheck` / `eslint e2e/question-bank.spec.ts` | 通过 |
