# 网页沉浸阅读：设计与可行性验证记录（2026-12-07）

## 范围

本轮只做审计、OpenSpec 设计、可行性验证与验证记录；**未修改产品代码**，未运行前端/E2E。产品实现等待 0.4 设计复核。

## 审计事实

- `backend/app/domain/safe_public_fetch.py` 已有公网地址判断、DNS 固定、TLS/peer 校验、逐跳重定向、20 秒总时限、头部与 10 MiB 正文限制；但 `_validate_content` 明确拒绝 HTML，`_read_bounded_body` 拒绝任何压缩编码，测试通过 monkeypatch 私有 `_request_one` 注入。
- `backend/app/domain/resource_text.py` 只从 `resource_files` 读取 `.txt/.md/.pdf`；`pN` 由存储文本按固定规则派生。
- `backend/app/domain/resource_search.py` 先按文件后缀过滤、无文件即跳过；mentor focus 和引用核验都走 `ResourceTextService.segment`。
- 资源已有 `web` 类型和 `source_url`，但没有快照存储；阅读页始终提供原文件下载，练习入口依赖文件；资料详情外链当前为 `rel="noreferrer"`。
- 迁移 head 为 `0034_mentor_suggestions`；学习路径候选表的模式可参考，但绑定 draft，不能直接复用为通用资源预览。

## 可行性验证

```bash
cd backend
uv run --with trafilatura python ../.scratch/web-immersive-reading/feasibility.py
```

结果：

- `trafilatura 2.4.0`（Apache-2.0，Python >=3.10）提取中文文章标题与 3 个段落；脚本、样式、导航、页脚标记均未进入正文。
- JavaScript-only 空壳返回 `no article text`，不会伪造正文。
- gzip 膨胀炸弹在超过 10 MiB 时被拒绝；正常 gzip 解压得到原文。
- 头部无 charset 的 gb18030 内容由 `charset-normalizer` 正确回退。
- 注入 `_request_one` 后，现有重定向循环完成一次公开重定向并保留逐跳 URL；该原型只验证重定向循环，绕过了 DNS/peer 检查，**不能**作为生产 SSRF 链已验证的证据。0.4 回修后，正式测试 seam 下移到策略层之下的连接边界。

真实公网冒烟不可用：本机 DNS 将 `example.com`、`www.iana.org`、`www.wikipedia.org` 解析到 `198.18.x.x`（非公网 fake-IP），现有 `_resolve_public` 正确拒绝。没有为通过冒烟而放宽 SSRF 校验；真实网络结果不能作为通过证据。

## 现有回归基线

```bash
cd backend
uv run pytest tests/test_safe_public_fetch.py tests/test_resource_text.py tests/test_resource_search.py tests/test_resources_api.py -o addopts= -q
# 59 passed in 63.59s
openspec validate web-immersive-reading --strict   # valid
openspec validate --all --strict                   # 40 passed, 0 failed
```

## 设计结论

- 抽出共享安全传输，文件下载与 HTML 预览共用 SSRF/重定向/超时/大小边界；测试传输只经应用组合注入，生产校验不可由请求或测试桩放宽。
- HTML 支持 gzip/deflate 有界解压、严格 charset、实体/外链 DTD 拒绝、trafilatura 精度提取与固定切段。
- 候选与快照分表：预览零正式记录；确认在单事务中创建资源、不可变快照、项目关联和活动；30 分钟 TTL、每账号 10 个 pending、重复/并发确认幂等。
- 快照不写入 `resource_files`，避免把提取文本伪装成原网页文件；阅读、检索、focus 与引用全部复用现有文本服务与 `pN` 契约。
- 重新导入生成新资源；旧快照和旧引用不变；不提供原地刷新或历史版本浏览。

## 限制

- 未做真实公网取回（本机 fake-IP DNS），只验证了受控响应/注入传输。
- 未运行前端、Playwright、PostgreSQL；这些属于实现阶段验收。
- 提取库在真实站点上的噪音/误提取仍需实现阶段用受控夹具与预览确认流程验证。
- 工作区仍有既有的 `.scratch/mentor-project-resource-search/` 未提交评测资产，未改动、未清理。

## 下一步

等待 0.4 设计复核。复核通过前不勾选实现任务、不修改产品代码。

## 0.4 复核回修（2026-12-07）

0.4 复核暂不通过，已回修以下问题；**0.4 保持未勾选，未修改产品代码**。

1. **SQLite 并发确认**：删除 `SELECT ... FOR UPDATE` 论证，改为条件更新原子领取：
   `UPDATE ... SET status='confirming', confirmed_resource_id=:new WHERE id=:id AND status='pending' AND expires_at>:now`。
   领取、资源/快照/关联/活动创建和最终 confirmed 在同一事务；未领取方等待后返回同一资源或可重试 409。
   SQLite 读事务升级失败时整体事务有界重试，不以单 worker 代替并发保证。两个独立连接、先提交/先回滚/持锁未提交分开测试，SQLite 与 PostgreSQL 分开记录。
2. **项目删除竞态**：确认先按现有项目锁序锁定并复核项目，再领取候选；与项目删除的 `project → links` 锁序一致。覆盖删除先行、确认先行、删除事务未提交三种顺序；SQLite 与 PostgreSQL 分别记录。
3. **候选容量与降级**：容量满改为拒绝新预览（`web_preview_capacity_reached`），不再淘汰最旧候选；清理只处理过期超过 24 小时的候选。降级仅在无快照且所有候选均为 cancelled 时允许；任何 pending/confirming/confirmed 候选或快照都拒绝。补充 expired/cancelled/replay/in-progress/already-confirmed 的错误语义。
4. **测试 seam**：注入点下移到策略层之下，只替换 `connect(validated_url, address)` 的字节传输；URL 解析、DNS 选择、逐跳重定向、peer 校验仍由生产策略执行。业务集成 fake 连接的成功不再作为生产 SSRF 链证据；安全链另用真实策略 + 受控 DNS/响应验证。

规格细节：

- 检索预算：上传文件计 `file.size_bytes`，网页快照计保存正文的 UTF-8 `text_bytes`，两者共享 20 MiB、资源数、段落数与结果上限。
- 硬失败与截断分开：超时/重定向/压缩或解压超 10 MiB/非 HTML/不可解码/空正文是硬失败；达到 400,000 字符或 5,000 段落时保留前缀、标记 `truncated` 与 `coverage`，允许预览和确认。

验证：

```bash
openspec validate web-immersive-reading --strict   # valid
openspec validate --all --strict                   # 40 passed, 0 failed
```

本轮没有重新运行 59 项资源/安全基线测试或公网探针；0.4 仍未通过，等待再次设计复核。

## 0.4 第二轮回修（2026-12-07）

0.4 仍保持未勾选。本轮只改设计、规格、任务和记录，未修改产品代码。

1. **候选恢复入口**：新增 `GET /api/resources/web/previews`（本人未过期 pending 列表，不含完整正文）与 `GET .../{candidateId}`（重新打开并返回将要保存的完整提取前缀、截断/覆盖/有效期）。导入对话框打开网页模式时先加载 pending 列表，刷新或关闭后可继续查看、确认或取消；容量满时展示同一列表，不再让用户只等过期。
2. **容量原子性**：新增 `web_preview_quotas` 账号串行化行；预览在写事务内 `UPDATE touched_at` 后统计 pending，再插入候选。PostgreSQL 为行锁，SQLite 为写锁串行化；两连接抢最后一个名额只能成功一个。仍不淘汰任何候选。
3. **确认重放生命周期**：confirmed 候选重放先查资源。资源存在则返回当前资源（项目已解除关联也不重建关联）；资源已删除返回 `410 web_preview_resource_deleted`，不创建第二份；跨账号 404。补资源删除、项目解除关联、跨账号测试。
4. **完整前缀审阅**：候选详情返回完整提取前缀，以纯文本渲染，不重新抓取网页、不渲染 HTML。确认使用 candidateId，服务端保存的正是用户查看的候选文本。
5. **清理可观察语义**：清理前，过期/取消候选返回 expired/cancelled；清理后同一请求返回 not found，不再承诺永久可查。confirmed 候选不进入清理。

验证：

```bash
openspec validate web-immersive-reading --strict   # valid
openspec validate --all --strict                   # 40 passed, 0 failed
```

本轮未运行资源/安全基线测试或公网探针；0.4 仍未勾选，等待复核。

## 0.4 复核通过（2026-12-07）

复核确认候选恢复、确认重放和完整正文预览方向。补齐两点后通过：

- 关闭对话框保留未过期候选；只有显式“取消预览”才使候选不可确认。两者都不创建正式资源。
- 首次无 `web_preview_quotas` 行时，两连接并发建行必须冲突安全，不得把唯一冲突变成 500；随后串行计数。

0.4 已勾选，进入第 1 组。

## 第 1 组实施：共享安全传输（2026-12-07）

新增/调整：

- `backend/app/domain/safe_public_policy.py`：URL/凭据/端口校验、公网地址判断、DNS 解析与逐跳重定向目标校验；不可注入。
- `backend/app/domain/public_connection.py`：唯一可注入的字节连接边界 `open_public_connection`。
- `backend/app/domain/safe_public_transport.py`：请求/响应、逐跳重定向、总超时、头部/正文上限、gzip/deflate 有界解压、content-type 门禁。
- `backend/app/domain/safe_public_fetch.py`：保留 PDF/TXT/Markdown 文件门面与既有校验；HTML 明确引导到网页导入。
- `backend/app/domain/web_document.py`：BOM/头部/meta/charset-normalizer 解码、实体/外链 DTD 拒绝、trafilatura 精度提取、空白归一、400,000 字符/5,000 段落截断、来源/哈希/coverage 记录。
- 依赖：`trafilatura>=2.4,<3`、`charset-normalizer>=3.5,<4`（trafilatura 2.4.0，Apache-2.0）。

实现要点：

- 策略层先解析 URL、解析 DNS 并只选择公网地址；连接工厂只收到已校验地址。fake 连接成功不被当作生产 SSRF 链证据。
- 请求只包含 Host、User-Agent、Accept、Accept-Encoding、Connection；不发送 Cookie/认证头，不加载子资源。
- 压缩体与解压后都受上限；拒绝未知编码、损坏流、膨胀炸弹、未完整 gzip 流和尾随数据。
- 正文只作为纯文本输出；脚本/样式/导航不进入正文；JS-only 页面失败；实体/外链 DTD 失败。
- 截断不是抓取失败：保留已提取前缀并记录 `char_limit` / `paragraph_limit`。

验证：

```bash
cd backend
uv run pytest tests/test_safe_public_fetch.py tests/test_public_transport.py \
  tests/test_web_document.py tests/test_learning_path_drafts.py -o addopts= -q
# 36 passed

uv run ruff check app tests                 # All checks passed
uv run ruff format --check app tests        # 172 files already formatted
uv run mypy app                             # 110 source files, no issues
```

全量后端结果见本节下方（运行完成后追加）。

全量后端：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 855 passed, 1 skipped, 1 warning in 667.70s (0:11:07)
```

第 1 组任务 1.1–1.4 已勾选；OpenSpec 仍 strict 通过（8/29）。本轮未改前端、未跑 Playwright/PostgreSQL。

## 第 1 组复核回修：字符集与提取时限（2026-12-07）

复核指出 `decode_html` 在声明编码失败后仍尝试 UTF-8/检测器，可能保存乱码；提取同步执行且无独立时限。已回修：

- 字符集优先级固定为 BOM > HTTP charset > meta charset。
- 声明冲突返回 `html_charset_conflict`；无效标签、声明解码失败、NUL/replacement 返回 `html_undecodable`；不再回落到其他编码。
- 无声明时先严格 UTF-8；失败后检测器只有在唯一候选且 `percent_chaos <= 5` 时可用；多候选/低可靠返回 `html_undecodable`。
- 解码+提取移入两线程执行器，`EXTRACTION_TIMEOUT_SECONDS = 5`，`asyncio.wait_for` 超时返回 `html_extraction_timeout`；事件循环不被同步解析占用。
- 测试覆盖：UTF-8、GB18030、BOM/头部/meta 冲突、无效标签、声明解码失败不回落、随机/短样本低置信、唯一候选检测、提取超时、慢提取不阻塞事件循环。

定向验证：

```bash
cd backend
uv run pytest tests/test_safe_public_fetch.py tests/test_public_transport.py \
  tests/test_web_document.py tests/test_learning_path_drafts.py -o addopts= -q
# 42 passed

uv run ruff check app tests                 # All checks passed
uv run ruff format --check app tests        # 172 files already formatted
uv run mypy app                             # 110 source files, no issues
```

全量后端结果等待本次运行完成后追加；1.4/1.5 在全量通过后再勾选。

全量后端（字符集回修后）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 860 passed, 1 skipped, 1 warning in 697.83s (0:11:37)
```

1.4、1.5 已勾选；OpenSpec strict 通过。第 1 组完成，第 2 组未开始。

## 第 1 组补充：提取准入有界（2026-12-07）

复核指出两线程池只限制运行，不限制提交/排队；超时线程继续占池。补充：

- `MAX_IN_FLIGHT_EXTRACTIONS = 4` + `threading.BoundedSemaphore`；在 HTML 取回**之前**非阻塞领取，因此网络正文和提取任务都受同一准入限制。
- 名额由 worker 的 `finally` 释放，只在 Python 线程真正结束时归还；超时/客户端取消不提前释放。
- `asyncio.shield` 防止取消跳过 worker；超时结果的异常由 done callback 消费，避免未取回异常。
- 无名额返回可重试 `html_extraction_busy`，且不发起网页取回。
- 测试：占满名额、失败取回释放名额、超时后名额仍占用并在线程结束后释放、客户端取消后同样、并发慢提取只一个成功、慢提取不阻塞事件循环；失败/超时均无 `WebDocument` 产生。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_document.py tests/test_public_transport.py \
  tests/test_safe_public_fetch.py tests/test_learning_path_drafts.py -o addopts= -q
# 47 passed

uv run ruff check app tests                 # All checks passed
uv run ruff format --check app tests        # 172 files already formatted
uv run mypy app                             # 110 source files, no issues
```

全量后端结果等待本次运行完成后追加。限制：超时不能强杀 Python 线程；名额会一直占用到线程自然结束，四名额上限同时约束运行与排队。

全量后端（准入补齐后）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 865 passed, 1 skipped, 1 warning in 819.13s (0:13:39)
```

1.6 已勾选；第 1 组完成。限制仍保留：超时/取消不能强杀 Python 线程，名额占用到线程自然结束。

## 第 2 组实施：候选与快照持久化（2026-12-07）

新增：

- `app/models/web_import.py`：`WebImportCandidateRow`、`ResourceWebSnapshotRow`、`WebPreviewQuotaRow`，并注册到 `Base.metadata`。
- 迁移 `0035_web_import`：三张表、候选状态/过期/项目索引、`confirmed_resource_id` 唯一约束；降级仅在无快照且所有候选均为 cancelled 时允许。
- `ResourceRow.snapshot` 关系（`lazy="raise"`）与 `selectinload`；`Resource` 增加只读 `web_snapshot` 元数据（URL、抓取时间、charset、extractor、字符/字节数、截断）。
- 资源删除时通过 ORM cascade 显式删除快照，不依赖 SQLite 外键。

验证：

```bash
cd backend
uv run pytest tests/test_web_snapshot_resource.py tests/test_migrations.py \
  tests/test_resources_api.py tests/test_resource_text.py tests/test_resource_search.py -o addopts= -q
# 88 passed

uv run pytest tests -o addopts= -q
# 868 passed, 1 skipped, 1 warning in 707.09s (0:11:47)

uv run ruff check app tests                 # All checks passed
uv run ruff format --check app tests        # 174 files already formatted
uv run mypy app                             # 111 source files, no issues
```

2.1、2.2 已勾选。第 2 组完成，第 3 组未开始。

## 第 2 组复核回修（2026-12-07）

1. **快照正文延迟加载**：`ResourceWebSnapshotRow.text` 改为 `deferred=True`；`ResourceService.list/get` 只通过 `selectinload` 读取快照元数据，不选正文。新增 SQL 捕获测试，断言资源列表查询包含 `resource_web_snapshots` 元数据与 `text_bytes`，但不含 `resource_web_snapshots.text` 列。阅读/检索将在第 5 组显式加载正文。
2. **迁移降级条件拆开**：新增参数化用例分别覆盖 pending、confirming、confirmed、仅快照、仅 cancelled、无数据；拒绝后断言三张表和原数据仍在；仅 cancelled 与无数据可成功降级到 0034。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_snapshot_resource.py tests/test_migrations.py \
  tests/test_resources_api.py tests/test_resource_text.py tests/test_resource_search.py -o addopts= -q
# 94 passed

uv run ruff check app tests                 # All checks passed
uv run ruff format --check app tests        # 174 files already formatted
uv run mypy app                             # 111 source files, no issues
```

全量后端结果等待本次运行完成后追加。

全量后端（第 2 组回修后）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 874 passed, 1 skipped, 1 warning in 619.57s (0:10:19)
```

2.1、2.2 保持勾选；第 2 组完成，第 3 组未开始。

## 第 3 组实施：网页预览候选（2026-12-07）

新增 `app/domain/web_import.py`、`app/schemas/resources.py` 预览契约与 `/api/resources/web/previews` 路由：

- `POST /web/previews`：安全取回+提取，创建候选；不建资源/关联/活动。
- `GET /web/previews`：本人未过期 pending 列表，无完整正文。
- `GET /web/previews/{id}`：先查元数据与状态，只有 pending 未过期才显式读取 `text`；过期/取消/已确认/确认中返回稳定状态。
- `DELETE /web/previews/{id}`：pending/cancelled 幂等取消，confirmed/confirming 拒绝。
- 容量：`web_preview_quotas` 行作为账号串行化点，先冲突安全建行，再 `UPDATE` 加锁、计数；满 10 个拒绝 `web_preview_capacity_reached`，不淘汰。
- 清理：只删除过期超过 24 小时的非 confirmed 候选；TTL 30 分钟。
- 错误映射：非法/私网/非 HTML/超限/超时/重定向/网络/编码/正文/提取忙/超时等稳定 `web_preview_*` code。
- `create_app` 接受 `web_connection_factory`，生产默认真实连接；业务测试只替换该边界。

测试：

- API：预览→列表（无 text）→详情（完整前缀）→取消→列表空；资源与活动零新增；容量满 409；跨账号列表/详情 404；跨账号项目 404；私网 URL 422；无正文/非 HTML 稳定 code。
- Service：两独立连接并发抢 1 个名额只成功一个；过期候选列表隐藏且详情 410；抓取失败不写候选。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_import_api.py tests/test_web_import_service.py \
  tests/test_web_snapshot_resource.py tests/test_migrations.py -o addopts= -q
# 49 passed
```

全量后端结果等待本次运行完成后追加。第 4 组确认尚未开始。

全量后端（第 3 组）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 880 passed, 1 skipped, 1 warning in 556.50s (0:09:16)
```

3.1–3.3 已勾选；第 3 组完成，第 4 组确认与快照创建未开始。

## 第 3 组复核回修：候选保存并发边界（2026-12-07）

1. **取消改为条件更新**：`UPDATE ... SET status='cancelled' WHERE id=? AND user_id=? AND status='pending'`。未命中时重读最新状态：cancelled 幂等、confirmed 409、confirming 409；不再用先读后写覆盖并发确认。测试覆盖“确认先行”和“取消先行”两种顺序。
2. **保存事务重新锁定项目**：候选插入前按项目删除锁序 `SELECT ... FOR UPDATE` 复核项目；抓取暂停期间删除项目，恢复保存时返回 `web_preview_project_unavailable` 且候选数为 0。测试用暂停的 `fetch_web_document` + 独立连接删除项目。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_import_service.py tests/test_web_import_api.py -o addopts= -q
# 8 passed

uv run ruff check app tests                 # All checks passed
uv run mypy app                             # 112 source files, no issues
```

全量后端结果等待本次运行完成后追加；3.4 在全量通过后勾选。

全量后端（第 3 组回修后）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 882 passed, 1 skipped, 1 warning in 748.38s (0:12:28)
```

3.1–3.4 已勾选；第 3 组完成，第 4 组确认事务未开始。

## 第 4 组实施：确认事务与快照资源（2026-12-07）

新增 `WebImportService.confirm_candidate` 与 `POST /api/resources/web/previews/{id}/confirm`：

- 先按项目锁序锁定并复核项目；条件更新 `WHERE status='pending' AND expires_at>now` 原子领取，claim 期间保持事务。
- 同一事务校验正文 hash、创建资源/快照/项目关联/活动，最后把候选绑定到实际 `resource.id` 并标记 confirmed。
- 重放返回同一资源（200）；资源删除后重放 410 `web_preview_resource_deleted`；项目已解除关联时返回原资源且不重建关联；跨账号 404。
- hash 不匹配 409 且候选回到 pending、零资源。
- `ResourceResponse` 增加 `webSnapshot` 元数据（无正文）；确认响应 201/200 区分新建/重放。

测试：

- 两独立连接并发确认：一个 created，一个 replay，资源/快照各 1。
- 真实 `confirm_candidate` 在 claim 后暂停资源创建，另一连接 `cancel_preview` 等待，确认提交后取消返回 `web_preview_already_confirmed`，资源 1。
- 项目删除事务未提交：确认等待；删除提交后返回 `web_preview_project_unavailable`，资源 0，候选 pending。
- 取消先行、确认先行；hash 不匹配；重新导入同 URL 创建第二个资源并保留旧快照正文。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_import_api.py tests/test_web_import_service.py \
  tests/test_web_snapshot_resource.py tests/test_resources_api.py -o addopts= -q
# 44 passed

uv run ruff check app tests                 # All checks passed
uv run mypy app                             # 112 source files, no issues
```

PostgreSQL 实际行锁未能运行：本机未检测到可用 PostgreSQL 服务，`pg_isready` 不可用/服务未启动；SQLite 结果不能替代 PostgreSQL 行锁结论。全量后端结果等待本次运行完成后追加。

全量后端（第 4 组）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 889 passed, 1 skipped, 1 warning in 709.02s (0:11:49)
```

4.1–4.4 已勾选；第 4 组完成，第 5 组阅读/检索接入未开始。

## 第 4 组复核回修：候选过期与锁等待（2026-12-07）

- `_confirm_once` 在读取候选后不再只用初始 `now`：领取语句使用新的 `claim_now`，领取成功后立即用当前时间重查 `expires_at`；等待锁期间跨过有效期时回滚领取并返回 `410 web_preview_expired`，资源/快照/关联/活动均为 0。
- 领取未命中后的重读也使用当前时间判断过期。
- 已确认候选重放先于 TTL 判断，TTL 过期后仍返回原资源。
- 新测试：独立连接持有写锁，确认在未过期时开始并等待，跨过有效期后释放锁；断言 410、零资源/快照、候选回 pending。另一用例把已确认候选 `expires_at` 改到过去，重放仍返回同一资源。
- PostgreSQL 锁等待未验证：本机无可用 PostgreSQL；SQLite 结果已记录，PostgreSQL 结论保留未验证。

定向验证：

```bash
cd backend
uv run pytest tests/test_web_import_api.py tests/test_web_import_service.py -o addopts= -q
# 17 passed

uv run ruff check app tests                 # All checks passed
uv run mypy app                             # 112 source files, no issues
```

全量后端结果等待本次运行完成后追加；4.5 在全量通过后勾选。

全量后端（第 4 组回修后）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 891 passed, 1 skipped, 1 warning in 703.50s (0:11:43)
```

4.1–4.5 已勾选；第 4 组完成，第 5 组阅读/检索接入未开始。

## 第 5 组实施：阅读、检索与导师接入（2026-12-07）

- `ResourceTextService` 新增 `kind="web"` 与 `WebCoverage`；文件优先，否则显式 `undefer` 读取快照正文；全文与段落共用同一存储文本和 `pN`。
- API 全文增加 `kind="web"` 与 `webCoverage`；原有 PDF `coverage` 不变。
- `ResourceSearchService` 将快照视为可读源：文件计 `file.size_bytes`，快照计保存正文 `text_bytes`；共同受资源数、20 MiB、段落数、结果数限制；缺失快照记为 unreadable。
- 导师 focus 选段从服务端重读快照；引用 quote 与 segment 一致；移出项目后 segment/focus 返回 404；删除资源后 segment/text 404。
- 快速练习对快照保持 `practice_unsupported_format` 422，不创建评估。
- 前端：`Resource` 解析 `webSnapshot`；`ResourceText` 解析 `kind=web`/`webCoverage`；阅读页对网页快照隐藏下载按钮并显示截断提示；资料详情允许有快照的资源进入阅读。

验证：

```bash
cd backend
uv run pytest tests/test_web_snapshot_reading_search.py tests/test_web_snapshot_mentor_focus.py \
  tests/test_resources_api.py tests/test_resource_text.py tests/test_resource_search.py -o addopts= -q
# 57 passed

cd frontend
node scripts/run-tests.mjs run --maxWorkers=2
# 64 files / 1027 tests passed
```

后端全量结果等待运行完成后追加；Playwright 属于第 7 组。

全量后端（第 5 组）：

```bash
cd backend
uv run pytest tests -o addopts= -q
# 897 passed, 1 skipped, 1 warning in 702.75s (0:11:42)
```

前端全量/静态：

```bash
cd frontend
node scripts/run-tests.mjs run --maxWorkers=2   # 64 files / 1027 tests passed
npm run typecheck / npm run lint / npm run build # 通过
```

5.1–5.4 已勾选；第 5 组完成。第 6 组导入界面与展示未开始；Playwright 属于第 7 组。

## 第 6 组实施：网页导入界面（2026-12-07）

- 新增 Web Preview API 客户端与严格解析：create/list/detail/confirm/cancel，覆盖 candidateId、状态、URL、摘录、完整正文、计数、coverage、有效期、resourceId。
- 新增 `WebResourceImportButton`：
  - URL、项目选择（项目内默认当前项目，资料库可留空）、加载/失败提示。
  - 预览标题/域名/摘录/段落数/字符数/有效期/截断。
  - “查看完整提取内容”加载详情纯文本；“保存为资料”“重新获取”“取消预览”。
  - 打开时加载未过期 pending 列表，关闭/刷新后可继续查看/取消；容量满显示同一列表和处理提示。
  - 确认成功后提供“开始阅读”（有项目时）、“打开原网页”（`noopener noreferrer`）和资料入口。
- 阅读页与资料详情显示“网页快照”、来源域名、获取时间与安全外链；网页快照隐藏下载和练习入口。
- 组件测试覆盖预览、完整正文、确认成功、关闭恢复、取消、容量满和失败；详情测试覆盖快照徽标、获取时间、外链 rel 与阅读入口。
- `learning.test.ts` 导出清单与 Workbench mock 同步更新。

验证：

```bash
cd frontend
node scripts/run-tests.mjs run --maxWorkers=2
# 65 files / 1032 tests passed
npm run typecheck / npm run lint / npm run build   # 通过
```

6.1、6.2、6.4 已勾选；6.3 的 390px/桌面浏览器验收留给第 7 组 Playwright。

## 第 7 组实施：全链路回归与文档（2026-12-07）

### 7.1 全量/静态

```bash
cd backend
uv run pytest tests -o addopts= -q
# 897 passed, 1 skipped in 702.75s
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app

cd frontend
node scripts/run-tests.mjs run --maxWorkers=2
# 65 files / 1032 tests passed
npm run typecheck / npm run lint / npm run build
```

### 7.2 Playwright（隔离 8021/5181）

```bash
cd frontend
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/web-import.spec.ts
# 3 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/web-import.spec.ts --repeat-each=2
# 6 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/mentor.spec.ts e2e/mentor-suggestions.spec.ts e2e/web-import.spec.ts
# 19 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/immersive-reading.spec.ts
# 9 passed
```

隔离后端通过 `tests/e2e_web_server.py` 只替换底层连接工厂：URL/DNS/重定向/peer 策略和真实路由仍执行；DNS 定向到公开测试地址，字节连接返回受控 HTML。截图保留在：

- `.scratch/web-immersive-reading/e2e-web-preview.png`
- `.scratch/web-immersive-reading/e2e-web-reading.png`
- `.scratch/web-immersive-reading/e2e-web-capacity.png`
- `.scratch/web-immersive-reading/e2e-web-390.png`

trace 保留在 `frontend/test-results/web-import-*/trace.zip`。

### 7.3 安全/生命周期

- 后端全量包含 SSRF、私网、逐跳重定向、DNS、peer mismatch、超时、gzip 膨胀、charset/JS shell/实体拒绝、截断和提取准入测试。
- 两连接容量/确认、确认-取消交错、项目删除未提交、过期跨锁等待、资源删除/项目解除关联重放均有 SQLite 测试。
- fake 连接成功只证明业务集成，不证明生产公网 SSRF 链；真实公网冒烟未执行（本机 fake-IP DNS）。
- PostgreSQL 未运行：本机无可用实例，网页快照行锁结论保留未验证。

### 7.4 文档与清理

- 更新后端 README 的网页预览/确认端点与快照语义、前端 API README 的网页导入客户端、`docs/PROGRESS.md` 与阶段 3 路线图。
- 停止隔离后端 8021 与前端 5181；清理隔离数据库后，候选/快照/quota/资源/项目/导师会话/凭据/活动计数均为 0。
- `openspec validate --all --strict` 通过（40/40）。

## 第 6/7 组复核回修（2026-12-08）

1. **项目选择与预览一致**：切换项目会清空当前预览；预览卡显示“保存后会关联到：<项目/资料库>”；重新打开候选时项目选择同步为候选所属项目；关闭对话框重置为入口默认项目。测试覆盖 A → B 切换后的清空、保存归属和重新获取。
2. **容量满展示账号级候选**：未完成列表改为账号下全部 pending 候选，而不按当前项目过滤；候选项显示所属项目或“仅保存到资料库”。测试覆盖其他项目与未关联候选占满容量时仍可见。
3. **引用回跳真实点击**：E2E 展开引用后点击 `citation-jump`，断言 `reading-highlight` 的 `data-paragraph-id=p1` 且在视口内；关闭预览后刷新页面再打开，候选仍从服务端恢复。
4. **布尔字段严格解析**：`webSnapshot.truncated`、preview/coverage `truncated`、`webCoverage.truncated`、全文 `truncated` 缺失或非布尔值均抛 `invalid_response`；补预览、资源快照、全文覆盖和 webCoverage 的异常响应测试。

验证：

```bash
cd frontend
node scripts/run-tests.mjs run src/components/resource/WebResourceImportButton.test.tsx --maxWorkers=2
# 6 passed
node scripts/run-tests.mjs run src/api/domain/learning.api.test.ts --maxWorkers=2
# 137 passed
node scripts/run-tests.mjs run --maxWorkers=2
# 65 files / 1036 tests passed
npm run typecheck / npm run lint / npm run build   # 通过

OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/web-import.spec.ts --repeat-each=2
# 6 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/mentor.spec.ts \
  e2e/mentor-suggestions.spec.ts e2e/web-import.spec.ts e2e/immersive-reading.spec.ts
# 28 passed
OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/web-import.spec.ts --trace=on
# 3 passed，trace 已更新
```

截图已更新：`e2e-web-preview.png`、`e2e-web-reading.png`、`e2e-web-capacity.png`、`e2e-web-390.png`；trace 位于 `frontend/test-results/web-import-*/trace.zip`。

本轮仍未归档、未提交；PostgreSQL、真实公网抓取和真实模型表述质量仍未验证。

## 归档（2026-12-08）

```bash
openspec archive web-immersive-reading --yes
# archived as 2026-12-08-web-immersive-reading
# +18 added, ~1 modified across web-resource-import/resource-reading/mentor-project-resource-search
openspec validate --all --strict
# 40 passed, 0 failed（37 主规格 + 3 进行中变更）
```

隔离服务 8021/5181 已停止；隔离数据库清空后候选、快照、quota、资源、项目、导师会话、凭据、活动均为 0。
