"""CSV import, imported-item semantics and knowledge-node links."""

from __future__ import annotations

from typing import Any, cast

from fastapi.testclient import TestClient

HEADERS_A = {"X-User-ID": "user-a"}
HEADERS_B = {"X-User-ID": "user-b"}
CSV_HEADERS = {**HEADERS_A, "Content-Type": "text/csv"}

MIXED_CSV = (
    "prompt,options,correct_index,explanation\n"
    "导入了什么？,甲|乙,0,因为甲\n"
    "导入了什么？,甲|乙,0,同一文件里的重复行\n"
    ",甲|乙,0,\n"
    "下标越界,甲|乙,3,\n"
)


def _project(
    client: TestClient, name: str = "导入项目", headers: dict[str, str] = HEADERS_A
) -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _chapter(client: TestClient, project_id: str, title: str = "第一章") -> dict[str, Any]:
    response = client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": title},
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    return cast(dict[str, Any], response.json())


def _node(client: TestClient, chapter_id: str, title: str) -> dict[str, Any]:
    response = client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter_id, "title": title},
        headers=HEADERS_A,
    )
    assert response.status_code == 201, response.text
    return cast(dict[str, Any], response.json())


def _preview(
    client: TestClient,
    project_id: str,
    csv: str = MIXED_CSV,
    headers: dict[str, str] | None = None,
) -> Any:
    return client.post(
        f"/api/question-bank/imports/preview?projectId={project_id}",
        content=csv.encode("utf-8"),
        headers=headers or CSV_HEADERS,
    )


def _import(
    client: TestClient,
    project_id: str,
    csv: str = MIXED_CSV,
    headers: dict[str, str] | None = None,
) -> Any:
    return client.post(
        f"/api/question-bank/imports?projectId={project_id}",
        content=csv.encode("utf-8"),
        headers=headers or CSV_HEADERS,
    )


def _collect_wrong(client: TestClient, project_id: str) -> str:
    created = client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "去重来源",
            "questions": [
                {
                    "kind": "single-choice",
                    "prompt": "哪一句是原文？",
                    "options": ["甲", "乙"],
                    "correctIndex": 0,
                    "points": 1,
                }
            ],
        },
        headers=HEADERS_A,
    )
    assert created.status_code == 201, created.text
    assessment_id = created.json()["id"]
    question_id = client.get(f"/api/assessments/{assessment_id}", headers=HEADERS_A).json()[
        "questions"
    ][0]["id"]
    submitted = client.post(
        f"/api/assessments/{assessment_id}/submit",
        json={"answers": [{"questionId": question_id, "selectedIndex": 1}]},
        headers=HEADERS_A,
    )
    assert submitted.status_code == 200, submitted.text
    collected = client.post(
        "/api/question-bank/items",
        json={"assessmentId": assessment_id, "questionId": question_id},
        headers=HEADERS_A,
    )
    assert collected.status_code == 201, collected.text
    return str(collected.json()["id"])


def test_preview_classifies_rows_without_writing(migrated_client: TestClient) -> None:
    project_id = _project(migrated_client)

    preview = _preview(migrated_client, project_id)
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["total"] == 4
    assert body["importable"] == 1
    assert body["duplicate"] == 1
    assert body["invalid"] == 2
    assert [row["line"] for row in body["rows"]] == [2, 3, 4, 5]
    assert body["rows"][1]["status"] == "duplicate"
    assert body["rows"][2]["reason"] == "empty_prompt"
    assert body["rows"][3]["reason"] == "invalid_correct_index"

    bank = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()
    assert bank["items"] == []


def test_confirm_saves_only_importable_rows_and_repeat_adds_nothing(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)

    confirmed = _import(migrated_client, project_id)
    assert confirmed.status_code == 201, confirmed.text
    body = confirmed.json()
    assert (body["imported"], body["duplicate"], body["invalid"]) == (1, 1, 2)
    assert body["rows"][0]["status"] == "imported"

    items = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"]
    assert len(items) == 1
    item = items[0]
    assert item["origin"] == "import"
    assert item["originalSelectedIndex"] is None
    assert item["originalAnsweredAt"] is None
    assert item["prompt"] == "导入了什么？"

    again_preview = _preview(migrated_client, project_id)
    assert again_preview.json()["importable"] == 0
    assert again_preview.json()["duplicate"] == 2

    again = _import(migrated_client, project_id)
    assert again.status_code == 200, again.text
    assert again.json()["imported"] == 0
    assert again.json()["duplicate"] == 2
    count = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"]
    assert len(count) == 1


def test_collected_item_with_the_same_content_is_a_duplicate(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    _collect_wrong(migrated_client, project_id)
    csv = "prompt,options,correct_index,explanation\n 哪一句是原文？ ,甲 | 乙,0,\n"

    preview = _preview(migrated_client, project_id, csv)
    assert preview.json()["importable"] == 0
    assert preview.json()["duplicate"] == 1

    confirmed = _import(migrated_client, project_id, csv)
    assert confirmed.status_code == 200
    assert confirmed.json()["imported"] == 0

    items = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"]
    assert len(items) == 1
    assert items[0]["origin"] == "assessment"


def test_import_accepts_bom_and_rejects_bad_header(migrated_client: TestClient) -> None:
    project_id = _project(migrated_client)
    bom = "﻿prompt,options,correct_index,explanation\nBOM 行,甲|乙,1,\n"
    assert _preview(migrated_client, project_id, bom).status_code == 200

    bad = _preview(migrated_client, project_id, "question,options\n题目,甲|乙\n")
    assert bad.status_code == 422
    assert bad.json()["code"] == "invalid_header"


def test_imported_item_can_be_practised_without_an_original_answer(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    _import(migrated_client, project_id)
    item_id = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"][0]["id"]

    attempt = migrated_client.post(
        f"/api/question-bank/items/{item_id}/attempts",
        json={"selectedIndex": 1},
        headers=HEADERS_A,
    )
    assert attempt.status_code == 201, attempt.text
    assert attempt.json()["isCorrect"] is False

    detail = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).json()
    assert detail["origin"] == "import"
    assert detail["originalSelectedIndex"] is None
    assert detail["originalAnsweredAt"] is None
    assert detail["revealed"] is True
    assert detail["correctIndex"] == 0
    assert detail["explanation"] == "因为甲"


def test_items_link_to_project_nodes_and_filter_by_them(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    chapter = _chapter(migrated_client, project_id)
    first = _node(migrated_client, chapter["id"], "甲节点")
    second = _node(migrated_client, chapter["id"], "乙节点")
    _import(migrated_client, project_id)
    item_id = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"][0]["id"]

    linked = migrated_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": [first["id"], second["id"]]},
        headers=HEADERS_A,
    )
    assert linked.status_code == 200, linked.text
    assert linked.json()["knowledgeNodeIds"] == sorted([first["id"], second["id"]])

    filtered = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}&nodeId={first['id']}",
        headers=HEADERS_A,
    ).json()["items"]
    assert [item["id"] for item in filtered] == [item_id]

    cleared = migrated_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": []},
        headers=HEADERS_A,
    )
    assert cleared.json()["knowledgeNodeIds"] == []
    empty = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}&nodeId={first['id']}",
        headers=HEADERS_A,
    )
    assert empty.status_code == 200
    assert empty.json()["items"] == []


def test_node_links_reject_foreign_project_and_foreign_user(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    chapter = _chapter(migrated_client, project_id)
    node = _node(migrated_client, chapter["id"], "本项目节点")
    _import(migrated_client, project_id)
    item_id = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"][0]["id"]

    other_project = _project(migrated_client, "另一个项目")
    other_chapter = _chapter(migrated_client, other_project, "另一章")
    foreign_node = _node(migrated_client, other_chapter["id"], "外部节点")

    cross_project = migrated_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": [node["id"], foreign_node["id"]]},
        headers=HEADERS_A,
    )
    assert cross_project.status_code == 404
    assert (
        migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).json()[
            "knowledgeNodeIds"
        ]
        == []
    )

    foreign_user = migrated_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": [node["id"]]},
        headers=HEADERS_B,
    )
    assert foreign_user.status_code == 404


def test_deleting_a_node_keeps_the_item_and_removes_only_that_link(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    chapter = _chapter(migrated_client, project_id)
    first = _node(migrated_client, chapter["id"], "甲节点")
    second = _node(migrated_client, chapter["id"], "乙节点")
    _import(migrated_client, project_id)
    item_id = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"][0]["id"]
    migrated_client.put(
        f"/api/question-bank/items/{item_id}/nodes",
        json={"knowledgeNodeIds": [first["id"], second["id"]]},
        headers=HEADERS_A,
    )

    removed = migrated_client.delete(f"/api/knowledge/nodes/{first['id']}", headers=HEADERS_A)
    assert removed.status_code == 204, removed.text

    detail = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A)
    assert detail.status_code == 200
    assert detail.json()["knowledgeNodeIds"] == [second["id"]]

    chapter_removed = migrated_client.delete(
        f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A
    )
    assert chapter_removed.status_code == 204, chapter_removed.text
    kept = migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_A).json()
    assert kept["knowledgeNodeIds"] == []


def test_import_and_links_are_scoped_to_the_authenticated_user(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)

    for response in (
        _preview(migrated_client, project_id, headers={**HEADERS_B, "Content-Type": "text/csv"}),
        _import(migrated_client, project_id, headers={**HEADERS_B, "Content-Type": "text/csv"}),
    ):
        assert response.status_code == 404

    _import(migrated_client, project_id)
    item_id = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"][0]["id"]
    assert (
        migrated_client.get(f"/api/question-bank/items/{item_id}", headers=HEADERS_B).status_code
        == 404
    )


def test_empty_option_segment_is_invalid_not_silently_dropped(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    csv = "prompt,options,correct_index,explanation\n空选项,甲||乙,0,\n空白选项,甲| |乙,0,\n"

    preview = _preview(migrated_client, project_id, csv)
    assert preview.status_code == 200
    body = preview.json()
    assert body["importable"] == 0
    assert body["invalid"] == 2
    assert all(row["reason"] == "invalid_options" for row in body["rows"])


def test_quoted_multiline_prompt_keeps_physical_line_numbers(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    csv = 'prompt,options,correct_index,explanation\n"第一行\n第二行",甲|乙,0,\n第三行,甲|乙,1,\n'

    preview = _preview(migrated_client, project_id, csv)
    assert preview.status_code == 200
    rows = preview.json()["rows"]
    assert [row["line"] for row in rows] == [2, 4]
    assert rows[0]["prompt"] == "第一行\n第二行"
    assert rows[1]["status"] == "importable"


def test_invalid_utf8_and_unparsable_csv_are_422(migrated_client: TestClient) -> None:
    project_id = _project(migrated_client)

    invalid_utf8 = migrated_client.post(
        f"/api/question-bank/imports/preview?projectId={project_id}",
        content=b"\xff\xfe\x00\x00",
        headers=CSV_HEADERS,
    )
    assert invalid_utf8.status_code == 422
    assert invalid_utf8.json()["code"] == "invalid_csv"

    # A quoted field over csv's 128 KiB limit raises csv.Error, not a 500.
    too_wide = "prompt,options,correct_index,explanation\n" + "x" * 200_000 + ",甲|乙,0,\n"
    unparsable = _preview(migrated_client, project_id, too_wide)
    assert unparsable.status_code == 422
    assert unparsable.json()["code"] == "invalid_csv"
    assert unparsable.json()["details"]["reason"] == "malformed_csv"


def test_unclosed_quote_is_rejected_by_preview_and_confirm(
    migrated_client: TestClient,
) -> None:
    project_id = _project(migrated_client)
    csv = 'prompt,options,correct_index,explanation\n正常记录,甲|乙,0,\n"未闭合的引号,甲|乙,0,\n'

    preview = _preview(migrated_client, project_id, csv)
    assert preview.status_code == 422
    assert preview.json()["code"] == "invalid_csv"
    assert preview.json()["details"]["reason"] == "malformed_csv"

    confirmed = _import(migrated_client, project_id, csv)
    assert confirmed.status_code == 422
    assert confirmed.json()["code"] == "invalid_csv"

    bank = migrated_client.get(
        f"/api/question-bank/items?projectId={project_id}", headers=HEADERS_A
    ).json()["items"]
    assert bank == []
