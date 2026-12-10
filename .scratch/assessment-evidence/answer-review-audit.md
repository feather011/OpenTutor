# 作答 → 错题 → 重练 → 复习 → 学习证据：链路审计

日期：2026-12-11。范围：只读审计现有评估、题库、复习、知识点证据和任务/建议实现；不写产品代码、不调用模型、不读取模型 key。

## 1. 当前可用的操作

### 评估与反馈

- 评估创建、提交、结果读取：`backend/app/domain/assessments.py`（`submit` 在 `:475`，`_result_for` 在 `:660`）。
- 提交后每题有 `selectedIndex`、`isCorrect`、`pointsAwarded`；结果接口返回解析与来源引用。
- 前端 `AssessmentPage` 显示“回答错误/正确”、解析和原文依据（`frontend/src/pages/assessment/AssessmentPage.tsx:437` 附近）。
- 评估结果仍可回到评估列表/项目查看；刷新持久化。

### 错题收藏

- `QuestionBankService.collect` 只接受已完成评估中的错题，且要求真实错答；重复收藏返回同一 item，不重复插入（`backend/app/domain/question_bank.py:130`）。
- 收藏时快照题目、选项、正确答案、解析、来源和原始错答时间；**不复制评估级知识点关联**。
- 收藏后 item 的 `revealed=False`，正确选项/解析/来源在首次复练提交前隐藏（`QuestionBankService.get_item` / `_to_view`）；首次复练后显示。
- 评估删除时保留题目快照，清空 `assessment_id`/`assessment_question_id`；项目删除会清理 item/review/attempt。

### 重练

- `QuestionBankService.add_attempt` 每次插入独立 `question_bank_attempts`，不改写原评估（`backend/app/domain/question_bank.py:325`）。
- 复练记录包含所选选项、对错、时间；刷新后保留；首次提交后答案/解析可见。
- 原始错答与各次复练在 `QuestionBankItemPage` 分开显示（`frontend/src/pages/question-bank/QuestionBankItemPage.tsx:158`）。

### 复习

- `ReviewItemRow` 关联 `bank_item_id`，有计划日期；重复加入幂等、可改期；计划页按日期显示复习条目。
- 复习题目可无知识点（建议仍能使用 `review_overdue`），说明系统不会伪造节点关联。
- 复习复练只是 `question_bank_attempts`，不参与掌握度证据。

### 知识点关联

- 评估与知识点是**评估级**关联：`AssessmentNodeRow`；不是每题到知识点的映射。
- 题库 item 与知识点通过 `QuestionBankItemNodeRow` 手动关联；`QuestionBankService.set_nodes` 支持在项目已有节点中选择（`question_bank.py:513`）。
- `QuestionBankPage` 在 item 卡片上显示知识点 chips（仅当有节点），并提供节点多选器（`QuestionBankPage.tsx:213`、`:227`）。
- `QuestionBankItemPage` 没有展示已关联知识点，也没有“未关联知识点”文字。

## 2. 关联模型与掌握度

| 关系 | 存储 | 说明 |
| --- | --- | --- |
| 评估 → 题目 | `assessment_questions.assessment_id` | 评估级题目 |
| 题目 → 作答 | `assessment_answers.question_id` | 一次评估每题一条 |
| 评估 → 知识点 | `assessment_nodes` | 整份评估覆盖的节点；不是逐题映射 |
| 错题 → 题库 item | `question_bank_items` 快照 | 保存原题、原错答、来源、解析 |
| 题库 item → 知识点 | `question_bank_item_nodes` | 手动关联，不从评估自动复制 |
| item → 复练 | `question_bank_attempts.bank_item_id` | 独立尝试记录 |
| item → 复习 | `review_items.bank_item_id` | 计划日期、改期、计划页入口 |
| 评估 → 掌握度 | `evidence.mastery_by_node` + `assessment_nodes` | 仅已完成评估；`score/max_score` 汇总 |

掌握度规则只在 `backend/app/domain/evidence.py`：仅读取 `STATUS_COMPLETED` 评估及其 `assessment_nodes`，按总得分/总满分计算；没有证据返回 `None`（界面“未评估”），不是 0%。

因此：

- 复练记录不会自动改变掌握度；
- 题库 item 的知识点关联不会自动改变掌握度；
- 任务完成不会自动改变掌握度；
- 建议层的 `path_task_unassessed` 会明确提示“任务已完成但知识点尚未评估”，现有测试 `tests/test_mentor_suggestions.py:112` 和 `tests/test_learning_path_execution.py:182` 覆盖。

## 3. 重点检查结论

### 3.1 错题反馈是否能找到

- 评估结果页：能找到，直接显示解析和原文依据，并提供“再练一次”“加入复习”。
- 题库 item：首次复练前有意隐藏答案/解析/来源；首次复练后显示。这个隐藏是现有防泄漏规则，不是丢失反馈。
- 体验缺口：从题库 item/复习页没有直接回到“来源评估结果”的链接；`assessmentId` 在 API 中存在，但 UI 未展示。用户若离开评估页，需要自己回评估列表查找。
- 评估删除后快照仍保留，但没有 UI 说明“来源评估已删除，仅保留题目快照”。

### 3.2 重练记录是否保留

- 保留。每次尝试独立插入，刷新后仍可读取；前端显示原始错答、各次尝试、解析和原文。
- 没有发现丢失或覆盖原评估的问题；现有测试覆盖重复提交、越权、项目/评估删除。

### 3.3 未关联知识点时是否诚实展示

- 后端不伪造关联：没有节点就是空数组；评估节点不会自动复制到题目。
- 界面目前只是**省略**知识点 chips，没有明确写“未关联知识点”；题库 item 页面完全不展示节点状态。
- 这不是虚假数据，但属于体验缺口：用户无法一眼判断“没有知识点”与“页面没显示”之间的区别；也不能从 item 页直接发现可关联的项目节点。

### 3.4 任务完成是否被错误当作掌握

- 没有。掌握度只来自已完成评估；任务完成只影响任务状态和计划/建议。
- 现有测试明确断言任务完成后 `evidence.state == "not-assessed"`、`mastery is None`，并产生 `completed-without-evidence` 建议。
- 体验层应向用户说明“任务完成是行动记录，不是评估证据”；当前建议文案已表达，知识结构页显示“未评估”。

## 4. 真实缺陷、体验缺口与未来扩展

### 真实缺陷

本轮未确认需要修改数据语义的缺陷。隐藏答案、任务/评估分离、项目/评估删除快照均符合现有规格与测试。

### 体验缺口

1. 题库 item 页面没有知识点状态；未关联时没有明确文案。
2. 题库 item/复习页没有来源评估入口；评估删除后没有快照说明。
3. 评估结果、题库、复习之间的跳转主要靠用户记忆；现有“再练一次”可用，但错题溯源不够直接。

### 仅属未来扩展

- 逐题知识点映射与自动关联（需要新的题目-节点语义，不能把整份评估节点直接复制给每题）。
- 复练尝试作为掌握证据（需要产品规则决定“练习是否算证据”以及权重）。
- 变式题、错题讲解生成、复杂学习者画像、独立错题系统或新入口。

## 5. 最小下一切片建议

**名称：错题知识点与来源评估的显式呈现**

### 用户价值

用户从评估收藏错题后，能立即知道：

- 这道题是否已关联知识点，关联了哪些；
- 若未关联，明确看到“未关联知识点”，而不是猜测；
- 来源评估仍在时可直接回到该评估结果；评估已删除时明确说明只保留题目快照。

### 修改范围

仅前端展示，复用现有 API 字段：

- `QuestionBankItemPage`：显示 `knowledgeNodeIds` 对应节点标题，或“未关联知识点”；若 `assessmentId` 存在，提供回到 `/assessments/{assessmentId}` 的链接；为空时显示“来源评估已删除，题目快照仍保留”。
- `QuestionBankPage` 卡片：未关联时显示明确文案；已有节点保持现状。
- `ReviewItem` 卡片/详情：如能取得 item 的 assessmentId/nodeIds，复用同一展示；不新增入口或页面。
- 节点标题复用现有 `useLearningKnowledgeNodesByProject`；不新增后端接口、迁移、写操作或模型调用。

### 数据与并发

- 纯读；无新表、无锁序、无幂等写入、无模型费用。
- 删除评估/项目后的既有行为不变；只展示快照状态。

### 验证

- 组件测试：未关联题目、已关联多节点、来源评估存在、来源评估已删除、项目节点列表为空。
- 现有题库/评估/复习组件回归；后端链路定向回归（无需新后端测试，除非发现字段缺失）。
- 手工/浏览器检查：从评估结果收藏错题 → 题库复练 → 看到知识点或“未关联” → 返回来源评估；桌面与窄屏。
- 不运行模型。

### 明确不做

- 不自动把评估级知识点复制给每道题；
- 不把复练当掌握证据；
- 不新增变式题、错题讲解生成、复杂画像或第二个错题入口。

## 6. 建议顺序

1. 先做上述“错题知识点与来源评估显式呈现”（低风险、直接改善可发现性）。
2. 再单独评审“复练是否、如何进入证据”的产品规则；在规则确认前不改掌握度。
3. 最后才评估逐题知识点映射、变式题和错题讲解；这些需要新的数据语义或模型成本边界。

## 7. 本轮验证与未验证

实际执行：

- 后端定向：`uv run pytest tests/test_question_bank_api.py tests/test_question_bank_source.py tests/test_question_bank_concurrency.py tests/test_assessments_api.py tests/test_mentor_suggestions.py tests/test_learning_path_execution.py -q` → 72 collected，1 skipped，其余通过。
- 前端定向：`node scripts/run-tests.mjs run src/pages/assessment/AssessmentPage.test.tsx src/pages/question-bank/QuestionBankPage.test.tsx src/pages/question-bank/QuestionBankItemPage.test.tsx` → 3 files / 29 tests passed。
- 本轮未运行真实模型，未读取/输出模型 key，未修改体验项目或未跟踪资料。

未验证：

- 本轮未做新的浏览器手工验收；依赖既有组件测试和 2026-12-10 体验验收记录。
- 未验证 PostgreSQL 全量、多进程部署、跨设备位置。
- 题目级知识点映射与复练证据语义尚未设计，不作为已实现能力。
