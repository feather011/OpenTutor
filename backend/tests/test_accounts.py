"""账号开通（provisioning）。

对应 openspec changes/authentication-foundation 的 tasks 2.5 与 spec：

* Accounts are provisioned by an operator, not self-service
* Orphaned development rows are claimed once, by the first provisioned account

覆盖：幂等、首个账号认领孤儿行、后续账号不动孤儿行、密码通道（不接受命令行参数、
不进日志）、明文不落库。
"""

from __future__ import annotations

import io
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.__main__ import main
from app.cli.seed_account import read_password, run_seed_account
from app.core.config import Settings
from app.core.time import utc_now
from app.db.session import create_database
from app.domain.accounts import AccountService, InvalidAccountInput
from app.models.learning_project import LearningProjectRow
from app.models.user import UserRow

PASSWORD = "s3cret-password"
TEST_ITERATIONS = 1_000


@pytest.fixture
def fast_settings(migrated_settings: Settings) -> Settings:
    """迁移好的库 + 显式低迭代次数（生产默认值不受影响）。"""
    return migrated_settings.model_copy(update={"auth_pbkdf2_iterations": TEST_ITERATIONS})


@pytest.fixture
async def account_session(migrated_database_url: str) -> AsyncIterator[AsyncSession]:
    database = create_database(migrated_database_url)
    try:
        async with database.session_factory() as session:
            yield session
    finally:
        await database.dispose()


async def _add_project(session: AsyncSession, name: str, user_id: str) -> None:
    now = utc_now()
    session.add(
        LearningProjectRow(
            id=f"id-{name}",
            name=name,
            goal="",
            description="",
            subject="",
            status="active",
            user_id=user_id,
            created_at=now,
            updated_at=now,
        )
    )
    await session.commit()


async def _count_accounts(session: AsyncSession) -> int:
    return int(await session.scalar(select(func.count()).select_from(UserRow)) or 0)


async def _owner_of(session: AsyncSession, name: str) -> str:
    result = await session.execute(
        select(LearningProjectRow.user_id).where(LearningProjectRow.name == name)
    )
    return result.scalar_one()


async def _user_id(session: AsyncSession, username: str) -> str:
    result = await session.execute(select(UserRow.id).where(UserRow.username == username))
    return result.scalar_one()


# ------------------------------------------------------------------------- 幂等


async def test_provisioning_creates_the_account(account_session: AsyncSession) -> None:
    result = await AccountService(account_session).provision(
        "alice", PASSWORD, iterations=TEST_ITERATIONS
    )

    assert result.created is True
    assert result.claimed_rows == 0
    assert await _count_accounts(account_session) == 1


async def test_provisioning_twice_creates_one_account(account_session: AsyncSession) -> None:
    service = AccountService(account_session)

    first = await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)
    second = await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)

    assert first.created is True
    assert second.created is False
    assert await _count_accounts(account_session) == 1


async def test_the_stored_credential_is_not_the_plain_text(account_session: AsyncSession) -> None:
    await AccountService(account_session).provision("alice", PASSWORD, iterations=TEST_ITERATIONS)

    stored = await account_session.scalar(
        select(UserRow.password_hash).where(UserRow.username == "alice")
    )

    assert stored is not None
    assert stored != PASSWORD
    assert PASSWORD not in stored


async def test_an_empty_username_is_rejected(account_session: AsyncSession) -> None:
    with pytest.raises(InvalidAccountInput):
        await AccountService(account_session).provision("   ", PASSWORD)


async def test_an_empty_password_is_rejected(account_session: AsyncSession) -> None:
    with pytest.raises(InvalidAccountInput):
        await AccountService(account_session).provision("alice", "")


# --------------------------------------------------------------- 存量孤儿行归属


async def test_the_first_account_claims_orphaned_projects(account_session: AsyncSession) -> None:
    await _add_project(account_session, "开发期假数据", "dev-user")

    result = await AccountService(account_session).provision(
        "alice", PASSWORD, iterations=TEST_ITERATIONS
    )

    assert result.claimed_rows == 1
    assert await _owner_of(account_session, "开发期假数据") == await _user_id(
        account_session, "alice"
    )


async def test_a_later_account_does_not_claim_orphaned_projects(
    account_session: AsyncSession,
) -> None:
    service = AccountService(account_session)
    await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)
    # alice 开通之后才出现的孤儿行，属于"后续账号"的场景。
    await _add_project(account_session, "alice 之后的孤儿", "dev-user")

    result = await service.provision("bob", PASSWORD, iterations=TEST_ITERATIONS)

    assert result.created is True
    assert result.claimed_rows == 0
    assert await _owner_of(account_session, "alice 之后的孤儿") == "dev-user"


async def test_provisioning_does_not_touch_rows_owned_by_an_account(
    account_session: AsyncSession,
) -> None:
    service = AccountService(account_session)
    await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)
    alice_id = await _user_id(account_session, "alice")
    await _add_project(account_session, "alice 自己的项目", alice_id)

    await service.provision("bob", PASSWORD, iterations=TEST_ITERATIONS)

    assert await _owner_of(account_session, "alice 自己的项目") == alice_id


async def test_reprovisioning_the_same_account_changes_no_ownership(
    account_session: AsyncSession,
) -> None:
    service = AccountService(account_session)
    await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)
    await _add_project(account_session, "alice 的项目", await _user_id(account_session, "alice"))

    again = await service.provision("alice", PASSWORD, iterations=TEST_ITERATIONS)

    assert again.created is False
    assert again.claimed_rows == 0


# --------------------------------------------------------------------- 密码通道


def test_the_password_is_read_from_a_non_interactive_stream() -> None:
    assert read_password(io.StringIO(f"{PASSWORD}\n")) == PASSWORD


def test_an_empty_password_on_the_stream_is_rejected() -> None:
    with pytest.raises(SystemExit):
        read_password(io.StringIO(""))


def test_the_password_is_not_accepted_as_a_command_line_argument() -> None:
    """argparse 只接受用户名；多传 `--password` 是用法错误，进程退出而不是把明文写进 argv。"""
    with pytest.raises(SystemExit):
        main(["seed-account", "alice", "--password", PASSWORD])


def test_the_plain_text_password_is_never_printed(
    fast_settings: Settings, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr("sys.stdin", io.StringIO(f"{PASSWORD}\n"))

    code = run_seed_account("alice", settings=fast_settings)
    captured = capsys.readouterr()

    assert code == 0
    assert PASSWORD not in captured.out
    assert PASSWORD not in captured.err
    # 成功信息里应当出现的是账号名，而不是任何凭据内容。
    assert "alice" in captured.out


def test_seeding_reports_an_existing_account_without_changes(
    fast_settings: Settings, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr("sys.stdin", io.StringIO(f"{PASSWORD}\n"))
    run_seed_account("alice", settings=fast_settings)
    capsys.readouterr()

    monkeypatch.setattr("sys.stdin", io.StringIO(f"{PASSWORD}\n"))
    code = run_seed_account("alice", settings=fast_settings)

    assert code == 0
    assert "已存在" in capsys.readouterr().out
