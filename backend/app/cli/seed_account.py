"""账号 provisioning 命令。

用法：`python -m app seed-account <用户名>`。

对应 openspec changes/authentication-foundation 的 design.md D2 / D15：

* **密码只从交互式终端提示（`getpass`）或标准输入读取**，不接受命令行参数、也不接受
  环境变量——命令行参数会把明文写进 shell history 与进程表（`ps`），环境变量会把明文
  写进 `.env` 文件；
* 命令幂等：同名账号已存在时报告并**不做任何改动**；
* 只有**该安装中的第一个账号**会让存量孤儿项目改归属到它（见 `app.domain.accounts`）。

本模块只负责 I/O 与退出码，账号规则在领域层。
"""

from __future__ import annotations

import asyncio
import getpass
import sys
from typing import TextIO

from sqlalchemy.exc import SQLAlchemyError

from app.core.config import Settings, get_settings
from app.db.session import create_database
from app.domain.accounts import AccountService, InvalidAccountInput

__all__ = ["read_password", "run_seed_account"]

_PROMPT = "账号密码: "
_PROMPT_CONFIRM = "再次输入密码: "


def read_password(stream: TextIO | None = None) -> str:
    """读取明文密码。

    交互式终端走 `getpass`（不回显）并要求二次确认；非交互场景（管道/重定向）
    从标准输入读一行。两条路径都只把密码留在内存里。
    """
    source = stream if stream is not None else sys.stdin
    if source.isatty():
        password = getpass.getpass(_PROMPT)
        confirmation = getpass.getpass(_PROMPT_CONFIRM)
        if password != confirmation:
            raise SystemExit("两次输入的密码不一致，账号未创建")
        if not password:
            raise SystemExit("密码不能为空，账号未创建")
        return password

    line = source.readline()
    password = line.rstrip("\n")
    if not password:
        raise SystemExit("没有从标准输入读到密码，账号未创建")
    return password


async def _provision(settings: Settings, username: str, password: str) -> int:
    database = create_database(settings.database_url)
    try:
        async with database.session_scope() as session:
            result = await AccountService(session).provision(
                username,
                password,
                iterations=settings.auth_pbkdf2_iterations,
            )
    finally:
        await database.dispose()

    if not result.created:
        print(f"账号已存在：{result.username}（未做任何改动）")
        return 0

    print(f"已创建账号：{result.username}")
    if result.claimed_rows:
        print(f"已把 {result.claimed_rows} 条存量学习项目改归属到该账号")
    return 0


def run_seed_account(username: str, *, settings: Settings | None = None) -> int:
    """执行开通命令，返回进程退出码。"""
    resolved = settings if settings is not None else get_settings()
    password = read_password()
    try:
        return asyncio.run(_provision(resolved, username, password))
    except InvalidAccountInput as exc:
        print(f"参数不合法：{exc}", file=sys.stderr)
        return 2
    except SQLAlchemyError as exc:
        print(
            f"数据库不可用或尚未迁移（先执行 `alembic upgrade head`）：{exc}",
            file=sys.stderr,
        )
        return 2
