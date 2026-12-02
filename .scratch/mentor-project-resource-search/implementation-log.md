# 实现记录：导师按资料回答（关键词首版）

日期：2026-11-28
状态：**已实现并完成自动化与真实 Agent 验证；等待人工验收**。
范围：`mentor-project-resource-search` 首版（范围持久化、词法检索、导师问答接入、前端范围控制）。
不含：持久索引、嵌入/语义检索、PDF 文本抽取、跨项目搜索。

## 修改

后端：

- `alembic/versions/0017_mentor_answer_scope.py`：`mentor_messages` 新增 `answer_scope`、
  `answer_resource_ids`、`retrieval`（均可空），用于重试保范围与覆盖展示；Lab 未实现迁移顺延到 0018/0019。
- `app/domain/resource_search.py`：有界词法检索（≤32 文件 / 20 MiB / 20 000 段；返回 ≤8 条、≤16 KiB），
  NFKC + casefold，中文去虚词后二元组 + 拉丁词，IDF 加权；单词命中需足够稀有且权重高。
  覆盖信息包含 searched/unreadable/unavailableSelected/partial/reasons。
- `app/domain/mentor.py`：`start_message(answer_scope)` 与 `retry_message` 接入检索；
  证据写入既有 citation sink；无证据时不调用模型，返回确定性说明；重试读取用户消息上记录的范围与
  已选 ID，并按当前项目关联重算。
- `app/mentor/agentscope_runtime.py` / `fake_runtime.py`：资源模式不挂工具，证据作为独立数据块注入。
- `app/schemas/mentor.py`、`app/api/mentor.py`：请求 `answerScope`；消息返回 `answerScope`、
  `answerResourceIds`、`retrieval`。
- 本批同时完成出题草稿的来源权限修复（见 `mentor-resource-qa-and-exercises` 的验证记录）。

前端：

- 导师工作区新增「回答范围」（普通对话 / 项目资料 / 已选资料）；已选资料为空时禁止发送并提示。
- 用户消息显示范围标记；助手消息展示部分覆盖/失效来源提示，并提供「改用已选资料并重新发送」入口。
- 领域类型、API 客户端、Mock、hook 透传 `answerScope` 与 `retrieval`。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **659 passed**（新增 `test_resource_search.py` 11 项、`test_mentor_scope_api.py` 6 项，迁移用例更新到 0017） |
| `uv run ruff check .` / `ruff format --check .` / `uv run mypy app` | 通过（84 个源文件） |
| `npm run lint` / `npm run typecheck` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **912 passed / 51 文件**（新增范围选择、部分覆盖提示、消息解析与请求体用例） |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

真实 Agent（DeepSeek `deepseek-v4-flash`，本机开发库）：

- 项目范围、不选资料：问题“特征值可以小于零吗？只依据项目资料回答，并引用原文。”命中
  `linear-algebra-long.md` 第 41 段（p40），回答引用 p40，浏览器展开显示同一段原文。
- 无答案问题：确定性回答“已搜索 3 份资料、62 个段落，没有找到…”，零引用。
- 用户消息显示「项目资料」标记；回答范围的默认值与切换在页面上可见。

上限与基线：

- 33 文件 → 检索 32 份、`file_limit`、约 207 ms；5×5 000 段 → 20 000 段、`paragraph_limit`、约 317 ms，
  两者 `partial=true` 且窗口内证据仍返回（`.scratch/.../cap-benchmark.md`）。
- 关键词基线（87 段）：长文后段、中文虚词、大小写、带指令后缀命中；同名空干扰不命中；
  纯同义改写与无答案如实漏召回（`.scratch/.../keyword-baseline.md`）。

## 未验证 / 待验收

- PostgreSQL 未验证；上限耗时仅代表本机 SQLite 合成语料。
- 真实模型下的同名干扰、解除关联重试未单独跑浏览器；由单元/API 测试覆盖。
- 语义检索未引入；依据真实问题漏召回比例再决定。
- 出题草稿与检索均等待人工验收；确认事务、作答与结果页仍未开始。

## 复核回修（2026-11-28，第二轮）

1. **资料模式历史越界**：`_history_before` 增加范围过滤。selected 只回放“selected 且记录 ID ⊆ 本轮选择”的历史；
   project 只回放 general/project 历史，避免已移出项目的旧引用重新进入模型上下文；general 行为不变。
   发送与重试使用同一规则。测试：甲资料回答后移出、改选乙再问，模型的 `history` 中不含甲的内容；
   切到 project 范围后也不回放 selected 轮次。
2. **短语料精确标识符**：两个及以上命中词直接通过；单词命中若是拉丁/数字标识符（如 SVD）直接通过，
   否则仍需“权重 ≥2.5 且出现在 ≤25% 段落”。新增单段 SVD 笔记回归；只共享常见词的无关问题仍不命中。
3. **不可读文件不再占预算**：先识别无原文件/不支持的格式并计入不可读，然后才对可读正文执行文件数、
   字节与段落预算。新增“200 字节预算 + 2 KB PDF 在前 + 可读笔记在后”的回归，笔记仍被检索并命中。
4. **资源详情入口范围**：「问导师」导航带 `scope=selected`；导师工作区读取该参数，默认显示「已选资料」，
   首条消息按该范围发送（URL 变化时同步）。浏览器验证：资源详情进入后范围显示「已选资料」，
   发送后消息带该标记，回答只引用该资料并可在页面展开原文。

## 第二轮验证

| 命令 | 结果 |
| --- | --- |
| `uv run pytest` | **662 passed**（+2 检索、+1 范围/历史） |
| `ruff check` / `ruff format --check` / `mypy app` | 通过 |
| `npm run lint` / `npm run typecheck` | 通过 |
| `node scripts/run-tests.mjs run --maxWorkers=4` | **913 passed / 51 文件** |
| `npx openspec validate --changes --strict` | 16 passed / 0 failed |

真实 Agent 浏览器（DeepSeek）：资源详情 → 问导师进入「已选资料」，首条问题引用 `eigen-note.md` p2，
展开显示同一段原文。关键词基线与上限实测结果未变化（脚本已同步最终命中规则）。

