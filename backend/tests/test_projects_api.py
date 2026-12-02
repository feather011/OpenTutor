"""学习项目业务 API。

对应 tasks.md 3.2 / 3.3：响应字段与前端领域类型 `LearningProject` 对应、
用户隔离、错误契约。
"""

from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.core.identity import USER_ID_HEADER

USER_A = "user-a"
USER_B = "user-b"
#: 本文件的用例装配开发身份解析器（见 conftest 的 `header_identity_resolver`），
#: 头名只从 `USER_ID_HEADER` 取；默认身份模式（会话）的语义由 `test_identity.py` 覆盖。
HEADERS_A = {USER_ID_HEADER: USER_A}
HEADERS_B = {USER_ID_HEADER: USER_B}

#: 前端 `LearningProject` 的字段，外加本阶段新增的关系可查询状态。
PROJECT_FIELDS = {
    "id",
    "name",
    "goal",
    "description",
    "subject",
    "status",
    "createdAt",
    "updatedAt",
    "progress",
    "resourceIds",
    "knowledgeNodeIds",
    "taskIds",
    "assessmentIds",
    "mentorSessionIds",
    "relationsAvailability",
}
PROGRESS_FIELDS = {"percent", "basis", "updatedAt", "evidenceCount", "summary"}


def _create(client: TestClient, headers: dict[str, str], **body: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {"name": "量子力学"}
    payload.update(body)
    response = client.post("/api/projects", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


# ------------------------------------------------------------------ 契约形状


def test_创建返回的字段与前端领域类型对应(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A)

    assert set(body) == PROJECT_FIELDS
    assert set(body["progress"]) == PROGRESS_FIELDS
    assert body["status"] == "active"
    assert body["progress"]["basis"] == "estimated"
    assert body["progress"]["percent"] == 0
    assert body["progress"]["evidenceCount"] == 0


def test_时间字段是_iso_8601_字符串(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A)

    assert body["createdAt"].endswith("Z")
    assert body["updatedAt"].endswith("Z")
    assert body["progress"]["updatedAt"].endswith("Z")


def test_新建项目的关系列表为空且逐类标注可用性(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A)

    assert body["resourceIds"] == []
    assert body["knowledgeNodeIds"] == []
    assert body["taskIds"] == []
    assert body["assessmentIds"] == []
    assert body["mentorSessionIds"] == []
    # 资源、知识节点、评估与导师会话关系已持久化：空列表表示"确实没有关联"；
    # 任务仍没有可查询的来源，空列表只表示"暂时查不到"。两者必须可区分。
    assert body["relationsAvailability"] == {
        "resourceIds": "available",
        "knowledgeNodeIds": "available",
        "taskIds": "unavailable",
        "assessmentIds": "available",
        "mentorSessionIds": "available",
    }


def test_只有名称必填其余字段用默认值(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A)

    assert body["name"] == "量子力学"
    assert body["goal"] == ""
    assert body["description"] == ""
    assert body["subject"] == ""


# -------------------------------------------------------------------- 错误


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("post", "/api/projects", {"name": "x"}),
        ("get", "/api/projects", None),
        ("get", "/api/projects/some-id", None),
        ("patch", "/api/projects/some-id", {"name": "x"}),
    ],
)
def test_缺少身份一律拒绝(
    migrated_client: TestClient, method: str, path: str, payload: dict[str, Any] | None
) -> None:
    if method == "post":
        response = migrated_client.post(path, json=payload)
    elif method == "patch":
        response = migrated_client.patch(path, json=payload)
    else:
        response = migrated_client.get(path)

    assert response.status_code == 401
    assert response.json()["code"] == "authentication_required"


def test_空名称被拒绝(migrated_client: TestClient) -> None:
    response = migrated_client.post("/api/projects", json={"name": "   "}, headers=HEADERS_A)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_不支持的状态被拒绝(migrated_client: TestClient) -> None:
    response = migrated_client.post(
        "/api/projects", json={"name": "x", "status": "archived"}, headers=HEADERS_A
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_未知的项目返回未找到(migrated_client: TestClient) -> None:
    response = migrated_client.get("/api/projects/不存在的-id", headers=HEADERS_A)

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_删除路由存在且与其他业务路由一样需要身份(migrated_client: TestClient) -> None:
    """删除现在是规格的一部分：路由存在、成功返回 204、且匿名请求被 401 拒绝。"""
    created = _create(migrated_client, HEADERS_A)

    anonymous = migrated_client.delete(f"/api/projects/{created['id']}")
    assert anonymous.status_code == 401

    deleted = migrated_client.delete(f"/api/projects/{created['id']}", headers=HEADERS_A)
    assert deleted.status_code == 204


# ------------------------------------------------------------------ 读写


def test_列表只返回当前用户的项目(migrated_client: TestClient) -> None:
    _create(migrated_client, HEADERS_A, name="A 的项目")
    _create(migrated_client, HEADERS_B, name="B 的项目")

    body = migrated_client.get("/api/projects", headers=HEADERS_A).json()

    assert [item["name"] for item in body] == ["A 的项目"]


def test_列表可以按状态过滤(migrated_client: TestClient) -> None:
    _create(migrated_client, HEADERS_A, name="进行中")
    _create(migrated_client, HEADERS_A, name="已暂停", status="paused")

    body = migrated_client.get("/api/projects?status=paused", headers=HEADERS_A).json()

    assert [item["name"] for item in body] == ["已暂停"]


def test_按状态过滤时非法状态被拒绝(migrated_client: TestClient) -> None:
    response = migrated_client.get("/api/projects?status=archived", headers=HEADERS_A)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_按_id_取回自己的项目(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A)

    response = migrated_client.get(f"/api/projects/{created['id']}", headers=HEADERS_A)

    assert response.status_code == 200
    assert response.json()["id"] == created["id"]


def test_读不到别人的项目(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A)

    response = migrated_client.get(f"/api/projects/{created['id']}", headers=HEADERS_B)

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_改不了别人的项目且项目未被改动(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A)

    response = migrated_client.patch(
        f"/api/projects/{created['id']}", json={"name": "被改了"}, headers=HEADERS_B
    )

    assert response.status_code == 404
    unchanged = migrated_client.get(f"/api/projects/{created['id']}", headers=HEADERS_A).json()
    assert unchanged["name"] == created["name"]
    assert unchanged["updatedAt"] == created["updatedAt"]


def test_客户端提交的归属用户被忽略(migrated_client: TestClient) -> None:
    created = migrated_client.post(
        "/api/projects",
        json={"name": "项目", "userId": USER_B, "user_id": USER_B},
        headers=HEADERS_A,
    ).json()

    assert migrated_client.get("/api/projects", headers=HEADERS_B).json() == []
    assert len(migrated_client.get("/api/projects", headers=HEADERS_A).json()) == 1
    assert created["id"]


def test_更新后未提供的字段保持不变(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, goal="原目标", subject="物理")

    body = migrated_client.patch(
        f"/api/projects/{created['id']}", json={"name": "新名"}, headers=HEADERS_A
    ).json()

    assert body["name"] == "新名"
    assert body["goal"] == "原目标"
    assert body["subject"] == "物理"


def test_更新时间戳严格大于上一次(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A)

    first = migrated_client.patch(
        f"/api/projects/{created['id']}", json={"name": "一次"}, headers=HEADERS_A
    ).json()
    second = migrated_client.patch(
        f"/api/projects/{created['id']}", json={"name": "两次"}, headers=HEADERS_A
    ).json()

    assert first["updatedAt"] > created["updatedAt"]
    assert second["updatedAt"] > first["updatedAt"]


def test_更新后进度证据不变(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A)

    body = migrated_client.patch(
        f"/api/projects/{created['id']}", json={"status": "completed"}, headers=HEADERS_A
    ).json()

    assert body["progress"]["percent"] == 0
    assert body["progress"]["evidenceCount"] == 0
    assert body["progress"]["basis"] == "estimated"
