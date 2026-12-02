"""Question bank, review scheduling and practice attempts."""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy.engine import make_url

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}


def _project(client: TestClient, name: str = "题库项目") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=HEADERS_A)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _assessment(client: TestClient, project_id: str) -> tuple[str, list[dict[str, Any]]]:
    response = client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "题库来源评估",
            "questions": [
                {
                    "kind": "single-choice",
                    "prompt": "哪一句是原文？",
                    "options": ["缩放倍数就是特征值。", "这一句没有出现。"],
                    "correctIndex": 0,
                    "points": 1,
                },
                {
                    "kind": "single-choice",
                    "prompt": "对称矩阵的特征值是什么？",
                    "options": ["实数", "虚数"],
                    "correctIndex": 0,
                    "points": 1,
                },
            ],
        },
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    assessment_id = str(response.json()["id"])
    detail = client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    questions = detail.json()["questions"]
    submitted = client.post(
        f"/api/assessments/{assessment_id}/submit",
        json={
            "answers": [
                {"questionId": questions[0]["id"], "selectedIndex": 0},
                {"questionId": questions[1]["id"], "selectedIndex": 1},
            ]
        },
        headers=HEADERS_A,
    )
    assert submitted.status_code == 200, submitted.text
    return assessment_id, questions


def _collect(client: TestClient, assessment_id: str, question_id: str, headers=HEADERS_A):
    return client.post(
        "/api/question-bank/items",
        json={"assessmentId": assessment_id, "questionId": question_id},
        headers=headers,
    )


def test_collect_only_wrong_questions_and_repeat_returns_same_item(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    assessment_id, questions = _assessment(migrated_client, project_id)

    wrong = _collect(migrated_client, assessment_id, questions[1]["id"])
    assert wrong.status_code == 201, wrong.text
    item = wrong.json()
    assert item["projectId"] == project_id
    assert item["originalSelectedIndex"] == 1
    assert item["revealed"] is False
    assert item["correctIndex"] is None
    assert item["explanation"] is None
    assert item["source"] is None

    repeated = _collect(migrated_client, assessment_id, questions[1]["id"])
    assert repeated.status_code == 200
    assert repeated.json()["id"] == item["id"]

    correct = _collect(migrated_client, assessment_id, questions[0]["id"])
    assert correct.status_code == 422
    assert correct.json()["code"] == "question_not_wrong"

    foreign = _collect(migrated_client, assessment_id, questions[1]["id"], HEADERS_B)
    assert foreign.status_code == 404


def test_practice_reveals_after_first_attempt_and_keeps_independent_attempts(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    assessment_id, questions = _assessment(migrated_client, project_id)
    item_id = _collect(migrated_client, assessment_id, questions[1]["id"]).json()["id"]

    first = migrated_client.post(
        f"/api/question-bank/items/{item_id}/attempts",
        json={"selectedIndex": 1},
        headers=HEADERS_A,
    )
    assert first.status_code == 201, first.text
    assert first.json()["isCorrect"] is False

    detail = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).json()
    assert detail["revealed"] is True
    assert detail["correctIndex"] == 0
    assert detail["explanation"] is None  # API-created questions carry no explanation
    assert [attempt["selectedIndex"] for attempt in detail["attempts"]] == [1]

    second = migrated_client.post(
        f"/api/question-bank/items/{item_id}/attempts",
        json={"selectedIndex": 0},
        headers=HEADERS_A,
    )
    assert second.status_code == 201
    detail = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).json()
    assert [attempt["isCorrect"] for attempt in detail["attempts"]] == [False, True]

    invalid = migrated_client.post(
        f"/api/question-bank/items/{item_id}/attempts",
        json={"selectedIndex": 9},
        headers=HEADERS_A,
    )
    assert invalid.status_code == 422

    # The original assessment is untouched.
    result = migrated_client.get(f"/api/assessments/{assessment_id}/result", headers=HEADERS_A)
    assert result.status_code == 200
    assert result.json()["assessment"]["score"] == 1
    assert result.json()["questions"][1]["selectedIndex"] == 1


def test_review_is_idempotent_reschedulable_and_shows_in_plan(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    assessment_id, questions = _assessment(migrated_client, project_id)
    item_id = _collect(migrated_client, assessment_id, questions[1]["id"]).json()["id"]

    target = (date.today() + timedelta(days=3)).isoformat()
    range_query = {"from": target, "to": target}

    summary_before = migrated_client.get("/api/plan", params=range_query, headers=HEADERS_A).json()[
        "summary"
    ]

    added = migrated_client.post(
        "/api/review-items", json={"bankItemId": item_id}, headers=HEADERS_A
    )
    assert added.status_code == 201, added.text
    review = added.json()
    # Defaults to today; the baseline range is empty.
    moved = migrated_client.patch(
        f"/api/review-items/{review['id']}",
        json={"plannedDate": target},
        headers=HEADERS_A,
    )
    assert moved.status_code == 200
    assert moved.json()["plannedDate"] == target

    repeated = migrated_client.post(
        "/api/review-items", json={"bankItemId": item_id}, headers=HEADERS_A
    )
    assert repeated.status_code == 200
    assert repeated.json()["id"] == review["id"]
    assert repeated.json()["plannedDate"] == target

    plan = migrated_client.get("/api/plan", params=range_query, headers=HEADERS_A).json()
    assert [entry["bankItemId"] for entry in plan["reviewEntries"]] == [item_id]
    assert plan["summary"] == summary_before

    foreign = migrated_client.patch(
        f"/api/review-items/{review['id']}",
        json={"plannedDate": target},
        headers=HEADERS_B,
    )
    assert foreign.status_code == 404


def test_project_filter_cross_account_and_deletion_residue(
    migrated_client: TestClient, migrated_database_url: str
) -> None:
    project_id = _project(migrated_client)
    other_project = _project(migrated_client, "另一个项目")
    assessment_id, questions = _assessment(migrated_client, project_id)
    item_id = _collect(migrated_client, assessment_id, questions[1]["id"]).json()["id"]
    migrated_client.post(
        "/api/question-bank/items/" + item_id + "/attempts",
        json={"selectedIndex": 0},
        headers=HEADERS_A,
    )
    migrated_client.post("/api/review-items", json={"bankItemId": item_id}, headers=HEADERS_A)

    listed = migrated_client.get(
        "/api/question-bank/items",
        params={"projectId": project_id},
        headers=HEADERS_A,
    )
    assert len(listed.json()["items"]) == 1
    empty = migrated_client.get(
        "/api/question-bank/items",
        params={"projectId": other_project},
        headers=HEADERS_A,
    )
    assert empty.json()["items"] == []

    foreign = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_B)
    assert foreign.status_code == 404

    deleted = migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A)
    assert deleted.status_code == 204
    assert (
        migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).status_code
        == 404
    )

    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        items = connection.execute(
            "SELECT COUNT(*) FROM question_bank_items WHERE project_id = ?", (project_id,)
        ).fetchone()[0]
        reviews = connection.execute(
            "SELECT COUNT(*) FROM review_items WHERE project_id = ?", (project_id,)
        ).fetchone()[0]
        attempts = connection.execute("SELECT COUNT(*) FROM question_bank_attempts").fetchone()[0]
    assert items == 0
    assert reviews == 0
    # The only attempt belonged to the deleted project's item.
    assert attempts == 0


def test_deleting_assessment_keeps_snapshot_and_clears_references(
    migrated_client: TestClient, migrated_database_url: str
) -> None:
    project_id = _project(migrated_client)
    assessment_id, questions = _assessment(migrated_client, project_id)
    item_id = _collect(migrated_client, assessment_id, questions[1]["id"]).json()["id"]

    deleted = migrated_client.delete(f"/api/assessments/{assessment_id}", headers=HEADERS_A)
    assert deleted.status_code == 204

    item = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A)
    assert item.status_code == 200
    assert item.json()["originalSelectedIndex"] == 1
    assert item.json()["prompt"]

    path = Path(make_url(migrated_database_url).database or "")
    with sqlite3.connect(path) as connection:
        row = connection.execute(
            "SELECT assessment_id, assessment_question_id FROM question_bank_items WHERE id = ?",
            (item_id,),
        ).fetchone()
    assert row == (None, None)
