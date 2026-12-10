"""Deterministic runtime for development previews and browser E2E.

It never calls a model. It exercises OpenTutor's session/message/tool/SSE
plumbing when a real provider credential is not available.
"""

from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any

from app.domain.mentor_events import MentorEvent, MentorTurnRequest

__all__ = ["FakeMentorRuntime"]


class FakeMentorRuntime:
    def __init__(self) -> None:
        self._failed_sessions: set[str] = set()

    def validate_credential(self, credential: dict[str, Any]) -> None:
        if not isinstance(credential.get("type"), str):
            from app.core.errors import InvalidInput

            raise InvalidInput("模型凭据无效")

    async def test_connection(
        self,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        *,
        timeout_seconds: float = 20.0,
    ) -> int:
        del model_name, parameters, timeout_seconds
        self.validate_credential(credential_payload)
        if not str(credential_payload.get("api_key", "")).strip():
            from app.core.errors import ApiError

            raise ApiError(
                "Provider 拒绝了该 API Key（认证失败）。",
                code="provider_auth_failed",
                status_code=502,
            )
        return 1

    async def complete(
        self,
        system_prompt: str,
        user_content: str,
        credential_payload: dict[str, Any],
        model_name: str,
        parameters: dict[str, Any] | None = None,
        *,
        max_tokens: int = 1200,
        timeout_seconds: float = 90.0,
    ) -> str:
        """Deterministic draft for development: two questions from the real sources."""
        del model_name, parameters, max_tokens, timeout_seconds
        self.validate_credential(credential_payload)
        if "触发无效输出" in user_content or "触发无效输出" in system_prompt:
            return "这不是 JSON"
        if "大纲规划器" in system_prompt:
            return json.dumps(
                {
                    "status": "ok",
                    "chapters": [
                        {"title": "资料概览", "summary": "认识所选资料"},
                        {"title": "核心概念", "summary": "理解关键概念"},
                        {"title": "练习与巩固", "summary": "用练习检验理解"},
                    ],
                },
                ensure_ascii=False,
            )
        if "章节撰写器" in system_prompt:
            match = re.search(r"\[([^\s\]]+) p0\]", user_content)
            resource_id = match.group(1) if match else ""
            return json.dumps(
                {
                    "status": "ok",
                    "content": "这是确定性假 Runtime 生成的演示正文，不是真实模型输出。",
                    "citations": (
                        [{"resourceId": resource_id, "paragraphId": "p0"}] if resource_id else []
                    ),
                },
                ensure_ascii=False,
            )
        if "出题助手" in system_prompt:
            marker = "原文段落（JSON）："
            try:
                sources = json.loads(user_content.rsplit(marker, 1)[1].strip())
            except (KeyError, json.JSONDecodeError):
                sources = []
            resource_id = (
                str(sources[0].get("resourceId", ""))
                if isinstance(sources, list) and sources and isinstance(sources[0], dict)
                else ""
            )
            try:
                first_title = str(sources[0].get("sourceName", "资料"))
            except (IndexError, AttributeError):
                first_title = "资料"
            return json.dumps(
                {
                    "questions": [
                        {
                            "prompt": f"演示题 {index + 1}：这段资料的主题是什么？",
                            "options": [first_title, "与资料无关的主题"],
                            "correctIndex": 0,
                            "explanation": "确定性假 Runtime 的演示解析。",
                            "citations": (
                                [{"resourceId": resource_id, "paragraphId": "p0"}]
                                if resource_id
                                else []
                            ),
                        }
                        for index in range(2)
                    ]
                },
                ensure_ascii=False,
            )
        path_marker = "路径证据（JSON）："
        if path_marker in user_content:
            try:
                evidence = json.loads(user_content.rsplit(path_marker, 1)[1].strip())
            except json.JSONDecodeError:
                evidence = []
            if not isinstance(evidence, list) or not evidence:
                return '{"status":"insufficient","reason":"没有可用的路径证据"}'
            first = evidence[0]
            if not isinstance(first, dict):
                return '{"status":"insufficient","reason":"路径证据格式无效"}'
            if not all(isinstance(first.get(key), str) for key in ("kind", "id", "paragraphId")):
                return '{"status":"insufficient","reason":"路径证据格式无效"}'
            goal_line = next(
                (
                    line.removeprefix("学习目标：")
                    for line in user_content.splitlines()
                    if line.startswith("学习目标：")
                ),
                "学习目标",
            )
            steps = [
                {
                    "id": "step-1",
                    "title": f"阅读资料：{goal_line[:80]}",
                    "objective": "阅读选定证据，完成本步骤的学习目标。",
                    "estimatedMinutes": 30,
                    "plannedDate": None,
                    "prerequisiteIds": [],
                    "sources": [
                        {
                            "kind": first["kind"],
                            "id": first["id"],
                            "paragraphId": first["paragraphId"],
                        }
                    ],
                }
            ]
            if "两步" in user_content and len(evidence) > 1 and isinstance(evidence[1], dict):
                second = evidence[1]
                if all(isinstance(second.get(key), str) for key in ("kind", "id", "paragraphId")):
                    steps.append(
                        {
                            "id": "step-2",
                            "title": "巩固与练习",
                            "objective": "用第二段证据完成巩固练习。",
                            "estimatedMinutes": 45,
                            "plannedDate": None,
                            "prerequisiteIds": ["step-1"],
                            "sources": [
                                {
                                    "kind": second["kind"],
                                    "id": second["id"],
                                    "paragraphId": second["paragraphId"],
                                }
                            ],
                        }
                    )
            return json.dumps({"status": "ok", "steps": steps}, ensure_ascii=False)

        marker = "原文段落（JSON）："
        if marker not in user_content:
            return '{"questions": []}'
        try:
            sources = json.loads(user_content.rsplit(marker, 1)[1].strip())
        except json.JSONDecodeError:
            return '{"questions": []}'
        if not isinstance(sources, list):
            return '{"questions": []}'
        paragraphs = [
            item
            for item in sources
            if isinstance(item, dict)
            and isinstance(item.get("resourceId"), str)
            and isinstance(item.get("paragraphId"), str)
            and isinstance(item.get("quote"), str)
        ]
        distinct = list(
            {(item["resourceId"], item["paragraphId"]): item for item in paragraphs}.values()
        )
        if len(distinct) < 2:
            return '{"questions": []}'
        first, second = distinct[0], distinct[1]
        questions = [
            {
                "prompt": "以下哪一句是本次资料中的原文？",
                "options": [
                    str(first["quote"])[:180],
                    "这一句在本次资料中没有出现。",
                ],
                "correctIndex": 0,
                "explanation": "该句直接来自选中的资料原文。",
                "citations": [
                    {
                        "resourceId": first["resourceId"],
                        "paragraphId": first["paragraphId"],
                    }
                ],
            },
            {
                "prompt": "下面哪一项来自资料的另一个段落？",
                "options": [
                    "这一句在本次资料中没有出现。",
                    str(second["quote"])[:180],
                ],
                "correctIndex": 1,
                "explanation": "该句来自资料的第二个段落。",
                "citations": [
                    {
                        "resourceId": second["resourceId"],
                        "paragraphId": second["paragraphId"],
                    }
                ],
            },
        ]
        return json.dumps({"questions": questions}, ensure_ascii=False)

    def model_cards(self, provider: str) -> list[dict[str, Any]]:
        if provider != "fake_credential":
            from app.core.errors import ApiError

            raise ApiError("未知的 Provider 类型", code="invalid_provider", status_code=422)
        return [
            {
                "name": "fake-model",
                "label": "Fake Model",
                "status": "active",
                "deprecated_at": None,
                "context_size": 8192,
                "output_size": 1024,
                "input_types": ["text/plain"],
                "output_types": ["text/plain"],
            },
            {
                "name": "fake-legacy",
                "label": "Fake Legacy",
                "status": "sunset",
                "deprecated_at": datetime(2026, 1, 1),
                "context_size": 4096,
                "output_size": 512,
                "input_types": ["text/plain"],
                "output_types": ["text/plain"],
            },
        ]

    def provider_schemas(self) -> list[dict[str, Any]]:
        return [
            {
                "title": "Fake provider",
                "type": "fake_credential",
                "fields": [
                    {
                        "name": "api_key",
                        "title": "API Key",
                        "type": "string",
                        "required": True,
                        "secret": True,
                        "default": None,
                    },
                    {
                        "name": "base_url",
                        "title": "Base Url",
                        "type": "string",
                        "required": False,
                        "secret": False,
                        "default": None,
                    },
                ],
            }
        ]

    async def _resource_answer(
        self, request: MentorTurnRequest, read_resource_excerpt: Any
    ) -> AsyncIterator[MentorEvent]:
        """Deterministic resource answer: one read, verified citations, no model."""
        resource_id = request.selected_resource_ids[0]
        yield MentorEvent(
            "tool_start",
            {
                "messageId": request.message_id,
                "toolCallId": "fake-call-resource",
                "name": "read_resource_excerpt",
                "inputSummary": "startParagraph=0, paragraphCount=2",
            },
        )
        payload = await read_resource_excerpt(
            resourceId=resource_id, startParagraph=0, paragraphCount=2
        )
        citations = payload.get("citations") if isinstance(payload, dict) else None
        citations = [item for item in citations or [] if isinstance(item, dict)]
        status = "success"
        if isinstance(payload, dict) and payload.get("status") == "unreadable":
            status = "error"
        yield MentorEvent(
            "tool_end",
            {
                "messageId": request.message_id,
                "toolCallId": "fake-call-resource",
                "name": "read_resource_excerpt",
                "status": status,
                "resultSummary": json.dumps(payload, ensure_ascii=False)[:300],
                "durationMs": 1,
                "citations": citations,
            },
        )
        if isinstance(payload, dict) and payload.get("status") == "unreadable":
            message = str(payload.get("message") or "这份资料暂时无法阅读。")
            answer = f"（模型：{request.model}）\n\n{message}。你仍然可以下载原文件查看。"
        elif citations:
            first = citations[0]
            title = str((payload.get("resource") or {}).get("title") or "")
            quote = str(first.get("quote") or "")
            if len(quote) > 80:
                quote = quote[:80] + "…"
            answer = f"（模型：{request.model}）\n\n根据《{title}》原文：{quote}"
        else:
            answer = f"（模型：{request.model}）\n\n选中的资料里没有可引用的段落。"
        for chunk in (answer[:20], answer[20:]):
            if chunk:
                yield MentorEvent("text_delta", {"messageId": request.message_id, "delta": chunk})
                await asyncio.sleep(0.1)
        yield MentorEvent("message_end", {"messageId": request.message_id, "status": "complete"})

    async def stream_turn(self, request: MentorTurnRequest) -> AsyncIterator[MentorEvent]:
        if "触发失败" in request.user_content and request.session_id not in self._failed_sessions:
            self._failed_sessions.add(request.session_id)
            yield MentorEvent(
                "error",
                {
                    "messageId": request.message_id,
                    "code": "provider_error",
                    "message": "导师暂时无法回答，请稍后重试。",
                    "retryable": True,
                },
            )
            return
        if "慢速" in request.user_content:
            # Chunked on purpose: local preview and E2E need to observe text
            # arriving incrementally, not one pre-assembled string.
            for chunk in ("正在", "慢慢", "思考", "…", f"（模型：{request.model}）"):
                yield MentorEvent(
                    "text_delta",
                    {"messageId": request.message_id, "delta": chunk},
                )
                await asyncio.sleep(0.6)
            await asyncio.sleep(30)
            yield MentorEvent(
                "message_end",
                {"messageId": request.message_id, "status": "complete"},
            )
            return

        if request.evidence:
            # Resource mode: the evidence was selected server-side; no tools run.
            quote = str(request.evidence[0].get("quote", ""))
            if len(quote) > 80:
                quote = quote[:80] + "…"
            answer = f"（模型：{request.model}）\n\n根据资料原文：{quote}"
            for chunk in (answer[:20], answer[20:]):
                if chunk:
                    yield MentorEvent(
                        "text_delta",
                        {"messageId": request.message_id, "delta": chunk},
                    )
                    await asyncio.sleep(0.1)
            yield MentorEvent(
                "message_end", {"messageId": request.message_id, "status": "complete"}
            )
            return

        tools = {getattr(tool, "__name__", ""): tool for tool in request.tools}
        read_resource_excerpt = tools.get("read_resource_excerpt")
        if read_resource_excerpt is not None and request.selected_resource_ids:
            async for event in self._resource_answer(request, read_resource_excerpt):
                yield event
            return

        list_tasks = tools.get("list_tasks")
        result: dict[str, Any] = {}
        if list_tasks is not None:
            yield MentorEvent(
                "tool_start",
                {
                    "messageId": request.message_id,
                    "toolCallId": "fake-call-1",
                    "name": "list_tasks",
                    "inputSummary": "limit=5",
                },
            )
            result = await list_tasks(limit=5)
            summary = json.dumps(result, ensure_ascii=False)[:300]
            yield MentorEvent(
                "tool_end",
                {
                    "messageId": request.message_id,
                    "toolCallId": "fake-call-1",
                    "name": "list_tasks",
                    "status": "success",
                    "resultSummary": summary,
                    "durationMs": 1,
                },
            )

        items = result.get("items", []) if isinstance(result, dict) else []
        if items:
            titles = "、".join(str(item.get("title", "")) for item in items[:3])
            answer = f"根据当前项目的数据，我查到 {len(items)} 项近期任务：{titles}。"
        else:
            answer = "当前项目没有可读取的开放任务。你可以在任务页新建任务后再来讨论。"
        # 测试/预览需要能看出本轮实际使用的是哪条凭据的模型。
        answer = f"（模型：{request.model}）\n\n{answer}"
        for chunk in (answer[:20], answer[20:]):
            if chunk:
                yield MentorEvent(
                    "text_delta",
                    {"messageId": request.message_id, "delta": chunk},
                )
                await asyncio.sleep(0.25)
        yield MentorEvent(
            "message_end",
            {"messageId": request.message_id, "status": "complete"},
        )
