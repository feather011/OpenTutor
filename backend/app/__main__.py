"""命令行入口：`python -m app`。

不带子命令时启动开发服务器（保持原行为）；带子命令时执行对应工具。
当前只有一个子命令：`seed-account <用户名>`（运维侧开通预置账号）。
"""

from __future__ import annotations

import argparse
from collections.abc import Sequence

import uvicorn

from app.cli.seed_account import run_seed_account
from app.core.config import get_settings

__all__ = ["build_parser", "main"]


def build_parser() -> argparse.ArgumentParser:
    """构造命令行解析器。

    密码**不是**参数：它只从交互式提示或标准输入读取，因此这里只接受用户名。
    多传任何参数都会被 argparse 拒绝。
    """
    parser = argparse.ArgumentParser(
        prog="python -m app",
        description="OpenTutor 后端。不带子命令时启动开发服务器。",
    )
    subcommands = parser.add_subparsers(dest="command")
    seed = subcommands.add_parser(
        "seed-account",
        help="开通一个预置账号（密码从终端提示或标准输入读取）",
    )
    seed.add_argument("username", help="账号名")
    return parser


def _run_server() -> None:
    """用配置里的 host/port 启动开发服务器。"""
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        log_level="info",
    )


def main(argv: Sequence[str] | None = None) -> None:
    """解析子命令并执行。"""
    args = build_parser().parse_args(list(argv) if argv is not None else None)
    if args.command == "seed-account":
        raise SystemExit(run_seed_account(args.username))
    _run_server()


if __name__ == "__main__":
    main()
