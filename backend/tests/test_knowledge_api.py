"""知识结构 API。

对应 openspec/changes/knowledge-domain 的 spec：

* A chapter belongs to one learning project owned by the caller
* Chapters can be edited, reordered and deleted by their owner
* A node belongs to a chapter and is listed within the owning account
* Nodes with the same title remain distinct nodes
* A node can be linked to learning resources
* Resource links are validated for ownership and project membership
* Prerequisites stay inside one project
* Deleting a project removes its knowledge structure
* The project reports a queryable knowledge node relation
* Cross-account access is reported as not found
* Mastery is not reported as a measured value
"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.app import create_app
from app.core.config import Settings
from app.core.identity import USER_ID_HEADER, IdentityResolver

HEADERS_A = {USER_ID_HEADER: "user-a"}
HEADERS_B = {USER_ID_HEADER: "user-b"}

CHAPTER_FIELDS = {
    "id",
    "projectId",
    "title",
    "description",
    "position",
    "nodeIds",
    "createdAt",
    "updatedAt",
}

NODE_FIELDS = {
    "id",
    "chapterId",
    "projectId",
    "title",
    "objective",
    "position",
    "prerequisiteIds",
    "resourceIds",
    "createdAt",
    "updatedAt",
    "mastery",
}


def _create_project(client: TestClient, headers: dict[str, str], name: str) -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _create_chapter(
    client: TestClient,
    headers: dict[str, str],
    project_id: str,
    title: str = "第一章",
    **body: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"projectId": project_id, "title": title}
    payload.update(body)
    response = client.post("/api/knowledge/chapters", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def _create_node(
    client: TestClient,
    headers: dict[str, str],
    chapter_id: str,
    title: str = "向量",
    **body: Any,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"chapterId": chapter_id, "title": title}
    payload.update(body)
    response = client.post("/api/knowledge/nodes", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def _create_resource(
    client: TestClient,
    headers: dict[str, str],
    title: str,
    project_ids: list[str] | None = None,
) -> str:
    payload: dict[str, Any] = {"title": title, "projectIds": project_ids or []}
    response = client.post("/api/resources", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


# ------------------------------------------------------------------ 章节


def test_创建章节返回与前端类型对应的字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "线性代数")

    body = _create_chapter(migrated_client, HEADERS_A, project_id, "第一章 向量")

    assert set(body) == CHAPTER_FIELDS
    assert body["projectId"] == project_id
    assert body["title"] == "第一章 向量"
    assert body["description"] == ""
    assert body["nodeIds"] == []
    assert body["position"] == 0


def test_章节必须归属项目(migrated_client: TestClient) -> None:
    response = migrated_client.post(
        "/api/knowledge/chapters", json={"title": "无项目章节"}, headers=HEADERS_A
    )

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_章节不能挂到别人的项目上(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "别人的项目")

    response = migrated_client.post(
        "/api/knowledge/chapters",
        json={"projectId": project_id, "title": "越权章节"},
        headers=HEADERS_B,
    )

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_章节列表按账号隔离并按项目过滤(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    _create_chapter(migrated_client, HEADERS_A, first, "第一章")
    _create_chapter(migrated_client, HEADERS_A, first, "第二章")
    _create_chapter(migrated_client, HEADERS_A, second, "另一个项目")

    all_chapters = migrated_client.get("/api/knowledge/chapters", headers=HEADERS_A).json()
    filtered = migrated_client.get(
        f"/api/knowledge/chapters?projectId={first}", headers=HEADERS_A
    ).json()
    other_account = migrated_client.get("/api/knowledge/chapters", headers=HEADERS_B).json()

    # 全量列表的组间顺序由 position 决定；这里只关心集合，顺序另有专门用例。
    assert {chapter["title"] for chapter in all_chapters} == {"第一章", "第二章", "另一个项目"}
    assert [chapter["title"] for chapter in filtered] == ["第一章", "第二章"]
    assert other_account == []


def test_章节排序按_position_升序(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "排序项目")
    first = _create_chapter(migrated_client, HEADERS_A, project_id, "先创建")
    second = _create_chapter(migrated_client, HEADERS_A, project_id, "后创建")

    assert [
        chapter["title"]
        for chapter in migrated_client.get(
            f"/api/knowledge/chapters?projectId={project_id}", headers=HEADERS_A
        ).json()
    ] == ["先创建", "后创建"]

    # 界面上的「上移」就是交换两项的 position（两次 PATCH）。
    migrated_client.patch(
        f"/api/knowledge/chapters/{second['id']}",
        json={"position": first["position"]},
        headers=HEADERS_A,
    )
    migrated_client.patch(
        f"/api/knowledge/chapters/{first['id']}",
        json={"position": second["position"]},
        headers=HEADERS_A,
    )

    listed = migrated_client.get(
        f"/api/knowledge/chapters?projectId={project_id}", headers=HEADERS_A
    ).json()
    assert [chapter["title"] for chapter in listed] == ["后创建", "先创建"]


def test_更新章节的标题与说明(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)

    response = migrated_client.patch(
        f"/api/knowledge/chapters/{chapter['id']}",
        json={"title": "改名后的章节", "description": "新的说明", "position": 3},
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "改名后的章节"
    assert body["description"] == "新的说明"
    assert body["position"] == 3
    # 写的是后端，不是回显。
    assert (
        migrated_client.get(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A).json()[
            "title"
        ]
        == "改名后的章节"
    )


def test_章节不能在项目之间搬家(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    chapter = _create_chapter(migrated_client, HEADERS_A, first)

    response = migrated_client.patch(
        f"/api/knowledge/chapters/{chapter['id']}",
        json={"projectId": second},
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert response.json()["message"] == "章节不能更换所属项目"
    assert (
        migrated_client.get(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A).json()[
            "projectId"
        ]
        == first
    )


def test_删除章节连带删除知识点但保留资源(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], resourceIds=[resource_id])

    response = migrated_client.delete(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A)

    assert response.status_code == 204
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).status_code
        == 404
    )
    assert (
        migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code == 200
    )


def test_跨账号读改删章节都按_404_处理且不泄露标题(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "机密项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id, "机密章节")

    read = migrated_client.get(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_B)
    patch = migrated_client.patch(
        f"/api/knowledge/chapters/{chapter['id']}", json={"title": "被改掉"}, headers=HEADERS_B
    )
    remove = migrated_client.delete(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_B)

    assert read.status_code == patch.status_code == remove.status_code == 404
    assert "机密章节" not in read.text


# ---------------------------------------------------------------- 知识点


def test_创建知识点返回与前端类型对应的字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "线性代数")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)

    body = _create_node(migrated_client, HEADERS_A, chapter["id"], "向量与线性组合")

    assert set(body) == NODE_FIELDS
    assert body["chapterId"] == chapter["id"]
    assert body["projectId"] == project_id
    assert body["title"] == "向量与线性组合"
    assert body["objective"] == ""
    assert body["prerequisiteIds"] == []
    assert body["resourceIds"] == []
    # 没有评估证据时不报告掌握度：字段存在但为 null，界面因此显示「未评估」。
    assert body["mastery"] is None


def test_知识点必须归属自己的章节(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)

    response = migrated_client.post(
        "/api/knowledge/nodes",
        json={"chapterId": chapter["id"], "title": "越权节点"},
        headers=HEADERS_B,
    )

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_同名知识点是两条独立记录(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    first = _create_node(migrated_client, HEADERS_A, chapter["id"], "同名知识点")
    second = _create_node(migrated_client, HEADERS_A, chapter["id"], "同名知识点")

    assert first["id"] != second["id"]

    migrated_client.delete(f"/api/knowledge/nodes/{first['id']}", headers=HEADERS_A)

    remaining = migrated_client.get(
        f"/api/knowledge/nodes?chapterId={chapter['id']}", headers=HEADERS_A
    ).json()
    assert [node["id"] for node in remaining] == [second["id"]]


def test_章节响应里的_nodeIds_是派生值(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    body = migrated_client.get(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A).json()

    assert body["nodeIds"] == [node["id"]]


def test_知识点列表按项目过滤且只看自己的(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    chapter_one = _create_chapter(migrated_client, HEADERS_A, first)
    chapter_two = _create_chapter(migrated_client, HEADERS_A, second)
    _create_node(migrated_client, HEADERS_A, chapter_one["id"], "项目一节点")
    _create_node(migrated_client, HEADERS_A, chapter_two["id"], "项目二节点")

    filtered = migrated_client.get(
        f"/api/knowledge/nodes?projectId={first}", headers=HEADERS_A
    ).json()
    other_account = migrated_client.get("/api/knowledge/nodes", headers=HEADERS_B).json()

    assert [node["title"] for node in filtered] == ["项目一节点"]
    assert other_account == []


def test_按资源反查知识点(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    linked = _create_node(
        migrated_client, HEADERS_A, chapter["id"], "引用教材", resourceIds=[resource_id]
    )
    _create_node(migrated_client, HEADERS_A, chapter["id"], "没有引用")

    listed = migrated_client.get(
        f"/api/knowledge/nodes?resourceId={resource_id}", headers=HEADERS_A
    ).json()

    assert [node["id"] for node in listed] == [linked["id"]]


def test_更新知识点字段(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"title": "改名", "objective": "能解释定义", "position": 5},
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "改名"
    assert body["objective"] == "能解释定义"
    assert body["position"] == 5


def test_知识点可以在同一项目内换章节但不能跨项目(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    other_project = _create_project(migrated_client, HEADERS_A, "别的项目")
    first = _create_chapter(migrated_client, HEADERS_A, project_id, "第一章")
    second = _create_chapter(migrated_client, HEADERS_A, project_id, "第二章")
    foreign = _create_chapter(migrated_client, HEADERS_A, other_project, "别人章节")
    node = _create_node(migrated_client, HEADERS_A, first["id"])

    moved = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"chapterId": second["id"]},
        headers=HEADERS_A,
    )
    rejected = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"chapterId": foreign["id"]},
        headers=HEADERS_A,
    )

    assert moved.status_code == 200
    assert moved.json()["chapterId"] == second["id"]
    assert rejected.status_code == 422
    assert rejected.json()["message"] == "知识点不能移动到其它学习项目"


def test_知识点不能单独更换所属项目(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    other = _create_project(migrated_client, HEADERS_A, "别的项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}", json={"projectId": other}, headers=HEADERS_A
    )

    assert response.status_code == 422
    assert response.json()["message"] == "知识点不能更换所属项目"


# ------------------------------------------------------------ 资源关联


def test_关联资源后两侧都能查到(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"resourceIds": [resource_id]},
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    assert response.json()["resourceIds"] == [resource_id]
    reverse = migrated_client.get(
        f"/api/knowledge/nodes?resourceId={resource_id}", headers=HEADERS_A
    ).json()
    assert [item["id"] for item in reverse] == [node["id"]]


def test_关联别人的资源按_404_拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])
    foreign_resource = _create_resource(migrated_client, HEADERS_B, "别人的资料")

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"resourceIds": [foreign_resource]},
        headers=HEADERS_A,
    )

    assert response.status_code == 404
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).json()[
            "resourceIds"
        ]
        == []
    )


def test_关联未挂到该项目的资源被拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])
    loose_resource = _create_resource(migrated_client, HEADERS_A, "没有挂项目的资料")

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"resourceIds": [loose_resource]},
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert response.json()["message"] == "资源不属于该学习项目"


def test_解除资源关联不会删除资源(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], resourceIds=[resource_id])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}", json={"resourceIds": []}, headers=HEADERS_A
    )

    assert response.status_code == 200
    assert response.json()["resourceIds"] == []
    assert (
        migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code == 200
    )


def test_删除资源会断开知识点的引用但保留知识点(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], resourceIds=[resource_id])

    assert (
        migrated_client.delete(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code
        == 204
    )

    body = migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).json()
    assert body["resourceIds"] == []


# ------------------------------------------------------------ 前置关系


def test_前置知识点必须属于同一项目(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    other_project = _create_project(migrated_client, HEADERS_A, "别的项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    other_chapter = _create_chapter(migrated_client, HEADERS_A, other_project)
    first = _create_node(migrated_client, HEADERS_A, chapter["id"], "先学")
    foreign = _create_node(migrated_client, HEADERS_A, other_chapter["id"], "别的项目节点")
    second = _create_node(
        migrated_client, HEADERS_A, chapter["id"], "后学", prerequisiteIds=[first["id"]]
    )

    assert second["prerequisiteIds"] == [first["id"]]

    rejected = migrated_client.patch(
        f"/api/knowledge/nodes/{second['id']}",
        json={"prerequisiteIds": [foreign["id"]]},
        headers=HEADERS_A,
    )

    assert rejected.status_code == 422
    assert rejected.json()["message"] == "前置知识点必须属于同一个学习项目"


def test_知识点不能以自己作为前置(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"prerequisiteIds": [node["id"]]},
        headers=HEADERS_A,
    )

    assert response.status_code == 422
    assert response.json()["message"] == "知识点不能以自己作为前置知识点"


def test_前置知识点不存在时按_404_拒绝(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    response = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}",
        json={"prerequisiteIds": [str(uuid4())]},
        headers=HEADERS_A,
    )

    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_删除前置节点会清掉指向它的引用(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    first = _create_node(migrated_client, HEADERS_A, chapter["id"], "先学")
    second = _create_node(
        migrated_client, HEADERS_A, chapter["id"], "后学", prerequisiteIds=[first["id"]]
    )

    migrated_client.delete(f"/api/knowledge/nodes/{first['id']}", headers=HEADERS_A)

    body = migrated_client.get(f"/api/knowledge/nodes/{second['id']}", headers=HEADERS_A).json()
    assert body["prerequisiteIds"] == []


# ------------------------------------------------------------ 删除与隔离


def test_删除知识点后资源仍然存在(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], resourceIds=[resource_id])

    assert (
        migrated_client.delete(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).status_code
        == 204
    )

    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).status_code
        == 404
    )
    assert (
        migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code == 200
    )


def test_跨账号读改删知识点都按_404_处理(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], "机密知识点")

    read = migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_B)
    patch = migrated_client.patch(
        f"/api/knowledge/nodes/{node['id']}", json={"title": "被改掉"}, headers=HEADERS_B
    )
    remove = migrated_client.delete(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_B)

    assert read.status_code == patch.status_code == remove.status_code == 404
    assert "机密知识点" not in read.text


# ------------------------------------------------------------ 项目集成


def test_项目关系报告可查询的知识节点(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    node = _create_node(migrated_client, HEADERS_A, chapter["id"])

    body = migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).json()

    assert body["relationsAvailability"]["knowledgeNodeIds"] == "available"
    assert body["knowledgeNodeIds"] == [node["id"]]


def test_删除项目连带删除知识结构并保留资源(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "待删项目")
    chapter = _create_chapter(migrated_client, HEADERS_A, project_id)
    resource_id = _create_resource(migrated_client, HEADERS_A, "教材", [project_id])
    node = _create_node(migrated_client, HEADERS_A, chapter["id"], resourceIds=[resource_id])

    assert (
        migrated_client.delete(f"/api/projects/{project_id}", headers=HEADERS_A).status_code == 204
    )

    assert (
        migrated_client.get(
            f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A
        ).status_code
        == 404
    )
    assert (
        migrated_client.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A).status_code
        == 404
    )
    assert (
        migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code == 200
    )


def test_知识结构在应用重启后仍然存在(
    migrated_settings: Settings, header_identity_resolver: IdentityResolver
) -> None:
    """章节与节点在库里，不在进程内存：重建应用实例（新引擎）后仍然读得到。"""
    first_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(first_app) as first:
        project_id = _create_project(first, HEADERS_A, "持久化项目")
        chapter = _create_chapter(first, HEADERS_A, project_id, "持久化章节")
        node = _create_node(first, HEADERS_A, chapter["id"], "持久化知识点")

    second_app = create_app(migrated_settings, identity_resolver=header_identity_resolver)
    with TestClient(second_app) as second:
        chapter_body = second.get(f"/api/knowledge/chapters/{chapter['id']}", headers=HEADERS_A)
        node_body = second.get(f"/api/knowledge/nodes/{node['id']}", headers=HEADERS_A)

    assert chapter_body.status_code == 200
    assert chapter_body.json()["title"] == "持久化章节"
    assert node_body.status_code == 200
    assert node_body.json()["title"] == "持久化知识点"


def test_删除章节会清掉其它章节指向它的前置引用(migrated_client: TestClient) -> None:
    """前置关系可以跨章节，删章节后不能留下指向已删除节点的引用。"""
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    first = _create_chapter(migrated_client, HEADERS_A, project_id, "第一章")
    second = _create_chapter(migrated_client, HEADERS_A, project_id, "第二章")
    prerequisite = _create_node(migrated_client, HEADERS_A, first["id"], "先学")
    dependent = _create_node(
        migrated_client,
        HEADERS_A,
        second["id"],
        "后学",
        prerequisiteIds=[prerequisite["id"]],
    )
    assert dependent["prerequisiteIds"] == [prerequisite["id"]]

    assert (
        migrated_client.delete(
            f"/api/knowledge/chapters/{first['id']}", headers=HEADERS_A
        ).status_code
        == 204
    )

    body = migrated_client.get(f"/api/knowledge/nodes/{dependent['id']}", headers=HEADERS_A).json()
    assert body["prerequisiteIds"] == []


def test_相同_position_时按_id_确定性排序(migrated_client: TestClient) -> None:
    """position 相等时用 id 兜底，顺序在所有读取路径上都一致。"""
    project_id = _create_project(migrated_client, HEADERS_A, "项目")
    first = _create_chapter(migrated_client, HEADERS_A, project_id, "甲")
    second = _create_chapter(migrated_client, HEADERS_A, project_id, "乙")
    for chapter in (first, second):
        migrated_client.patch(
            f"/api/knowledge/chapters/{chapter['id']}",
            json={"position": 0},
            headers=HEADERS_A,
        )

    listed = migrated_client.get(
        f"/api/knowledge/chapters?projectId={project_id}", headers=HEADERS_A
    ).json()

    assert [chapter["id"] for chapter in listed] == sorted([first["id"], second["id"]])
