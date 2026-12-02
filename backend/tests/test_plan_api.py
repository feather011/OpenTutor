"""学习计划 API。

对应 openspec/changes/study-plan 的 spec：

* A task can be scheduled onto exactly one date
* Placements can be moved and removed
* The plan is queried by date range with a bounded window
* The execution summary uses the current-date rule
* Plan state follows the task
* Deleting tasks or projects removes their placements
* Cross-account access is reported as not found
* Plan data is persisted
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, IdentityResolver

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}

TODAY = date(2026, 11, 23)


def _create_project(client: TestClient, headers: dict[str, str], name: str = "线性代数") -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_task(
    client: TestClient,
    headers: dict[str, str],
    project_id: str,
    title: str = "读第 2 章",
    **body: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"projectId": project_id, "title": title}
    payload.update(body)
    response = client.post("/api/tasks", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def _plan(
    client: TestClient,
    headers: dict[str, str],
    *,
    start: date = TODAY,
    days: int = 7,
    today: date | None = TODAY,
) -> dict[str, Any]:
    params = {
        "from": start.isoformat(),
        "to": (start + timedelta(days=days - 1)).isoformat(),
    }
    if today is not None:
        params["today"] = today.isoformat()
    response = client.get("/api/plan", headers=headers, params=params)
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


def _schedule(
    client: TestClient,
    headers: dict[str, str],
    task_id: str,
    planned: date,
) -> Any:
    return client.post(
        "/api/plan/entries",
        json={"taskId": task_id, "plannedDate": planned.isoformat()},
        headers=headers,
    )


# ------------------------------------------------------------ 安排


def test_安排任务返回派生字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id, estimatedMinutes=45)

    response = _schedule(migrated_client, HEADERS_A, task["id"], TODAY)

    assert response.status_code == 201, response.text
    entry = response.json()
    assert entry["taskId"] == task["id"]
    assert entry["plannedDate"] == TODAY.isoformat()
    assert entry["title"] == "读第 2 章"
    assert entry["status"] == "todo"
    assert entry["estimatedMinutes"] == 45
    assert entry["projectId"] == project_id
    assert entry["projectName"] == "线性代数"


def test_不能安排别人的任务(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)

    response = _schedule(migrated_client, HEADERS_B, task["id"], TODAY)

    assert response.status_code == 404


def test_已完成的任务不能安排(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    migrated_client.patch(f"/api/tasks/{task['id']}", json={"status": "done"}, headers=HEADERS_A)

    response = _schedule(migrated_client, HEADERS_A, task["id"], TODAY)

    assert response.status_code == 422


def test_未认证不能访问学习计划(migrated_client: TestClient) -> None:
    params = {"from": TODAY.isoformat(), "to": TODAY.isoformat()}
    assert migrated_client.get("/api/plan", params=params).status_code == 401
    assert (
        migrated_client.post(
            "/api/plan/entries",
            json={"taskId": "t-1", "plannedDate": TODAY.isoformat()},
        ).status_code
        == 401
    )


def test_同一任务不能重复安排(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    assert _schedule(migrated_client, HEADERS_A, task["id"], TODAY).status_code == 201

    second = _schedule(migrated_client, HEADERS_A, task["id"], TODAY + timedelta(days=1))

    assert second.status_code == 409
    assert second.json()["code"] == "conflict"
    plan = _plan(migrated_client, HEADERS_A)
    assert len(plan["entries"]) == 1
    assert plan["entries"][0]["plannedDate"] == TODAY.isoformat()


# ------------------------------------------------------------ 移动与取消


def test_移动安排只改日期(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    entry = _schedule(migrated_client, HEADERS_A, task["id"], TODAY).json()

    response = migrated_client.patch(
        f"/api/plan/entries/{entry['id']}",
        json={"plannedDate": (TODAY + timedelta(days=2)).isoformat()},
        headers=HEADERS_A,
    )

    assert response.status_code == 200, response.text
    moved = response.json()
    assert moved["plannedDate"] == (TODAY + timedelta(days=2)).isoformat()
    assert moved["taskId"] == task["id"]
    # 任务本身不受影响。
    assert (
        migrated_client.get(f"/api/tasks/{task['id']}", headers=HEADERS_A).json()["status"]
        == "todo"
    )


def test_不能移动别人的安排(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    entry = _schedule(migrated_client, HEADERS_A, task["id"], TODAY).json()

    response = migrated_client.patch(
        f"/api/plan/entries/{entry['id']}",
        json={"plannedDate": TODAY.isoformat()},
        headers=HEADERS_B,
    )

    assert response.status_code == 404


def test_取消安排不删除任务(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    entry = _schedule(migrated_client, HEADERS_A, task["id"], TODAY).json()

    assert (
        migrated_client.delete(f"/api/plan/entries/{entry['id']}", headers=HEADERS_A).status_code
        == 204
    )

    assert _plan(migrated_client, HEADERS_A)["entries"] == []
    assert migrated_client.get(f"/api/tasks/{task['id']}", headers=HEADERS_A).status_code == 200
    # 任务回到"未安排候选"。
    assert [item["taskId"] for item in _plan(migrated_client, HEADERS_A)["unscheduledTasks"]] == [
        task["id"]
    ]
    assert (
        migrated_client.delete(f"/api/plan/entries/{entry['id']}", headers=HEADERS_A).status_code
        == 404
    )


# ------------------------------------------------------------ 查询与摘要


def test_区间过滤与上限(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    inside = _create_task(migrated_client, HEADERS_A, project_id, "区间内")
    outside = _create_task(migrated_client, HEADERS_A, project_id, "区间外")
    _schedule(migrated_client, HEADERS_A, inside["id"], TODAY)
    _schedule(migrated_client, HEADERS_A, outside["id"], TODAY + timedelta(days=30))

    plan = _plan(migrated_client, HEADERS_A, days=7)

    assert [entry["taskId"] for entry in plan["entries"]] == [inside["id"]]

    inverted = migrated_client.get(
        "/api/plan",
        params={"from": "2026-11-30", "to": "2026-11-01"},
        headers=HEADERS_A,
    )
    too_wide = migrated_client.get(
        "/api/plan",
        params={"from": "2026-01-01", "to": "2026-12-31"},
        headers=HEADERS_A,
    )
    assert inverted.status_code == 422
    assert too_wide.status_code == 422


def test_未安排候选排除已完成与已安排(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    scheduled = _create_task(migrated_client, HEADERS_A, first, "已安排")
    done = _create_task(migrated_client, HEADERS_A, first, "已完成")
    pending = _create_task(migrated_client, HEADERS_A, second, "待安排")
    migrated_client.patch(f"/api/tasks/{done['id']}", json={"status": "done"}, headers=HEADERS_A)
    _schedule(migrated_client, HEADERS_A, scheduled["id"], TODAY)

    candidates = _plan(migrated_client, HEADERS_A)["unscheduledTasks"]

    assert [item["taskId"] for item in candidates] == [pending["id"]]
    assert candidates[0]["projectName"] == "项目二"


def test_摘要只统计已到日期(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    done_task = _create_task(migrated_client, HEADERS_A, project_id, "做完的", estimatedMinutes=30)
    open_task = _create_task(migrated_client, HEADERS_A, project_id, "没做的", estimatedMinutes=45)
    future_task = _create_task(
        migrated_client, HEADERS_A, project_id, "明天的", estimatedMinutes=60
    )
    # 先安排、再完成：已完成的任务不允许被安排（spec 明确拒绝）。
    _schedule(migrated_client, HEADERS_A, done_task["id"], TODAY - timedelta(days=1))
    migrated_client.patch(
        f"/api/tasks/{done_task['id']}", json={"status": "done"}, headers=HEADERS_A
    )
    _schedule(migrated_client, HEADERS_A, open_task["id"], TODAY)
    _schedule(migrated_client, HEADERS_A, future_task["id"], TODAY + timedelta(days=1))

    summary = _plan(migrated_client, HEADERS_A, start=TODAY - timedelta(days=2), days=10)["summary"]

    assert summary["asOf"] == TODAY.isoformat()
    assert summary["duePlanned"] == 2
    assert summary["dueCompleted"] == 1
    assert summary["completionRate"] == 50
    assert summary["duePlannedMinutes"] == 75
    assert summary["dueCompletedMinutes"] == 30
    assert summary["overdue"] == 0
    assert summary["futurePlanned"] == 1


def test_未来安排不拉低完成率且分母为零时没有完成率(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    future = _create_task(migrated_client, HEADERS_A, project_id)
    _schedule(migrated_client, HEADERS_A, future["id"], TODAY + timedelta(days=3))

    summary = _plan(migrated_client, HEADERS_A)["summary"]

    assert summary["duePlanned"] == 0
    assert summary["completionRate"] is None
    assert summary["futurePlanned"] == 1


def test_逾期与完成率四舍五入(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    tasks = [
        _create_task(migrated_client, HEADERS_A, project_id, f"任务 {index}") for index in range(3)
    ]
    for task, offset in zip(tasks, (-2, -1, -1), strict=True):
        _schedule(migrated_client, HEADERS_A, task["id"], TODAY + timedelta(days=offset))
    migrated_client.patch(
        f"/api/tasks/{tasks[0]['id']}", json={"status": "done"}, headers=HEADERS_A
    )

    summary = _plan(migrated_client, HEADERS_A, start=TODAY - timedelta(days=3), days=10)["summary"]

    assert summary["overdue"] == 2
    assert summary["duePlanned"] == 3
    assert summary["dueCompleted"] == 1
    # 1/3 = 33.33% → 33（half-up 与整数一致）
    assert summary["completionRate"] == 33


def test_任务状态与编辑反映到计划(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id, "原标题", estimatedMinutes=20)
    entry = _schedule(migrated_client, HEADERS_A, task["id"], TODAY).json()

    migrated_client.patch(
        f"/api/tasks/{task['id']}",
        json={"title": "新标题", "priority": "high", "estimatedMinutes": 50},
        headers=HEADERS_A,
    )
    plan = _plan(migrated_client, HEADERS_A)
    assert plan["entries"][0]["title"] == "新标题"
    assert plan["entries"][0]["priority"] == "high"
    assert plan["entries"][0]["estimatedMinutes"] == 50

    migrated_client.patch(f"/api/tasks/{task['id']}", json={"status": "done"}, headers=HEADERS_A)
    plan = _plan(migrated_client, HEADERS_A)
    assert plan["entries"][0]["status"] == "done"
    assert plan["summary"]["dueCompleted"] == 1
    assert plan["entries"][0]["id"] == entry["id"]

    migrated_client.patch(f"/api/tasks/{task['id']}", json={"status": "todo"}, headers=HEADERS_A)
    plan = _plan(migrated_client, HEADERS_A)
    assert plan["entries"][0]["status"] == "todo"
    assert plan["summary"]["dueCompleted"] == 0


def test_修改截止日期不会移动安排(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id, dueDate=TODAY.isoformat())
    _schedule(migrated_client, HEADERS_A, task["id"], TODAY + timedelta(days=2))

    migrated_client.patch(
        f"/api/tasks/{task['id']}",
        json={"dueDate": (TODAY + timedelta(days=5)).isoformat()},
        headers=HEADERS_A,
    )

    entry = _plan(migrated_client, HEADERS_A)["entries"][0]
    assert entry["plannedDate"] == (TODAY + timedelta(days=2)).isoformat()
    assert entry["dueDate"] == (TODAY + timedelta(days=5)).isoformat()


# ------------------------------------------------------------ 删除一致性


def test_删除任务时安排一起消失(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    task = _create_task(migrated_client, HEADERS_A, project_id)
    _schedule(migrated_client, HEADERS_A, task["id"], TODAY)

    assert migrated_client.delete(f"/api/tasks/{task['id']}", headers=HEADERS_A).status_code == 204

    assert _plan(migrated_client, HEADERS_A)["entries"] == []


def test_删除项目时任务与安排一起消失(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A)
    other_project = _create_project(migrated_client, HEADERS_A, "另一个项目")
    dropped = _create_task(migrated_client, HEADERS_A, project_id, "会被删")
    kept = _create_task(migrated_client, HEADERS_A, other_project, "保留")
    _schedule(migrated_client, HEADERS_A, dropped["id"], TODAY)
    _schedule(migrated_client, HEADERS_A, kept["id"], TODAY)

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    plan = _plan(migrated_client, HEADERS_A)
    assert [entry["taskId"] for entry in plan["entries"]] == [kept["id"]]


# ------------------------------------------------------------ 隔离与持久化


def test_跨账号隔离(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "机密项目")
    task = _create_task(migrated_client, HEADERS_A, project_id)
    entry = _schedule(migrated_client, HEADERS_A, task["id"], TODAY).json()

    assert _plan(migrated_client, HEADERS_B)["entries"] == []
    assert _plan(migrated_client, HEADERS_B)["unscheduledTasks"] == []
    assert (
        migrated_client.patch(
            f"/api/plan/entries/{entry['id']}",
            json={"plannedDate": TODAY.isoformat()},
            headers=HEADERS_B,
        ).status_code
        == 404
    )
    assert (
        migrated_client.delete(f"/api/plan/entries/{entry['id']}", headers=HEADERS_B).status_code
        == 404
    )


def test_计划在应用重启后仍然存在(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> None:
    first_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(first_app) as first:
        project_id = _create_project(first, HEADERS_A, "持久化项目")
        task = _create_task(first, HEADERS_A, project_id)
        _schedule(first, HEADERS_A, task["id"], TODAY)

    second_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(second_app) as second:
        plan = _plan(second, HEADERS_A)

    assert [entry["taskId"] for entry in plan["entries"]] == [task["id"]]
