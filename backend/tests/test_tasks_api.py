"""学习任务 API。

对应 openspec/changes/task-domain 的 spec：

* A task belongs to one learning project owned by the caller
* Tasks are listed and read within the owning account
* A task can be edited and deleted by its owner
* A task's status moves between not-started, in-progress and done
* Cross-account access is reported as not found
* Deleting a project removes the tasks bound to it
"""

from __future__ import annotations

from typing import Any

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, IdentityResolver

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}

TASK_FIELDS = {
    "id",
    "projectId",
    "title",
    "detail",
    "status",
    "priority",
    "dueDate",
    "estimatedMinutes",
    "createdAt",
    "updatedAt",
    "completedAt",
}


def _create_project(client: TestClient, headers: dict[str, str], name: str) -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_task(
    client: TestClient, headers: dict[str, str], project_id: str, **body: Any
) -> dict[str, Any]:
    payload: dict[str, Any] = {"projectId": project_id, "title": "读第 2 章"}
    payload.update(body)
    response = client.post("/api/tasks", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


# ------------------------------------------------------------------ 创建


def test_创建任务返回与前端类型对应的字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "线性代数")

    body = _create_task(migrated_client, HEADERS_A, project_id, subject="ignored")

    assert set(body) == TASK_FIELDS
    assert body["projectId"] == project_id
    assert body["title"] == "读第 2 章"
    assert body["status"] == "todo"
    assert body["priority"] == "normal"
    assert body["estimatedMinutes"] == 0
    assert body["dueDate"] is None
    assert body["completedAt"] is None


def test_任务必须指定项目(migrated_client: TestClient) -> None:
    response = migrated_client.post(
        "/api/tasks", json={"title": "没有项目的任务"}, headers=HEADERS_A
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_空标题被拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "线性代数")

    response = migrated_client.post(
        "/api/tasks", json={"projectId": project_id, "title": "   "}, headers=HEADERS_A
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_不能把任务挂到他人的项目下(migrated_client: TestClient) -> None:
    foreign_project = _create_project(migrated_client, HEADERS_B, "B 的项目")

    response = migrated_client.post(
        "/api/tasks", json={"projectId": foreign_project, "title": "越权任务"}, headers=HEADERS_A
    )

    assert response.status_code == 404
    assert migrated_client.get("/api/tasks", headers=HEADERS_A).json() == []


# ------------------------------------------------------------------ 列表与过滤


def test_列表只返回当前账号的任务(migrated_client: TestClient) -> None:
    project_a = _create_project(migrated_client, HEADERS_A, "A 的项目")
    project_b = _create_project(migrated_client, HEADERS_B, "B 的项目")
    mine = _create_task(migrated_client, HEADERS_A, project_a, title="A 的任务")
    _create_task(migrated_client, HEADERS_B, project_b, title="B 的任务")

    listed = migrated_client.get("/api/tasks", headers=HEADERS_A).json()

    assert [item["id"] for item in listed] == [mine["id"]]


def test_按项目过滤(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    linked = _create_task(migrated_client, HEADERS_A, first, title="项目一的任务")
    _create_task(migrated_client, HEADERS_A, second, title="项目二的任务")

    listed = migrated_client.get(f"/api/tasks?projectId={first}", headers=HEADERS_A).json()

    assert [item["id"] for item in listed] == [linked["id"]]


def test_按状态过滤(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    todo = _create_task(migrated_client, HEADERS_A, project_id, title="待开始")
    done = _create_task(migrated_client, HEADERS_A, project_id, title="已完成", status="done")

    todo_list = migrated_client.get("/api/tasks?status=todo", headers=HEADERS_A).json()
    done_list = migrated_client.get("/api/tasks?status=done", headers=HEADERS_A).json()

    assert [item["id"] for item in todo_list] == [todo["id"]]
    assert [item["id"] for item in done_list] == [done["id"]]


def test_未完成的任务排在已完成之前(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    done = _create_task(migrated_client, HEADERS_A, project_id, title="已完成", status="done")
    todo = _create_task(migrated_client, HEADERS_A, project_id, title="待开始")

    listed = migrated_client.get("/api/tasks", headers=HEADERS_A).json()

    assert [item["id"] for item in listed] == [todo["id"], done["id"]]


# ------------------------------------------------------------------ 详情与更新


def test_更新任务字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    response = migrated_client.patch(
        f"/api/tasks/{created['id']}",
        json={
            "title": "读第 3 章",
            "priority": "high",
            "estimatedMinutes": 45,
            "dueDate": "2026-12-01",
        },
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "读第 3 章"
    assert body["priority"] == "high"
    assert body["estimatedMinutes"] == 45
    assert body["dueDate"] == "2026-12-01"


def test_显式传_null_清空截止日期(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id, dueDate="2026-12-01")

    response = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"dueDate": None}, headers=HEADERS_A
    )

    assert response.status_code == 200
    assert response.json()["dueDate"] is None


def test_完成任务记录完成时间(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    response = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"status": "done"}, headers=HEADERS_A
    )

    assert response.status_code == 200
    assert response.json()["status"] == "done"
    assert response.json()["completedAt"] is not None


def test_重新打开任务清空完成时间(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id, status="done")
    assert created["completedAt"] is not None

    response = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"status": "in-progress"}, headers=HEADERS_A
    )

    assert response.status_code == 200
    assert response.json()["status"] == "in-progress"
    assert response.json()["completedAt"] is None


def test_非法状态与优先级被拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    bad_status = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"status": "blocked"}, headers=HEADERS_A
    )
    bad_priority = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"priority": "urgent"}, headers=HEADERS_A
    )

    assert bad_status.status_code == 422
    assert bad_priority.status_code == 422


# ------------------------------------------------------------------ 删除


def test_删除任务后不可见(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    deleted = migrated_client.delete(f"/api/tasks/{created['id']}", headers=HEADERS_A)

    assert deleted.status_code == 204
    assert migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_A).status_code == 404
    assert migrated_client.get("/api/tasks", headers=HEADERS_A).json() == []


# ------------------------------------------------------------------ 隔离


def test_跨账号读取返回_404_且不泄露标题(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id, title="A 的私密任务")

    response = migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_B)

    assert response.status_code == 404
    assert "A 的私密任务" not in response.text


def test_跨账号更新与状态变更返回_404_且目标不变(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id, title="原名")

    update = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"title": "被改掉"}, headers=HEADERS_B
    )
    status_change = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"status": "done"}, headers=HEADERS_B
    )

    assert update.status_code == 404
    assert status_change.status_code == 404
    assert (
        migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_A).json()["title"]
        == "原名"
    )


def test_跨账号删除返回_404_且目标仍在(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    response = migrated_client.delete(f"/api/tasks/{created['id']}", headers=HEADERS_B)

    assert response.status_code == 404
    assert migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_A).status_code == 200


# ------------------------------------------------------------ 项目删除级联


def test_删除项目时其任务一并删除(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "有任务的项目")
    created = _create_task(migrated_client, HEADERS_A, project_id)

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    assert migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_A).status_code == 404
    assert migrated_client.get("/api/tasks", headers=HEADERS_A).json() == []


def test_删除项目不影响其它项目的任务(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    kept = _create_task(migrated_client, HEADERS_A, second, title="要保留的任务")
    _create_task(migrated_client, HEADERS_A, first, title="会被删除的任务")

    migrated_client.delete(f"/api/projects/{first}", headers=HEADERS_A)

    listed = migrated_client.get("/api/tasks", headers=HEADERS_A).json()
    assert [item["id"] for item in listed] == [kept["id"]]


# ------------------------------------------------------------ 持久化（重启）


def test_任务在应用重启后仍然存在(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> None:
    """任务在库里，不在进程内存：重建应用实例（新引擎）后仍然读得到。

    对应 spec 的「Task data is persisted」场景。
    """
    first_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(first_app) as first:
        project_id = _create_project(first, HEADERS_A, "持久化项目")
        created = _create_task(first, HEADERS_A, project_id, title="重启后还在")

    second_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(second_app) as second:
        response = second.get(f"/api/tasks/{created['id']}", headers=HEADERS_A)

    assert response.status_code == 200
    assert response.json()["title"] == "重启后还在"
    assert response.json()["projectId"] == project_id


def test_更新时不能更换所属项目(migrated_client: TestClient) -> None:
    """`projectId` 在 PATCH 里被显式拒绝，而不是静默忽略后返回 200。"""
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    created = _create_task(migrated_client, HEADERS_A, first)

    response = migrated_client.patch(
        f"/api/tasks/{created['id']}", json={"projectId": second}, headers=HEADERS_A
    )

    assert response.status_code == 422, response.text
    assert response.json()["code"] == "invalid_input"
    assert response.json()["message"] == "任务不能更换所属项目"
    assert (
        migrated_client.get(f"/api/tasks/{created['id']}", headers=HEADERS_A).json()["projectId"]
        == first
    )
