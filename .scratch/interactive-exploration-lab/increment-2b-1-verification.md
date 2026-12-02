# Phase 2B Increment 1 验证记录 — AST Evaluator（2026-11-26）

范围：契约允许的全部 AST 节点、运算符、函数、运行时数值错误、深度/节点限制与统一诊断。
不包含：Simulation Runtime、组件渲染、预览宿主、数据库/API/AgentScope/Lab AI。

## 1. 实施

- `frontend/src/runtime/exploration/evaluator.ts`
  - literal / variable / unary / binary / call / conditional。
  - `+ - * / pow`、比较、相等、`and/or`（短路）、条件（只求值选中分支）。
  - `abs/min/max/sqrt/exp/ln/log10/sin/cos/tan/clamp`。
  - `division_by_zero`、`domain_error`、`invalid_range`、`non_finite`、`unknown_variable`、
    `type_mismatch`、`unknown_function`、`invalid_arity`、`invalid_value`。
  - 表达式深度 ≤20、节点 ≤200；不使用 `eval` / `Function` / 动态属性访问。
  - 变量查找使用 `hasOwnProperty`，原型属性不会被视为变量或函数。
- `expression-spec.ts`：共享函数 arity 表与 AST 子节点遍历。
- `limits.ts`：校验器与求值器共享上限/版本常量。
- `validator.ts`：共享常量/函数表；声明 `dt` 为变量现在是 `invalid_id`。
- Python 校验器同步拒绝声明 `dt`。
- `golden-vectors.json`：`fixtureVersion` 升到 2，新增 55 条 `expressions` 向量与错误路径。

## 2. 实际执行的命令与结果

前端：

- `npm test -- src/runtime/exploration/evaluator.test.ts` → 66 passed。
- `npm test -- src/runtime/exploration/validator.test.ts` → 60 passed。
- `npm test` → 39 files / 729 tests passed。
- `npm run lint` → 通过。
- `npm run typecheck` → 通过。
- `npm run build` → 通过（仅既存 chunk 大小警告）。

后端（因 `dt` 保留标识符校验变更）：

- `uv run pytest tests/test_exploration_schema.py -q` → 60 passed。
- `uv run pytest -q` → 全量 517 个用例，exit 0。
- `uv run ruff check .` → 通过。
- `uv run ruff format --check .` → 135 files already formatted。
- `uv run mypy app tests` → 无问题。

代码审查：Standards + Spec 双轴，记录见 `increment-2b-1-review.md`；已修复全部重要/硬性问题。

## 3. 契约核对

- AST 节点、运算符、函数白名单与契约 §3 一致。
- 数值语义（除零、pow 定义域、sqrt/ln/log10 定义域、溢出、比较/相等规则、无隐式类型转换）
  与契约 §4 一致。
- 跨引擎容差由 golden vector 测试按 `1e-9` 比较；分支发散未编码为黄金用例。
- Golden vector 使用共享 fixtures；`fixtureVersion` 已按规则提升。

## 4. 未验证 / 遗留

- 未做 Simulation、HistorySample、计算错误恢复（Increment 2）。
- 未做组件渲染与预览（Increment 3/4）。
- 未做浏览器验收；本增量只有纯函数测试与静态检查。
- 依赖派生的拓扑求值顺序留在 Simulation Runtime 实现；求值器只对调用方提供的变量上下文求值，
  校验器已负责依赖环检测。
- 人工验收待完成。
