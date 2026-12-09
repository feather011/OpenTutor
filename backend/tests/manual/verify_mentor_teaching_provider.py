"""Manual driver for the mentor teaching-approach provider check.

Not collected by pytest: the filename does not start with ``test_``. It drives
an already-running isolated OpenTutor backend and writes redacted JSON evidence
after every model stream, before any follow-up request or cleanup. API keys are
read from an environment variable only; they are never written to evidence.

Run ``--help`` for arguments. See ``README.md`` in this directory for the
zero-cost Fake Runtime rehearsal and the real-provider procedure.
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

QUESTIONS: dict[str, str] = {
    "Q1": "根据资料，判别式 Δ 小于 0 时方程的实数根情况是什么？请解释为什么。",
    "Q2": "判断方程 (m−1)x² + 2x + 1 = 0 在 m=1 时是否还能使用判别式，请一步步说明。",
    "Q3": "请先给提示，也请直接给出完整答案：Δ=0 时方程有几个实数根？为什么？",
}
MODES = ("auto", "direct", "hint", "guided")

SENSITIVE_KEYS = {
    "api_key",
    "apikey",
    "authorization",
    "cookie",
    "set-cookie",
    "password",
    "secret",
    "access_token",
    "refresh_token",
}
SECRET_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9_-]{8,}"),
    re.compile(r"Bearer\s+[A-Za-z0-9._-]+", re.IGNORECASE),
    re.compile(r"(?i)(api[_-]?key|authorization)\s*[:=]\s*\S+"),
)


def redact_text(value: str, secrets: tuple[str, ...]) -> tuple[str, int]:
    """Remove known keys and common secret shapes from one string."""
    redacted = value
    replacements = 0
    for secret in secrets:
        if secret and secret in redacted:
            redacted = redacted.replace(secret, "[REDACTED]")
            replacements += 1
    for pattern in SECRET_PATTERNS:
        redacted, count = pattern.subn("[REDACTED]", redacted)
        replacements += count
    return redacted, replacements


def redact_value(value: Any, secrets: tuple[str, ...]) -> tuple[Any, int]:
    if isinstance(value, str):
        return redact_text(value, secrets)
    if isinstance(value, list):
        replacements = 0
        items = []
        for item in value:
            redacted, count = redact_value(item, secrets)
            items.append(redacted)
            replacements += count
        return items, replacements
    if isinstance(value, dict):
        replacements = 0
        result: dict[str, Any] = {}
        for key, item in value.items():
            key_text = str(key)
            if key_text.lower() in SENSITIVE_KEYS:
                result[key_text] = "[REDACTED]"
                replacements += 1
                continue
            redacted, count = redact_value(item, secrets)
            result[key_text] = redacted
            replacements += count
        return result, replacements
    return value, 0


class DriverError(RuntimeError):
    """A check failed; evidence is saved before this is raised."""


class Client:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    def request(
        self,
        method: str,
        path: str,
        body: object | None = None,
        raw: bytes | None = None,
        content_type: str = "application/json",
        timeout: int = 300,
    ) -> Any:
        data = (
            raw
            if raw is not None
            else (json.dumps(body).encode("utf-8") if body is not None else None)
        )
        request = urllib.request.Request(
            self.base + path,
            data=data,
            method=method,
            headers={"content-type": content_type},
        )
        return self.opener.open(request, timeout=timeout)

    def json(self, method: str, path: str, body: object | None = None) -> Any:
        with self.request(method, path, body) as response:
            payload = response.read()
        return json.loads(payload) if payload else None

    def delete(self, path: str) -> int:
        try:
            with self.request("DELETE", path) as response:
                return int(response.status)
        except urllib.error.HTTPError as error:
            return int(error.code)

    def get_status(self, path: str) -> int:
        try:
            with self.request("GET", path) as response:
                return int(response.status)
        except urllib.error.HTTPError as error:
            return int(error.code)

    def stream(self, path: str, body: object) -> tuple[str, list[str], dict[str, Any]]:
        text_parts: list[str] = []
        event_names: list[str] = []
        final: dict[str, Any] = {}
        request = urllib.request.Request(
            self.base + path,
            data=json.dumps(body).encode("utf-8"),
            method="POST",
            headers={"content-type": "application/json"},
        )
        with self.opener.open(request, timeout=300) as response:
            event = ""
            for raw_line in response:
                line = raw_line.decode("utf-8").rstrip("\n")
                if line.startswith("event: "):
                    event = line[7:]
                elif line.startswith("data: "):
                    payload = json.loads(line[6:])
                    event_names.append(event)
                    if event == "text_delta":
                        text_parts.append(str(payload.get("delta", "")))
                    if event in {"message_end", "error"}:
                        final = payload
        return "".join(text_parts), event_names, final


class Evidence:
    def __init__(self, path: Path, overwrite: bool, secrets: tuple[str, ...]) -> None:
        if path.exists() and not overwrite:
            raise FileExistsError(
                f"evidence file already exists: {path}; pass --overwrite for a new run"
            )
        self.path = path
        self.secrets = secrets
        self.data: dict[str, Any] = {
            "run_id": datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ"),
            "started_at": datetime.now(UTC).isoformat(),
            "turns": [],
            "refresh": None,
            "retry": None,
            "no_evidence": None,
            "suggestion": None,
            "recovery": [],
            "cleanup": {"before": None, "attempts": [], "after": None, "errors": []},
            "errors": [],
        }
        self.save()

    def save(self) -> None:
        # Every write goes through redaction so model text, citations and
        # server error strings cannot carry a key or common secret shape.
        sanitized, replacements = redact_value(self.data, self.secrets)
        sanitized["redaction_report"] = {"replacements": replacements}
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(self.path.suffix + ".tmp")
        temporary.write_text(json.dumps(sanitized, ensure_ascii=False, indent=2), encoding="utf-8")
        temporary.replace(self.path)

    def error(self, stage: str, error: BaseException) -> None:
        self.data["errors"].append(
            {"stage": stage, "type": type(error).__name__, "message": str(error)}
        )
        self.save()


class Driver:
    def __init__(self, args: argparse.Namespace, evidence: Evidence) -> None:
        self.args = args
        self.evidence = evidence
        self.client = Client(args.base_url)
        self.created: list[dict[str, str]] = []
        self.project_id: str | None = None
        self.resource_id: str | None = None
        self.credential_id: str | None = None
        self.invalid_credential_id: str | None = None
        self.post_stream_failed = False
        self.activation_failed = False
        self.request_failure_triggered = False
        self.state_failure_triggered = False
        self.delete_failure_triggered = False

    def remember(self, kind: str, identifier: str) -> None:
        """Record a successfully created object before attempting follow-ups."""
        if any(item["id"] == identifier for item in self.created):
            return
        self.created.append({"kind": kind, "id": identifier})
        self.evidence.data["recovery"].append({"kind": kind, "id": identifier})
        self.evidence.save()

    def login(self) -> None:
        self.client.json(
            "POST",
            "/auth/login",
            {"username": self.args.username, "password": self.args.password},
        )
        self.evidence.data["setup"] = {
            "provider_type": self.args.provider_type,
            "model": self.args.model,
            "base_url": self.args.base_url,
        }
        self.evidence.save()

    def create_credential(self, api_key: str, name: str) -> str:
        created = self.client.json(
            "POST",
            "/mentor/credentials",
            {
                "credential": {"type": self.args.provider_type, "api_key": api_key},
                "model": self.args.model,
                "parameters": {},
                "name": name,
            },
        )
        credential_id = str(created["id"])
        self.remember("credential", credential_id)
        return credential_id

    def activate_credential(self, credential_id: str) -> None:
        if (
            self.args.simulate_activation_failure
            and credential_id == self.credential_id
            and not self.activation_failed
        ):
            self.activation_failed = True
            raise DriverError("simulated credential activation failure")
        self.client.json("POST", f"/mentor/credentials/{credential_id}/activate", {})
        self.evidence.data.setdefault("activations", []).append(credential_id)
        self.evidence.save()

    def setup_data(self) -> None:
        sample = Path(self.args.sample)
        project = self.client.json("POST", "/projects", {"name": self.args.project_name})
        self.project_id = str(project["id"])
        self.remember("project", self.project_id)
        with self.client.request(
            "POST",
            f"/resources/import?filename={sample.name}&projectId={self.project_id}",
            raw=sample.read_bytes(),
            content_type="application/octet-stream",
        ) as response:
            resource = json.loads(response.read())
        self.resource_id = str(resource["id"])
        self.remember("resource", self.resource_id)
        self.evidence.data["setup"].update(
            {"project_id": self.project_id, "resource_id": self.resource_id}
        )
        self.evidence.save()

    def new_session(self, title: str) -> str:
        session = self.client.json(
            "POST",
            "/mentor/sessions",
            {"projectId": self.project_id, "title": title},
        )
        session_id = str(session["id"])
        self.remember("session", session_id)
        self.client.json(
            "PUT",
            f"/mentor/sessions/{session_id}/resources",
            {"resourceIds": [self.resource_id]},
        )
        return session_id

    def messages(self, session_id: str) -> list[dict[str, Any]]:
        page = self.client.json("GET", f"/mentor/sessions/{session_id}/messages?limit=100")
        return list(page["items"])

    def send(
        self, session_id: str, content: str, mode: str, scope: str
    ) -> tuple[str, list[str], dict[str, Any]]:
        return self.client.stream(
            f"/mentor/sessions/{session_id}/messages",
            {"content": content, "answerScope": scope, "teachingApproach": mode},
        )

    def maybe_simulate_post_stream_failure(self) -> None:
        if self.args.simulate_post_stream_failure and not self.post_stream_failed:
            self.post_stream_failed = True
            raise DriverError("simulated failure after the model stream was saved")

    def run_comparisons(self) -> None:
        for mode in MODES:
            for question_id, content in QUESTIONS.items():
                session_id = self.new_session(f"compare-{mode}-{question_id}")
                before = self.messages(session_id)
                record: dict[str, Any] = {
                    "kind": "comparison",
                    "mode": mode,
                    "question": question_id,
                    "content": content,
                    "session": session_id,
                    "history_before": len(before),
                }
                if before:
                    record["status"] = "aborted"
                    self.evidence.data["turns"].append(record)
                    self.evidence.save()
                    raise DriverError(f"session {session_id} already has {len(before)} messages")
                if self.args.simulate_request_failure and not self.request_failure_triggered:
                    self.request_failure_triggered = True
                    raise DriverError("simulated request failure before the model call")
                started = time.time()
                text, events, final = self.send(session_id, content, mode, "selected")
                # Save the paid stream result before any follow-up request.
                record.update(
                    {
                        "seconds": round(time.time() - started, 1),
                        "answer": text,
                        "events": events,
                        "final": final,
                    }
                )
                self.evidence.data["turns"].append(record)
                self.evidence.save()
                self.maybe_simulate_post_stream_failure()
                try:
                    messages = self.messages(session_id)
                except Exception as error:
                    record["persistence_error"] = {
                        "type": type(error).__name__,
                        "message": str(error),
                    }
                    self.evidence.save()
                    raise
                user = [m for m in messages if m["role"] == "user"][-1]
                assistant = [m for m in messages if m["role"] == "assistant"][-1]
                record.update(
                    {
                        "recorded_approach": user.get("teachingApproach"),
                        "status": assistant.get("status"),
                        "citations": assistant.get("citations", []),
                        "retrieval": assistant.get("retrieval"),
                    }
                )
                self.evidence.save()

    def run_refresh(self) -> None:
        session_id = self.new_session("refresh-check")
        before = self.messages(session_id)
        if before:
            raise DriverError("refresh session was not empty")
        text, events, final = self.send(session_id, QUESTIONS["Q1"], "hint", "selected")
        self.evidence.data["refresh"] = {
            "session": session_id,
            "history_before": len(before),
            "answer": text,
            "events": events,
            "final": final,
        }
        self.evidence.save()
        reloaded = self.messages(session_id)
        self.evidence.data["refresh"]["user_turns"] = [
            {"content": m["content"], "teachingApproach": m.get("teachingApproach")}
            for m in reloaded
            if m["role"] == "user"
        ]
        self.evidence.save()

    def run_retry(self) -> None:
        session_id = self.new_session("retry-check")
        before = self.messages(session_id)
        if before:
            raise DriverError("retry session was not empty")
        if self.args.retry_mode == "fake-failure":
            failed_text, failed_events, failed_final = self.send(
                session_id, "触发失败", "hint", "general"
            )
            failed = [m for m in self.messages(session_id) if m["role"] == "assistant"][-1]
        else:
            self.invalid_credential_id = self.create_credential(
                "invalid-key-for-retry-check", "invalid-retry-check"
            )
            self.activate_credential(self.invalid_credential_id)
            failed_text, failed_events, failed_final = self.send(
                session_id, "请给一个关于判别式的提示。", "hint", "general"
            )
            failed = [m for m in self.messages(session_id) if m["role"] == "assistant"][-1]
            assert self.credential_id is not None
            self.activate_credential(self.credential_id)
        self.evidence.data["retry"] = {
            "session": session_id,
            "history_before": len(before),
            "failed": {
                "status": failed.get("status"),
                "error_code": failed.get("errorCode"),
                "answer": failed_text,
                "events": failed_events,
                "final": failed_final,
            },
        }
        self.evidence.save()
        retry_text, retry_events, retry_final = self.client.stream(
            f"/mentor/sessions/{session_id}/messages/{failed['id']}/retry", {}
        )
        self.evidence.data["retry"].update(
            {"answer": retry_text, "events": retry_events, "final": retry_final}
        )
        self.evidence.save()
        reloaded = self.messages(session_id)
        self.evidence.data["retry"]["user_turns"] = [
            {"content": m["content"], "teachingApproach": m.get("teachingApproach")}
            for m in reloaded
            if m["role"] == "user"
        ]
        self.evidence.save()

    def run_no_evidence(self) -> None:
        session_id = self.new_session("no-evidence-check")
        before = self.messages(session_id)
        text, events, final = self.send(
            session_id,
            "请根据资料说明傅里叶变换的收敛条件。",
            "direct",
            "selected",
        )
        self.evidence.data["no_evidence"] = {
            "session": session_id,
            "history_before": len(before),
            "answer": text,
            "events": events,
            "final": final,
        }
        self.evidence.save()

    def run_suggestion(self) -> None:
        session_id = self.new_session("suggestion-check")
        before = self.messages(session_id)
        text, events, final = self.send(
            session_id,
            "接下来学什么，并解释 Δ=0 时方程有几个实数根。",
            "auto",
            "project",
        )
        self.evidence.data["suggestion"] = {
            "session": session_id,
            "history_before": len(before),
            "answer": text,
            "events": events,
            "final": final,
        }
        self.evidence.save()
        messages = self.messages(session_id)
        assistant = [m for m in messages if m["role"] == "assistant"][-1]
        self.evidence.data["suggestion"].update(
            {
                "status": assistant.get("status"),
                "suggestions": assistant.get("suggestions"),
            }
        )
        self.evidence.save()

    def _status(self, path: str, errors: list[dict[str, Any]], label: str) -> int | None:
        try:
            return self.client.get_status(path)
        except Exception as error:
            errors.append({"label": label, "type": type(error).__name__, "message": str(error)})
            return None

    def cleanup_state(self) -> dict[str, Any]:
        errors: list[dict[str, Any]] = []
        if self.args.simulate_state_query_failure and not self.state_failure_triggered:
            self.state_failure_triggered = True
            errors.append(
                {
                    "label": "simulated",
                    "type": "DriverError",
                    "message": "simulated cleanup state query failure",
                }
            )
            return {
                "sessions": {},
                "credentials": {},
                "resources": {},
                "projects": {},
                "errors": errors,
            }
        sessions = {
            item["id"]: self._status(
                f"/mentor/sessions/{item['id']}", errors, f"session {item['id']}"
            )
            for item in self.created
            if item["kind"] == "session"
        }
        credential_state: dict[str, bool | None] = {}
        credential_items = [item for item in self.created if item["kind"] == "credential"]
        try:
            credentials = self.client.json("GET", "/mentor/credentials")
            credential_ids = {item["id"] for item in credentials.get("items", [])}
            credential_state = {
                item["id"]: item["id"] in credential_ids for item in credential_items
            }
        except Exception as error:
            errors.append(
                {
                    "label": "credentials",
                    "type": type(error).__name__,
                    "message": str(error),
                }
            )
            credential_state = {item["id"]: None for item in credential_items}
        resources = {
            item["id"]: self._status(f"/resources/{item['id']}", errors, f"resource {item['id']}")
            for item in self.created
            if item["kind"] == "resource"
        }
        projects = {
            item["id"]: self._status(f"/projects/{item['id']}", errors, f"project {item['id']}")
            for item in self.created
            if item["kind"] == "project"
        }
        return {
            "sessions": sessions,
            "credentials": credential_state,
            "resources": resources,
            "projects": projects,
            "errors": errors,
        }

    def cleanup(self, stage: str = "cleanup") -> None:
        section = self.evidence.data["cleanup"]
        if stage != "cleanup":
            section = self.evidence.data.setdefault(
                "recovery_cleanup",
                {"before": None, "attempts": [], "after": None, "errors": []},
            )
        try:
            section["before"] = self.cleanup_state()
        except Exception as error:
            section["before_error"] = {
                "type": type(error).__name__,
                "message": str(error),
            }
        self.evidence.save()
        if stage == "cleanup" and self.args.simulate_cleanup_failure:
            raise DriverError("simulated cleanup failure")
        attempts: list[dict[str, Any]] = []
        errors: list[str] = []
        for item in reversed(self.created):
            path = {
                "project": f"/projects/{item['id']}",
                "resource": f"/resources/{item['id']}",
                "session": f"/mentor/sessions/{item['id']}",
                "credential": f"/mentor/credentials/{item['id']}",
            }[item["kind"]]
            attempt: dict[str, Any] = {"kind": item["kind"], "id": item["id"]}
            try:
                if self.args.simulate_delete_failure and not self.delete_failure_triggered:
                    self.delete_failure_triggered = True
                    raise urllib.error.URLError("simulated delete network failure")
                status = self.client.delete(path)
                attempt["status"] = status
                if status not in (204, 404):
                    errors.append(f"{item['kind']} {item['id']}: {status}")
            except Exception as error:
                attempt["error"] = {
                    "type": type(error).__name__,
                    "message": str(error),
                }
                errors.append(f"{item['kind']} {item['id']}: {type(error).__name__}")
            attempts.append(attempt)
            section["attempts"] = attempts
            self.evidence.save()
        section["errors"] = errors
        try:
            section["after"] = self.cleanup_state()
        except Exception as error:
            section["after_error"] = {
                "type": type(error).__name__,
                "message": str(error),
            }
        self.evidence.save()
        if errors:
            raise DriverError("cleanup failed: " + "; ".join(errors))


def parse_args(argv: list[str]) -> argparse.Namespace:
    root = Path(__file__).resolve().parents[3]
    default_output = (
        root
        / ".scratch/mentor-teaching-approaches"
        / f"provider-evidence-{datetime.now(UTC).strftime('%Y%m%dT%H%M%SZ')}.json"
    )
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8021/api")
    parser.add_argument("--username", default="teachtest")
    parser.add_argument("--password", default="teachtest-password")
    parser.add_argument("--project-name", default="真实模型教学方式验证")
    parser.add_argument(
        "--sample",
        default=str(root / ".scratch/mentor-teaching-approaches/teaching-sample.md"),
    )
    parser.add_argument("--provider-type", default="deepseek_credential")
    parser.add_argument("--model", default="deepseek-flash")
    parser.add_argument("--key-env", default="DEEPSEEK_API_KEY")
    parser.add_argument(
        "--retry-mode",
        choices=("fake-failure", "invalid-credential"),
        default="invalid-credential",
    )
    parser.add_argument("--output", default=str(default_output))
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--simulate-cleanup-failure", action="store_true")
    parser.add_argument("--simulate-post-stream-failure", action="store_true")
    parser.add_argument("--simulate-activation-failure", action="store_true")
    parser.add_argument("--simulate-request-failure", action="store_true")
    parser.add_argument("--simulate-state-query-failure", action="store_true")
    parser.add_argument("--simulate-delete-failure", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    key = os.environ.get(args.key_env) if args.key_env else None
    secrets = tuple(
        item for item in (key or "", "dry-run-not-a-key", "invalid-key-for-retry-check") if item
    )
    try:
        evidence = Evidence(Path(args.output), args.overwrite, secrets)
    except FileExistsError as error:
        print(str(error), file=sys.stderr)
        return 2
    driver = Driver(args, evidence)
    if args.provider_type != "fake_credential" and not key:
        print(f"missing environment variable: {args.key_env}", file=sys.stderr)
        return 2
    try:
        driver.login()
        driver.setup_data()
        driver.credential_id = driver.create_credential(
            key if key is not None else "dry-run-not-a-key",
            "teaching-provider-check",
        )
        driver.activate_credential(driver.credential_id)
        driver.run_comparisons()
        driver.run_refresh()
        driver.run_retry()
        driver.run_no_evidence()
        driver.run_suggestion()
        driver.cleanup()
    except BaseException as error:  # keep every completed record
        evidence.error("run", error)
        if not args.simulate_cleanup_failure:
            try:
                driver.cleanup(stage="recovery")
            except Exception as cleanup_error:
                evidence.error("recovery_cleanup", cleanup_error)
        print(
            f"FAILED: {type(error).__name__}: {redact_text(str(error), secrets)[0]}",
            file=sys.stderr,
        )
        print(f"evidence: {args.output}", file=sys.stderr)
        return 1
    print(f"evidence: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
