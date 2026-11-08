# AgentScope 本地环境配置文档

> 项目路径: `d:\OpenTutor\agentscope`  
> 最后验证: 2026-11-07  
> 目标: 换一个新 agent 能按此文档从零跑通

---

## 0. 与 OpenTutor 仓库的关系

`agentscope/` 是**独立的上游 Git 仓库**，不属于 OpenTutor 的版本管理范围。
OpenTutor 根 `.gitignore` 已排除 `/agentscope/`，因此 `git add .` 不会纳入它。

| 项 | 值 |
| --- | --- |
| 上游 remote | `https://github.com/agentscope-ai/agentscope.git` |
| 基准 commit | `782bd43f` — *fix(app): reject unusable saved context ratios (#3357)* |
| 本地未提交改动 | 3 处（仅端口调整，见 §5） |
| 版本 | AgentScope 2.x |

**升级上游的流程**（保持 OpenTutor 仓库干净）：

```powershell
cd d:\OpenTutor\agentscope
git pull                       # 回到基准之后的新版本
git diff                       # 确认只有 §5 那 3 处改动
```

若 `git pull` 后 §5 的三处端口改动产生冲突，按该文档重放即可——
这三处是本机环境配置，不是对上游功能逻辑的修改。

---

## 1. 环境要求

| 工具 | 版本要求 | 验证命令 |
|------|----------|----------|
| Python | 3.11 (必须, agentscope 2.x 要求) | `py --list` 查看 |
| Node.js | 18+ | `node --version` |
| pnpm | 12+ | `pnpm --version` |
| Git | 任意 | `git --version` |

### 本机器检测到的 Python 安装

```
py --list 输出:
  -V:Astral/CPython3.11.14   ← 用这个
  -V:3.14          Python 3.14.3
  -V:3.12          Python 3.12 (64-bit)
  -V:3.10 *        Python 3.10 (64-bit)
```

如果你的机器没有 Python 3.11，推荐用 [Astral Python Manager](https://github.com/astral-sh/python-installer) 安装，或者直接去 python.org 下载。

---

## 2. 目录结构

```
d:\OpenTutor\
├── agentscope\                    # 仓库根目录 (git clone 下来的)
│   ├── .venv\                     # Python 虚拟环境 (自己创建)
│   ├── src\agentscope\            # 源码
│   ├── pyproject.toml             # Python 依赖定义
│   ├── examples\
│   │   ├── agent_service\main.py  # Agent Service 入口
│   │   └── web_ui\                # Web UI 项目
│   │       ├── package.json       # pnpm workspace 根
│   │       ├── frontend\          # React + Vite 前端
│   │       └── backend\           # Express 后端 (只是个代理)
│   └── ...
└── AGENTSCOPE_SETUP.md            # 本文档
```

---

## 3. 完整安装步骤 (复制粘贴就能跑)

### 3.1 克隆仓库 (如果还没有)

```powershell
cd d:\OpenTutor
git clone https://github.com/agentscope-ai/agentscope.git
cd agentscope
```

### 3.2 创建 Python 虚拟环境

```powershell
cd d:\OpenTutor\agentscope

# 用 py launcher 指定 3.11 版本创建 venv
# 如果 py --list 里 3.11 的标识符不同，替换 -V: 后面的值即可
py -V:Astral/CPython3.11.14 -m venv .venv

# 激活虚拟环境 (PowerShell)
.\.venv\Scripts\Activate.ps1
```

> ⚠️ 如果遇到 PowerShell 执行策略错误，先执行: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`

### 3.3 安装 Python 依赖

```powershell
# 进入 venv 后执行
python -m pip install -e .

# ⚠️ 额外补充: pip install -e . 不会自动装以下几个, 需要手动加
python -m pip install apscheduler redis qdrant-client playwright
```

为什么要手动加？因为 `pyproject.toml` 里的可选依赖没有完全覆盖 `examples/agent_service/main.py` 的 import：
- `apscheduler` → `_scheduler_manager.py` 依赖
- `redis` → `RedisStorage` 类
- `qdrant-client` → `QdrantStore` 向量存储
- `playwright` → 示例里配置了 Playwright MCP server

### 3.4 安装 Web UI 依赖

```powershell
cd d:\OpenTutor\agentscope\examples\web_ui
pnpm install
```

---

## 4. 端口分配 (已修改源码，换机器可能需要调整)

| 服务 | 理想端口 | 实际端口 | 占用原因 |
|------|----------|----------|----------|
| Agent Service | 8000 | **8001** | 8000 被其他服务(OpenCode)占用，且该进程无权限 kill |
| Web UI 后端 | 3000 | **3001** | 3000 被 node 进程(PID 81728)占用，无权限 kill |
| Web UI 前端 | 5173 | **5175** | 5173/5174 已被占用，Vite 自动递增 |

### 4.1 如果要恢复默认端口 (可选)

如果换机器后端口都空闲，可以改回默认值：

```powershell
# 1. main.py 改回 8000
# 2. backend/src/index.ts 改回 3000
# 3. frontend/vite.config.ts 代理改回 http://localhost:3000
```

### 4.2 查看端口占用的命令 (Windows PowerShell)

```powershell
# 查某端口是否被占
Get-NetTCPConnection -LocalPort 8000 -ErrorAction SilentlyContinue | Select-Object LocalAddress, State, OwningProcess

# 查进程详情
Get-Process -Id <PID>

# kill 进程 (需要管理员)
Stop-Process -Id <PID> -Force
```

---

## 5. 已修改的文件清单 (对比原仓库)

换机器克隆新仓库后，需要重新应用以下修改：

### 文件 1: `examples/agent_service/main.py` 第 173 行

```diff
- port=8000,
+ port=8001,
```

### 文件 2: `examples/web_ui/backend/src/index.ts` 第 5 行

```diff
- const PORT = process.env.PORT || 3000;
+ const PORT = process.env.PORT || 3001;
```

### 文件 3: `examples/web_ui/frontend/vite.config.ts` 第 12 行

```diff
- '/api': 'http://localhost:3000',
+ '/api': 'http://localhost:3001',
```

---

## 6. 启动步骤

### 6.1 终端 1 - 启动 Agent Service

```powershell
cd d:\OpenTutor\agentscope
.\.venv\Scripts\Activate.ps1
python examples\agent_service\main.py
```

**预期输出:**
```
INFO:     Started server process [12345]
INFO:     Waiting for application startup.
...
INFO:     Uvicorn running on http://0.0.0.0:8001 (Press CTRL+C to quit)
```

### 6.2 终端 2 - 启动 Web UI

```powershell
cd d:\OpenTutor\agentscope\examples\web_ui
pnpm dev
```

**预期输出:**
```
[0] VITE v8.x.x  ready in xxx ms
[0]   ➜ Local: http://localhost:5175/
[1] Server running on http://localhost:3001
```

---

## 7. 验证启动是否成功

### 7.1 验证 Agent Service 健康检查

```powershell
# 需要带 X-User-ID header (AgentScope 要求)
$headers = @{ "X-User-ID" = "testuser" }
Invoke-WebRequest -Uri "http://localhost:8001/health" -Headers $headers -UseBasicParsing
```

**预期返回 (200 OK):**
```json
{
  "status": "ok",
  "version": "2.0.12dev",
  "components": {
    "storage": "ok",
    "message_bus": "ok",
    "workspace_manager": "ok",
    "background_task_manager": "ok",
    "chat_run_registry": "ok",
    "scheduler_manager": "ok",
    "resource_access_service": "ok",
    "chat_service": "ok",
    "session_service": "ok",
    "mcp_hubs": "ok",
    "skill_hubs": "ok",
    "knowledge_base": "ok"
  }
}
```

### 7.2 验证 Web UI 可访问

浏览器打开 `http://localhost:5175`，会看到连接配置页面。

填写:
- **服务器地址**: `http://localhost:8001`
- **用户名**: 任意字符串，如 `testuser`

点「连接」即可进入主界面。

---

## 8. Redis 说明

`main.py` 配置了 `RedisStorage(host="localhost", port=6379)`，但 Redis 未启动时 Agent Service 也能正常运行（AgentScope 做了容错，会 fallback）。

如果后续想启用 Redis 的完整功能，需要自行安装并启动:

```powershell
# 用 winget 安装
winget install Redis.Redis

# 或用 docker
docker run -d -p 6379:6379 redis
```

---

## 9. 常见问题排查

| 问题 | 可能原因 | 解决 |
|------|----------|------|
| `ModuleNotFoundError: apscheduler` | pip install -e . 没有装这个 | 手动 `pip install apscheduler redis qdrant-client playwright` |
| 访问 `/health` 返回 404 | 端口不对，8000 端口被别的服务占了 | 查端口占用 → 改 main.py 的 port |
| 访问 `/health` 返回 401 | 缺 `X-User-ID` header | 所有 AgentScope API 都需要此 header |
| Web UI 后端启动报 `EADDRINUSE: 3000` | 端口被占 | 改 backend port + vite proxy |
| Web UI 前端连不上 Agent Scope | vite proxy 指向了 3000 而实际是 8001 | 检查 vite.config.ts 和 setup 页面填的地址 |
| PowerShell 无法激活 venv | 执行策略 | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| 前端 Vite 报 5173 已占用 | 被其他 dev server 占了 | 让它自动递增，或手动指定 `pnpm dev -- --port 5173` |

---

## 10. 一键启动脚本 (可选, 方便下次用)

保存为 `d:\OpenTutor\start-all.ps1`:

```powershell
# 启动前先查端口，看是否需要调整
Write-Host "=== 检查端口占用 ===" -ForegroundColor Cyan
foreach ($port in 8001, 3001) {
    $conn = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
    if ($conn) {
        Write-Host "端口 $port 被 PID $($conn.OwningProcess) 占用" -ForegroundColor Red
    } else {
        Write-Host "端口 $port 空闲" -ForegroundColor Green
    }
}

Write-Host "`n=== 启动 Agent Service (后台) ===" -ForegroundColor Cyan
$job1 = Start-Job -ScriptBlock {
    Set-Location "d:\OpenTutor\agentscope"
    & "$env:PWD\.venv\Scripts\python.exe" "examples\agent_service\main.py"
} -Name "AgentService"

Write-Host "=== 启动 Web UI (后台) ===" -ForegroundColor Cyan
$job2 = Start-Job -ScriptBlock {
    Set-Location "d:\OpenTutor\agentscope\examples\web_ui"
    pnpm dev
} -Name "WebUI"

Write-Host "`n等 8 秒让服务起来..." -ForegroundColor Yellow
Start-Sleep -Seconds 8

Write-Host "`n=== 验证 ===" -ForegroundColor Cyan
try {
    $r = Invoke-WebRequest -Uri "http://localhost:8001/health" -Headers @{ "X-User-ID" = "test" } -UseBasicParsing -TimeoutSec 5
    Write-Host "Agent Service: OK" -ForegroundColor Green
} catch {
    Write-Host "Agent Service: FAIL - $_" -ForegroundColor Red
}

Write-Host "`n=== 打开浏览器 ===" -ForegroundColor Cyan
Start-Process "http://localhost:5175"

Write-Host "`n按 Ctrl+C 关闭所有服务" -ForegroundColor Yellow
try {
    while ($true) { Start-Sleep 1 }
} finally {
    Stop-Job $job1, $job2
    Write-Host "已清理" -ForegroundColor Green
}
```

之后每次用: `powershell -File d:\OpenTutor\start-all.ps1`

---

## 11. 当前运行时进程

截至 2026-11-07 18:35 的进程 (仅供参考，kill 掉重新 start 即可):

| PID | 进程 | 端口 | 说明 |
|-----|------|------|------|
| 88252 | python.exe (uvicorn) | 8001 | Agent Service |
| 77412 | node.exe (ts-node) | 3001 | Web UI 后端 Express |
| (Vite) | node.exe | 5175 | Web UI 前端 |

要 kill 全部:

```powershell
Stop-Process -Id 88252 -Force
Stop-Process -Id 77412 -Force
# Vite 进程用 tasklist /fi "windowtitle eq vite*" 找一下
```
