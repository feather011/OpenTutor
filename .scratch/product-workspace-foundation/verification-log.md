# product-workspace-foundation 终检记录

日期：2026-12-03
环境：Windows 11 + Python 3.11 + Node.js，SQLite（开发）

本文件只记录**实际执行过**的检查。

## 后端

| 命令 | 结果 |
| --- | --- |
| `uv run ruff check .` | 通过 |
| `uv run ruff format --check .` | 通过（173 files already formatted） |
| `uv run mypy app tests` | 通过（144 source files，no issues） |
| `uv run pytest` | **751 passed**（551.82s） |

`mypy` 在本轮之前对测试目录报 66 个错误。修复内容：补齐 `tests.*` 的
`disallow_incomplete_defs` / `disallow_untyped_calls` 豁免，移除 32 处失效的
`type: ignore`，修正 3 处真实类型问题（`source` 空值、检索命中元组标注、
`TestClient.app` 类型转换）。

## 前端

| 命令 | 结果 |
| --- | --- |
| `npm run lint` | 通过 |
| `npm run typecheck` | 通过 |
| `npm run build` | 通过（1.48s；仅既有 >500 kB chunk 警告） |
| `npm test` | **61 files / 987 tests passed**（18.17s） |

## 边界检查（10.4 / 10.5）

- `src/pages`、`src/components` 中没有 `@/mock` import。
- 前端没有 `agentscope` 代码依赖；UI 文案与注释中提及 AgentScope 属预期。
- 页面中的原生 `<button>` 用于行内交互（日期切换、引用展开等），
  Button / Input / Card 等基础件仍来自 `src/components/ui`。

## 未执行

- `npm run test:e2e`：需要按 `frontend/e2e/README.md` 启动前后端并准备
  `bob` / `demo` 两个账号，本轮未执行。
- 浏览器逐页走查、390px 视口检查、深色模式逐页检查：需要人工验收。
  `frontend/e2e/navigation.spec.ts` 已覆盖 390px 菜单路径，可作为后续自动化入口。
- 6.7 语义检索与 9.1 学习者资料编辑：未实现，已在 `tasks.md` 与
  `SUPERSESSION.md` 标记为移交。
