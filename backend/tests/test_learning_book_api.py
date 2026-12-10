"""Learning-book HTTP workflow with a scripted model runtime."""

from __future__ import annotations

import base64
import json
import re
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
MENTOR_KEY = base64.b64encode(b"0123456789abcdef0123456789abcdef").decode()
NOTE = "第 1 段：判别式 Δ = b² − 4ac。\n\n第 2 段：Δ < 0 时没有实数根。"
RESOURCE_PATTERN = re.compile(r"\[([0-9a-f-]{36}) p0\]")


class LearningBookRuntime:
    def __init__(self) -> None:
        self.calls = 0

    def validate_credential(self, credential: dict[str, Any]) -> None:
        if not isinstance(credential.get("type"), str):
            from app.core.errors import InvalidInput

            raise InvalidInput("模型凭据无效")

    async def complete(
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        *,
        max_tokens: int = 1200,
        timeout_seconds: float = 90.0,
    ) -> str:
        del credential_payload, model_name, parameters, max_tokens, timeout_seconds
        self.calls += 1
        if "大纲规划器" in system_prompt:
            return json.dumps(
                {
                    "status": "ok",
                    "chapters": [
                        {"title": "判别式", "summary": "认识判别式"},
                        {"title": "根的情况", "summary": "判断根的数量"},
                    ],
                },
                ensure_ascii=False,
            )
        if "出题助手" in system_prompt:
            marker = "原文段落（JSON）："
            try:
                payload = json.loads(user_content.rsplit(marker, 1)[1].strip())
            except (KeyError, json.JSONDecodeError):
                payload = []
            resource_id = (
                str(payload[0].get("resourceId", ""))
                if isinstance(payload, list) and payload and isinstance(payload[0], dict)
                else ""
            )
            return json.dumps(
                {
                    "questions": [
                        {
                            "prompt": f"第 {index + 1} 题：判别式的作用？",
                            "options": ["判断根的情况", "求积分"],
                            "correctIndex": 0,
                            "explanation": "判别式用于判断根的情况。",
                            "citations": [{"resourceId": resource_id, "paragraphId": "p0"}],
                        }
                        for index in range(2)
                    ]
                },
                ensure_ascii=False,
            )
        match = RESOURCE_PATTERN.search(user_content)
        resource_id = match.group(1) if match else ""
        return json.dumps(
            {
                "status": "ok",
                "content": "判别式用于判断一元二次方程根的情况。",
                "citations": [{"resourceId": resource_id, "paragraphId": "p0"}],
            },
            ensure_ascii=False,
        )


@pytest.fixture
def book_settings(migrated_database_url: str) -> Settings:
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
def book_runtime() -> LearningBookRuntime:
    return LearningBookRuntime()


@pytest.fixture
def book_client(
    book_settings: Settings,
    header_identity_resolver,
    book_runtime: LearningBookRuntime,
) -> Iterator[TestClient]:
    app: FastAPI = create_app(
        book_settings,
        identity_resolver=header_identity_resolver,
        mentor_runtime=book_runtime,
    )
    with TestClient(app) as client:
        yield client


def _setup(client: TestClient) -> tuple[str, str]:
    project = client.post("/api/projects", json={"name": "学习书"}, headers=HEADERS_A)
    assert project.status_code == 201
    project_id = project.json()["id"]
    resource = client.post(
        f"/api/resources/import?filename=book.md&projectId={project_id}",
        content=NOTE.encode(),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert resource.status_code == 201
    credential = client.post(
        "/api/mentor/credentials",
        json={
            "credential": {"type": "fake_credential", "api_key": "secret"},
            "model": "fake-model",
        },
        headers=HEADERS_A,
    )
    assert credential.status_code == 201
    return project_id, resource.json()["id"]


def test_learning_book_outline_chapter_and_reload_flow(
    book_client: TestClient, book_runtime: LearningBookRuntime
) -> None:
    project_id, resource_id = _setup(book_client)
    created = book_client.post(
        "/api/learning-books",
        json={
            "projectId": project_id,
            "goal": "掌握判别式",
            "selectedResourceIds": [resource_id],
        },
        headers=HEADERS_A,
    )
    assert created.status_code == 201
    book = created.json()
    book_id = book["id"]
    assert book["status"] == "outline_draft"
    assert book["outlineVersion"] == 1
    assert book["chapters"] == []

    generated = book_client.post(
        f"/api/learning-books/{book_id}/outline/generate?projectId={project_id}",
        json={"clientRequestId": "outline-1", "expectedOutlineVersion": 1},
        headers=HEADERS_A,
    )
    assert generated.status_code == 200, generated.text
    outline = generated.json()
    assert outline["outlineVersion"] == 2
    assert [chapter["title"] for chapter in outline["chapters"]] == ["判别式", "根的情况"]
    assert all(chapter["status"] == "outline" for chapter in outline["chapters"])

    added = book_client.post(
        f"/api/learning-books/{book_id}/outline/chapters?projectId={project_id}",
        json={"title": "补充", "position": 1, "expectedOutlineVersion": 2},
        headers=HEADERS_A,
    )
    assert added.status_code == 200, added.text
    book = added.json()
    assert [chapter["title"] for chapter in book["chapters"]] == [
        "判别式",
        "补充",
        "根的情况",
    ]
    chapter_ids = [chapter["id"] for chapter in book["chapters"]]
    reordered = book_client.put(
        f"/api/learning-books/{book_id}/outline/chapters/order?projectId={project_id}",
        json={
            "chapterIds": [chapter_ids[1], chapter_ids[0], chapter_ids[2]],
            "expectedOutlineVersion": 3,
        },
        headers=HEADERS_A,
    )
    assert reordered.status_code == 200, reordered.text
    book = reordered.json()
    assert [chapter["id"] for chapter in book["chapters"]] == [
        chapter_ids[1],
        chapter_ids[0],
        chapter_ids[2],
    ]
    renamed = book_client.patch(
        f"/api/learning-books/{book_id}/outline/chapters/{chapter_ids[1]}?projectId={project_id}",
        json={"title": "改名", "expectedOutlineVersion": 4},
        headers=HEADERS_A,
    )
    assert renamed.status_code == 200, renamed.text
    book = renamed.json()
    deleted = book_client.delete(
        f"/api/learning-books/{book_id}/outline/chapters/{chapter_ids[2]}"
        f"?projectId={project_id}&expectedOutlineVersion=5",
        headers=HEADERS_A,
    )
    assert deleted.status_code == 200, deleted.text
    book = deleted.json()
    assert [chapter["id"] for chapter in book["chapters"]] == [chapter_ids[1], chapter_ids[0]]

    confirmed = book_client.post(
        f"/api/learning-books/{book_id}/outline/confirm?projectId={project_id}",
        json={"expectedOutlineVersion": 6},
        headers=HEADERS_A,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["status"] == "confirmed"

    chapter_id = chapter_ids[0]
    generated_chapter = book_client.post(
        f"/api/learning-books/{book_id}/chapters/{chapter_id}/generate?projectId={project_id}",
        json={"clientRequestId": "chapter-1", "expectedChapterVersion": 1},
        headers=HEADERS_A,
    )
    assert generated_chapter.status_code == 200, generated_chapter.text
    chapter = generated_chapter.json()["chapter"]
    assert chapter["content"] == ""
    assert chapter["pendingPreview"] is not None
    preview_id = chapter["pendingPreview"]["id"]
    assert chapter["pendingPreview"]["citations"][0]["available"] is True

    confirmed_preview = book_client.post(
        f"/api/learning-books/{book_id}/chapters/{chapter_id}/previews/{preview_id}/confirm"
        f"?projectId={project_id}",
        json={"expectedChapterVersion": 1},
        headers=HEADERS_A,
    )
    assert confirmed_preview.status_code == 200, confirmed_preview.text
    assert confirmed_preview.json()["chapterVersion"] == 2
    assert confirmed_preview.json()["replayed"] is False

    reloaded = book_client.get(
        f"/api/learning-books/{book_id}/chapters/{chapter_id}?projectId={project_id}",
        headers=HEADERS_A,
    )
    assert reloaded.status_code == 200, reloaded.text
    view = reloaded.json()["chapter"]
    assert view["content"].startswith("判别式")
    assert view["status"] == "ready"
    assert view["version"] == 2
    assert view["citations"][0]["status"] == "available"
    assert view["citations"][0]["quote"].startswith("第 1 段")
    assert view["pendingPreview"] is None

    book_reloaded = book_client.get(
        f"/api/learning-books/{book_id}?projectId={project_id}", headers=HEADERS_A
    )
    assert book_reloaded.status_code == 200
    assert book_reloaded.json()["pendingPreviews"] == []
    assert [chapter["hasContent"] for chapter in book_reloaded.json()["chapters"]] == [
        False,
        True,
    ]

    practice = book_client.post(
        f"/api/learning-books/{book_id}/chapters/{chapter_id}/practice-drafts"
        f"?projectId={project_id}",
        json={"clientRequestId": "practice-1"},
        headers=HEADERS_A,
    )
    assert practice.status_code == 201, practice.text
    draft = practice.json()
    assert draft["status"] == "pending"
    assert len(draft["questions"]) == 2
    assert draft["questions"][0]["citations"][0]["textSha256"]

    loaded = book_client.get(
        f"/api/learning-books/exercise-drafts/{draft['id']}", headers=HEADERS_A
    )
    assert loaded.status_code == 200
    assert loaded.json()["id"] == draft["id"]

    confirmed_practice = book_client.post(
        f"/api/learning-books/exercise-drafts/{draft['id']}/confirm", headers=HEADERS_A
    )
    assert confirmed_practice.status_code == 200, confirmed_practice.text
    assert confirmed_practice.json()["assessmentId"]

    replay = book_client.post(
        f"/api/learning-books/{book_id}/outline/generate?projectId={project_id}",
        json={"clientRequestId": "outline-1", "expectedOutlineVersion": 1},
        headers=HEADERS_A,
    )
    assert replay.status_code == 200
    assert book_runtime.calls == 3

    cross_user = book_client.get(
        f"/api/learning-books/{book_id}?projectId={project_id}", headers=HEADERS_B
    )
    assert cross_user.status_code == 404


def test_learning_book_api_rejects_stale_versions_and_cross_user_sources(
    book_client: TestClient,
) -> None:
    project_id, resource_id = _setup(book_client)
    book = book_client.post(
        "/api/learning-books",
        json={"projectId": project_id, "goal": "目标"},
        headers=HEADERS_A,
    )
    assert book.status_code == 201, book.text
    book_id = book.json()["id"]
    stale = book_client.post(
        f"/api/learning-books/{book_id}/outline/generate?projectId={project_id}",
        json={"clientRequestId": "outline-1", "expectedOutlineVersion": 9},
        headers=HEADERS_A,
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "learning_book_outline_conflict"

    duplicate = book_client.post(
        "/api/learning-books",
        json={"projectId": project_id, "goal": "第二本"},
        headers=HEADERS_A,
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "learning_book_exists"

    foreign = book_client.patch(
        f"/api/learning-books/{book_id}/sources?projectId={project_id}",
        json={"resourceIds": [resource_id]},
        headers=HEADERS_B,
    )
    assert foreign.status_code == 404

    missing = book_client.get(
        f"/api/learning-books/does-not-exist?projectId={project_id}", headers=HEADERS_A
    )
    assert missing.status_code == 404
