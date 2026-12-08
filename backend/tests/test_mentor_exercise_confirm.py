"""Exercise confirmation: one assessment, idempotent, source-checked.

The learner's explicit confirmation is the only moment an assessment is created.
Repeat and concurrent confirmation must return the same assessment; any failure
must leave the draft pending for a safe retry.
"""

from __future__ import annotations

import asyncio
import base64
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.errors import ApiError
from app.core.secret_box import SecretBox
from app.db.session import create_database
from app.domain.assessments import AssessmentService
from app.domain.mentor import MentorRunRegistry, MentorService
from app.domain.mentor_credentials import MentorCredentialService
from app.domain.projects import ProjectDraft, ProjectService
from app.domain.resources import ResourceService
from app.mentor.fake_runtime import FakeMentorRuntime

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()

NOTE = "\n\n".join(
    [
        "矩阵作用到某些向量上时只改变长度，不改变方向，这样的向量称为特征向量。",
        "缩放倍数就是特征值。特征值可以是负数，此时方向反转。",
        "对称矩阵的特征值都是实数，且不同特征值对应的特征向量彼此正交。",
    ]
)


@pytest.fixture
def confirm_settings(migrated_database_url: str) -> Settings:
    return Settings(
        _env_file=None,
        database_url=migrated_database_url,
        api_prefix="/api",
        host="127.0.0.1",
        port=8020,
        mentor_enabled=True,
        mentor_credential_key=MENTOR_KEY,
    )


@pytest.fixture
def confirm_client(
    confirm_settings: Settings,
    header_identity_resolver,
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        confirm_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=FakeMentorRuntime(),
    )
    with TestClient(app) as client:
        yield client


def _save_credential(client: TestClient) -> None:
    response = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret-key"},
            "model": "fake-model",
            "parameters": {},
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text


def _setup(client: TestClient) -> tuple[str, str, str]:
    _save_credential(client)
    project = client.post("/api/projects", json={"name": "确认项目"}, headers=HEADERS_A).json()[
        "id"
    ]
    response = client.post(
        "/api/resources/import",
        params={"filename": "eigen.md", "projectId": project},
        content=NOTE.encode("utf-8"),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    resource = str(response.json()["id"])
    session = client.post(
        "/api/mentor/sessions", json={"projectId": project}, headers=HEADERS_A
    ).json()["id"]
    selected = client.put(
        f"/api/mentor/sessions/{session}/resources",
        json={"resourceIds": [resource]},
        headers=HEADERS_A,
    )
    assert selected.status_code == 200, selected.text
    return project, session, resource


def _draft(client: TestClient, session: str) -> dict[str, Any]:
    response = client.post(f"/api/mentor/sessions/{session}/exercise-drafts", headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return dict(response.json())


def _confirm(client: TestClient, draft_id: str, headers: dict[str, str] = HEADERS_A) -> Any:
    return client.post(f"/api/mentor/exercise-drafts/{draft_id}/confirm", headers=headers)


def _assessments(client: TestClient) -> list[dict[str, Any]]:
    response = client.get("/api/assessments", headers=HEADERS_A)
    assert response.status_code == 200, response.text
    return list(response.json())


def test_confirmation_creates_one_assessment_with_sources(
    confirm_client: TestClient,
) -> None:
    project, session, _ = _setup(confirm_client)
    draft = _draft(confirm_client, session)
    assert _assessments(confirm_client) == []

    response = _confirm(confirm_client, draft["id"])
    assert response.status_code == 200, response.text
    confirmed = response.json()
    assert confirmed["status"] == "confirmed"
    assessment_id = confirmed["assessmentId"]
    assert assessment_id

    assessments = _assessments(confirm_client)
    assert len(assessments) == 1
    assert assessments[0]["id"] == assessment_id
    assert assessments[0]["projectId"] == project
    assert assessments[0]["questionCount"] == 2
    # Mentor exercises are independent assessments: no knowledge-node link and
    # therefore no node mastery evidence from the conversation or exercise.
    assert assessments[0]["knowledgeNodeIds"] == []

    # Correct answers stay hidden before submission, and sources are result-only.
    detail = confirm_client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    assert detail.status_code == 200
    questions = detail.json()["questions"]
    assert len(questions) == 2
    for question in questions:
        assert "correctIndex" not in question
        assert "source" not in question

    answers = [{"questionId": question["id"], "selectedIndex": 0} for question in questions]
    submitted = confirm_client.post(
        f"/api/assessments/{assessment_id}/submit",
        json={"answers": answers},
        headers=HEADERS_A,
    )
    assert submitted.status_code == 200, submitted.text
    result = submitted.json()
    for index, question in enumerate(result["questions"]):
        assert "correctIndex" in question
        assert question["explanation"] == draft["questions"][index]["explanation"]
        assert question["source"]
        citations = question["source"]["citations"]
        assert citations and citations[0]["resourceId"]
        assert citations[0]["quote"]

    reloaded = confirm_client.get(f"/api/assessments/{assessment_id}/result", headers=HEADERS_A)
    assert reloaded.status_code == 200
    assert reloaded.json()["questions"][0]["source"] == result["questions"][0]["source"]


def test_repeat_confirmation_returns_the_same_assessment(
    confirm_client: TestClient,
) -> None:
    _, session, _ = _setup(confirm_client)
    draft = _draft(confirm_client, session)

    first = _confirm(confirm_client, draft["id"]).json()
    second = _confirm(confirm_client, draft["id"])
    assert second.status_code == 200
    assert second.json()["assessmentId"] == first["assessmentId"]
    assert len(_assessments(confirm_client)) == 1


def test_detached_source_blocks_confirmation(
    confirm_client: TestClient,
) -> None:
    _, session, resource = _setup(confirm_client)
    draft = _draft(confirm_client, session)
    detached = confirm_client.patch(
        f"/api/resources/{resource}", json={"projectIds": []}, headers=HEADERS_A
    )
    assert detached.status_code == 200

    response = _confirm(confirm_client, draft["id"])
    assert response.status_code == 409
    assert response.json()["code"] == "exercise_sources_unavailable"
    assert _assessments(confirm_client) == []
    stored = confirm_client.get(f"/api/mentor/exercise-drafts/{draft['id']}", headers=HEADERS_A)
    assert stored.json()["status"] == "pending"


def test_failed_creation_leaves_the_draft_pending(
    confirm_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, session, _ = _setup(confirm_client)
    draft = _draft(confirm_client, session)

    async def boom(self: AssessmentService, *args: Any, **kwargs: Any) -> Any:
        raise ApiError("内部错误", code="internal_error", status_code=500)

    monkeypatch.setattr(AssessmentService, "create_without_commit", boom, raising=True)
    failed = _confirm(confirm_client, draft["id"])
    assert failed.status_code == 500
    assert _assessments(confirm_client) == []
    pending = confirm_client.get(f"/api/mentor/exercise-drafts/{draft['id']}", headers=HEADERS_A)
    assert pending.json()["status"] == "pending"

    monkeypatch.undo()
    retried = _confirm(confirm_client, draft["id"])
    assert retried.status_code == 200, retried.text
    assert len(_assessments(confirm_client)) == 1


def test_confirmation_is_owner_scoped(confirm_client: TestClient) -> None:
    _, session, _ = _setup(confirm_client)
    draft = _draft(confirm_client, session)
    foreign = _confirm(confirm_client, draft["id"], headers=HEADERS_B)
    assert foreign.status_code == 404
    assert _assessments(confirm_client) == []


def test_deleted_assessment_is_reported_on_repeat(
    confirm_client: TestClient,
) -> None:
    _, session, _ = _setup(confirm_client)
    draft = _draft(confirm_client, session)
    confirmed = _confirm(confirm_client, draft["id"]).json()
    deleted = confirm_client.delete(
        f"/api/assessments/{confirmed['assessmentId']}", headers=HEADERS_A
    )
    assert deleted.status_code == 204

    repeated = _confirm(confirm_client, draft["id"])
    assert repeated.status_code == 409
    assert repeated.json()["code"] == "exercise_assessment_missing"


def test_removed_source_is_hidden_in_result_and_repeat_confirmation(
    confirm_client: TestClient,
) -> None:
    """移出项目后：成绩保留、来源标记失效、引文不再返回（结果与重复确认一致）。"""
    _, session, resource = _setup(confirm_client)
    draft = _draft(confirm_client, session)
    assessment_id = _confirm(confirm_client, draft["id"]).json()["assessmentId"]

    detail = confirm_client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    questions = detail.json()["questions"]
    submitted = confirm_client.post(
        f"/api/assessments/{assessment_id}/submit",
        json={
            "answers": [
                {"questionId": question["id"], "selectedIndex": 0} for question in questions
            ]
        },
        headers=HEADERS_A,
    )
    assert submitted.status_code == 200, submitted.text

    detached = confirm_client.patch(
        f"/api/resources/{resource}", json={"projectIds": []}, headers=HEADERS_A
    )
    assert detached.status_code == 200

    result = confirm_client.get(f"/api/assessments/{assessment_id}/result", headers=HEADERS_A)
    assert result.status_code == 200
    body = result.json()
    # Grades stay; only the citation text is withheld.
    assert body["assessment"]["score"] is not None
    for question in body["questions"]:
        for citation in question["source"]["citations"]:
            assert citation["available"] is False
            assert citation["quote"] == ""
            assert citation["sourceName"] == ""

    repeated = _confirm(confirm_client, draft["id"])
    assert repeated.status_code == 200
    for question in repeated.json()["questions"]:
        for citation in question["citations"]:
            assert citation["available"] is False
            assert citation["quote"] == ""


async def test_concurrent_confirmation_creates_one_assessment(
    migrated_database_url: str,
) -> None:
    database = create_database(migrated_database_url)
    try:
        settings = Settings(
            _env_file=None,
            database_url=migrated_database_url,
            mentor_enabled=True,
            mentor_credential_key=MENTOR_KEY,
        )
        runtime = FakeMentorRuntime()
        credentials = MentorCredentialService(
            database.session_factory,
            SecretBox.from_base64(MENTOR_KEY),
            validator=runtime.validate_credential,
        )
        service = MentorService(
            database.session_factory, settings, runtime, credentials, MentorRunRegistry()
        )
        await credentials.create(
            "user-a", {"type": "fake_credential", "api_key": "secret"}, "fake-model"
        )
        async with database.session_factory() as session:
            project = await ProjectService(session).create_project(
                "user-a", ProjectDraft(name="并发确认")
            )
            resource = await ResourceService(session).import_file(
                "user-a", filename="eigen.md", content=NOTE.encode(), project_id=project.id
            )
        mentor_session = await service.create_session("user-a", project.id)
        await service.set_resources("user-a", mentor_session.id, [resource.id])
        draft = await service.generate_exercise_draft("user-a", mentor_session.id)

        first, second = await asyncio.gather(
            service.confirm_exercise_draft("user-a", draft.id),
            service.confirm_exercise_draft("user-a", draft.id),
        )
        assert first.assessment_id
        assert first.assessment_id == second.assessment_id

        async with database.session_factory() as session:
            assessments = await AssessmentService(session).list_assessments("user-a")
        assert len(assessments) == 1
    finally:
        await database.dispose()


def _two_services(database_a, database_b, settings, runtime):
    credentials_a = MentorCredentialService(
        database_a.session_factory,
        SecretBox.from_base64(MENTOR_KEY),
        validator=runtime.validate_credential,
    )
    credentials_b = MentorCredentialService(
        database_b.session_factory,
        SecretBox.from_base64(MENTOR_KEY),
        validator=runtime.validate_credential,
    )
    service_a = MentorService(
        database_a.session_factory,
        settings,
        runtime,
        credentials_a,
        MentorRunRegistry(),
    )
    service_b = MentorService(
        database_b.session_factory,
        settings,
        runtime,
        credentials_b,
        MentorRunRegistry(),
    )
    return service_a, service_b, credentials_a


async def _draft_for(service, credentials, database):
    await credentials.create(
        "user-a", {"type": "fake_credential", "api_key": "secret"}, "fake-model"
    )
    async with database.session_factory() as session:
        project = await ProjectService(session).create_project(
            "user-a", ProjectDraft(name="跨实例确认")
        )
        resource = await ResourceService(session).import_file(
            "user-a", filename="eigen.md", content=NOTE.encode(), project_id=project.id
        )
    mentor_session = await service.create_session("user-a", project.id)
    await service.set_resources("user-a", mentor_session.id, [resource.id])
    return await service.generate_exercise_draft("user-a", mentor_session.id)


async def test_two_service_instances_confirm_the_same_draft_once(
    migrated_database_url: str,
) -> None:
    """两个实例（各自连接与锁表）并发确认：同一评估、单份记录。"""
    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        settings = Settings(
            _env_file=None,
            database_url=migrated_database_url,
            mentor_enabled=True,
            mentor_credential_key=MENTOR_KEY,
        )
        runtime = FakeMentorRuntime()
        service_a, service_b, credentials_a = _two_services(
            database_a, database_b, settings, runtime
        )
        draft = await _draft_for(service_a, credentials_a, database_a)

        first, second = await asyncio.gather(
            service_a.confirm_exercise_draft("user-a", draft.id),
            service_b.confirm_exercise_draft("user-a", draft.id),
        )
        assert first.assessment_id
        assert first.assessment_id == second.assessment_id

        async with database_a.session_factory() as session:
            assessments = await AssessmentService(session).list_assessments("user-a")
        assert len(assessments) == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_failed_claim_can_be_retried_by_another_instance(
    migrated_database_url: str,
) -> None:
    """失败后释放领取标记，另一实例可以立即重试成功。"""
    from unittest.mock import patch

    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        settings = Settings(
            _env_file=None,
            database_url=migrated_database_url,
            mentor_enabled=True,
            mentor_credential_key=MENTOR_KEY,
        )
        runtime = FakeMentorRuntime()
        service_a, service_b, credentials_a = _two_services(
            database_a, database_b, settings, runtime
        )
        draft = await _draft_for(service_a, credentials_a, database_a)

        async def boom(self, *args, **kwargs):
            raise ApiError("内部错误", code="internal_error", status_code=500)

        with patch.object(AssessmentService, "create_without_commit", boom):
            with pytest.raises(ApiError):
                await service_a.confirm_exercise_draft("user-a", draft.id)

        retried = await service_b.confirm_exercise_draft("user-a", draft.id)
        assert retried.assessment_id

        async with database_a.session_factory() as session:
            assessments = await AssessmentService(session).list_assessments("user-a")
        assert len(assessments) == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_timed_out_claim_cannot_commit_a_second_assessment(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A 暂停 → 时钟推进 61 秒 → B 接管并完成 → A 恢复：只有一份评估。"""
    from datetime import timedelta

    from app.core.time import utc_now
    from app.domain import mentor as mentor_module

    base_now = utc_now()
    clock = {"offset": 0}
    monkeypatch.setattr(
        mentor_module,
        "utc_now",
        lambda: base_now + timedelta(seconds=clock["offset"]),
    )

    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        settings = Settings(
            _env_file=None,
            database_url=migrated_database_url,
            mentor_enabled=True,
            mentor_credential_key=MENTOR_KEY,
        )
        runtime = FakeMentorRuntime()
        service_a, service_b, credentials_a = _two_services(
            database_a, database_b, settings, runtime
        )
        draft = await _draft_for(service_a, credentials_a, database_a)

        original = AssessmentService.create_without_commit
        started = asyncio.Event()
        release = asyncio.Event()
        calls = {"count": 0}

        async def paused_create(self, *args, **kwargs):
            calls["count"] += 1
            if calls["count"] == 1:
                started.set()
                await release.wait()
            return await original(self, *args, **kwargs)

        monkeypatch.setattr(AssessmentService, "create_without_commit", paused_create, raising=True)

        task_a = asyncio.create_task(service_a.confirm_exercise_draft("user-a", draft.id))
        await asyncio.wait_for(started.wait(), timeout=10)

        # Instance A looks dead long enough for its claim to go stale.
        clock["offset"] = 61
        confirmed_b = await asyncio.wait_for(
            service_b.confirm_exercise_draft("user-a", draft.id), timeout=20
        )

        release.set()
        confirmed_a = await asyncio.wait_for(task_a, timeout=20)

        assert confirmed_b.assessment_id
        assert confirmed_a.assessment_id == confirmed_b.assessment_id

        async with database_a.session_factory() as session:
            assessments = await AssessmentService(session).list_assessments("user-a")
        assert len(assessments) == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()


async def test_lost_claim_returns_confirmed_after_wait_deadline(
    migrated_database_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """两个请求的等待期限都已到期：A 仍返回 B 已创建的同一评估，而不是 409。"""
    from datetime import timedelta

    from app.core.time import utc_now
    from app.domain import mentor as mentor_module

    monkeypatch.setattr(mentor_module, "_CONFIRM_WAIT_SECONDS", 0.0)
    base_now = utc_now()
    clock = {"offset": 0}
    monkeypatch.setattr(
        mentor_module,
        "utc_now",
        lambda: base_now + timedelta(seconds=clock["offset"]),
    )

    database_a = create_database(migrated_database_url)
    database_b = create_database(migrated_database_url)
    try:
        settings = Settings(
            _env_file=None,
            database_url=migrated_database_url,
            mentor_enabled=True,
            mentor_credential_key=MENTOR_KEY,
        )
        runtime = FakeMentorRuntime()
        service_a, service_b, credentials_a = _two_services(
            database_a, database_b, settings, runtime
        )
        draft = await _draft_for(service_a, credentials_a, database_a)

        original = AssessmentService.create_without_commit
        started = asyncio.Event()
        release = asyncio.Event()
        calls = {"count": 0}

        async def paused_create(self, *args, **kwargs):
            calls["count"] += 1
            if calls["count"] == 1:
                started.set()
                await release.wait()
            return await original(self, *args, **kwargs)

        monkeypatch.setattr(AssessmentService, "create_without_commit", paused_create, raising=True)

        task_a = asyncio.create_task(service_a.confirm_exercise_draft("user-a", draft.id))
        await asyncio.wait_for(started.wait(), timeout=10)

        clock["offset"] = 61
        confirmed_b = await asyncio.wait_for(
            service_b.confirm_exercise_draft("user-a", draft.id), timeout=20
        )

        release.set()
        confirmed_a = await asyncio.wait_for(task_a, timeout=20)

        assert confirmed_b.assessment_id
        assert confirmed_a.assessment_id == confirmed_b.assessment_id

        async with database_a.session_factory() as session:
            assessments = await AssessmentService(session).list_assessments("user-a")
        assert len(assessments) == 1
    finally:
        await database_a.dispose()
        await database_b.dispose()
