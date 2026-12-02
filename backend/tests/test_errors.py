"""统一错误响应契约测试。

对应 spec：Business errors use one response contract
（所有业务错误使用同一种响应结构）。
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core.app import create_app
from app.core.config import Settings
from app.core.errors import ErrorCode, InvalidInput, ResourceNotFound


class Payload(BaseModel):
    """请求体模型，用于触发 422。"""

    name: str
    count: int


@pytest.fixture
def error_app(settings: Settings) -> FastAPI:
    """带业务错误与未预期异常路由的应用。"""
    app = create_app(settings)

    @app.get("/api/boom")
    async def boom() -> None:
        raise ResourceNotFound("LearningProject 不存在")

    @app.get("/api/invalid")
    async def invalid() -> None:
        raise InvalidInput("参数不合法", details={"field": "count"})

    @app.get("/api/crash")
    async def crash() -> None:
        raise RuntimeError("未预期的错误")

    @app.post("/api/payload")
    async def payload(body: Payload) -> dict[str, object]:
        return {"name": body.name, "count": body.count}

    return app


@pytest.fixture
def error_client(error_app: FastAPI) -> Iterator[TestClient]:
    with TestClient(error_app) as client:
        yield client


def test_unknown_route_reports_not_found(error_client: TestClient) -> None:
    """未知路由 → 404 + not_found。"""
    response = error_client.get("/api/does-not-exist")

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "Not Found"}


def test_method_not_allowed(error_client: TestClient) -> None:
    """方法不匹配 → 405 + method_not_allowed。"""
    response = error_client.post("/api/health")

    assert response.status_code == 405
    assert response.json()["code"] == "method_not_allowed"


def test_business_error_uses_the_shared_contract(error_client: TestClient) -> None:
    """业务异常 → 统一结构。"""
    response = error_client.get("/api/boom")

    assert response.status_code == 404
    assert response.json() == {"code": "not_found", "message": "LearningProject 不存在"}


def test_business_error_carries_optional_details(error_client: TestClient) -> None:
    """业务异常可以附带结构化细节。"""
    response = error_client.get("/api/invalid")

    assert response.status_code == 422
    assert response.json() == {
        "code": "invalid_input",
        "message": "参数不合法",
        "details": {"field": "count"},
    }


def test_request_validation_error_is_mapped(error_client: TestClient) -> None:
    """请求体不合法 → 422 + invalid_input + 字段级 details。"""
    response = error_client.post("/api/payload", json={"name": "x", "count": "not-an-int"})

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "invalid_input"
    assert isinstance(body["details"]["errors"], list)
    assert body["details"]["errors"], "应当给出至少一条字段级错误"


def test_validation_error_details_are_json_serializable(error_client: TestClient) -> None:
    """校验错误详情不含无法序列化的 ctx。"""
    response = error_client.post("/api/payload", json={"name": "x", "count": "not-an-int"})

    errors = response.json()["details"]["errors"]
    for error in errors:
        assert "ctx" not in error
        assert isinstance(error["loc"], list)


def test_validation_errors_do_not_echo_the_submitted_values(error_client: TestClient) -> None:
    """校验错误不回显原始输入：`input` 会把请求体原样写进响应。"""
    response = error_client.post("/api/payload", json={"name": "x", "count": "not-an-int"})

    errors = response.json()["details"]["errors"]
    assert all("input" not in error for error in errors)
    assert "not-an-int" not in response.text


def test_the_login_validation_error_does_not_echo_the_password(error_client: TestClient) -> None:
    """缺少账号名的登录请求不能把密码回显到响应体里。"""
    response = error_client.post("/api/auth/login", json={"password": "super-secret-pw"})

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"
    assert "super-secret-pw" not in response.text
    assert all("input" not in error for error in response.json()["details"]["errors"])


@pytest.mark.parametrize(
    "request_kwargs",
    [
        {"data": {"username": "alice", "password": "pw"}},
        {"content": b"hello", "headers": {"Content-Type": "text/plain"}},
    ],
)
def test_a_non_json_body_still_returns_the_unified_422(
    error_client: TestClient, request_kwargs: dict[str, object]
) -> None:
    """非 JSON 请求体不能因为 bytes 无法序列化而变成 500。"""
    response = error_client.post("/api/auth/login", **request_kwargs)  # type: ignore[arg-type]

    assert response.status_code == 422
    assert response.json()["code"] == "invalid_input"
    assert isinstance(response.json()["details"]["errors"], list)


def test_unexpected_error_is_contained(error_app: FastAPI) -> None:
    """未预期异常 → 500 + internal_error，不泄露堆栈。"""
    with TestClient(error_app, raise_server_exceptions=False) as client:
        response = client.get("/api/crash")

    assert response.status_code == 500
    body = response.json()
    assert body["code"] == ErrorCode.INTERNAL_ERROR
    assert "RuntimeError" not in body["message"]


def test_every_error_body_has_the_same_shape(error_client: TestClient) -> None:
    """所有错误响应体至少包含 code 与 message。"""
    responses = [
        error_client.get("/api/does-not-exist"),
        error_client.post("/api/health"),
        error_client.get("/api/boom"),
        error_client.post("/api/payload", json={}),
    ]

    for response in responses:
        body = response.json()
        assert set(body) >= {"code", "message"}
        assert isinstance(body["code"], str)
        assert isinstance(body["message"], str)
