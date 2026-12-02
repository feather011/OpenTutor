# 沉浸阅读首批设计验证记录

日期：2026-11-29。本批仅交付规划与可行性记录，未实现产品代码。

## 交付物

- `openspec/changes/archive/2026-12-03-immersive-reading-first-batch/proposal.md`
- `design.md`
- `specs/resource-reading/spec.md`
- `tasks.md`（0.1 完成，0.2 待人工评审；实现任务全部未勾选）
- `frontend/e2e/immersive-reading.spec.ts`（4 条 `fixme` 验收用例）
- `frontend/e2e/fixtures/reading-long.md`、`reading-multipage.pdf`、`reading-scanned.pdf`、`reading-over-limit.pdf`
- `pdf-feasibility.md` 与可复跑的生成/浏览器/Agent 证据

## 验证

| 命令 | 结果 |
| --- | --- |
| `openspec validate immersive-reading-first-batch --strict` | valid |
| `openspec validate --changes --strict` + `--specs --strict` | 19 changes + 3 specs = 22 items，0 failed |
| `npx playwright test e2e/immersive-reading.spec.ts --list` | 4 tests（fixme） |
| `npm run typecheck` | 通过 |
| `npx eslint e2e/immersive-reading.spec.ts` | 通过 |

PDF 可行性见 `pdf-feasibility.md`：文本 PDF 按页提取成功；扫描件零文本；205 页夹具在 200 页上限处截断；真实 DeepSeek Agent 正确使用第 2 页证据；系统 Chrome 支持 `#page=N`，Playwright Chromium 不渲染 PDF。

## 待评审

- 0.2：选段 focus 作为唯一证据、引用跳转前核对原文、阅读位置只存本地、PDF 页级文本与提取上限。

## 阅读文本接口批次（2026-11-29）

- 已实现 `GET /api/resources/{id}/text`、段落 `page`、PDF 页/字符上限与稳定不可读原因。
- 验证与复跑命令见 `api-verification.md`；`tasks.md` 的 1.1–1.3 已勾选，其余任务未开始。

## 选段问答批次（2026-11-30）

- 已实现 `0022_reading_focus`、`0023_reading_context`、`0024_reading_context_backfill`、focus 校验、focus 唯一证据、重试复用与资料历史隔离（按预算截断后的实际历史标记）；任务 2.1–2.4 已勾选。
- 关键“先问 A、再问 B”与重试隔离用例见 `focus-verification.md`。
- 阅读页、引用核对/跳转/高亮仍属后续任务。

## 页码引用批次（2026-11-30）

- 3.1 已实现：验证过的 focus/工具引用可携带 PDF 物理页号；TXT/Markdown 与旧引用保持段落标签。
- 前端引用标签已支持“第 N 页”；点击前核验与跳转/高亮（3.2）仍未实现。
- 验证见 `page-citation-verification.md`。

## 沉浸阅读前端批次（2026-11-30）

- 阅读页、选段提问、引用核验/跳转/高亮、阅读位置、资源详情入口已实现；3.2、4.x、5.x、6.1/6.2 已勾选。
- 相关 E2E 15 条（阅读 5、导师 5、题库 5）通过；详情见 `frontend-verification.md`。
- 仅剩 6.3 用户手工验收。
