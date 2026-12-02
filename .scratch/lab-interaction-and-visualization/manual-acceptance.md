# DSL v2 人工验收指南

本指南验收的是 **v2 设计契约与兼容边界**，不是 v2 运行时。v2 的预设按钮、固定轴、`cases`
叠图和双版本入口尚未实现，无法通过浏览器操作验收。

## 1. 设计审阅（人工）

阅读并逐项确认：

- [ ] `docs/architecture/interactive-exploration-lab-v2-contract.md`
  - §2 两个入口、版本矩阵、校验顺序
  - §3 `parameterPresets` / `y` / `cases` 字段约束
  - §5 v2 默认值
  - §6/§6.1 语义与诊断归属
  - §7 Runtime 入口与 `projectFromDefaults`
  - §9 Golden Vectors / v1Compatibility
- [ ] `docs/architecture/schemas/exploration-v2.schema.json`
- [ ] `openspec/changes/lab-interaction-and-visualization/specs/exploration-interaction/spec.md`
- [ ] `openspec/changes/lab-interaction-and-visualization/design.md`
- [ ] `docs/adr/0002-lab-interaction-extension-boundaries.md`

重点确认：

1. v1 入口冻结：`2/1` 仍为 `unsupported_schema_version`，v1 Golden Vector 不改。
2. 双版本入口：3/3 收集两个错误；2/1、1/2 为 `incompatible_version_pair`；1/1 与 v1 入口逐项一致。
3. 非整数版本预检 `invalid_type`；缺失版本结构性 `missing_field`。
4. 原始大小/嵌套检查先于版本预检；归一化后再次 Schema 校验。
5. 预设部分覆盖、原子应用；cases 使用参数默认值 + case + 图表声明的 `x.parameterId`。
6. 固定 Y 轴在参数变化时保持坐标范围与刻度不变，只改变曲线；数学示例固定为 `-110..110`。
7. 预算：`cases × series ≤ 8`、`samples × series × cases ≤ 400`、总 4000；v1 per-series 400 仍生效。

## 2. 自动校验

在仓库根目录：

```bash
openspec validate lab-interaction-and-visualization --strict
openspec validate --all --strict
```

期望：目标变更通过；全量 **16 passed / 0 failed**。

在 `backend/`：

```bash
uv run python ../.scratch/lab-interaction-and-visualization/acceptance_v2.py
```

期望：

```text
math: 0 structural error(s)
physics: 0 structural error(s)
biology: 0 structural error(s)
schema self-check: OK
v2 examples: OK
```

## 3. v1 入口实测（冻结行为）

在 `backend/` 执行：

```bash
uv run python - <<'PY'
from app.domain.exploration import validate_document, validate_text, MAX_DOCUMENT_BYTES

for name, doc in {
    "2/1": {"schemaVersion": 2, "engineVersion": 1},
    "3/3": {"schemaVersion": 3, "engineVersion": 3},
    "non-int": {"schemaVersion": True, "engineVersion": 1},
}.items():
    result = validate_document(doc)
    print(name, [(d.code, d.path) for d in result.diagnostics])

print("oversized", [(d.code, d.path) for d in validate_text("x" * (MAX_DOCUMENT_BYTES + 1)).diagnostics])
nested = '{"schemaVersion":2,"engineVersion":1,"x":' + '[' * 65 + ']' * 65 + '}'
print("nested", [(d.code, d.path) for d in validate_text(nested).diagnostics])
PY
```

期望：

```text
2/1 [('unsupported_schema_version', '/schemaVersion')]
3/3 [('unsupported_engine_version', '/engineVersion'), ('unsupported_schema_version', '/schemaVersion')]
non-int [('invalid_type', '/schemaVersion')]
oversized [('limit_exceeded', '')]
nested [('limit_exceeded', '')]
```

注意：输出按 path 排序，所以 3/3 的 `/engineVersion` 显示在 `/schemaVersion` 前面。

## 4. 现有 v1 预览回归（可选，浏览器）

v2 功能尚未实现；这里只确认基线没有被设计改动影响。

```bash
cd frontend
VITE_OT_AUTH_MODE=header npm run dev -- --host :: --port 5181
```

打开 `http://127.0.0.1:5181/dev/exploration`，手动检查：

- 数学：拖动 a/x，数值与图像变化。
- 物理：单步、播放、暂停、重置；历史图可见。
- 生物：假设/限制可见，修改通透性后通量更新。

这些是 v1 行为，不是 v2 的预设/固定轴/cases。当前数学图仍是自动缩放；固定坐标轴要等 v2 实现后才能在此页面验收。

## 5. 目前不能人工测试的内容

- 一键预设按钮与批量应用
- 固定/自动 Y 轴切换
- `cases` 静态叠图
- 双版本入口
- v2 的 Python/TypeScript 校验器、Runtime 与 Golden Vectors
- v2 浏览器 E2E

这些属于后续实现阶段，当前没有可操作 UI。

## 6. 验收回复

如果以上通过，请回复：

```text
接受 v2 设计并冻结
```

若需修改，请指出：

- 契约章节 / Schema 字段
- 期望行为
- 对应诊断码或版本边界

冻结收口将勾选 tasks 0.6、把 v2 契约状态改为 Frozen，并重新执行 OpenSpec/Schema 校验；
不会进入实现阶段。
