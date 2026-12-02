"""删除学习项目。

对应 tasks：项目删除入口、用户隔离、资源关联清理。

覆盖四条契约：

1. 删除后项目从列表与详情中消失；
2. **资源本身不被删除**，只清理项目关联；
3. 跨账号删除一律 404，且目标不被改动；
4. 删除不存在的项目 → 404。
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.identity import USER_ID_HEADER

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}


def _create_project(client: TestClient, headers: dict[str, str], name: str) -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_resource(client: TestClient, headers: dict[str, str], project_ids: list[str]) -> str:
    response = client.post(
        "/api/resources",
        json={"title": "线性代数讲义", "projectIds": project_ids},
        headers=headers,
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_删除后项目从列表与详情中消失(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "待删除的项目")

    deleted = migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A)

    assert deleted.status_code == 204
    assert migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 404
    assert migrated_client.get("/api/projects", headers=HEADERS_A).json() == []


def test_删除项目不会删除关联资源(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "有资源的项目")
    resource_id = _create_resource(migrated_client, HEADERS_A, [project_id])

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    # 资源本身还在，只是不再属于任何项目。
    resource = migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A)
    assert resource.status_code == 200
    assert resource.json()["projectIds"] == []


def test_删除项目会清理项目关联但保留其他项目的关联(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    resource_id = _create_resource(migrated_client, HEADERS_A, [first, second])

    migrated_client.delete(f"/api/projects/{first}", headers=HEADERS_A)

    resource = migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).json()
    assert resource["projectIds"] == [second]


def test_跨账号删除返回404且目标仍在(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "A 的项目")

    response = migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_B)

    assert response.status_code == 404
    assert "A 的项目" not in response.text
    assert migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 200


def test_删除不存在的项目返回404(migrated_client: TestClient) -> None:
    response = migrated_client.delete("/api/projects/does-not-exist", headers=HEADERS_A)

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_重复删除第二次返回404(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "只删一次")

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )
    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 404
    )
