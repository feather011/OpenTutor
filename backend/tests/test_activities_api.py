"""学习活动 API。

对应 openspec/changes/activity-domain 的 spec：

* Successful business operations produce activity records
* Failed or read-only requests produce no activity
* Unchanged updates do not add noise
* Activities are listed in reverse chronological order
* Cross-account access is reported as not found
* Activity history survives deletion of the business object
* An owner can remove their own activity record
* Activity data is persisted
"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, IdentityResolver

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}


def _activities(client: TestClient, headers: dict[str, str], **params: Any) -> list[dict[str, Any]]:
    response = client.get("/api/activities", headers=headers, params=params)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()
    return items


def _titles(client: TestClient, headers: dict[str, str], **params: Any) -> list[str]:
    return [item["title"] for item in _activities(client, headers, **params)]


def _create_project(client: TestClient, headers: dict[str, str], name: str = "线性代数") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_node(client: TestClient, headers: dict[str, str], project_id: str, title: str) -> str:
    chapter = client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": f"章节 {title}"},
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


def _create_assessment(
    client: TestClient, headers: dict[str, str], project_id: str
) -> dict[str, Any]:
    response = client.post(
        "/api/assessments",
        json={
            "projectId": project_id,
            "title": "阶段自测",
            "questions": [
                {
                    "kind": "single-choice",
                    "prompt": "1+1=?",
                    "options": ["1", "2"],
                    "correctIndex": 1,
                    "points": 2,
                }
            ],
        },
        headers=headers,
    )
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


# ------------------------------------------------------------ 各领域生成活动


def test_创建项目产生活动并带项目名快照(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "线性代数")

    items = _activities(migrated_client, HEADERS_A)

    assert len(items) == 1
    activity = items[0]
    assert activity["kind"] == "project"
    assert activity["projectId"] == project_id
    assert activity["projectName"] == "线性代数"
    assert "线性代数" in activity["title"]
    assert activity["occurredAt"].endswith("Z")


def test_项目改名不产生活动但状态变更产生(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    before = len(_activities(migrated_client, HEADERS_A))

    migrated_client.patch(
        f"/api/projects/{project_id}", json={"name": "改个名字"}, headers=HEADERS_A
    )
    assert len(_activities(migrated_client, HEADERS_A)) == before

    migrated_client.patch(
        f"/api/projects/{project_id}", json={"status": "paused"}, headers=HEADERS_A
    )
    titles = _titles(migrated_client, HEADERS_A)
    assert any("状态改为「暂停」" in title for title in titles)


def test_资源创建编辑与删除产生活动且无变化编辑不产生(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = migrated_client.post(
        "/api/resources",
        json={"title": "教材", "projectIds": [project_id]},
        headers=HEADERS_A,
    ).json()
    assert any("添加了资源「教材」" in title for title in _titles(migrated_client, HEADERS_A))

    before = len(_activities(migrated_client, HEADERS_A))
    migrated_client.patch(
        f"/api/resources/{created['id']}", json={"title": "教材"}, headers=HEADERS_A
    )
    assert len(_activities(migrated_client, HEADERS_A)) == before

    migrated_client.patch(
        f"/api/resources/{created['id']}", json={"title": "教材（修订）"}, headers=HEADERS_A
    )
    assert any("更新了资源" in title for title in _titles(migrated_client, HEADERS_A))

    migrated_client.delete(f"/api/resources/{created['id']}", headers=HEADERS_A)
    assert any(
        "删除了资源「教材（修订）」" in title for title in _titles(migrated_client, HEADERS_A)
    )


def test_任务状态流转与删除产生活动(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "读第 2 章"}, headers=HEADERS_A
    ).json()

    migrated_client.patch(f"/api/tasks/{task['id']}", json={"status": "done"}, headers=HEADERS_A)
    migrated_client.patch(f"/api/tasks/{task['id']}", json={"status": "todo"}, headers=HEADERS_A)
    migrated_client.delete(f"/api/tasks/{task['id']}", headers=HEADERS_A)

    titles = _titles(migrated_client, HEADERS_A)
    assert any("创建了任务「读第 2 章」" in title for title in titles)
    assert any("完成了任务「读第 2 章」" in title for title in titles)
    assert any("重新打开了任务「读第 2 章」" in title for title in titles)
    assert any("删除了任务「读第 2 章」" in title for title in titles)


def test_知识结构操作产生活动(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    chapter = migrated_client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": "第一章"},
        headers=HEADERS_A,
    ).json()
    node = migrated_client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter["id"], "title": "向量"},
        headers=HEADERS_A,
    ).json()
    migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}", json={"objective": "能解释定义"}, headers=HEADERS_A
    )
    migrated_client.delete(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A)
    migrated_client.delete(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A)

    titles = _titles(migrated_client, HEADERS_A)
    assert any("创建了章节「第一章」" in title for title in titles)
    assert any("创建了知识点「向量」" in title for title in titles)
    assert any("更新了知识点「向量」" in title for title in titles)
    assert any("删除了知识点「向量」" in title for title in titles)
    assert any("删除了章节「第一章」" in title for title in titles)


def test_评估创建提交与删除产生活动(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)
    ids = [
        question["id"]
        for question in migrated_client.get(
            f"/api/assessments/{created['id']}", headers=HEADERS_A
        ).json()["questions"]
    ]

    migrated_client.post(
        f"/api/assessments/{created['id']}/submit",
        json={"answers": [{"questionId": ids[0], "selectedIndex": 1}]},
        headers=HEADERS_A,
    )
    # 重复提交被拒绝，不应再产生活动。
    before = len(_activities(migrated_client, HEADERS_A))
    migrated_client.post(
        f"/api/assessments/{created['id']}/submit",
        json={"answers": [{"questionId": ids[0], "selectedIndex": 1}]},
        headers=HEADERS_A,
    )
    assert len(_activities(migrated_client, HEADERS_A)) == before

    migrated_client.delete(f"/api/assessments/{created['id']}", headers=HEADERS_A)

    items = _activities(migrated_client, HEADERS_A)
    completed = [item for item in items if item["title"] == "完成了评估「阶段自测」"]
    assert completed and completed[0]["outcome"] == "得分 2 / 2"
    assert any("创建了评估「阶段自测」" in item["title"] for item in items)
    assert any("删除了评估「阶段自测」" in item["title"] for item in items)


def test_失败请求不产生活动(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    before = len(_activities(migrated_client, HEADERS_A))

    # 422：空标题
    migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "   "}, headers=HEADERS_A
    )
    # 404：别人的项目
    migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "越权"}, headers=HEADERS_B
    )
    # 只读
    migrated_client.get("/api/projects", headers=HEADERS_A)

    assert len(_activities(migrated_client, HEADERS_A)) == before


# ------------------------------------------------------------ 查询语义


def test_活动按时间倒序并可限制条数(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "任务一"}, headers=HEADERS_A
    )
    migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "任务二"}, headers=HEADERS_A
    )

    items = _activities(migrated_client, HEADERS_A)
    times = [item["occurredAt"] for item in items]
    assert times == sorted(times, reverse=True)
    assert items[0]["title"] == "创建了任务「任务二」"

    limited = _activities(migrated_client, HEADERS_A, limit=1)
    assert len(limited) == 1


def test_limit_越界被拒绝(migrated_client: TestClient) -> None:
    for value in (0, 101):
        response = migrated_client.get(
            "/api/activities", params={"limit": value}, headers=HEADERS_A
        )
        assert response.status_code == 422, value


def test_按项目过滤(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    migrated_client.post(
        "/api/tasks", json={"projectId": first, "title": "项目一任务"}, headers=HEADERS_A
    )

    filtered = _activities(migrated_client, HEADERS_A, projectId=first)

    assert filtered
    assert all(item["projectId"] == first for item in filtered)
    assert any(item["title"] == "创建了任务「项目一任务」" for item in filtered)
    assert not any(item["projectId"] == second for item in filtered)


def test_跨账号隔离(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "机密项目")
    activity = _activities(migrated_client, HEADERS_A)[0]

    assert _activities(migrated_client, HEADERS_B) == []

    remove = migrated_client.delete(f"/api/activities/{activity['id']}", headers=HEADERS_B)
    assert remove.status_code == 404
    assert len(_activities(migrated_client, HEADERS_A)) == 1

    # 项目本身也按账号隔离。
    assert migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_B).status_code == 404


def test_删除自己的活动(migrated_client: TestClient) -> None:
    _create_project(migrated_client, HEADERS_A)
    activity = _activities(migrated_client, HEADERS_A)[0]

    assert (
        migrated_client.delete(f"/api/activities/{activity['id']}", headers=HEADERS_A).status_code
        == 204
    )
    assert _activities(migrated_client, HEADERS_A) == []
    assert (
        migrated_client.delete(f"/api/activities/{activity['id']}", headers=HEADERS_A).status_code
        == 404
    )


# ------------------------------------------------------------ 删除后的历史


def test_删除项目后历史活动仍可读并带项目名快照(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "待删项目")
    migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "任务"}, headers=HEADERS_A
    )

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    items = _activities(migrated_client, HEADERS_A, projectId=project_id)
    titles = [item["title"] for item in items]

    assert any("创建了项目「待删项目」" in title for title in titles)
    assert any("创建了任务「任务」" in title for title in titles)
    assert any("删除了项目「待删项目」" in title for title in titles)
    assert all(item["projectName"] == "待删项目" for item in items)


def test_活动在应用重启后仍然存在(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> None:
    first_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(first_app) as first:
        _create_project(first, HEADERS_A, "持久化项目")

    second_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(second_app) as second:
        items = _activities(second, HEADERS_A)

    assert [item["title"] for item in items] == ["创建了项目「持久化项目」"]


def test_超长对象名不会让业务操作因为活动标题失败(migrated_client: TestClient) -> None:
    """活动标题由服务端拼接，只截断、不拒绝——否则一次成功创建会被活动格式拖垮。"""
    long_name = "长" * 200

    response = migrated_client.post("/api/projects", json={"name": long_name}, headers=HEADERS_A)

    assert response.status_code == 201, response.text
    activity = _activities(migrated_client, HEADERS_A)[0]
    assert len(activity["title"]) <= 200
    assert activity["title"].startswith("创建了项目「")


def test_评估草稿编辑产生活动且无变化不产生(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    created = _create_assessment(migrated_client, HEADERS_A, project_id)
    before = len(_activities(migrated_client, HEADERS_A))

    migrated_client.patch(
        f"/api/assessments/{created['id']}",
        json={"title": "阶段自测"},
        headers=HEADERS_A,
    )
    assert len(_activities(migrated_client, HEADERS_A)) == before

    migrated_client.patch(
        f"/api/assessments/{created['id']}",
        json={"title": "阶段自测（修订）"},
        headers=HEADERS_A,
    )
    assert _activities(migrated_client, HEADERS_A)[0]["title"] == "更新了评估「阶段自测（修订）」"
