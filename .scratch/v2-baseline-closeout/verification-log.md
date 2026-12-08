# 阶段 0 验证记录

## 2026-12-08 — CI 前置收口：DNS 替身作用范围与 0035 迁移格式

基线：分支 `chore/closeout-2026-12-06`，起点 HEAD `a91c7aa`。

### 变更范围

1. `backend/tests/public_dns_double.py`（新增）
   - DNS 替身只接管 `example.org` / `example.com`，其余主机转发给安装前的
     `BaseEventLoop.getaddrinfo`。
   - `public_web_dns()` 使用 `monkeypatch.context()`，上下文退出即恢复。
2. `backend/tests/test_web_import_service.py`
   - 原先 `monkeypatch.setattr` 会持续到用例结束；现仅在 preview 阶段进入
     `public_web_dns()`，confirm / cancel / 锁等待阶段不再持有 DNS 替身。
   - 并发断言（容量竞争、重复确认、确认与取消互斥、跨 TTL 锁等待）未改动。
3. `backend/tests/test_web_import_api.py`
   - 移除 fixture 级别的整用例 DNS 替身；`_preview()` 及直接发起 preview 的请求
     在 `public_web_dns()` 内执行。
4. `backend/tests/e2e_web_server.py`
   - 保留进程级安装，但改为按主机分流，非预览主机不再解析到 `93.184.216.34`。
5. `backend/tests/test_public_dns_double.py`（新增）
   - 回归：白名单主机返回 `PUBLIC_TEST_IP`；`db.internal` 转发给前一个解析器；
     上下文退出后恢复原解析器。
6. `backend/alembic/versions/0035_web_import.py`
   - 仅 `ruff format` 结果：两处被多余换行包裹的调用合并为单行，无语义变化。

### 实际执行的命令与结果

在 `D:\OpenTutor\backend` 下执行：

| 命令 | 结果 |
| --- | --- |
| `uv run ruff check .` | 通过（All checks passed） |
| `uv run ruff format --check .` | 通过（219 files already formatted） |
| `uv run mypy app tests` | 通过（no issues found in 182 source files） |
| `uv run pytest tests/test_public_dns_double.py tests/test_web_import_api.py tests/test_web_import_service.py -q` | 18 passed |
| `uv run pytest tests/test_public_transport.py tests/test_safe_public_fetch.py tests/test_web_document.py tests/test_web_snapshot_mentor_focus.py tests/test_web_snapshot_resource.py tests/test_web_snapshot_reading_search.py -q` | 42 passed |
| `uv run pytest` | 898 passed, 1 skipped, 1 warning（819.83s） |
| `uv run python -c "from tests import e2e_web_server; ..."` | 模块可导入，应用类型 FastAPI |

### 限制与未验证项

- 本机全量测试使用隔离 SQLite；未在真实 PostgreSQL 实例上执行。主机分流与
  `public_web_dns()` 的委托行为由 `test_public_dns_double.py` 用替身解析器验证，
  但不等于 PG 端到端验证。
- 未重新运行 Playwright 浏览器用例；`e2e_web_server.py` 仅做导入冒烟。
- 未 push / merge / 归档。

### Codex 独立复核（2026-12-08）

- 对提交 `c3684c4` 核对迁移 diff：两处仅换行格式变化；DNS 测试双替身按域名分流，并验证非网页域名委托原解析器和退出后恢复。
- 直接复跑 `uv run mypy app tests`：182 个文件通过；`uv run ruff check .` 与 `uv run ruff format --check .`：通过；`uv run pytest tests/test_public_dns_double.py -o addopts= -q`：1 passed。
- 全量 898 passed / 1 skipped 为上述 Claude Code 原始进程结果，本次未重复全量。真实 PostgreSQL 与修改后的 Playwright 浏览器链路仍未验证。

### Codex 独立浏览器复验（2026-12-08）

- 新建临时 SQLite 数据库 `C:/Users/ffff1/AppData/Local/Temp/opentutor-v2-codex-web-e2e.db`，迁移到 `0035`，只创建测试账号；隔离后端 18021 使用 `tests.e2e_web_server:app` 与 Fake Runtime，隔离前端 15181 指向该后端。
- 为避免覆盖原截图，临时复制 `frontend/e2e/web-import.spec.ts`，仅替换四个截图输出路径，其他测试内容不变；指定独立 Playwright 输出目录。命令：`OT_E2E_BASE_URL=http://127.0.0.1:15181 npx playwright test e2e/codex-web-isolated.spec.ts --output <独立临时目录> --reporter=list`，结果 **3 passed (18.2s)**。
- 覆盖网页预览、完整正文、确认、阅读、选段引用跳转、刷新恢复、取消、容量与 390px 布局。测试使用假模型与受控 HTML，不代表真实 Provider、真实公网或 PostgreSQL 验证。
- 测试结束已停止本次隔离服务并核对端口不再监听；临时 spec 在比对内容后删除。原截图未覆盖；本次截图保存在 `C:/Users/ffff1/AppData/Local/Temp/opentutor-v2-web-e2e-output/`，隔离数据库保留在上述临时路径。

### Codex 独立 PostgreSQL 定向探针（2026-12-08）

- 使用本次创建的一次性 `postgres:18` 容器，实际服务端为 PostgreSQL 18.7；测试 fixture 为每个用例创建唯一数据库、迁移至 `0035`，断言 `SELECT version()` 和 `current_database()`。绝未使用已有项目数据库。
- 将当前 `test_web_import_service.py` 临时复制到独立 pytest 子目录，由该子目录的 conftest 覆盖父目录的 SQLite fixture；运行容量竞争、同一候选并发确认、确认持锁时取消等待三项：**3 passed**。
- 增加临时探针：独立 PostgreSQL 连接持有候选行更新锁，第二连接开始确认后断言仍在等待；候选跨 TTL 后释放锁，得到 `web_preview_expired`，资源与快照计数为 0、候选仍为 pending：**1 passed**。该无项目场景不代表项目锁或所有活动/关联的覆盖。
- 原始探针和 fixture 保存为同目录 `pg-ttl-probe.py`、`pg-probe-conftest.py`。它们需恢复到 `backend/tests/codex_pg_probe/`，并复制 HEAD 的 `test_web_import_service.py` 为 `test_web_import_pg_probe.py`、创建空 `__init__.py` 才能复跑；当前只是临时验证产物，尚未成为正式回归测试。
- 测试后确认没有 `codex_web_` 临时数据库，删除本次唯一创建的容器及临时 pytest 目录；未触碰其他容器。项目删除先行/后行、持锁回滚、活动/关联全量清理及 PG 全量后端仍未验证。前三项主要复用原测试的并发断言，不能代替完整竞争矩阵。

### Codex PostgreSQL 项目删除竞争补充（2026-12-08）

- 使用新建的一次性 PostgreSQL 18 容器和每例独立迁移数据库，真实调用 `ProjectService.delete_project` 与 `WebImportService.confirm_candidate`；临时探针 `pg-project-races-probe.py` 保留在本目录，复跑需与上面的 PG fixture 和复制的原测试辅助文件一起放回临时 pytest 子目录。
- 三种顺序均通过：删除提交后确认失败；确认提交后删除项目、资源和快照保留且项目关联移除；连接一持有项目行锁，连接二确认保持等待，连接一调用项目删除服务并提交后，连接二返回项目不可用。
- 断言资源、快照、项目关联、资源类活动计数与候选状态：删除先行/持锁删除时分别为 0、0、0、0、pending；确认先行后删除分别为 1、1、0、1、confirmed。结果：**3 passed, 1 warning**。
- 这覆盖真实领域服务的删除提交路径，不覆盖持锁回滚后确认、所有候选/活动删除策略或 PostgreSQL 全量后端。执行后确认探针数据库全部清理，移除本次容器和临时测试目录；其他容器未动。上述上一节的“项目删除未验证”是该节运行时的历史状态，以本节为最新补充。

### Codex PostgreSQL 持锁回滚补充（2026-12-08）

- 新建一次性 PostgreSQL 18 容器，复用每例新建数据库和实际迁移的隔离 fixture；第一条确认在领取候选后、创建资源前通过测试替身暂停并注入失败，第二条独立连接先被证实等待，再释放第一条让其回滚。
- 第二条为确认时：返回新确认结果，资源/快照/项目关联/资源类活动各 1，候选 confirmed；第二条为取消时：取消成功，上述各 0，候选 cancelled。**2 passed, 1 warning**。
- 探针保存为本目录 `pg-rollback-probe.py`，复跑需要前述临时 pytest fixture、复制原网页导入测试辅助文件和空 `__init__.py`；尚非正式测试。容器和临时数据库/测试目录已清理。此结果覆盖注入失败回滚与两种等待操作，不代表所有回滚点或 PostgreSQL 全量测试均已验证。

### Codex PostgreSQL API 重放补充（2026-12-08）

- 新建一次性 PostgreSQL 18 容器，将当前 `tests/test_web_import_api.py` 临时复制到 pytest 子目录，使用前述 PG fixture 为每个用例创建真实 PostgreSQL 独立迁移库；不修改原测试。
- 三个既有 API 测试 **3 passed, 1 warning**：确认首次 201、重放 200、跨账号确认 404、删除资源后重放 410；资源移出项目后重放仍返回同一资源且不重建关联；容量满与跨账号候选隔离。
- 这些用例使用受控网页数据与开发身份，不验证真实公网或真实用户登录；它们是既有用例在 PostgreSQL 上的定向运行，不是 PostgreSQL 全量回归。数据库、容器和临时测试目录已清理；其他容器未动。

### Codex PostgreSQL 三方确认/删除竞争（2026-12-08，发现失败）

- 一次性 PostgreSQL 18、独立迁移数据库；第一条确认领取候选后暂停资源创建并持有项目锁，随后启动项目删除并通过 `pg_blocking_pids` 确认其等待，再启动同候选第二条确认并确认其等待。释放第一条后，第一条确认成功，删除随后提交，第二条确认返回 `web_preview_project_unavailable`。
- 测试核实候选为 confirmed、资源和快照各 1、项目关联 0；然而第二条并发确认没有返回已有资源或可重试状态，违反 `web-resource-import` 中并发重复确认返回同一资源或可重试状态的要求。相同独立运行 **2 次，2 次失败**，不能计为通过。
- 根因路径：`_confirm_once` 先读取到未提交变更前的 pending，在 `_lock_project` 等待；锁释放时项目已被删除，直接返回项目不可用，没有重新读取已经 confirmed 的候选。建议在项目不可用分支重读本人候选：仅当它已 confirmed 时走现有资源存续重放；若仍 pending 则保留原 404。实现需由 Claude Code 在用户可见会话中评审并覆盖资源删除、账号隔离与锁等待。
- 前端 `WebResourceImportButton.confirmActive` 接收失败时保留当前预览并显示错误，因此受影响的重复请求可能提示用户项目不可用，尽管首次确认已保存了资料；再次请求通常会走已确认重放。若用户据错误提示重新获取并确认，可能产生用户主动创建的另一份资料。以上是基于代码的影响分析，未新增浏览器复现。
- 实现提示：`row` 已先载入 SQLAlchemy Session；修复时应确保重读取得数据库当前状态，而不是无刷新地复用 identity map 中的旧对象。恢复重放前仍需检查资源存在和所属账号；对仍未确认的候选保留项目删除失败语义。
- 临时探针保存为 `pg-confirm-delete-replay-probe.py`；复跑使用同目录 PG fixture、复制的 `test_web_import_service.py` 与空 `__init__.py`。该探针尚未进入正式回归套件。已清理本次容器、数据库和临时 pytest 目录；未修改产品代码。

### Codex SQLite 同状态交错复现（2026-12-08，发现失败）

- 使用现有隔离 SQLite 迁移 fixture，测试事件人为暂停第二次确认在首次读取 pending 之后、执行项目校验之前；第一次确认提交、真实项目删除服务提交后，再放行第二次确认。
- 最终 confirmed 候选、资源/快照各 1、项目关联 0；第二次请求仍返回 `web_preview_project_unavailable`，期望返回既有资源的断言失败（**1 failed**）。该受控调度验证同一状态交错在 SQLite 可触发，不声称事件暂停等同于 SQLite 行锁或自然调度概率。
- 临时探针保存为 `sqlite-confirm-delete-replay-probe.py`；复跑可将其放入 `backend/tests/` 下临时子目录，使用原有测试 fixture。已删除本次临时测试目录；尚未加入正式测试，未修改产品代码。

### Codex PostgreSQL 容量锁等待跨过期（2026-12-08，发现失败）

- 一次性 PostgreSQL 18、每次独立迁移数据库；将容量上限在测试中设为 1，已有一个即将过期的 pending。连接一持有该账号 quota 行锁，连接二开始创建预览；通过 `pg_blocking_pids` 确认连接二实际等待，待旧候选过期后释放锁。
- 预期新预览获得空出的名额；实际返回 `web_preview_capacity_reached`。锁释放后以新请求重试可成功，说明不是持续容量满。独立运行两次均在该断言处失败；没有发现正式资源创建或删除。
- `_store_candidate_once` 在取得 quota 锁前计算 `now`，锁后计数仍用旧时间，导致等待期间过期的候选仍计入容量；同一旧时间也用于新候选 `created_at`/`expires_at`。建议在持有 quota 锁后重新取时钟，统一用于清理、容量计数和新候选有效期，同时保留限额原子性；具体修复交用户可见 Claude Code 会话。
- `pg-quota-expiry-probe.py` 为临时探针，复跑方式同上文 PG fixture；尚未纳入正式回归。测试后移除本次临时库、容器和测试目录；未修改产品代码。

### Codex 网页候选列表失败状态复现（2026-12-08）

- `WebResourceImportButton` 使用 `previews.data ?? []`，显示列表时检查 `isLoading`，但不检查 `isError`；无缓存时列表请求失败会错误显示“没有未完成的网页预览”。可能让用户以为已有候选不存在，尤其不利于容量满后的恢复。
- 临时复制现有组件测试并追加一项模拟 `useWebPreviews` 返回 `isError: true`、无数据的断言；运行 `node scripts/run-tests.mjs run src/components/resource/codex-web-list-error.test.tsx --maxWorkers=2`，**6 passed, 1 failed，exit 1**；失败项确认页面错误显示空列表。原测试未修改，临时文件已移除，探针保存在 `web-list-error-probe.test.tsx`。
- 建议显示明确的列表加载失败状态并提供重试，空列表只用于成功且确无候选；有缓存的重新获取失败需明确提示数据可能过期。具体修复与正式测试由用户可见 Claude Code 会话处理。本次未执行真实网络故障浏览器测试。

### Codex 真实公网抓取环境复核（2026-12-08）

- 系统 DNS 查询 `www.python.org` 和 `www.iana.org` 分别返回 `198.18.2.253` 和 `198.18.1.67`；这些是当前环境的非公网 fake-IP。
- 以生产默认连接工厂直接调用 `fetch_web_document` 请求 `https://www.python.org/` 和 `https://www.iana.org/`，均被安全策略以 `private_address` 拒绝；没有修改解析、代理或策略。
- 此结果证明本机依现有策略未能完成真实公网抓取，不证明真实网页提取可用或不可用。需要在 DNS 与网络可达的合适环境复测。

## 2026-12-08 — 本批修复与验证（用户可见 Claude Code 会话）

基线：分支 `chore/closeout-2026-12-06`，起点 HEAD `c3684c4`。未 reset、未清理未跟踪资料、未 push/merge。

### 变更范围

1. `backend/app/domain/web_import.py`
   - `_confirm_once`：项目锁返回不可用时先 `rollback()`，以
     `populate_existing=True` 重读本人候选；已 confirmed 走 `_replay_confirmed`
     （资源存在性/归属仍校验，资源已删除返回 410 `web_preview_resource_deleted`，
     跨账号 404），已 cancelled 返回 410，仍 pending 保持 404
     `web_preview_project_unavailable`。不重建项目关联、不创建第二份资源。
   - `_store_candidate_once`：取得 quota 行锁后重新取 `locked_at`，统一用于过期清理、
     pending 容量计数和新候选 `created_at`/`expires_at`，避免锁等待跨 TTL 误报容量满。
2. `backend/tests/test_web_import_service.py`（+2）
   - `test_duplicate_confirm_after_project_delete_replays_confirmed_resource`：
     事件控制第二次确认停在项目锁前，首次确认提交、项目删除提交后，第二次返回同一
     `ConfirmResult`；候选 confirmed，资源/快照各 1，项目关联 0。
   - `test_quota_wait_crossing_candidate_expiry_rechecks_after_lock`：旧候选等待期间
     过期，新预览在锁释放后成功，新 ID、新有效期，旧候选保持过期。
3. `backend/tests/test_web_import_postgres.py`（新增正式定向测试）
   - 每例创建唯一数据库并 Alembic 迁移到 head，断言 `current_database()` 与
     `SELECT version()` 为 PostgreSQL；用 `pg_blocking_pids` 证明独立连接真实等待；
     覆盖确认/项目删除重放与 quota 跨 TTL 两项。
4. `frontend/src/components/resource/WebResourceImportButton.tsx`
   - `previews.isError && !previews.data`：显示 `web-preview-list-error` 与重试按钮，
     不再显示“没有未完成的网页预览”。
   - `previews.isError && previews.data`：显示 `web-preview-list-stale`，保留缓存列表并
     提示可能不是最新；仅成功且无数据才显示空列表。
5. `frontend/src/components/resource/WebResourceImportButton.test.tsx`（+2）覆盖上述两态。
6. OpenSpec：修正 `mentor-workspace-consolidation` delta 后归档；主规格同步更新
   `mentor-workspace`（+2、~1、-1）、`learning-navigation`（~2）、`mentor-session`（~2）、
   `mentor-answer-scope`（+2）；两个已取消 Lab 变更保持 active，未合并、未归档。

### 实际执行的命令与结果

后端（`D:\OpenTutor\backend`）：

| 命令 | 结果 |
| --- | --- |
| `uv run ruff check .` | 通过（All checks passed） |
| `uv run ruff format --check .` | 通过（220 files already formatted） |
| `uv run mypy app tests` | 通过（no issues found in 183 source files） |
| `uv run pytest tests/test_web_import_service.py tests/test_web_import_api.py -q -p no:cacheprovider` | 19 passed（exit 0） |
| `uv run pytest tests -q -p no:cacheprovider` | 903 collected，900 passed，3 skipped（exit 0；SQLite，1 项既有条件跳过 + 2 项 PG 定向因无 `OT_TEST_POSTGRES_URL` 跳过） |
| `OT_TEST_POSTGRES_URL=postgresql://opentutor_probe:***@127.0.0.1:15439/postgres uv run pytest tests/test_web_import_postgres.py -q -p no:cacheprovider` | 2 passed（真实 PostgreSQL 18，临时容器，每例独立迁移库） |

补充活动断言后复跑：`uv run pytest tests/test_web_import_service.py` → 14 passed；
PostgreSQL 两项在重建的同一临时容器上 → 2 passed（容器随后再次删除）。全量 903/900/3
在补充断言前执行，生产代码与断言后一致，受影响的两个文件已单独复跑。

前端（`D:\OpenTutor\frontend`）：

| 命令 | 结果 |
| --- | --- |
| `node scripts/run-tests.mjs run --maxWorkers=2` | 65 files / 1038 tests passed（exit 0） |
| `npm run typecheck` | 通过 |
| `npm run lint` | 通过 |
| `npm run build` | 通过（仅既有 >500 kB chunk 警告） |

OpenSpec（`D:\OpenTutor`）：

| 命令 | 结果 |
| --- | --- |
| `openspec validate --all --strict` | 39 passed，0 failed（37 主规格 + 2 个已取消 Lab 变更） |

Playwright（隔离环境）：

- 临时 SQLite 数据库迁移到 `0035`，只创建 `bob`/`demo` 测试账号；后端 8021 使用
  `tests.e2e_web_server:app` + `OT_MENTOR_FAKE_RUNTIME=true` + 受控网页连接，前端 5181
  指向该后端（hybrid 领域含 projects/resources/.../mentorSessions）。
- `OT_E2E_BASE_URL=http://127.0.0.1:5181 npx playwright test e2e/web-import.spec.ts --reporter=list`
  → **3 passed (17.1s)**，覆盖预览、完整正文、确认、阅读、选段引用跳转、刷新恢复、取消、
  容量满、重新导入保留旧快照与 390px 布局。
- 测试后停止本次后端/前端进程，确认 8021/5181 不再监听；删除临时 SQLite 数据库。

### PostgreSQL 环境与清理

- 本次创建一次性 `postgres:18` 容器 `opentutor-v2-pg-verify`（127.0.0.1:15439），
  fixture 每例创建唯一 `opentutor_test_<hex>` 数据库并在结束时 `DROP ... WITH (FORCE)`。
- 断言实际连接为 PostgreSQL（`version()` 含 PostgreSQL、`current_database()` 匹配），
  并通过 `pg_blocking_pids` 证明删除/重复确认与 quota 等待是独立连接真实阻塞，而非
  仅事件调度。确认重放用例还断言资源、快照、项目关联与资源类活动结果
  （1/1/0/1；活动保留原项目 id），quota 用例断言旧候选过期、新候选 ID 与有效期。
- 运行后确认无 `opentutor_test_%` 残留库；已删除本次容器，`docker ps -a` 无其他
  opentutor 容器。

### 限制与未验证项

- 全量后端仍只在 SQLite 运行；PostgreSQL 仅上述 2 项定向，不是 PG 全量兼容证明。
- 未在真实公网抓取：本机 DNS 返回 fake-IP，生产策略按 `private_address` 拒绝；
  未修改策略或解析，真实公网提取质量仍未验证。
- 真实 Provider（模型）未联调；导师与出题仍使用 Fake Runtime。
- 前端候选列表失败态由组件测试覆盖，未在浏览器中注入真实网络故障。
- 两个已取消 Lab 变更保持 active 作为历史材料，未计入已交付能力。

## 2026-12-08 — 独立复核收尾：工具活动摘要规格与空缓存失败态

基线：HEAD `827fbc1`。

### 变更范围

1. `openspec/specs/mentor-workspace/spec.md` 与对应归档 delta
   - Tool activity requirement 改为：折叠摘要显示工具调用次数与是否失败，不列具体工具；
     展开显示友好名称、状态、安全输入/结果摘要、时长与失败。
   - 场景同步；保留“原始工具输入/结果 JSON、Provider 错误与秘密不得原样展示”。
   - 与 `mentor-session` 主规格核对：其折叠摘要要求范围/检索/引用/失败，展开要求
     友好名称、状态与时长；未承诺折叠显示工具名，无冲突，未改动该主规格与其归档档案。
2. `frontend/src/components/resource/WebResourceImportButton.tsx`
   - 有缓存但为空且刷新失败时，显示“列表刷新失败；上次读取时为空，当前状态无法确认。”
     及重试，不再显示“没有未完成的网页预览。”
   - 有缓存非空时保持原有 stale 提示与列表；成功空列表仍显示空状态。
3. `frontend/src/components/resource/WebResourceImportButton.test.tsx`（+2）
   - 空缓存 + 失败：unknown 提示、无空列表文案、无 stale banner、重试调用 refetch。
   - 成功空列表：显示空状态，无错误/未知/过期提示。

### 实际执行的命令与结果

| 命令 | 结果 |
| --- | --- |
| `node scripts/run-tests.mjs run src/components/resource/WebResourceImportButton.test.tsx --maxWorkers=2` | 10 passed |
| `node scripts/run-tests.mjs run --maxWorkers=2` | 65 files / 1040 tests passed |
| `npm run typecheck` / `npm run lint` / `npm run build` | 通过（构建仅既有 chunk 体积警告） |
| `openspec validate --all --strict` | 39 passed，0 failed |

### 限制

- 未重新运行后端全量（本轮无后端改动）；此前 903 collected / 900 passed / 3 skipped
  仍为本日基线。
- 未做浏览器网络错误注入；空缓存失败态由组件测试覆盖。
