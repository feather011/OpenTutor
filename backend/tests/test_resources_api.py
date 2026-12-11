"""学习资源 API。

对应 openspec/changes/resource-domain 的 spec：

* A resource is created by its owner
* Resources are listed and read within the owning account
* A resource can be edited and deleted by its owner
* A resource may be linked to zero or more learning projects
* Project links must reference the owner's own projects
* Cross-account access is reported as not found
* Source information is never fabricated
* A resource without a generated summary says so
* The project relation view reflects stored resource links
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from app.core.identity import USER_ID_HEADER

USER_A = "user-a"
USER_B = "user-b"
HEADERS_A = {USER_ID_HEADER: USER_A}
HEADERS_B = {USER_ID_HEADER: USER_B}
FIXTURES = Path(__file__).parent / "fixtures"

RESOURCE_FIELDS = {
    "id",
    "title",
    "type",
    "category",
    "sourceName",
    "sourceUrl",
    "updatedAt",
    "projectIds",
    "sourceLocation",
    "modelSummary",
    "sourceExcerpt",
    "summaryBasis",
    "keywords",
}


def _create(client: TestClient, headers: dict[str, str], **body: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {"title": "线性代数教材"}
    payload.update(body)
    response = client.post("/api/resources", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    created: dict[str, Any] = response.json()
    return created


def _create_project(client: TestClient, headers: dict[str, str], name: str) -> str:
    response = client.post("/api/projects", json={"name": name}, headers=headers)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


# ------------------------------------------------------------------ 创建


def test_创建返回与前端类型对应的字段(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A)

    assert set(body) == RESOURCE_FIELDS
    assert body["title"] == "线性代数教材"
    assert body["type"] == "document"
    assert body["projectIds"] == []
    assert body["keywords"] == []
    # 没有模型摘要时如实报告"没有"，而不是估算。
    assert body["modelSummary"] == ""
    assert body["summaryBasis"] == "none"
    # 没有来源信息时整体省略，不编造页码。
    assert body["sourceLocation"] is None


def test_客户端提交的归属被忽略(migrated_client: TestClient) -> None:
    body = _create(migrated_client, HEADERS_A, userId=USER_B, user_id=USER_B)

    listed = migrated_client.get("/api/resources", headers=HEADERS_A).json()
    assert [item["id"] for item in listed] == [body["id"]]
    assert migrated_client.get("/api/resources", headers=HEADERS_B).json() == []


def test_只有标题必填(migrated_client: TestClient) -> None:
    response = migrated_client.post("/api/resources", json={}, headers=HEADERS_A)

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"


def test_来源信息按提供与否保存(migrated_client: TestClient) -> None:
    with_location = _create(
        migrated_client,
        HEADERS_A,
        title="带页码的书",
        sourceChapter="第 2 章",
        sourcePage=42,
    )
    without = _create(migrated_client, HEADERS_A, title="没有来源的笔记")

    assert with_location["sourceLocation"] == {"chapter": "第 2 章", "page": 42}
    assert without["sourceLocation"] is None


# ------------------------------------------------------------------ 列表与过滤


def test_列表只返回当前账号的资源(migrated_client: TestClient) -> None:
    mine = _create(migrated_client, HEADERS_A, title="A 的资源")
    _create(migrated_client, HEADERS_B, title="B 的资源")

    listed = migrated_client.get("/api/resources", headers=HEADERS_A).json()

    assert [item["id"] for item in listed] == [mine["id"]]


def test_列表按项目过滤(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目一")
    linked = _create(migrated_client, HEADERS_A, title="关联资源", projectIds=[project_id])
    _create(migrated_client, HEADERS_A, title="未关联资源")

    listed = migrated_client.get(f"/api/resources?projectId={project_id}", headers=HEADERS_A).json()

    assert [item["id"] for item in listed] == [linked["id"]]


def test_列表按分类与类型过滤(migrated_client: TestClient) -> None:
    _create(migrated_client, HEADERS_A, title="教材甲", category="教材", type="document")
    _create(migrated_client, HEADERS_A, title="视频乙", category="课程", type="video")

    by_category = migrated_client.get("/api/resources?category=教材", headers=HEADERS_A).json()
    by_type = migrated_client.get("/api/resources?type=video", headers=HEADERS_A).json()

    assert [item["title"] for item in by_category] == ["教材甲"]
    assert [item["title"] for item in by_type] == ["视频乙"]


def test_文本查询匹配标题或来源名(migrated_client: TestClient) -> None:
    _create(migrated_client, HEADERS_A, title="线性代数讲义", sourceName="MIT OCW")
    _create(migrated_client, HEADERS_A, title="概率论", sourceName="Khan Academy")
    _create(migrated_client, HEADERS_A, title="数据结构", sourceName="个人笔记")

    by_title = migrated_client.get("/api/resources?q=线性", headers=HEADERS_A).json()
    by_source = migrated_client.get("/api/resources?q=khan", headers=HEADERS_A).json()

    assert [item["title"] for item in by_title] == ["线性代数讲义"]
    assert [item["title"] for item in by_source] == ["概率论"]


# ------------------------------------------------------------------ 详情与更新


def test_取单个资源(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, title="要取的资源")

    response = migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_A)

    assert response.status_code == 200
    assert response.json()["title"] == "要取的资源"


def test_更新字段(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, title="旧标题")

    response = migrated_client.patch(
        f"/api/resources/{created['id']}",
        json={"title": "新标题", "category": "笔记"},
        headers=HEADERS_A,
    )

    assert response.status_code == 200
    assert response.json()["title"] == "新标题"
    assert response.json()["category"] == "笔记"
    fetched = migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_A).json()
    assert fetched["title"] == "新标题"


def test_提供_projectIds_时全量替换关联(migrated_client: TestClient) -> None:
    first = _create_project(migrated_client, HEADERS_A, "项目一")
    second = _create_project(migrated_client, HEADERS_A, "项目二")
    created = _create(migrated_client, HEADERS_A, projectIds=[first, second])

    replaced = migrated_client.patch(
        f"/api/resources/{created['id']}",
        json={"projectIds": [second]},
        headers=HEADERS_A,
    )
    assert sorted(replaced.json()["projectIds"]) == [second]

    cleared = migrated_client.patch(
        f"/api/resources/{created['id']}",
        json={"projectIds": []},
        headers=HEADERS_A,
    )
    assert cleared.json()["projectIds"] == []


def test_不提供_projectIds_时关联不变(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目一")
    created = _create(migrated_client, HEADERS_A, projectIds=[project_id])

    updated = migrated_client.patch(
        f"/api/resources/{created['id']}",
        json={"title": "只改标题"},
        headers=HEADERS_A,
    )

    assert updated.json()["projectIds"] == [project_id]


# ------------------------------------------------------------------ 删除


def test_删除后不可见且关联被清理(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目一")
    created = _create(migrated_client, HEADERS_A, projectIds=[project_id])

    deleted = migrated_client.delete(f"/api/resources/{created['id']}", headers=HEADERS_A)

    assert deleted.status_code == 204
    assert (
        migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_A).status_code == 404
    )
    # 项目响应里也不再出现该资源。
    project = migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).json()
    assert project["resourceIds"] == []


# ------------------------------------------------------------------ 隔离


def test_跨账号读取返回_404_且不泄露标题(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, title="A 的私密资料")

    response = migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_B)

    assert response.status_code == 404
    assert "A 的私密资料" not in response.text


def test_跨账号更新返回_404_且目标不变(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, title="原名")

    response = migrated_client.patch(
        f"/api/resources/{created['id']}",
        json={"title": "被改掉的名字"},
        headers=HEADERS_B,
    )

    assert response.status_code == 404
    assert (
        migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_A).json()["title"]
        == "原名"
    )


def test_跨账号删除返回_404_且目标仍在(migrated_client: TestClient) -> None:
    created = _create(migrated_client, HEADERS_A, title="不能被删")

    response = migrated_client.delete(f"/api/resources/{created['id']}", headers=HEADERS_B)

    assert response.status_code == 404
    assert (
        migrated_client.get(f"/api/resources/{created['id']}", headers=HEADERS_A).status_code == 200
    )


def test_关联他人项目被拒绝(migrated_client: TestClient) -> None:
    foreign_project = _create_project(migrated_client, HEADERS_B, "B 的项目")

    response = migrated_client.post(
        "/api/resources",
        json={"title": "试图越权关联", "projectIds": [foreign_project]},
        headers=HEADERS_A,
    )

    assert response.status_code == 404
    assert migrated_client.get("/api/resources", headers=HEADERS_A).json() == []


# ------------------------------------------------------------ 项目关系镜像


def test_项目响应里的_resourceIds_来自真实关联(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "项目一")
    created = _create(migrated_client, HEADERS_A, projectIds=[project_id])

    project = migrated_client.get(f"/api/projects/{project_id}", headers=HEADERS_A).json()

    assert project["resourceIds"] == [created["id"]]
    assert project["relationsAvailability"]["resourceIds"] == "available"
    # 知识节点关系同样已持久化：资源与知识结构是各自独立的两类关系。
    assert project["relationsAvailability"]["knowledgeNodeIds"] == "available"


def test_file_import_keeps_the_original_in_the_owned_project(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "File import")
    original = b"# Linear algebra\n\nVectors and matrices.\n"
    imported = migrated_client.post(
        "/api/resources/import",
        params={"filename": "Linear algebra.md", "projectId": project_id},
        headers={**HEADERS_A, "Content-Type": "application/octet-stream"},
        content=original,
    )
    assert imported.status_code == 201, imported.text
    resource = imported.json()
    assert resource["title"] == "Linear algebra"
    assert resource["projectIds"] == [project_id]
    assert resource["file"] == {"name": "Linear algebra.md", "sizeBytes": len(original)}
    resource_path = f"/api/resources/{resource['id']}"
    listed = migrated_client.get(
        "/api/resources", params={"projectId": project_id}, headers=HEADERS_A
    )
    assert listed.json()[0]["file"] == resource["file"]
    downloaded = migrated_client.get(f"{resource_path}/file", headers=HEADERS_A)
    assert downloaded.status_code == 200
    assert downloaded.content == original
    assert downloaded.headers["content-disposition"].startswith("attachment;")
    assert migrated_client.get(f"{resource_path}/file", headers=HEADERS_B).status_code == 404
    assert migrated_client.delete(resource_path, headers=HEADERS_A).status_code == 204
    assert migrated_client.get(f"{resource_path}/file", headers=HEADERS_A).status_code == 404


def test_file_import_rejects_bad_inputs_without_creating_a_resource(
    migrated_client: TestClient,
) -> None:
    other_project = _create_project(migrated_client, HEADERS_B, "Private project")
    binary_headers = {**HEADERS_A, "Content-Type": "application/octet-stream"}
    cases = [
        ("wrong.pdf", b"not a PDF", binary_headers, {}, 422),
        ("bad.txt", bytes([255]), binary_headers, {}, 422),
        ("empty.md", b"", binary_headers, {}, 422),
        ("page.html", b"local text", binary_headers, {}, 422),
        ("../bad.txt", b"local text", binary_headers, {}, 422),
        ("oversized.txt", b"X" * (10 * 1024 * 1024 + 1), binary_headers, {}, 413),
        ("cross-site.txt", b"local text", {**HEADERS_A, "Content-Type": "text/plain"}, {}, 415),
        ("other.txt", b"local text", binary_headers, {"projectId": other_project}, 404),
    ]
    for filename, content, headers, query, status in cases:
        response = migrated_client.post(
            "/api/resources/import",
            params={"filename": filename, **query},
            content=content,
            headers=headers,
        )
        assert response.status_code == status, (filename, response.text)
    assert migrated_client.get("/api/resources", headers=HEADERS_A).json() == []


def _import_text(
    client: TestClient, filename: str, text: str, project_id: str | None = None
) -> str:
    params: dict[str, str] = {"filename": filename}
    if project_id is not None:
        params["projectId"] = project_id
    response = client.post(
        "/api/resources/import",
        params=params,
        content=text.encode("utf-8"),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _segment(
    client: TestClient,
    resource_id: str,
    paragraph_id: str,
    project_id: str | None,
    headers: dict[str, str] | None = None,
) -> Any:
    return client.get(
        f"/api/resources/{resource_id}/segments/{paragraph_id}",
        params={} if project_id is None else {"projectId": project_id},
        headers=headers or HEADERS_A,
    )


def test_segment_lookup_returns_the_exact_paragraph(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "段落项目")
    resource_id = _import_text(
        migrated_client,
        "笔记.txt",
        "\n\n".join(["第一段", "第二段", "第三段"]),
        project_id,
    )

    first = _segment(migrated_client, resource_id, "p0", project_id)
    assert first.status_code == 200, first.text
    body = first.json()
    assert body == {
        "resourceId": resource_id,
        "resourceTitle": "笔记",
        "paragraphId": "p0",
        "text": "第一段",
        "sourceName": "笔记.txt",
        "page": None,
    }

    third = _segment(migrated_client, resource_id, "p2", project_id)
    assert third.json()["text"] == "第三段"

    missing = _segment(migrated_client, resource_id, "p9", project_id)
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_found"

    invalid = _segment(migrated_client, resource_id, "page-1", project_id)
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "invalid_segment"

    # 引用只属于会话项目：项目参数缺失或不属于该项目时不可展开。
    no_project = _segment(migrated_client, resource_id, "p0", None)
    assert no_project.status_code == 422
    other_project = _create_project(migrated_client, HEADERS_A, "另一个项目")
    wrong_project = _segment(migrated_client, resource_id, "p0", other_project)
    assert wrong_project.status_code == 404


def test_segment_lookup_is_owned_and_reports_unreadable(migrated_client: TestClient) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "归属项目")
    resource_id = _import_text(migrated_client, "笔记.txt", "只有一段", project_id)
    foreign = _segment(migrated_client, resource_id, "p0", project_id, headers=HEADERS_B)
    # Another account learns nothing beyond "not found".
    assert foreign.status_code == 404
    assert foreign.json()["code"] == "not_found"

    # 解除项目关联后，旧引用不能再展开：资料还在账号里，但已不属于该项目。
    unlinked = migrated_client.patch(
        f"/api/resources/{resource_id}", json={"projectIds": []}, headers=HEADERS_A
    )
    assert unlinked.status_code == 200, unlinked.text
    assert _segment(migrated_client, resource_id, "p0", project_id).status_code == 404
    assert (
        migrated_client.get(f"/api/resources/{resource_id}", headers=HEADERS_A).status_code == 200
    )

    pdf_response = migrated_client.post(
        "/api/resources/import",
        params={"filename": "扫描件.pdf", "projectId": project_id},
        content=b"%PDF-1.7" + bytes([10]),
        headers={**HEADERS_A, "content-type": "application/octet-stream"},
    )
    assert pdf_response.status_code == 201, pdf_response.text
    pdf_id = str(pdf_response.json()["id"])
    unreadable = _segment(migrated_client, pdf_id, "p0", project_id)
    assert unreadable.status_code == 422
    assert unreadable.json()["code"] == "resource_unreadable"
    assert unreadable.json()["details"] == {"reason": "pdf_invalid"}
    # Unreadable is not missing: the original still downloads.
    assert (
        migrated_client.get(f"/api/resources/{pdf_id}/file", headers=HEADERS_A).status_code == 200
    )


def _import_bytes(
    client: TestClient,
    filename: str,
    content: bytes,
    project_id: str,
    headers: dict[str, str] | None = None,
) -> str:
    response = client.post(
        "/api/resources/import",
        params={"filename": filename, "projectId": project_id},
        content=content,
        headers={**(headers or HEADERS_A), "content-type": "application/octet-stream"},
    )
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def _text(
    client: TestClient,
    resource_id: str,
    project_id: str | None,
    headers: dict[str, str] | None = None,
) -> Any:
    return client.get(
        f"/api/resources/{resource_id}/text",
        params={} if project_id is None else {"projectId": project_id},
        headers=headers or HEADERS_A,
    )


def test_reading_text_returns_ordered_paragraphs_and_pdf_pages(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "阅读文本")
    text_id = _import_text(migrated_client, "笔记.txt", "第一段\n\n第二段\n\n第三段", project_id)
    text = _text(migrated_client, text_id, project_id)
    assert text.status_code == 200, text.text
    body = text.json()
    assert body["kind"] == "text"
    assert body["pageCount"] is None
    assert body["coverage"] is None
    assert body["truncated"] is False
    assert [item["paragraphId"] for item in body["paragraphs"]] == ["p0", "p1", "p2"]
    assert [item["text"] for item in body["paragraphs"]] == ["第一段", "第二段", "第三段"]
    assert all(item["page"] is None for item in body["paragraphs"])

    pdf_id = _import_bytes(
        migrated_client,
        "reading-multipage.pdf",
        (FIXTURES / "reading-multipage.pdf").read_bytes(),
        project_id,
    )
    pdf = _text(migrated_client, pdf_id, project_id)
    assert pdf.status_code == 200, pdf.text
    pdf_body = pdf.json()
    assert pdf_body["kind"] == "pdf"
    assert pdf_body["pageCount"] == 3
    assert pdf_body["coverage"]["pageCount"] == 3
    assert pdf_body["coverage"]["pagesProcessed"] == 3
    assert pdf_body["coverage"]["textChars"] > 0
    assert pdf_body["coverage"]["truncated"] is False
    assert pdf_body["coverage"]["truncationReason"] is None
    page_two = next(item for item in pdf_body["paragraphs"] if "PAGE-TWO" in item["text"])
    assert page_two["page"] == 2
    segment = _segment(migrated_client, pdf_id, page_two["paragraphId"], project_id)
    assert segment.status_code == 200, segment.text
    assert segment.json()["text"] == page_two["text"]
    assert segment.json()["page"] == 2


def test_reading_text_marks_hard_cut_continuations(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "续段标记")
    natural = "x" * 2000
    resource_id = _import_text(
        migrated_client,
        "long.md",
        f"{natural}\n\n下一段\n\n{'y' * 2005}",
        project_id,
    )
    response = _text(migrated_client, resource_id, project_id)
    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["paragraphId"] for item in body["paragraphs"]] == ["p0", "p1", "p2", "p3"]
    assert [item["continues"] for item in body["paragraphs"]] == [False, False, True, False]
    assert [len(item["text"]) for item in body["paragraphs"]] == [2000, 3, 2000, 5]


def test_reading_text_reports_scanned_pdf_and_keeps_the_download(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "扫描阅读")
    content = (FIXTURES / "reading-scanned.pdf").read_bytes()
    resource_id = _import_bytes(migrated_client, "reading-scanned.pdf", content, project_id)

    unreadable = _text(migrated_client, resource_id, project_id)
    assert unreadable.status_code == 422, unreadable.text
    assert unreadable.json()["code"] == "resource_unreadable"
    assert unreadable.json()["details"] == {"reason": "pdf_no_text"}

    downloaded = migrated_client.get(f"/api/resources/{resource_id}/file", headers=HEADERS_A)
    assert downloaded.status_code == 200
    assert downloaded.content == content


def test_reading_text_reports_pdf_page_and_character_coverage(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "PDF 上限")
    over_pages = _import_bytes(
        migrated_client,
        "reading-over-limit.pdf",
        (FIXTURES / "reading-over-limit.pdf").read_bytes(),
        project_id,
    )
    pages = _text(migrated_client, over_pages, project_id)
    assert pages.status_code == 200, pages.text
    assert pages.json()["pageCount"] == 205
    assert pages.json()["coverage"]["pagesProcessed"] == 200
    assert pages.json()["coverage"]["truncated"] is True
    assert pages.json()["coverage"]["truncationReason"] == "page_limit"
    assert all(item["page"] is None or item["page"] <= 200 for item in pages.json()["paragraphs"])

    over_chars = _import_bytes(
        migrated_client,
        "reading-over-chars.pdf",
        (FIXTURES / "reading-over-chars.pdf").read_bytes(),
        project_id,
    )
    chars = _text(migrated_client, over_chars, project_id)
    assert chars.status_code == 200, chars.text
    coverage = chars.json()["coverage"]
    assert coverage["textChars"] == 400_000
    assert coverage["truncated"] is True
    assert coverage["truncationReason"] == "char_limit"
    assert coverage["pagesProcessed"] < chars.json()["pageCount"]


def test_textless_over_limit_pdf_reports_same_error_on_text_and_segment(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "超限空文本")
    content = (FIXTURES / "reading-textless-over-limit.pdf").read_bytes()
    resource_id = _import_bytes(
        migrated_client, "reading-textless-over-limit.pdf", content, project_id
    )
    expected = {
        "reason": "pdf_extraction_limited",
        "coverage": {
            "pageCount": 201,
            "pagesProcessed": 200,
            "textChars": 0,
            "truncated": True,
            "truncationReason": "page_limit",
        },
    }

    text = _text(migrated_client, resource_id, project_id)
    assert text.status_code == 422, text.text
    assert text.json()["code"] == "resource_unreadable"
    assert text.json()["details"] == expected

    segment = _segment(migrated_client, resource_id, "p0", project_id)
    assert segment.status_code == 422, segment.text
    assert segment.json()["code"] == "resource_unreadable"
    assert segment.json()["details"] == expected

    downloaded = migrated_client.get(f"/api/resources/{resource_id}/file", headers=HEADERS_A)
    assert downloaded.status_code == 200
    assert downloaded.content == content


def test_reading_text_enforces_account_project_and_link_boundaries(
    migrated_client: TestClient,
) -> None:
    project_id = _create_project(migrated_client, HEADERS_A, "阅读边界")
    other_project = _create_project(migrated_client, HEADERS_A, "另一个项目")
    resource_id = _import_text(migrated_client, "资料.txt", "只有一段", project_id)

    assert _text(migrated_client, resource_id, None).status_code == 422
    assert _text(migrated_client, resource_id, other_project).status_code == 404
    assert _text(migrated_client, resource_id, project_id, HEADERS_B).status_code == 404

    unlinked = migrated_client.patch(
        f"/api/resources/{resource_id}", json={"projectIds": []}, headers=HEADERS_A
    )
    assert unlinked.status_code == 200
    assert _text(migrated_client, resource_id, project_id).status_code == 404
