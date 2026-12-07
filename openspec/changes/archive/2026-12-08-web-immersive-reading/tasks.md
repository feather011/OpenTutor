# Tasks

## 0. 设计与可行性门禁

- [x] 0.1 审计资源模型、`ResourceTextService`、`ResourceSearchService`、安全取回、阅读页、引用核验与项目检索入口；把事实、缺口和迁移 head 写入 `design.md`。验证：设计 Context 中的文件/行为与仓库一致。
- [x] 0.2 做安全取回与正文提取可行性验证：受控 HTML 下的标题/正文提取、脚本/导航剔除、JS-only 空页、gzip 膨胀上限、charset 回退、重定向循环。验证：`.scratch/web-immersive-reading/feasibility.py` 实际运行并记录结果。
- [x] 0.3 创建独立 OpenSpec 变更 `web-immersive-reading` 的 proposal/spec/design/tasks，并运行 `openspec validate web-immersive-reading --strict`。验证：strict 通过。
- [x] 0.4 用户/Codex 复核 proposal、spec、design 与任务拆分，确认安全边界、快照语义、候选生命周期和范围。**复核通过前不修改产品代码，也不开始第 1 组。**（2026-12-07 复核通过；关闭与显式取消语义已拆分，首次 quota 行并发场景已补。）

## 1. 共享安全传输

- [x] 1.1 抽出安全策略层与连接边界：URL 校验、DNS 选择、逐跳重定向与 peer 校验不可注入；只有底层 `connect(validated_url, address)` 是测试 seam。保留 `fetch_public_file` 现有公开契约。验证：`tests/test_safe_public_fetch.py` 通过，PDF/TXT/Markdown 行为不变，策略测试不经过 fake 连接。
- [x] 1.2 在共享层增加 gzip/deflate 有界解压：压缩体与解压后都受 10 MiB 限制，未知编码/损坏流/膨胀炸弹拒绝；补单元测试并回归既有文件下载。
- [x] 1.3 增加 HTML/XHTML 文档取回：仅接受声明为 HTML 的内容类型，不发送 Cookie/认证头、不抓子资源。业务集成测试只替换底层连接，URL/DNS/重定向/peer 策略仍执行；另用真实策略 + 受控 DNS/响应验证生产安全链，不能把 fake 连接成功当作 SSRF 链已验证。验证：正常、私网重定向、DNS 非公网、超时、非 HTML、超大与不完整响应。
- [x] 1.4 实现正文提取：实体/外链 DTD 拒绝、trafilatura 精度模式、空白归一与固定切段；记录提取器版本。区分网络/解压硬失败与 400,000 字符/5,000 段落提取截断。验证：中文文章、脚本/导航注入、JS shell、空正文、字符截断、段落截断夹具。
- [x] 1.5 严格字符集与提取时限：BOM > HTTP charset > meta charset；冲突、无效标签、声明解码失败直接 `html_undecodable`/`html_charset_conflict`，不回落 UTF-8/检测器；无声明时仅严格 UTF-8 或唯一低 chaos 检测候选可用。解码+提取在线程池执行并受独立 deadline 限制，超时返回 `html_extraction_timeout` 且不产生候选。验证：BOM/头部/meta 冲突、无效声明、声明解码失败、随机/短样本低置信、唯一候选 GB18030、提取超时；确认事件循环不被同步提取阻塞。
- [x] 1.6 提取准入有界：固定数量 slot 覆盖运行与排队，线程结束前持续占用；超时/客户端取消不提前释放；无 slot 返回可重试 `html_extraction_busy`。验证：占满 slot、超时、取消、线程结束后释放、并发慢提取，确认失败不产生候选内容。

## 2. 候选与快照持久化

- [x] 2.1 新增 `web_import_candidates`、`resource_web_snapshots`、`web_preview_quotas` 模型及 `0035` 迁移；候选含状态/TTL/哈希/`text_bytes`/覆盖信息，快照与资源一对一且显式删除，quota 行用于账号级容量串行化。验证：迁移升级；无数据可降级；仅 cancelled 候选可降级；任何快照或 pending/confirming/confirmed 候选都拒绝降级；完整迁移链。
- [x] 2.2 扩展资源领域对象与删除路径：加载可选快照元数据，快照正文列延迟加载，资源列表/详情只读元数据；不在正式资源列表暴露候选；删除资源时显式删除快照且不依赖 SQLite 外键。验证：SQL 查询断言列表不选 `text`，资源 CRUD/删除测试与快照清理测试。

## 3. 预览候选

- [x] 3.1 实现预览服务：调用共享 HTML 传输、提取并创建候选；校验账号/可选项目归属、30 分钟 TTL；用 `web_preview_quotas` 行串行化账号后计数，原子执行每账号 10 个可确认 pending 上限。首次使用无 quota 行时用冲突安全的插入/忽略并发建行，唯一冲突不得变成 500；容量满时拒绝新预览并返回 pending 列表提示；清理只删除过期超过 24 小时的候选，不淘汰仍可确认的预览。验证：预览后资源/关联/活动零新增，跨账号/跨项目 404，过期/取消不可确认，两连接并发抢最后一个名额只成功一个，首次建行并发不报 500，容量满拒绝且既有候选保留。
- [x] 3.2 增加 `POST /api/resources/web/previews`、`GET /api/resources/web/previews`、`GET .../{candidateId}` 与 `DELETE .../{candidateId}` 契约：列表仅返回本人未过期 pending、无完整正文；详情返回将要保存的完整提取前缀/截断/覆盖/有效期且不重新抓取；取消 pending 幂等、confirmed 返回 409。验证：API 测试覆盖关闭后恢复、完整前缀、过期/清理前后错误、跨账号、无项目预览。
- [x] 3.3 为失败路径补齐稳定错误语义：非法/凭据 URL、私网、非 HTML、超大、超时、重定向、无正文、不可解码、容量满；任何失败不写正式记录。验证：HTTP 测试逐项断言 code 与零写入。
- [x] 3.4 补齐候选保存并发边界：取消改为 `WHERE status='pending'` 条件更新，未命中时重读并区分 cancelled/confirmed/confirming；候选保存事务按项目删除锁序重新锁定/校验项目，删除先行时不新增候选。验证：两连接确认先行/取消先行，抓取暂停→删除项目→恢复保存。

## 4. 确认与不可变快照

- [x] 4.1 实现确认事务：先按现有项目锁序锁定并复核项目，再用条件更新 `WHERE status='pending'` 原子领取候选；同一事务创建资源/快照/关联/活动并标记 confirmed；不使用 `SELECT ... FOR UPDATE` 冒充 SQLite 行锁。验证：哈希不匹配、过期、项目删除、失败回滚后候选仍可重试，无孤儿。
- [x] 4.2 实现重复/并发确认：两个独立数据库连接确认同一候选时最多一个资源；未领取方等待后返回同一资源或可重试 `409`，严禁创建第二个资源；唯一约束冲突回滚后重读；SQLite 读事务升级失败时整体事务有界重试。验证：SQLite 两连接覆盖“先提交”“先回滚”“持锁未提交”和读升级失败；有真实 PostgreSQL 时单独运行并单独记录结果。另测删除先行、确认先行与删除未提交的项目删除交错。
- [x] 4.3 增加 `POST /api/resources/web/previews/{candidateId}/confirm` 与资源响应中的快照元数据；确认成功回 `201`，重放回 `200`。重放先检查 confirmed 资源：存在则返回当前资源（项目已解除关联也不重建关联）；已删除则返回 `410 web_preview_resource_deleted` 且不创建第二份；跨账号 404。验证：API 测试检查同一资源、无 `resource_files`、source URL/域名/快照元数据、删除/解除关联/跨账号重放。
- [x] 4.4 验证重新导入语义：页面变化后再次预览确认创建新资源，旧快照与旧引用不变；不提供原地刷新接口。验证：领域/API 测试比较两个资源 ID 与各自文本。
- [x] 4.5 修复候选过期与锁等待竞态：领取后按当前时间重查 TTL，过期则回滚领取并返回 `410 web_preview_expired`；已确认候选重放不受 TTL 影响。验证：两独立连接下确认等待锁跨过有效期，释放后无资源/快照/关联/活动；confirmed 候选 TTL 过期后重放仍返回原资源。SQLite/PostgreSQL 分别记录，无 PostgreSQL 时保留未验证。

## 5. 阅读、检索与导师复用

- [x] 5.1 扩展 `ResourceTextService`：文件优先、否则读取快照文本；新增 `kind="web"` 与 `WebCoverage`，全文和段落接口使用同一存储文本与 `pN` 规则。验证：全文/段落文本一致，缺失快照返回稳定 unreadable，跨账号/项目 404。
- [x] 5.2 扩展 `ResourceSearchService`：快照作为可读文本源参与项目/已选检索；文件计 `file.size_bytes`，快照计保存正文的 UTF-8 `text_bytes`，两者共享 20 MiB、资源数、段落数与结果上限；缺失快照记为 unreadable；不读取实时网页。验证：混合文件/快照命中、跨项目/账号隔离、字节/段落截断、引用 ID/quote。
- [x] 5.3 回归导师 focus、引用展开与引用跳转：选段只发送服务端重读的快照段落，quote 不一致不跳转，快照删除/解除关联后不可用。验证：mentor API/阅读组件定向测试。
- [x] 5.4 明确网页快照本期不出题：阅读页隐藏快题目入口，API 保持 `practice_unsupported_format` 语义；在设计与 README 记录。验证：前端组件测试与 API 回归。

## 6. 前端导入与阅读呈现

- [x] 6.1 增加前端预览/候选列表/详情/确认/取消 API 类型与严格解析：candidateId、标题、域名、摘录、完整前缀、计数、覆盖、有效期、快照元数据、`webCoverage`；缺失或错型直接报错。验证：API 客户端解析测试。
- [x] 6.2 在资料导入入口增加“添加网页”模式：URL 输入、项目选择（项目内默认当前项目，资料库可留空）、加载/失败/空/截断、预览、确认、重新获取、取消、成功后的“开始阅读/打开原网页”。打开网页模式时列出未过期 pending 预览，可继续查看/确认/取消；容量满时显示同一列表；详情可展开完整提取前缀纯文本。验证：组件测试覆盖全部状态、关闭后恢复、完整前缀、容量恢复与重复点击。
- [x] 6.3 阅读页呈现网页快照：标题/域名/获取时间/外链、截断提示，隐藏原文件下载与出题；390px 无横向溢出。验证：组件测试 + 浏览器验收。
- [x] 6.4 资料详情与阅读外链使用 `rel="noopener noreferrer"`，明确“网页快照”身份；不把快照称为实时网页或原件。验证：组件断言与人工可读文案检查。

## 7. 集成验收与文档

- [x] 7.1 后端全量 `pytest`、`ruff check`、`ruff format --check`、`mypy app`；前端全量测试、typecheck、lint、build。验证：记录实际命令与结果。
- [x] 7.2 隔离后端/前端 + 只替换底层连接工厂跑 Playwright：桌面与 390px 的关闭/重开预览、完整前缀、容量恢复、预览→取消→确认→阅读→选段提问→引用跳回、失败重试、刷新恢复；截图与 trace 保留。验证：E2E 通过，无外部网络请求，且测试未替换整段安全策略。
- [x] 7.3 运行安全与生命周期回归：真实策略下的 SSRF/私网/重定向/DNS rebinding/peer mismatch/超时/压缩膨胀/错误 charset/JS shell/脚本注入/超限/截断；fake 连接下的业务集成；两连接并发容量与确认、资源删除/项目解除关联后的重放、清理前后错误语义。明确记录“fake 成功不等于生产 SSRF 链已验证”。验证：定向套件、项目删除与确认并发、零残留检查。
- [x] 7.4 更新后端 README、前端 API 文档、`docs/PROGRESS.md`、路线图与 `.scratch/web-immersive-reading/verification-log.md`；记录真实网络冒烟因 fake-IP DNS 不可用、PostgreSQL 未运行等限制。验证：文档命令可复跑，`openspec validate --all --strict` 通过。

## Workflow follow-up

- 只有 0.4 设计复核明确通过后，才从第 1 组开始实现；实现按组落地，每组先跑本组验证再进入下一组。
- 完成后归档 `web-immersive-reading`，归档后再次运行 `openspec validate --all --strict`。
- 本地提交按逻辑切片创建；不 push、不 merge、不 reset、不清理既有未提交的检索评测资产。
