# 页码引用（3.1）验证记录

日期：2026-11-30。范围：验证过的引用带 PDF 物理页号；TXT/Markdown 与旧引用保持段落显示。引用跳转/核对（3.2）未实现。

## 实现

- `_focus_payload` 仅在 `ResourceSegment.page` 非空时加入 `page`。
- `read_resource_excerpt` 返回的引用同样按 segment 带 `page`。
- `_record_citations` 只接受**正整数** `page`；模型正文、模型输出不能写入页号。
- `MentorCitationResponse` 增加可选 `page`，公开 schema 使用严格正整数；为 `None` 时字段省略，旧引用 JSON 无 `page` 仍合法。读取历史引用时，`0`、负数、布尔等无效值被省略，引用本身保留。
- 前端 `MentorCitation` 解析可选 `page`；引用标题：
  - 有 `page` → `第 N 页`（PDF 物理页，1-based）；
  - 无 `page` → 原 `第 N 段`（TXT/Markdown、旧引用）。
- 展开后的当前段落也按 segment 的 `page` 显示页号。

## 验证

| 检查 | 结果 |
| --- | --- |
| `pytest tests -q` | 733 项全部通过 |
| `pytest tests/test_mentor_scope_api.py -q` | 19 项通过 |
| `pytest tests/test_mentor_scope_api.py tests/test_mentor_service.py tests/test_migrations.py -q` | 56 项通过 |
| `ruff check` / `ruff format --check` | 通过 |
| `mypy app` | 通过 |
| `npm run typecheck` / `npm run lint` | 通过 |
| 前端全量 Vitest | 54 文件 / 951 用例通过 |

## 关键用例

`test_pdf_focus_citation_carries_the_physical_page`：

1. 上传三页文本 PDF，全文接口确认 `PAGE-TWO` 段落 `page=2`；
2. 对第 2 页该段选段提问，首次失败后重试；
3. 最终只保存一条引用，`paragraphId` 与全文一致，`page=2`，quote 含 `PAGE-TWO`。

历史边界测试 `test_historical_citation_pages_must_be_positive_integers`：schema 拒绝 `0/-1/true`；
把历史引用页改为 `0/-1/true/2` 后重新读取，前三者省略页码，第 4 条保留 `page=2`，所有 quote 不变。

前端：

- `MentorCitationList`：带 `page=2` 显示 `第 2 页`，不再显示段号；展开后显示“当前文件中的第 2 页”。
- 无 `page` 的引用仍显示原来的 `第 N 段`，旧测试全部保留。
- API 解析测试确认 `MentorMessage.citations[].page` 从响应进入领域类型。

## 未完成 / 说明

- 3.2 的“点击前重新核验段落、项目权限、引文一致性，再导航/高亮”和跨资源导航仍未实现；本批只落地页码数据与标签。
- 本批无 schema/迁移变化；未重复 PostgreSQL。
- Git 未提交。
