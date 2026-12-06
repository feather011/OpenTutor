# 导师下一步建议审计（2026-12-07）

## 现有事实源

| 事实 | 来源 | 当前缺口 |
| --- | --- | --- |
| 项目任务状态、截止日期、完成时间 | `tasks` / `TaskService.list`（`app/domain/tasks.py`） | 任务没有知识点字段；“完成”不等于掌握 |
| 到期复习 | `review_items.planned_date` + `QuestionBankItemRow`；`QuestionBankService.reviews_in_range`（`app/domain/question_bank.py`） | 现有方法按账号+日期区间查询，不按项目过滤；需要项目级只读查询 |
| 评估证据与掌握度 | `assessment_nodes` + 已完成评估 → `mastery_by_node`，已投影到 `KnowledgeNode.mastery`（`app/domain/evidence.py`、`knowledge.py`） | 节点级聚合，不是任务级；没有证据必须保持 `None` |
| 任务→知识点映射 | `learning_path_artifacts`：同一 draft/step 下 `task` 与 `knowledge_node`（`learning_path_apply.py:249-265`） | 只在路径应用后存在；普通/手工任务没有映射 |
| 导师工具 | `build_mentor_tools`（`app/domain/mentor_tools.py:63`） | 已有任务、掌握度、评估摘要、资源工具；没有复习或建议工具 |
| 导师事实规则 | `app/domain/mentor_context.py` `_OPERATING_RULES` | 已禁止编造掌握度/进度，但没有“建议只能作为候选”的具体规则 |

## 候选规则与依据

| 顺序 | code | 事实 | 理由来源 |
| --- | --- | --- | --- |
| 1 | review_overdue | `planned_date < today` | 复习计划日期；最近对错/尝试次数 |
| 2 | review_due | `planned_date == today` | 同上 |
| 3 | task_overdue | `status != done` 且 `due_date < today` | 截止日期与状态 |
| 4 | task_due | `status != done` 且 `due_date == today` | 截止日期与状态 |
| 5 | path_task_unassessed | 任务完成 + 真实 artifact 映射 + 节点无 `Mastery` | 任务完成时间；明确写“未评估”，不写 0% |
| 6 | mastery_low | 节点 `Mastery.percent < 60` | 节点级百分比与证据条数 |

- 没有截止日期的未完成任务不进入 1–4。
- 没有路径映射的完成任务不推断节点。
- 多个评估贡献同一节点时只写节点级百分比/证据条数，不拆成单场成绩。

## 删除/缺失行为

| 操作 | 实际行为 | 建议处理 |
| --- | --- | --- |
| 删除任务 | `TaskService.delete` 只删任务；artifact 悬空 | 跳过该任务，不报整单失败 |
| 删除复习项/题库题 | review 行或 item 缺失 | `reviews_due` 跳过缺失项 |
| 删除节点 | 评估/题库关联被清理；artifact 悬空 | 不产生该节点建议，不推断掌握 |
| 删除评估 | 证据消失，节点回到无 `Mastery` | 只能写“未评估”，不能写 0% |
| 删除项目 | 项目/草稿/任务/知识等被清理 | 工具返回项目不可用/无记录 |

## 权限与只读

- 所有查询必须带当前账号与项目边界；复习查询不能复用无项目过滤的账号级结果。
- 工具闭包固定 `user_id`、`project_id`，不接收模型提供的身份/项目。
- 建议服务只执行 SELECT；读取前后任务、计划、评估、复习、活动行数不变。
- 导师只能引用工具返回的 `reason`/`facts`，不得声称已创建、完成、改期或删除任何记录。

## 复核回修（2026-12-07）

| 问题 | 代码事实 | 设计处理 |
| --- | --- | --- |
| 已完成复习仍会被推荐 | 前端 `src/lib/review-cycle.ts`：计划日或之后有 attempt 即 `completed`；改到未来才重新到期 | 建议复用同一 `reviewCycle` 语义；`reviews_due` 返回 attempt 日期；当天完成/次日/改期测试 |
| project/selected 拿不到工具 | `mentor.py` 只在 `answer_scope == "general"` 时 `build_mentor_tools`，其他范围 `tools=()` 且使用预检索证据 | 三种范围单独绑定建议工具：project/selected 只加建议工具，不扩大资源/写入工具面 |
| 日期口径 | 复习页用浏览器本地日期；后端没有账号时区权威字段；`User`/profile 无持久 timezone | 请求增加可选 `clientDate` + IANA `clientTimezone`；服务端 `ZoneInfo` 转换 attempt，缺失回退 server 并在结果标 `dateBasis` |
| 共享评估低分误导 | `mastery_by_node` 把覆盖多个节点的整份评估计入每个节点 | 建议返回 `aggregate-with-shared`，理由写“关联评估汇总”与共享说明 |
| 无节点复习被跳过 | 普通/导入题可以没有 `question_bank_item_nodes`；复习和 attempt 仍有效 | `reviews_due` 只有题库条目缺失才跳过；无节点复习照常推荐 |

相关代码位置：

- `frontend/src/lib/review-cycle.ts:13-26`：计划日/attempt 的完成语义。
- `backend/app/domain/mentor.py:704-716`、`:898-910`：仅 general 绑定工具。
- `backend/app/domain/question_bank.py:731-757`：现有 reviews_in_range 不按项目过滤，ReviewView 不含 attempt 时间。
- `backend/app/domain/evidence.py` 的 `mastery_by_node`：节点级聚合，不区分共享评估。
- `backend/app/models/question_bank.py`：`QuestionBankItemNodeRow` 可选关联，普通题可以没有节点。

## 第二轮复核回修（2026-12-07）

| 问题 | 代码事实 | 设计处理 |
| --- | --- | --- |
| 无证据提前返回 | `mentor.py` 在 `answer_scope != general and not evidence` 时直接返回 `_no_evidence_text`，模型无机会调用工具 | 仅对确定性的“下一步”意图在 project/selected 无证据时进入建议工具路径；普通资料问题保持原行为 |
| 选段焦点边界 | `focus` 存在时走 `_resolve_focus`，承诺只使用单段 | focus 请求不绑定建议工具，保持单段语义 |
| 日期/重试 | 原设计混用服务端 today 与 client 日期；重试日期未定义 | 两者都缺失回退 server；只缺一项/非法值 422；重试按重试当天重新计算，覆盖跨午夜 |
| 复习先限量后过滤 | 若先 `limit` 再判断 `reviewCycle`，已完成项会占名额 | `reviews_due` 先按项目取候选、按周期过滤，再排序/截断；`truncated` 基于有效候选 |
| 入口预期 | 本次设计只在导师会话中询问，不主动推荐 | proposal/spec/tasks 明确 conversation-only，路径页不出现主动推荐 |

相关代码位置：

- `backend/app/domain/mentor.py:1672-1690`：无证据提前返回。
- `backend/app/domain/mentor.py:704-716`、`:898-910`：工具按 scope 绑定。
- `frontend/src/lib/review-cycle.ts:13-26`：复习周期语义。
- `backend/app/domain/question_bank.py:731-757`：当前 reviews_in_range 不含 attempt 时间且不按项目过滤。

## 第三轮复核回修（2026-12-07）

| 问题 | 代码事实 | 设计处理 |
| --- | --- | --- |
| selected 空选择提前失败 | `selected` 无选中资料且无 focus 时，前置校验先抛 `mentor_scope_empty` | 仅学习建议意图在发送/重试前置校验跳过该错误，读取项目级记录；普通资料问题保持原错误 |
| 挂工具不保证候选 | 模型可能不调用/改写工具结果 | 改为服务端确定性分流：先调用建议服务，再由候选生成文本；模型不参与，不绑定建议工具；空/失败固定说明 |
| 证明问法误判 | “下一步”可能指证明下一行 | 意图词必须绑定学习行动（学什么/复习什么/今天安排），并排除证明/推导语境；focus 不进入 |
| 重试契约 | 重试 API 无请求体；旧客户端无日期 | 重试增加可选 `{clientDate?, clientTimezone?}`；无 body 走 server fallback；重试按当天上下文，跨午夜测试 |
| 日期与时区不一致 | 可能客户端日期与所选时区当前日期不同 | 日期必须等于该时区当前日期，否则 422；不静默替换 |

新增验收：

- selected 为空、项目无资料时询问“今天做什么”仍取得建议；同一空选择下普通资料问题仍报 `mentor_scope_empty`。
- 模型不调用工具、候选为空、建议服务失败时，回复只能是确定性无候选/失败说明，不出现编造候选。
- 普通资料问答和 focus 单段提问保持既有行为。

## 第四轮复核回修（2026-12-07）

| 问题 | 代码/产品事实 | 设计处理 |
| --- | --- | --- |
| 三种范围体验不一致 | 当前建议分流只计划 project/selected；general 走模型工具 | 改为三范围统一服务端建议块；general 保留普通对话工具，但建议块同一候选规则；焦点仍单段 |
| 纯建议分流吞掉复合问题 | 固定文本替换整条回复会丢失“先解释特征值”等前半句 | 纯建议与复合问题分开：复合问题走正常模型回答并附加建议块；纯建议无证据才确定性 |
| 服务端保证候选不能靠模型 | 挂工具时模型可不调用/改写 | 建议块持久化到助手消息 JSON + SSE，前端渲染，模型只能解释不能改列表 |
| 午夜日期严格相等误拒绝 | 客户端日期与服务器接收时间可能跨午夜 | 移除 clientDate；只传 IANA 时区，服务器按收到时间计算本地日期 |
| 旧工具文案 | spec “使用工具返回的理由”与当前设计冲突 | 统一为“使用服务端提供的理由与建议块” |

相关契约：

- `mentor_messages.suggestions` 可空 JSON，迁移 `0034`；历史消息为空。
- 发送请求：`clientTimezone?`；重试请求：可选 `{clientTimezone?}`，无 body 兼容。
- 空 selected：仅纯建议请求跳过 `mentor_scope_empty`；普通资料与复合问题保持原错误。
- 证明/推导中的“下一步”不触发建议块。

## 第五轮复核回修（2026-12-07）

| 问题 | 处理 |
| --- | --- |
| 复合问题无资料证据 | 保留原“资料证据不足”回答，仍附加项目学习记录建议块；不声称解释基于资料 |
| 模型正文可信度 | 服务端建议块持久化/推送且 UI 以块为准；提示词只约束“只解释、不枚举或重排”，不承诺正文永不冲突；增加脚本化冲突测试 |
| SSE/落库/刷新/停止/重试 | 创建助手行前计算并保存，`message_start` 后推送建议事件；刷新只读；停止保留块；重试新助手消息 id 并重算新块 |
| 迁移编号 | 不再固定 `0034`，以实现时实际 Alembic head 为准 |
| 旧文案 | 规格/设计中的“工具返回理由”改为“服务端提供理由与建议块” |
