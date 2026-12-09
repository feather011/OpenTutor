# 手册：导师教学方式真实 Provider 核对驱动

`verify_mentor_teaching_provider.py` 驱动一个已启动的隔离 OpenTutor 后端，执行
3 个问题 × 4 种教学方式的 **12 个独立会话**对照，并额外用独立会话检查刷新、失败重试、
无证据与建议块。它不启动服务、不修改代码、不读取或写入密钥文件；真实 Provider 的密钥只从
环境变量读取。文件名不以 `test_` 开头，pytest 不会收集。

## 证据

- 每次发送前 GET 该会话消息，要求为空；记录 `question / mode / session / history_before`。
- 每条完成后立即原子写入 JSON（默认
  `.scratch/mentor-teaching-approaches/provider-evidence.json`），清理前再写一次。
- 后续调用或清理失败时保留已完成结果与 `errors`；驱动**不会**自动重跑。
- 清理前后记录对象状态；凭据删除路径为 `/mentor/credentials/{id}`。
- JSON 中不包含 API key、cookie 或账户信息。

## 零费用演练（Fake Runtime）

1. 临时 SQLite 迁移到当前 head，创建测试账号（示例 `teachtest`）。
2. 以 Fake Runtime 启动隔离后端（`OT_MENTOR_FAKE_RUNTIME=true`，端口 8021）。
3. 运行：

```bash
uv run python tests/manual/verify_mentor_teaching_provider.py \
  --provider-type fake_credential --model fake-model --key-env "" \
  --retry-mode fake-failure \
  --output ../.scratch/mentor-teaching-approaches/dry-run-evidence.json
```

4. 检查证据：`turns` 有 12 条、`session` 去重后 12 个、每条 `history_before=0`；
   `refresh` / `retry` / `no_evidence` / `suggestion` 各有独立会话；
   `cleanup.before` 中对象存在、`cleanup.after` 中会话 404、凭据不在列表、资源与项目 404。
5. 清理失败恢复演练：加 `--simulate-cleanup-failure`，确认退出码非 0、证据文件仍完整、
   `errors` 记录了模拟失败；随后手动清理残留并另记状态。

演练只验证驱动、证据与清理路径，**不能证明真实模型效果**。

## 真实 Provider（需另行授权）

- 用户明确授权 Provider、模型与费用上限后，按 `real-provider-samples.md` 执行。
- 参数示例：`--provider-type deepseek_credential --model deepseek-flash
  --key-env DEEPSEEK_API_KEY --retry-mode invalid-credential`。
- 失败重试用临时无效凭据制造 `provider_auth_failed`，再切回真实凭据重试；
  无效调用不产生模型用量。
- 预计真实模型调用：12 次对照 + 1 次刷新 + 1 次重试 + 1 次建议块 = **15 次**；
  无证据检查不调用模型。执行前按当时单价与余额确认在上限内，否则停止。
- 执行后记录实际调用数、观测费用与余额变化；不把 15 次小样本包装为准确率。
