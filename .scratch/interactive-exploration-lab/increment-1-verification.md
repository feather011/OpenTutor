# Phase 1 增量 1 实施与验证记录（2026-11-26）

范围：Schema v1、共享 golden vectors、Python/TypeScript 文档类型与默认值归一化、双端结构/语义
校验、稳定诊断与 JSON Pointer、严格原始 JSON 边界。

未包含：AST 求值、模拟、组件渲染、预览宿主、数据库/业务 API、AgentScope 变更、凭据迁移。

## 1. 实施内容

### 共享 fixtures

- `fixtures/exploration/schema/v1.json`：契约 §2 的机器可读 Schema。
- `fixtures/exploration/documents/{mathematics-quadratic,physics-projectile,biology-membrane}.json`。
- `fixtures/exploration/golden-vectors.json`：`fixtureVersion/schemaVersion/engineVersion`，
  覆盖 `documents`、`normalization`、`invalidBase` + `invalidDocuments`、`rawJson`、
  `diagnostics`。
- 三份 Schema 副本：fixtures、backend 包内、frontend runtime；两侧测试断言与 fixtures 等价。

### Python（`backend/app/domain/exploration/`）

- `types.py`：归一化文档 TypedDict。
- `raw_json.py`：`json.loads(object_pairs_hook=...)` 拒绝重复键；`invalid_json`/`duplicate_key`；
  嵌套深度上限。
- `normalize.py`：契约 §1.1 的默认值注册表；仅在缺失时补；显式 `null` 保留。
- `validator.py`：版本预检 → JSON Schema 2020-12（`jsonschema`）→ 语义校验；标签联合按判别字段
  选分支；稳定诊断码、JSON Pointer、path/code 排序；文档大小、变量/组件/表达式/图表预算；
  状态类型、循环依赖、绑定类型等。
- `diagnostics.py`：诊断模型、Pointer 转义、排序去重。

### TypeScript（`frontend/src/runtime/exploration/`）

- `types.ts`：对应文档类型。
- `raw-json.ts`：`jsonc-parser` AST（关闭注释/尾随逗号）遍历重复键；同等错误码与 `details.key`。
- `normalize.ts`：与 Python 相同的默认值规则。
- `validator.ts`：Ajv 2020-12；为标签联合补充 `discriminator`，把库错误映射为稳定诊断码；
  等价语义校验；文档大小/嵌套/预算检查。
- `schema-v1.json`：随 runtime 打包的 Schema 副本；fixtures 为 review 权威副本。

### 依赖说明

- 后端新增 `jsonschema`（运行时校验；成熟 2020-12 实现），开发依赖 `types-jsonschema`。
- 前端新增 `ajv`（浏览器端 JSON Schema 2020-12）与 `jsonc-parser`（成熟 AST 解析，避免手写
  重复键检测）。两者都是契约要求的直接实现手段，无替代框架引入。

## 2. 关键设计决定

1. **标签联合不靠库的分支噪声。** Python 自定义 `oneOf` 校验器、TypeScript 使用 Ajv
   `discriminator`，按 `type`/`kind` 选中分支；未知标签输出 `unknown_component`（组件）或
   `invalid_value`（表达式/布局/坐标轴），缺失标签输出 `missing_field`。
2. **结构错误阻止语义层。** 与契约分层一致；因此结构错误文档不会同时产生语义诊断。
3. **原始 JSON 重复键在解析边界拒绝，路径固定为 `""`，键名放 `details.key`。**
4. **默认值只在键缺失时补。** 显式错误类型不会被默认值修复；`simulation: null` 保留。
5. **Schema 副本由测试锁死。** 三份副本不一致会让两侧测试失败，避免静默漂移。
6. **字符串长度按 Unicode 码点，版本值排除布尔并接受整数值浮点。** 两端一致。

## 3. 实际执行的命令与结果

后端（`backend/`）：

- `uv run pytest tests/test_exploration_schema.py -q` → 59 passed。
- `uv run pytest -q` → 全量 516 个用例，exit 0，无失败。
- `uv run ruff check .` → All checks passed。
- `uv run ruff format --check .` → 135 files already formatted。
- `uv run mypy app tests` → Success: no issues found in 119 source files。
- `uv sync --extra mentor` → 恢复 Mentor 可选依赖（中途 `uv sync` 曾卸载，已恢复）。

前端（`frontend/`）：

- `npm test -- src/runtime/exploration/validator.test.ts` → 59 passed。
- `npm test` → 38 files / 662 tests passed。
- `npm run lint` → 通过。
- `npm run typecheck` → 通过。
- `npm run build` → 通过（仅有既存的 chunk >500 kB 警告）。

OpenSpec：

- `openspec validate interactive-exploration-lab --strict` → exit 0。
- `openspec validate --all --strict` → 15 passed / 0 failed。

## 4. 未验证 / 后续

- 浏览器内实际渲染与 Runtime 无关本增量；未做浏览器验证。
- AST 求值、模拟、HistorySample、`calculation_error`、组件渲染、预览宿主均未实现，相关 golden
  vector 分类（expressions/simulations）尚未落地。
- 未接入数据库、业务 API、AgentScope；未改 Mentor 行为；未做凭据迁移。
- 未在 PostgreSQL 验证（本增量无数据库变更）。
- 人工验收待完成。
