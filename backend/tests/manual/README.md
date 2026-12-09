# 手册：导师教学方式真实 Provider 核对驱动

`verify_mentor_teaching_provider.py` 驱动一个已启动的隔离 OpenTutor 后端，执行
3 个问题 × 4 种教学方式的 **12 个独立会话**对照，并额外用独立会话检查刷新、失败重试、
无证据与建议块。它不启动服务、不修改代码、不读取或写入密钥文件；真实 Provider 的密钥只从
环境变量读取。文件名不以 `test_` 开头，pytest 不会收集。

## 证据范围与脱敏

证据只包含：运行标识/时间、Provider 类型与模型名、项目/资源/会话/凭据 ID、每轮的问题编号、
方式、会话 ID、发送前历史条数、模型正文、完成状态、引用与检索摘要、额外检查结果、清理前后状态、
错误类型与脱敏后的错误消息。

不包含：API key、cookie/session token、账户信息、原始请求头、凭据 payload。

每次写入都会递归脱敏：

- 键名属于 `api_key`/`authorization`/`cookie`/`password` 等时，值替换为 `[REDACTED]`；
- 字符串中出现本次使用的 key、`sk-…`、`Bearer …`、`api_key: …` 等形态时替换为 `[REDACTED]`；
- 证据中记录 `redaction_report.replacements` 计数（不记录原值）。

## 保存与覆盖

- 每轮模型流结束后**先写回答与完成状态**，再补充持久化消息、引用与状态；后续 GET 失败时
  回答仍在证据里，并记录 `persistence_error`。
- 默认输出路径带 UTC 时间戳；显式 `--output` 指向已存在文件时**拒绝运行**（退出码 2），
  需用 `--overwrite` 明确表示这是新的运行。恢复/重跑不会被静默覆盖。
- 后续调用或清理失败时保留已完成结果与错误；驱动**不会**自动重跑。
- 创建成功即登记对象 ID（含凭据，在激活之前）；异常时尽力清理并在
  `recovery_cleanup` 中记录尝试、错误与事后状态。
- 清理前状态查询失败不阻塞删除：状态查询逐项捕获错误并继续；每项删除独立捕获异常、
  逐项写入 `attempts` 并即时保存；某项网络异常不会停止后续删除。
- 正常清理前后记录状态；凭据删除路径为 `/mentor/credentials/{id}`。
- 终端与证据中的错误消息都经过脱敏。

## 零费用演练（Fake Runtime）

1. 临时 SQLite 迁移到当前 head，创建测试账号（示例 `teachtest`）。
2. 以 Fake Runtime 启动隔离后端（`OT_MENTOR_FAKE_RUNTIME=true`，端口 8021）。
3. 正常演练：

```bash
uv run python tests/manual/verify_mentor_teaching_provider.py \
  --provider-type fake_credential --model fake-model --key-env "" \
  --retry-mode fake-failure \
  --output ../.scratch/mentor-teaching-approaches/dry-run-evidence-rev2.json
```

4. 检查证据：`turns` 有 12 条、`session` 去重后 12 个、每条 `history_before=0`；
   `refresh` / `retry` / `no_evidence` / `suggestion` 各有独立会话；
   `cleanup.before` 中对象存在、`cleanup.after` 中会话 404、凭据不在列表、资源与项目 404。
5. 流后失败演练：加 `--simulate-post-stream-failure`，确认退出码非 0、首轮回答已写入、
   `recovery_cleanup` 已尽力清理且无残留。
6. 清理失败演练：加 `--simulate-cleanup-failure`，确认退出码非 0、12 条结果与
   `cleanup.before` 保留、未自动重跑；随后按 `recovery` 列表手动清理并记录状态。
7. 覆盖保护：对同一 `--output` 再运行一次（不带 `--overwrite`），确认退出码 2 且文件未变。
8. 激活失败演练：加 `--simulate-activation-failure`，确认凭据 ID 已登记、
   `recovery_cleanup` 删除了项目/资源/凭据，无残留。
9. 运行中请求失败：加 `--simulate-request-failure`，确认退出码非 0、会话等对象已清理、
   已保存的恢复清单可核对。
10. 清理前状态查询失败：加 `--simulate-state-query-failure`，确认
    `cleanup.before.errors` 记录模拟失败、19 次删除仍逐项执行、`cleanup.after` 正常。
11. 单项删除网络异常：加 `--simulate-delete-failure`，确认该项记录 `URLError`、
    后续删除继续执行、异常清理再次尝试并完成，恢复清单保留。

演练只验证驱动、证据、脱敏与清理路径，**不能证明真实模型效果**。

## 真实 Provider（需另行授权）

- 用户明确授权 Provider、模型与费用上限后，按 `real-provider-samples.md` 执行。
- 参数示例：`--provider-type deepseek_credential --model deepseek-flash
  --key-env DEEPSEEK_API_KEY --retry-mode invalid-credential`。
- 失败重试用临时无效凭据制造 `provider_auth_failed`，再切回真实凭据重试；
  无效调用不产生模型用量。
- 预计真实模型调用：12 次对照 + 1 次刷新 + 1 次重试 + 1 次建议块 = **15 次**；
  无证据检查不调用模型。执行前按当时单价与余额确认在上限内，否则停止。
- 执行后记录实际调用数、观测费用与余额变化；不把 15 次小样本包装为准确率。
