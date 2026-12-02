"""账号开通。

对应 openspec changes/authentication-foundation 的 design.md D2 / D15：

* 账号**只**由运维侧的一次性命令开通，没有自助注册端点；
* 开通是**幂等**的：同名账号已存在时报告并退出，不新建第二条记录；
* **仅当这是该安装中的第一个账号时**，把归属不到任何账号的存量学习项目改归属到它。
  为第二个及以后的账号执行时不触碰这些行——否则开发者 B 的开通动作会把开发者 A 的
  演示数据静默转移走。

"孤儿行"的判定是 `learning_projects.user_id` 不存在于 `users.id`。改归属是一次性、
不幂等重跑也无害的操作；命令只报告被改归属的**行数**，不打印行内容。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, cast

from sqlalchemy import CursorResult, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.passwords import DEFAULT_ITERATIONS, hash_password
from app.core.time import utc_now
from app.models.learning_project import LearningProjectRow
from app.models.user import USERNAME_MAX_LENGTH, UserRow

__all__ = ["AccountService", "InvalidAccountInput", "ProvisionResult"]


class InvalidAccountInput(ValueError):
    """账号名或密码不满足开通命令的约束。"""


@dataclass(frozen=True)
class ProvisionResult:
    """一次开通的结果。"""

    username: str
    #: 本次是否真的新建了账号（`False` 表示同名账号已存在，命令幂等返回）。
    created: bool
    #: 被改归属到该账号的存量项目行数；只有首个账号可能大于 0。
    claimed_rows: int


def _validate_username(username: str) -> str:
    name = username.strip()
    if not name:
        raise InvalidAccountInput("账号名不能为空")
    if len(name) > USERNAME_MAX_LENGTH:
        raise InvalidAccountInput(f"账号名不能超过 {USERNAME_MAX_LENGTH} 个字符")
    return name


class AccountService:
    """账号开通的业务规则。"""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def provision(
        self,
        username: str,
        password: str,
        *,
        iterations: int = DEFAULT_ITERATIONS,
    ) -> ProvisionResult:
        """开通一个账号；同名账号已存在时幂等返回。

        明文密码只在本方法内经过 `hash_password`，不落库、不进日志、不进返回值。
        """
        name = _validate_username(username)
        if not password:
            raise InvalidAccountInput("密码不能为空")

        existing = await self._find_by_username(name)
        if existing is not None:
            return ProvisionResult(username=name, created=False, claimed_rows=0)

        # 是否首个账号必须在插入之前判定：插入之后计数一定不是 0。
        existing_count = await self._session.scalar(select(func.count()).select_from(UserRow))
        is_first_account = not existing_count

        user = UserRow(
            username=name,
            password_hash=hash_password(password, iterations=iterations),
            created_at=utc_now(),
        )
        self._session.add(user)
        await self._session.flush()

        claimed = 0
        if is_first_account:
            claimed = await self._claim_orphaned_projects(user.id)

        await self._session.commit()
        return ProvisionResult(username=name, created=True, claimed_rows=claimed)

    async def _find_by_username(self, username: str) -> UserRow | None:
        result = await self._session.execute(select(UserRow).where(UserRow.username == username))
        return result.scalar_one_or_none()

    async def _claim_orphaned_projects(self, user_id: str) -> int:
        """把 `user_id` 不在 `users.id` 里的项目改归属到 `user_id`，返回行数。"""
        orphan_predicate = ~LearningProjectRow.user_id.in_(select(UserRow.id))
        result = await self._session.execute(
            update(LearningProjectRow).where(orphan_predicate).values(user_id=user_id)
        )
        # `AsyncSession.execute` 对 DML 返回带 `rowcount` 的 CursorResult；
        # 基类 `Result` 在类型上没有这个属性，因此在这里收窄一次。
        return int(cast("CursorResult[Any]", result).rowcount or 0)
