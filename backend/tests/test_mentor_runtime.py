"""The thin AgentScope adapter imports and validates without calling a model."""

from __future__ import annotations

import types

import pytest

from app.core.errors import ApiError
from app.mentor.agentscope_runtime import AgentScopeRuntime


def test_credential_validation_and_provider_schemas() -> None:
    runtime = AgentScopeRuntime()
    runtime.validate_credential(
        {"type": "openai_credential", "api_key": "sk-test", "base_url": None}
    )
    schemas = runtime.provider_schemas()
    assert schemas
    types = [schema["type"] for schema in schemas]
    assert len(types) == len(set(types)), "provider types must be distinct"
    assert "openai_credential" in types
    for schema in schemas:
        assert schema["title"]
        assert isinstance(schema["fields"], list)
    openai = next(schema for schema in schemas if schema["type"] == "openai_credential")
    api_key = next(field for field in openai["fields"] if field["name"] == "api_key")
    assert api_key["required"] is True
    assert api_key["secret"] is True
    assert "id" not in {field["name"] for field in openai["fields"]}


def test_model_catalog_matches_agentscope(monkeypatch: pytest.MonkeyPatch) -> None:
    runtime = AgentScopeRuntime()
    cards = runtime.model_cards("deepseek_credential")
    assert cards
    names = {card["name"] for card in cards}
    assert "deepseek-chat" in names
    statuses = {card["status"] for card in cards}
    assert statuses <= {"active", "deprecated", "sunset"}
    assert "active" in statuses
    first = cards[0]
    assert first["label"]
    assert first["context_size"] > 0
    assert isinstance(first["input_types"], list)

    with pytest.raises(ApiError) as exc:
        runtime.model_cards("no_such_credential")
    assert exc.value.code == "invalid_provider"


def test_provider_fields_carry_description_and_defaults() -> None:
    runtime = AgentScopeRuntime()
    schemas = runtime.provider_schemas()
    deepseek = next(schema for schema in schemas if schema["type"] == "deepseek_credential")
    base_url = next(field for field in deepseek["fields"] if field["name"] == "base_url")
    assert base_url["default"] == "https://api.deepseek.com"
    assert base_url["description"]
    api_key = next(field for field in deepseek["fields"] if field["name"] == "api_key")
    assert api_key["secret"] is True


def test_invalid_credential_is_rejected_without_echo() -> None:
    runtime = AgentScopeRuntime()
    with pytest.raises(ApiError) as exc:
        runtime.validate_credential(
            {"type": "openai_credential", "api_key": ["super-secret-value"]}
        )
    assert exc.value.code == "invalid_credential"
    assert "super-secret-value" not in str(exc.value)


class _ProviderError(Exception):
    def __init__(self, kind: str) -> None:
        super().__init__("provider echoed super-secret-value")
        self.error = types.SimpleNamespace(type=types.SimpleNamespace(value=kind))


@pytest.mark.parametrize(
    ("kind", "expected"),
    [
        ("authentication", "provider_auth_failed"),
        ("rate_limit", "rate_limited"),
        ("server", "provider_error"),
    ],
)
async def test_provider_errors_map_without_leaking_provider_text(
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
    expected: str,
) -> None:
    from app.domain.mentor_events import MentorTurnRequest

    def fail(_payload: object) -> object:
        raise _ProviderError(kind)

    monkeypatch.setattr("agentscope.credential.CredentialFactory.from_dict", fail)

    request = MentorTurnRequest(
        user_id="user-a",
        session_id="s-1",
        project_id="p-1",
        message_id="m-1",
        user_message_id="u-1",
        user_content="hi",
        history=(),
        system_prompt="system",
        credential={"type": "fake_credential", "api_key": "x"},
        model="fake",
        parameters={},
        tools=(),
    )
    events = [event async for event in AgentScopeRuntime().stream_turn(request)]
    assert [event.type for event in events] == ["error"]
    assert events[0].data["code"] == expected
    assert "super-secret-value" not in str(events[0].data)


class _SdkError(Exception):
    """Mirrors openai SDK errors: ``type='authentication_error'``, status 401."""

    def __init__(self, kind: str, status: int) -> None:
        super().__init__("provider echoed super-secret-value")
        self.type = kind
        self.status_code = status


@pytest.mark.parametrize(
    ("kind", "status", "expected"),
    [
        ("authentication_error", 401, "provider_auth_failed"),
        ("permission_denied", 403, "provider_auth_failed"),
        ("rate_limit_exceeded", 429, "rate_limited"),
        ("insufficient_quota", 429, "rate_limited"),
        ("bad_request", 400, "provider_error"),
        ("api_error", 500, "provider_error"),
    ],
)
async def test_sdk_provider_errors_map_by_status(
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
    status: int,
    expected: str,
) -> None:
    from app.domain.mentor_events import MentorTurnRequest

    def fail(_payload: object) -> object:
        raise _SdkError(kind, status)

    monkeypatch.setattr("agentscope.credential.CredentialFactory.from_dict", fail)

    request = MentorTurnRequest(
        user_id="user-a",
        session_id="s-1",
        project_id="p-1",
        message_id="m-1",
        user_message_id="u-1",
        user_content="hi",
        history=(),
        system_prompt="system",
        credential={"type": "fake_credential", "api_key": "x"},
        model="fake",
        parameters={},
        tools=(),
    )
    events = [event async for event in AgentScopeRuntime().stream_turn(request)]
    assert [event.type for event in events] == ["error"]
    assert events[0].data["code"] == expected
    assert "super-secret-value" not in str(events[0].data)


class _PingModel:
    def __init__(self, **kwargs: object) -> None:
        self.kwargs = kwargs

    async def __call__(self, messages: object, **kwargs: object) -> object:
        del messages, kwargs
        return object()


async def test_connection_returns_latency(monkeypatch: pytest.MonkeyPatch) -> None:
    class Credential:
        def get_chat_model_class(self):
            return _PingModel

    monkeypatch.setattr(
        "agentscope.credential.CredentialFactory.from_dict", lambda _payload: Credential()
    )

    latency = await AgentScopeRuntime().test_connection(
        {"type": "fake_credential", "api_key": "x"}, "fake-model"
    )
    assert latency >= 0


async def test_connection_maps_provider_errors_to_actionable_messages(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FailingModel:
        def __init__(self, **kwargs: object) -> None:
            self.kwargs = kwargs

        async def __call__(self, messages: object, **kwargs: object) -> object:
            del messages, kwargs
            raise _SdkError("authentication_error", 401)

    class Credential:
        def get_chat_model_class(self):
            return FailingModel

    monkeypatch.setattr(
        "agentscope.credential.CredentialFactory.from_dict", lambda _payload: Credential()
    )

    with pytest.raises(ApiError) as exc:
        await AgentScopeRuntime().test_connection(
            {"type": "fake_credential", "api_key": "x"}, "fake-model"
        )
    assert exc.value.code == "provider_auth_failed"
    assert "API Key" in exc.value.message
    assert "super-secret-value" not in str(exc.value)


async def test_stream_turn_maps_agent_events(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    """The adapter maps real AgentScope event classes without a model call."""
    from agentscope.event import ReplyEndEvent, TextBlockDeltaEvent
    from agentscope.types import ReplyFinishedReason

    from app.domain.mentor_events import MentorTurnRequest

    class FakeCredential:
        def get_chat_model_class(self):
            return FakeModel

    class FakeModel:
        class Parameters:
            def __init__(self, **kwargs: object) -> None:
                self.kwargs = kwargs

        def __init__(self, **kwargs: object) -> None:
            self.kwargs = kwargs

    class FakeAgent:
        def __init__(self, **kwargs: object) -> None:
            self.kwargs = kwargs

        async def observe(self, messages: object) -> None:
            del messages

        async def reply_stream(self, inputs: object):  # type: ignore[no-untyped-def]
            del inputs
            yield TextBlockDeltaEvent(reply_id="r-1", block_id="b-1", delta="你好")
            yield ReplyEndEvent(
                session_id="s-1",
                reply_id="r-1",
                finished_reason=ReplyFinishedReason.COMPLETED,
            )

    monkeypatch.setattr(
        "agentscope.credential.CredentialFactory.from_dict",
        lambda payload: FakeCredential(),
    )
    monkeypatch.setattr("agentscope.agent.Agent", FakeAgent)

    async def read_tasks() -> dict[str, object]:
        """Read tasks."""
        return {"source": "tasks", "items": []}

    request = MentorTurnRequest(
        user_id="user-a",
        session_id="s-1",
        project_id="p-1",
        message_id="m-1",
        user_message_id="u-1",
        user_content="hi",
        history=(),
        system_prompt="system",
        credential={"type": "fake_credential", "api_key": "x"},
        model="fake",
        parameters={},
        tools=(read_tasks,),
    )
    events = [event async for event in AgentScopeRuntime().stream_turn(request)]
    assert [event.type for event in events] == ["text_delta", "message_end"]
    assert events[0].data["delta"] == "你好"
