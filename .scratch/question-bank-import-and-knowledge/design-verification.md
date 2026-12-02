# 阶段 2 第二批 · CSV 导入与知识点关联（设计批次）

日期：2026-11-29
范围：仅设计交付；未实现业务代码。

## 交付物

- `openspec/changes/archive/2026-12-03-question-bank-import-and-knowledge/`：proposal、design、`specs/question-bank/spec.md`、tasks。
- 混合 CSV：`frontend/e2e/fixtures/question-import-mixed.csv`
  （第 2 行有效、第 3 行重复、第 4 行空题干、第 5 行正确项越界）。
- 浏览器验收脚本：`frontend/e2e/question-bank-import.spec.ts`（两条 fixme 用例：混合文件主流程、已收藏错题参与导入去重；实现后删除标记）。
- 迁移规划：`0021_question_bank_import`；Lab 未实现迁移顺延 0022/0023。

## 设计要点

- 预览与确认共用服务端 CSV 解析；预览零写入，确认重新校验并只插入有效非重复行；内容指纹
  `(user_id, project_id, fingerprint)` 保证重复导入不新增；并发冲突按行保存点跳过。
- 导入题 `origin=import`，原始错答/来源为空；复习与复练复用现有流程，首次复练前仍隐藏答案与解析，
  界面明确显示“导入题 · 无原始错答”。
- 题库条目可全量替换项目知识点关联，并按知识点筛选；跨项目/跨账号节点 404；
  删知识点仅清关联保留题目，删项目连同关联清理。

## 验证（实际执行）

| 命令 | 结果 |
| --- | --- |
| `npx openspec validate question-bank-import-and-knowledge --strict` | valid |
| `npx openspec validate --changes --strict` | **18 passed / 0 failed** |
| `npx playwright test e2e/question-bank-import.spec.ts --list` | 2 tests（fixme） |
| `npm run typecheck` / `eslint e2e/question-bank-import.spec.ts` | 通过 |

## 复核回修（2026-11-29）

1. 去重覆盖已有题：所有题库条目（含评估收藏）都有内容指纹并在迁移中回填；预览/确认与已有题比较；
   新增「先收藏错题再导入相同内容」的脚本用例（0 新增）。
2. 写入与删除互斥：导入整批与关联替换复用项目锁（顺序 项目 → 条目），节点/章节删除先锁项目；
   验收补「暂停未提交删除再写入」与「写入先完成、删除清理」。
3. 降级保护：存在导入题时拒绝降级并保留数据与 schema；无导入题的往返单独验证。
4. 脚本矛盾修正：第二次预览断言可导入 0、确认按钮禁用、改用 API 重复提交返回 0 新增；
   预览前后断言题库行数不变。Playwright 现在识别 2 条 fixme 用例。

## 待评审

- 0.2 人工评审 CSV 契约、导入题语义与知识点关联后，再实现。
- 脚本中的 `import-*`、`node-save`、`imported-origin` 等选择器随实现落地；如有调整需同步脚本与设计 D6。

## 实现完成（2026-11-29）

- 0.2 已通过；`tasks.md` 1.1–5.3 已勾选，5.4 人工验收待办。
- 选择器按 D6 落地：`import-open` / `import-file` / `import-preview-summary` / `import-row` /
  `import-confirm` / `import-result` / `imported-badge` / `node-picker` / `node-save` /
  `node-filter` / `imported-origin`。
- 验收脚本由 fixme 转为启用，并按实际契约修正响应形状（扁平计数，而非 `summary`），
  重复预览前刷新页面；完整验证记录见 `verification-log.md`。
