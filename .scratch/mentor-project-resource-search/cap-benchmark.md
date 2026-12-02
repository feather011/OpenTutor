# 检索上限实测（文件数 / 段落数）

日期：2026-11-28
目的：验证设计中 32 文件 / 20 000 段落的交互上限在本地 SQLite 上的覆盖行为与耗时。
脚本：`.scratch/mentor-project-resource-search/cap_benchmark.py`（临时库 + 合成资料，不入产品代码）

## 方法

- 每个用例新建临时数据库并执行 `alembic upgrade head`；
- 用 `ResourceService.import_file` 写入合成 Markdown，再调用一次 `ResourceSearchService.search`（项目范围）；
- 计时只包住检索本身（含按需读取原文件与分段），不含导入；
- 用例中在**会被检索到的窗口内**放置唯一答案段落，确认上限不会把“能命中的证据”误判成“无证据”。

## 结果

| 用例 | 语料 | 实际检索 | 覆盖标记 | 命中 | 耗时 |
| --- | --- | --- | --- | --- | --- |
| 文件上限 | 33 份笔记（第 33 份为答案，其余为课程安排噪声） | 32 份 / 32 段 | `partial=true`, `file_limit` | 1 条（答案） | 约 **207 ms** |
| 段落上限 | 5 份长文 × 5 000 段（每份首段为答案） | 4 份 / **20 000 段** | `partial=true`, `paragraph_limit` | 4 条（每份一条） | 约 **317 ms** |

## 解读

- 达到上限时不会静默截断：`partial` 为真并带稳定原因（`file_limit` / `paragraph_limit`），
  回答可以据此说明“只覆盖了部分资料”。
- 本机 SQLite、合成语料、单次冷/热混合测量；**不代表 PostgreSQL 或真实文档分布**，也不构成 SLA。
- 20 000 段的一次检索约 0.3 s，仍远低于一次模型调用的时延；若真实资料更大，应先提高上限
  还是先引入索引，由这次测量之外的规模再决定。
- 命中被 8 条 / 16 KiB 截断的用例未单独构造；上限参数在单元测试中固定（`MAX_RESULTS`）。

## 复跑

```bash
cd backend
PYTHONIOENCODING=utf-8 uv run python ../.scratch/mentor-project-resource-search/cap_benchmark.py
```
