"""评估与学习证据 API。

对应 openspec/changes/assessment-domain 的 spec：

* An assessment belongs to one learning project owned by the caller
* An assessment covers knowledge nodes of its own project
* Assessments contain objective questions only
* Answering a draft assessment records answers and scores deterministically
* The answering view does not reveal correct answers
* Results form traceable learning evidence
* Mastery is derived from completed assessment evidence
* Draft assessments can be edited or deleted by their owner
* Deleting a node or a project removes the related assessment links
* The project reports a queryable assessment relation and evidence count
* Cross-account access is reported as not found
* Assessment data is persisted
"""

from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, IdentityResolver

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}

ASSESSMENT_FIELDS = {
    "id",
    "projectId",
    "title",
    "description",
    "kind",
    "status",
    "score",
    "maxScore",
    "knowledgeNodeIds",
    "questionCount",
    "createdAt",
    "updatedAt",
    "completedAt",
}


def _create_project(client: TestClient, headers: dict[str, str], name: str = "线性代数") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_node(
    client: TestClient, headers: dict[str, str], project_id: str, title: str = "向量"
) -> str:
    chapter = client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": "第一章"},
        headers=headers,
    )
    assert chapter.status_code == 201, chapter.text
    node = client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter.json()["id"], "title": title},
        headers=headers,
    )
    assert node.status_code == 201, node.text
    return str(node.json()["id"])


def _question(
    prompt: str = "1+1=?",
    options: list[str] | None = None,
    correct_index: int = 0,
    points: int = 1,
    kind: str = "single-choice",
) -> dict[str, Any]:
    return {
        "kind": kind,
        "prompt": prompt,
        "options": options if options is not None else ["1", "2"],
        "correctIndex": correct_index,
        "points": points,
    }


def _create_assessment(
    client: TestClient,
    headers: dict[str, str],
    project_id: str,
    *,
    node_ids: list[str] | None = None,
    questions: list[dict[str, Any]] | None = None,
    title: str = "阶段自测",
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "projectId": project_id,
        "title": title,
        "knowledgeNodeIds": node_ids or [],
        "questions": questions or [_question()],
    }
    response = client.post("/api/assessments", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def _submit(
    client: TestClient, headers: dict[str, str], assessment_id: str, answers: list[dict[str, Any]]
) -> Any:
    return client.post(
        f"/api/assessments/{assessment_id}/submit", json={"answers": answers}, headers=headers
    )


# ------------------------------------------------------------------ 创建


def test_创建评估返回草稿字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)

    body = _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node_id])

    assert set(body) == ASSESSMENT_FIELDS
    assert body["status"] == "draft"
    assert body["score"] is None
    assert body["maxScore"] is None
    assert body["completedAt"] is None
    assert body["knowledgeNodeIds"] == [node_id]
    assert body["questionCount"] == 1


def test_评估必须归属自己的项目(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)

    missing = migrated_client.post(
        "/api/assessments",
        json={"title": "无项目评估", "questions": [_question()]},
        headers=HEADERS_A,
    )
    foreign = migrated_client.post(
        "/api/assessments",
        json={"projectId": project_id, "title": "越权评估", "questions": [_question()]},
        headers=HEADERS_B,
    )

    assert missing.status_code == 422
    assert foreign.status_code == 404


def test_知识点必须属于评估所在项目(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目一")
    other_project = _create_project(migrated_client, HEADERS_A, "项目二")
    foreign_node = _create_node(migrated_client, HEADERS_A, other_project)

    response = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "跨项目知识点",
            "knowledgeNodeIds": [foreign_node],
            "questions": [_question()],
        },
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert response.json()["message"] == "知识点不属于该学习项目"


def test_别人的知识点按_404_拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    foreign_node = _create_node(
        migrated_client, HEADERS_B, _create_project(migrated_client, HEADERS_B, "别人的项目")
    )

    response = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "越权知识点",
            "knowledgeNodeIds": [foreign_node],
            "questions": [_question()],
        },
        headers=HEADERS_A,
    )

    assert response.status_code == 404


def test_题目校验拒绝不可客观判定的输入(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)

    empty = migrated_client.post(
        "/api/assessments",
        json={"projectId": project_id, "title": "没有题目", "questions": []},
        headers=HEADERS_A,
    )
    bad_kind = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "主观题",
            "questions": [_question(kind="essay")],
        },
        headers=HEADERS_A,
    )
    one_option = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "单选项",
            "questions": [_question(options=["只有一个"])],
        },
        headers=HEADERS_A,
    )
    bad_index = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "答案越界",
            "questions": [_question(correct_index=5)],
        },
        headers=HEADERS_A,
    )
    zero_points = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "零分题",
            "questions": [_question(points=0)],
        },
        headers=HEADERS_A,
    )

    for response in (empty, bad_kind, one_option, bad_index, zero_points):
        assert response.status_code == 422, response.text
        assert response.json()["code"] == "invalid_input"


def test_判断题的选项由服务端固定(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        questions=[_question(kind="true-false", options=[], correct_index=1)],
    )

    detail = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()

    assert detail["questions"][0]["options"] == ["正确", "错误"]


def test_作答视图不下发正确答案(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)

    detail = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()

    question = detail["questions"][0]
    assert "correctIndex" not in question
    assert "correct_index" not in question
    assert set(question) == {"id", "position", "kind", "prompt", "options", "points"}


def test_草稿没有结果(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)

    response = migrated_client.get(f"/api/assessments/{created['id']}/result", headers=HEADERS_A)

    assert response.status_code == 409
    assert response.json()["code"] == "conflict"


def test_列表按账号隔离并支持项目与状态过滤(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    _create_assessment(migrated_client, HEADERS_A, first, title="项目一评估")
    _create_assessment(migrated_client, HEADERS_A, second, title="项目二评估")

    all_items = migrated_client.get("/api/assessments", headers=HEADERS_A).json()
    filtered = migrated_client.get(f"/api/assessments?projectId={first}", headers=HEADERS_A).json()
    other_account = migrated_client.get("/api/assessments", headers=HEADERS_B).json()

    assert {item["title"] for item in all_items} == {"项目一评估", "项目二评估"}
    assert [item["title"] for item in filtered] == ["项目一评估"]
    assert other_account == []


# ------------------------------------------------------------------ 更新


def test_草稿可以编辑(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)

    response = migrated_client.patch(
        f"/api/assessments/{created['id']}",
        json={
            "title": "改名后的评估",
            "description": "说明",
            "questions": [_question(prompt="2+2=?", options=["3", "4"], correct_index=1)],
        },
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "改名后的评估"
    assert body["description"] == "说明"
    assert body["questionCount"] == 1

    detail = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()
    assert detail["questions"][0]["prompt"] == "2+2=?"


def test_评估不能更换所属项目(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    created = _create_assessment(migrated_client, HEADERS_A, first)

    response = migrated_client.patch(
        f"/api/assessments/{created['id']}",
        json={"projectId": second},
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert response.json()["message"] == "评估不能更换所属项目"


def test_已完成的评估不能再编辑(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)
    submitted = _submit(
        migrated_client,
        HEADERS_A,
        created["id"],
        [
            {
                "questionId": _question_ids(migrated_client, HEADERS_A, created["id"])[0],
                "selectedIndex": 0,
            }
        ],
    )
    assert submitted.status_code == 200, submitted.text

    response = migrated_client.patch(
        f"/api/assessments/{created['id']}", json={"title": "改不了"}, headers=HEADERS_A
    )

    assert response.status_code == 409
    assert response.json()["code"] == "conflict"


def _question_ids(client: TestClient, headers: dict[str, str], assessment_id: str) -> list[str]:
    detail = client.get(f"/api/assessments/{assessment_id}", headers=headers).json()
    return [question["id"] for question in detail["questions"]]


# ------------------------------------------------------------------ 提交


def test_全部答对得到满分(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        questions=[
            _question(prompt="1+1", options=["2", "3"], correct_index=0, points=2),
            _question(prompt="2+2", options=["3", "4"], correct_index=1, points=3),
        ],
    )
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])

    response = _submit(
        migrated_client,
        HEADERS_A,
        created["id"],
        [
            {"questionId": ids[0], "selectedIndex": 0},
            {"questionId": ids[1], "selectedIndex": 1},
        ],
    )

    assert response.status_code == 200, response.text
    result = response.json()
    assert result["assessment"]["status"] == "completed"
    assert result["assessment"]["score"] == 5
    assert result["assessment"]["maxScore"] == 5
    assert result["assessment"]["completedAt"] is not None
    assert all(question["isCorrect"] for question in result["questions"])


def test_部分答对按题目分值计分(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        questions=[
            _question(prompt="1+1", options=["2", "3"], correct_index=0, points=2),
            _question(prompt="2+2", options=["3", "4"], correct_index=1, points=3),
        ],
    )
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])

    result = _submit(
        migrated_client,
        HEADERS_A,
        created["id"],
        [
            {"questionId": ids[0], "selectedIndex": 0},
            {"questionId": ids[1], "selectedIndex": 0},
        ],
    ).json()

    assert result["assessment"]["score"] == 2
    assert result["assessment"]["maxScore"] == 5
    assert result["questions"][1]["isCorrect"] is False
    assert result["questions"][1]["pointsAwarded"] == 0


def test_漏答与重复作答都被拒绝且不落库(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        questions=[_question(prompt="1"), _question(prompt="2")],
    )
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])

    missing = _submit(
        migrated_client, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 0}]
    )
    duplicate = _submit(
        migrated_client,
        HEADERS_A,
        created["id"],
        [
            {"questionId": ids[0], "selectedIndex": 0},
            {"questionId": ids[0], "selectedIndex": 1},
        ],
    )

    assert missing.status_code == 422
    assert duplicate.status_code == 422
    # 提交失败不应留下任何作答：评估仍是草稿。
    detail = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()
    assert detail["assessment"]["status"] == "draft"


def test_选项越界被拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])

    response = _submit(
        migrated_client, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 9}]
    )

    assert response.status_code == 422


def test_重复提交返回_409(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])
    answers = [{"questionId": ids[0], "selectedIndex": 0}]

    assert _submit(migrated_client, HEADERS_A, created["id"], answers).status_code == 200
    second = _submit(migrated_client, HEADERS_A, created["id"], answers)

    assert second.status_code == 409
    assert second.json()["code"] == "conflict"


def test_结果视图给出正确答案与本人作答(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        questions=[_question(prompt="1+1", options=["2", "3"], correct_index=0)],
    )
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])
    _submit(migrated_client, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 1}])

    result = migrated_client.get(
        f"/api/assessments/{created['id']}/result", headers=HEADERS_A
    ).json()

    question = result["questions"][0]
    assert question["correctIndex"] == 0
    assert question["selectedIndex"] == 1
    assert question["isCorrect"] is False


# ------------------------------------------------------------------ 掌握度


def test_没有证据的知识点没有掌握度(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)

    body = migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()

    assert body["mastery"] is None


def test_草稿评估不产生证据(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)
    _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node_id])

    body = migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()

    assert body["mastery"] is None


def test_提交后知识点获得掌握度与证据(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)
    created = _create_assessment(
        migrated_client,
        HEADERS_A,
        project_id,
        node_ids=[node_id],
        title="第一章自测",
        questions=[
            _question(prompt="1", options=["对", "错"], correct_index=0, points=3),
            _question(prompt="2", options=["对", "错"], correct_index=0, points=1),
        ],
    )
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])
    _submit(
        migrated_client,
        HEADERS_A,
        created["id"],
        [
            {"questionId": ids[0], "selectedIndex": 0},
            {"questionId": ids[1], "selectedIndex": 1},
        ],
    )

    body = migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()
    mastery = body["mastery"]

    assert mastery["percent"] == 75
    assert mastery["level"] == "familiar"
    assert mastery["basis"] == "recorded"
    assert len(mastery["evidence"]) == 1
    evidence = mastery["evidence"][0]
    assert evidence["assessmentId"] == created["id"]
    assert "第一章自测" in evidence["source"]
    assert evidence["basis"] == "recorded"


def test_掌握等级按阈值划分(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)

    def submit_ratio(correct: int, total: int) -> None:
        questions = [_question(prompt=f"q{index}") for index in range(total)]
        created = _create_assessment(
            migrated_client, HEADERS_A, project_id, node_ids=[node_id], questions=questions
        )
        ids = _question_ids(migrated_client, HEADERS_A, created["id"])
        answers = [
            {"questionId": question_id, "selectedIndex": 0 if index < correct else 1}
            for index, question_id in enumerate(ids)
        ]
        assert _submit(migrated_client, HEADERS_A, created["id"], answers).status_code == 200

    submit_ratio(1, 2)  # 50%
    percent = migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()[
        "mastery"
    ]["percent"]
    assert percent == 50
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()["mastery"][
            "level"
        ]
        == "learning"
    )


def test_多次评估汇总而不是只看最近一次(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)

    def submit(correct: bool) -> None:
        created = _create_assessment(
            migrated_client, HEADERS_A, project_id, node_ids=[node_id], questions=[_question()]
        )
        ids = _question_ids(migrated_client, HEADERS_A, created["id"])
        _submit(
            migrated_client,
            HEADERS_A,
            created["id"],
            [{"questionId": ids[0], "selectedIndex": 0 if correct else 1}],
        )

    submit(True)
    submit(True)
    submit(False)  # 最近一次答错

    mastery = migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()[
        "mastery"
    ]

    assert mastery["percent"] == 67
    assert len(mastery["evidence"]) == 3


# ------------------------------------------------------------------ 删除


def test_删除评估后证据随之消失(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)
    created = _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node_id])
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])
    _submit(migrated_client, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 0}])
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()["mastery"]
        is not None
    )

    assert (
        migrated_client.delete(f"/api/assessments/{created['id']}", headers=HEADERS_A).status_code
        == 204
    )

    assert (
        migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).status_code
        == 404
    )
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).json()["mastery"]
        is None
    )


def test_删除知识点保留评估但断开关联(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)
    created = _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node_id])

    assert (
        migrated_client.delete(f"/api/knowledge/nodes/{node_id}", headers=HEADERS_A).status_code
        == 204
    )

    body = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()
    assert body["assessment"]["knowledgeNodeIds"] == []


def test_删除项目连带删除评估与作答(
    migrated_client: TestClient, migrated_database_url: str
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)
    created = _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node_id])
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])
    _submit(migrated_client, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 0}])

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    assert (
        migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).status_code
        == 404
    )
    path = Path(migrated_database_url.split("///", maxsplit=1)[1])
    with sqlite3.connect(path) as connection:
        counts = {
            table: connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
            for table in ("assessments", "assessment_questions", "assessment_answers")
        }
    assert counts == {"assessments": 0, "assessment_questions": 0, "assessment_answers": 0}


# ------------------------------------------------------------ 隔离与项目集成


def test_跨账号读改删提交都按_404_处理(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id, title="机密评估")
    ids = _question_ids(migrated_client, HEADERS_A, created["id"])

    read = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_B)
    patch = migrated_client.patch(
        f"/api/assessments/{created['id']}", json={"title": "改掉"}, headers=HEADERS_B
    )
    submit = _submit(
        migrated_client, HEADERS_B, created["id"], [{"questionId": ids[0], "selectedIndex": 0}]
    )
    result = migrated_client.get(f"/api/assessments/{created['id']}/result", headers=HEADERS_B)
    remove = migrated_client.delete(f"/api/assessments/{created['id']}", headers=HEADERS_B)

    for response in (read, patch, submit, result, remove):
        assert response.status_code == 404
    assert "机密评估" not in read.text


def test_项目关系与证据计数反映评估(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    draft = _create_assessment(migrated_client, HEADERS_A, project_id, title="草稿评估")
    completed = _create_assessment(migrated_client, HEADERS_A, project_id, title="已完成评估")
    ids = _question_ids(migrated_client, HEADERS_A, completed["id"])
    _submit(
        migrated_client, HEADERS_A, completed["id"], [{"questionId": ids[0], "selectedIndex": 0}]
    )

    body = migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).json()

    assert body["relationsAvailability"]["assessmentIds"] == "available"
    assert set(body["assessmentIds"]) == {draft["id"], completed["id"]}
    assert body["progress"]["evidenceCount"] == 1
    assert "已记录 1 次评估" in body["progress"]["summary"]


def test_评估在应用重启后仍然存在(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> None:
    first_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(first_app) as first:
        project_id = _create_project(first, HEADERS_A, "持久化项目")
        created = _create_assessment(first, HEADERS_A, project_id)
        ids = _question_ids(first, HEADERS_A, created["id"])
        _submit(first, HEADERS_A, created["id"], [{"questionId": ids[0], "selectedIndex": 0}])

    second_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(second_app) as second:
        response = second.get(f"/api/assessments/{created['id']}/result", headers=HEADERS_A)

    assert response.status_code == 200
    body = response.json()
    assert body["assessment"]["status"] == "completed"
    assert body["questions"][0]["selectedIndex"] == 0


def _submit_scores(
    client: TestClient,
    headers: dict[str, str],
    project_id: str,
    node_id: str | None,
    pattern: list[tuple[int, bool]],
) -> dict[str, Any]:
    """按「分值, 是否答对」创建一次评估并提交，返回知识点掌握度。"""
    questions = [
        {
            "kind": "single-choice",
            "prompt": f"q{index}",
            "options": ["对", "错"],
            "correctIndex": 0,
            "points": points,
        }
        for index, (points, _) in enumerate(pattern)
    ]
    created = _create_assessment(
        client,
        headers,
        project_id,
        node_ids=[node_id] if node_id else [],
        questions=questions,
    )
    ids = _question_ids(client, headers, created["id"])
    answers = [
        {
            "questionId": question_id,
            "selectedIndex": 0 if correct else 1,
        }
        for question_id, (_, correct) in zip(ids, pattern, strict=True)
    ]
    response = _submit(client, headers, created["id"], answers)
    assert response.status_code == 200, response.text
    if node_id is None:
        payload: dict[str, Any] = response.json()
        return payload
    mastery: dict[str, Any] = client.get(f"/api/knowledge/nodes/{node_id}", headers=headers).json()[
        "mastery"
    ]
    return mastery


def test_掌握度百分比按四舍五入而不是银行家舍入(migrated_client: TestClient) -> None:
    """169 / 200 = 84.5：必须进位到 85（掌握），与前端 Mock 的 Math.round 一致。"""
    project_id = _create_project(migrated_client, HEADERS_A)
    node_id = _create_node(migrated_client, HEADERS_A, project_id)

    mastery = _submit_scores(
        migrated_client,
        HEADERS_A,
        project_id,
        node_id,
        [(100, True), (69, True), (31, False)],
    )

    assert mastery["percent"] == 85
    assert mastery["level"] == "mastered"


def test_掌握度阈值边界(migrated_client: TestClient) -> None:
    """60 分进入「熟悉」、84 仍是「熟悉」、85 才是「掌握」。"""
    project_id = _create_project(migrated_client, HEADERS_A)

    cases = [
        ([(3, True), (2, False)], 60, "familiar"),
        ([(21, True), (4, False)], 84, "familiar"),
        ([(17, True), (3, False)], 85, "mastered"),
        ([(2, True), (3, False)], 40, "learning"),
    ]
    for pattern, expected_percent, expected_level in cases:
        node_id = _create_node(migrated_client, HEADERS_A, project_id, f"节点 {expected_percent}")
        mastery = _submit_scores(migrated_client, HEADERS_A, project_id, node_id, pattern)
        assert mastery["percent"] == expected_percent
        assert mastery["level"] == expected_level


def test_题目必须显式声明正确答案(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)

    response = migrated_client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "缺少正确答案",
            "questions": [
                {"kind": "single-choice", "prompt": "q", "options": ["a", "b"], "points": 1}
            ],
        },
        headers=HEADERS_A,
    )

    assert response.status_code == 422


def test_删除章节会断开评估与知识点的关联(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    chapter = migrated_client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": "第一章"},
        headers=HEADERS_A,
    ).json()
    node = migrated_client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter["id"], "title": "节点"},
        headers=HEADERS_A,
    ).json()
    created = _create_assessment(migrated_client, HEADERS_A, project_id, node_ids=[node["id"]])

    assert (
        migrated_client.delete(
            f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A
        ).status_code
        == 204
    )

    body = migrated_client.get(f"/api/assessments/{created['id']}", headers=HEADERS_A).json()
    assert body["assessment"]["knowledgeNodeIds"] == []
