# 选段问答（2.1–2.4）验证记录

日期：2026-11-30。范围：`0022_reading_focus`、选段提问/重试、focus 唯一证据、历史隔离。阅读页与引用跳转未实现。

## 实现

- 迁移 `0022_reading_focus`：`mentor_messages` 增加可空 `answer_focus_resource_id` / `answer_focus_paragraph_id`。
- 迁移 `0023_reading_context`：增加 `answer_context_has_resource`，标记资料范围轮次；普通轮次由 0024 依据已保存引用回填。
- 迁移 `0024_reading_context_backfill`：按会话/消息顺序配对旧用户轮次与完成的助手回答；一旦回答保存非空引用，就从该轮起保守补标普通轮次（只 false→true）。SQLite/PostgreSQL 带数据升级通过。
- `POST /mentor/sessions/{id}/messages` 新增可选 `focus {resourceId, paragraphId}`：
  - 只允许 `answerScope=selected`；
  - 资料必须在会话已选快照中，否则 404；
  - 服务端用 `ResourceTextService.segment` 以当前账号/项目重新读取；未选、移出项目、不可读、非法段落均在写消息前失败。
- 成功 focus 时：
  - 不执行资源搜索；`evidence` 只有该段；
  - 只 seed 这一条引用；
  - 用户消息保存 focus 字段，响应暴露 `answerFocusResourceId` / `answerFocusParagraphId`。
- 重试读取原 focus 字段，重新核验同一段；失效/移出项目明确失败，不新增消息、不回退搜索。
- focus 轮的模型历史排除此前**所有资料模式回答或带引用的回答**，避免旧资料原文随历史进入上下文；普通对话历史保留。

## 测试

| 命令 | 结果 |
| --- | --- |
| `pytest tests -q` | 731 项全部通过 |
| `pytest tests/test_mentor_scope_api.py -q` | 17 项通过 |
| `pytest tests/test_mentor_scope_api.py tests/test_mentor_service.py tests/test_migrations.py -q` | 54 项通过 |
| Ruff / 格式 / `mypy app` | 通过 |
| `git diff --check` | 通过 |

关键用例：

- `test_focus_uses_only_selected_paragraph_and_excludes_prior_resource_answers`：
  先问资料 A（产生 A 引用），再对资料 B 的 `p0` 选段提问；模型请求 `evidence` 恰好只有 B/p0，
  `tools=()`，历史不含 A 的引文、A 的回答或 A 的问题；最终消息只有 B/p0 一条引用。
- `test_focus_retry_reuses_the_same_paragraph`：先问 A，再触发失败 focus B；重试仍用 B/p1，
  重试请求历史同样不含 A，最终只保存 B/p1 引用。
- `test_focus_retry_fails_explicitly_when_the_paragraph_became_unavailable`：focus 失败后移出项目，
  重试返回 404，消息数不增加、失败 assistant 保持原样。
- `test_focus_is_validated_before_any_message_is_stored`：general 范围的 focus 422、
  未选资料 404、非法段落 422，均无消息写入。
- `test_focus_uses_only...` 还覆盖：先普通对话、再问 A、最后选段 B；普通对话保留在历史，
  A 的问答被排除，B 仍是唯一证据。
- `test_focus_excludes_an_uncited_general_restatement_of_earlier_material`：
  普通对话 → 问 A → 无引用复述 A → focus B 失败并重试；普通对话保留，A 与复述均排除，
  B/p0 是唯一 evidence 与唯一引用。
- `test_budget_truncated_history_does_not_taint_an_ordinary_turn`：资料 A 超出历史预算，普通轮实际收到空历史（flag=false）；随后 focus B，该普通轮保留，A 被排除，B 是唯一依据。
- `test_reading_context_backfill_marks_inherited_ordinary_turns`：在 0023 库准备“普通 → 引用 A 的回答 → 无引用复述 → 后续普通”，升级到 0024 后只把引用轮及其后续普通轮标 true，之前的普通轮和其他会话保持 false。
- `test_focus_rejects_non_canonical_paragraph_ids`：`p00` 在消息与段落接口均 422 `invalid_segment`，
  不会以非规范 ID 写入引用。
- `test_focus_with_an_empty_selection_is_not_found_not_scope_empty`：空选择时选段请求 404；
  普通 selected 问答仍为 422 `mentor_scope_empty`；均无消息。
- `test_focus_unreadable_pdf_fails_before_persisting`：扫描件 focus 返回 422 `pdf_no_text`，无消息。
- 迁移测试：head 0022；逐级降级删除 focus 列；有导入题时 0022→0021 成功、0021→0020 仍拒绝。

## PostgreSQL

临时 PostgreSQL 18：

- `alembic upgrade head` → `0022_reading_focus` / `0023_reading_context`，focus 两列与 context 列存在；
- 在 0023 库插入“引用 A 的助手回答 + 后续普通轮”，升级 0024 后对应普通轮为 true；之前的普通轮为 false；
- `downgrade 0021_question_bank_import` → focus/context 列均为 0；
- 再 `upgrade head` 成功。

未在 PostgreSQL 上跑完整 focus 行为测试；本批新增查询仅为可空列读写，行为测试在 SQLite 完成。

## 未完成

- 阅读页、选段 UI、引用核对/跳转、历史展示属于 3.x–5.x，未实现。
- 未提交 Git。
