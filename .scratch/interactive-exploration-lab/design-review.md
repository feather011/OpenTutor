# Interactive Exploration Lab — 架构审查与设计收口记录

日期：2026-11-25
范围：只读审查 + OpenSpec/设计文档收口；未修改业务代码、依赖、迁移、AgentScope 或提交。

## 1. 基线事实

- Git：存在大量未提交的 Mentor、多凭据、对话体验工作；`008021c` 之后无新提交。
- 迁移 head：`0014_multi_credentials`；下一个迁移号为 `0015`。
- 主 specs 仅 `frontend-foundation`、`frontend-shell`、`study-plan`；旧 lab 占位在
  `product-workspace-foundation`（`learning-lab`，任务 8.1–8.3）。
- 凭据权威：`mentor_credentials` 表 + `MentorCredentialService`；AAD 前缀
  `mentor-credential|v{format}|{user}|{credential}|{provider}|key{version}`。
- Mentor Runtime：`app/mentor/agentscope_runtime.py` 是唯一 AgentScope 导入点；运行锁、心跳、
  SSE、恢复在 `app/domain/mentor.py`。
- 证据：`app/domain/evidence.py` 只从已完成评估投影掌握度，无用户自述证据表。
- 项目删除：显式删除任务、知识、评估；资源保留；Mentor 会话因无外键而保留。
- 前端 `/lab` 与 `/lab/:experimentId` 仍是 mock `Experiment`；数据域 `experiments` 仅 mock。

## 2. 本轮收口决定

### 2.1 凭据平台化

- 目标：`provider_credentials` + `ProviderCredentialService`；Mentor/Lab 作为消费者，
  只共享平台凭据服务与 AgentScope 底层适配器。
- AAD 前缀 `mentor-credential` 固定为 v1 格式常量，禁止改成 provider 命名；0015 不重写
  `secret_ciphertext` / `format_version` / `key_version`。旧密文必须可解密。
- 0015 只做 DDL：表重命名、索引替换、PostgreSQL PK 约束可选重命名；升级前后核对行数与密文
  非空计数。PostgreSQL 事务性 DDL；SQLite 升级前备份；半迁移状态启动即失败。
- Mentor `/api/mentor/credentials` 路径、响应、active 行为、错误码不变；服务层用中性异常，
  由消费者映射为 Mentor legacy code 或 Lab `lab_credential_required` /
  `lab_credential_unavailable`。
- Lab 使用 `exploration_settings.preferred_credential_id`，不继承 Mentor active：
  未配置 → `not_configured`；首选不存在 → `preferred_missing`；不可用 → unavailable；
  均不回退。
- 不新增凭据 OpenSpec 主能力：这是既有 `mentor-credentials` 能力的行为保持重构，避免产生
  第二个凭据主规格。详见 `docs/adr/0001-provider-credentials-platform.md`。

### 2.2 旧 Lab 规格冲突

- 已移除 `product-workspace-foundation/specs/learning-lab/spec.md` 与任务 8.1–8.3；
  保留导航入口 `/lab` 与占位路由。
- 交接写入 `openspec/changes/archive/2026-12-03-product-workspace-foundation/SUPERSESSION.md`。
- `interactive-exploration-lab` 是 `/lab`、探索空间、实验 Runtime、Lab AI、证据的唯一权威；
  不创建 `learning-lab` 主规格。
- 归档顺序：`mentor-credentials-multi` → `product-workspace-foundation`（其余任务完成后）
  → `interactive-exploration-lab`（实现验收后）。不归档其他未完成变更。

### 2.3 架构一致性

- `AgentScope` 只负责草稿生成与 Lab AI 编排；实验文档的结构校验在 Python，求值/模拟/渲染只在
  浏览器 TypeScript Runtime，AgentScope 不可用不影响确定性执行。
- Python/TypeScript 共用 `fixtures/exploration/golden-vectors.json`，带
  `fixtureVersion/schemaVersion/engineVersion`，双方测试读取同一文件。
- AST 禁止属性访问、索引、循环、递归、定义、副作用与 `eval`/`Function`/`__proto__`/
  `constructor`/`prototype`/`globalThis`/`this`/`require`/`import`。
- 发布版本不可变；恢复只创建新草稿；空间删除不修改版本内容。
- `exploration_evidence` 自包含，与评估 `EvidenceEntry` 分离，不 join 评估、不进入
  `mastery_by_node`；AI 不能直接创建证据。

## 3. 冲突与处置

- **Mentor 边界**：不复用 Mentor 会话/上下文/运行表；只抽取底层 AgentScope 适配器（模型构造、
  Toolkit、事件映射、取消），Mentor 测试必须保持不变。无法保持行为则回退为 Lab 局部适配器并记录。
- **评估/掌握度**：现有掌握度只由评估推导；探索证据仅辅助展示，创建/删除不改变掌握度。
- **项目/知识点删除**：探索空间无跨域外键，保留标题快照；失效链接不渲染为导航。
- **前端数据源**：新增 `explorations` 域；API 失败不允许回退 Mock；`experiments` mock UI 退役。
- **旧 Lab 占位**：已从 `product-workspace-foundation` 移除；不再存在两个活动变更同时定义 Lab。

## 4. 严格校验

- `openspec validate interactive-exploration-lab --strict`：通过（exit 0）
- `openspec validate product-workspace-foundation --strict`：通过（exit 0）
- `openspec validate --all --strict`：15 passed / 0 failed（exit 0）
- 本轮只改文档/OpenSpec；未执行后端/前端测试、迁移或真实 Provider 调用。

## 5. 尚存风险与人工决策

1. 凭据表/服务重命名触及未提交 Mentor 代码与迁移测试，存在回归风险；已定义回退策略。
2. SQLite DDL 回滚不可靠，生产/预发升级前必须备份；PostgreSQL legacy PK 名是否保留需人工确认。
3. Python 与 TypeScript 双实现存在漂移风险；golden vectors 是约定，仍需在 CI 中强制运行。
4. 受控组件渲染、AST 求值、事件保留是主要正确性风险，需要最充分的测试。
5. 体量较大；建议分增量实施并逐段人工验收。
6. 单 worker 运行锁/心跳语义不变；多 worker 不在范围。
7. 真实 Provider 的质量/成本未验证，需与确定性 Fake 测试分开。
8. `mentor-credentials-multi` 的归档时间影响主规格基线，需人工确认。

## 6. Phase 1 Contract 冻结记录（2026-11-26）

- 复核后修复：`HistorySample` 携带完整参数/状态/派生快照；步进原子性包含步后派生计算；合法参数
  导致计算失败时保留参数但拒绝整步并进入 `calculation_error`，可改参/重置恢复；原始 JSON 重复键
  在解析边界拒绝；诊断分层、优先级、Schema 关键字映射与排序统一；字符串长度按 Unicode 码点，
  版本文本排除布尔；跨引擎分支发散不作保证。
- `docs/architecture/interactive-exploration-lab-phase1-contract.md` 状态改为 **FROZEN**。
- 同步更新 `docs/product/interactive-exploration-lab-contract.md`、`design.md` §0/§5/§6/§9/§16/§19、
  spec delta 与 `tasks.md`（0.5–0.7、2A/2B）。
- 校验命令与结果：
  - `openspec validate interactive-exploration-lab --strict` → exit 0
  - `openspec validate --all --strict` → 15 passed / 0 failed, exit 0
- 下一增量：2A（Schema v1、共享 fixtures、Python/TS 类型与默认值归一化、双端结构/语义校验、
  稳定诊断与 JSON Pointer、原始 JSON 边界）。不包含 AST 求值、模拟、渲染、Lab AI、DB/API 或
  AgentScope 变更。

