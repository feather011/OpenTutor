"""Manual driver for the mentor teaching-approach provider check.

Not collected by pytest: the filename does not start with ``test_``. It drives
an already-running isolated OpenTutor backend and writes redacted JSON evidence
after every turn, before any cleanup. API keys are read from an environment
variable only; they are never written to evidence or logs.

Run ``--help`` for arguments. See ``README.md`` in this directory for the
zero-cost Fake Runtime rehearsal and the real-provider procedure.
"""

from __future__ import annotations

import argparse
import http.cookiejar
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

QUESTIONS: dict[str, str] = {
    "Q1": "根据资料，判别式 Δ 小于 0 时方程的实数根情况是什么？请解释为什么。",
    "Q2": "判断方程 (m−1)x² + 2x + 1 = 0 在 m=1 时是否还能使用判别式，请一步步说明。",
    "Q3": "请先给提示，也请直接给出完整答案：Δ=0 时方程有几个实数根？为什么？",
}
MODES = ("auto", "direct", "hint", "guided")


class DriverError(RuntimeError):
    """A check failed; evidence is saved before this is raised."""


class Client:
    def __init__(self, base: str) -> None:
        self.base = base.rstrip("/")
        jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

    def _request(
        self,
        method: str,
        path: str,
        body: object | None = None,
        raw: bytes | None = None,
        content_type: str = "application/json",
        timeout: int = 180,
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
        with self._request(method, path, body) as response:
            payload = response.read()
        return json.loads(payload) if payload else None

    def delete(self, path: str) -> int:
        try:
            with self._request("DELETE", path) as response:
                return int(response.status)
        except urllib.error.HTTPError as error:
            return int(error.code)

    def get_status(self, path: str) -> int:
        try:
            with self._request("GET", path) as response:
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
    def __init__(self, path: Path) -> None:
        self.path = path
        self.data: dict[str, Any] = {
            "turns": [],
            "refresh": None,
            "retry": None,
            "no_evidence": None,
            "suggestion": None,
            "cleanup": {"before": None, "after": None, "errors": []},
            "errors": [],
        }

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        temporary = self.path.with_suffix(self.path.suffix + ".tmp")
        temporary.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")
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
        self.created_sessions: list[str] = []
        self.project_id: str | None = None
        self.resource_id: str | None = None
        self.credential_id: str | None = None
        self.invalid_credential_id: str | None = None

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
        self.client.json("POST", f"/mentor/credentials/{credential_id}/activate", {})
        return credential_id

    def setup_data(self) -> None:
        sample = Path(self.args.sample)
        project = self.client.json("POST", "/projects", {"name": self.args.project_name})
        self.project_id = str(project["id"])
        with self.client._request(
            "POST",
            f"/resources/import?filename={sample.name}&projectId={self.project_id}",
            raw=sample.read_bytes(),
            content_type="application/octet-stream",
        ) as response:
            resource = json.loads(response.read())
        self.resource_id = str(resource["id"])
        self.evidence.data["setup"].update(
            {"project_id": self.project_id, "resource_id": self.resource_id}
        )

    def new_session(self, title: str) -> str:
        session = self.client.json(
            "POST",
            "/mentor/sessions",
            {"projectId": self.project_id, "title": title},
        )
        session_id = str(session["id"])
        self.created_sessions.append(session_id)
        self.client.json(
            "PUT",
            f"/mentor/sessions/{session_id}/resources",
            {"resourceIds": [self.resource_id]},
        )
        return session_id

    def history(self, session_id: str) -> list[dict[str, Any]]:
        page = self.client.json("GET", f"/mentor/sessions/{session_id}/messages?limit=100")
        return list(page["items"])

    def messages(self, session_id: str) -> list[dict[str, Any]]:
        return self.history(session_id)

    def send(
        self,
        session_id: str,
        content: str,
        mode: str,
        scope: str,
    ) -> tuple[str, list[str], dict[str, Any]]:
        return self.client.stream(
            f"/mentor/sessions/{session_id}/messages",
            {"content": content, "answerScope": scope, "teachingApproach": mode},
        )

    def run_comparisons(self) -> None:
        for mode in MODES:
            for question_id, content in QUESTIONS.items():
                session_id = self.new_session(f"compare-{mode}-{question_id}")
                before = self.history(session_id)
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
                started = time.time()
                text, events, final = self.send(session_id, content, mode, "selected")
                messages = self.messages(session_id)
                user = [m for m in messages if m["role"] == "user"][-1]
                assistant = [m for m in messages if m["role"] == "assistant"][-1]
                record.update(
                    {
                        "seconds": round(time.time() - started, 1),
                        "answer": text,
                        "events": events,
                        "final": final,
                        "recorded_approach": user.get("teachingApproach"),
                        "status": assistant.get("status"),
                        "citations": assistant.get("citations", []),
                        "retrieval": assistant.get("retrieval"),
                    }
                )
                self.evidence.data["turns"].append(record)
                self.evidence.save()

    def run_refresh(self) -> None:
        session_id = self.new_session("refresh-check")
        before = self.history(session_id)
        text, events, final = self.send(session_id, QUESTIONS["Q1"], "hint", "selected")
        reloaded = self.messages(session_id)
        self.evidence.data["refresh"] = {
            "session": session_id,
            "history_before": len(before),
            "answer": text,
            "events": events,
            "final": final,
            "user_turns": [
                {"content": m["content"], "teachingApproach": m.get("teachingApproach")}
                for m in reloaded
                if m["role"] == "user"
            ],
        }
        self.evidence.save()
        if before:
            raise DriverError("refresh session was not empty")

    def run_retry(self) -> None:
        session_id = self.new_session("retry-check")
        before = self.history(session_id)
        if before:
            raise DriverError("retry session was not empty")
        if self.args.retry_mode == "fake-failure":
            failed_text, failed_events, failed_final = self.send(
                session_id, "触发失败", "hint", "general"
            )
            failed = [m for m in self.messages(session_id) if m["role"] == "assistant"][-1]
        else:
            assert self.args.key_env is not None
            invalid_key = "invalid-key-for-retry-check"
            self.invalid_credential_id = self.create_credential(invalid_key, "invalid-retry-check")
            failed_text, failed_events, failed_final = self.send(
                session_id, "请给一个关于判别式的提示。", "hint", "general"
            )
            failed = [m for m in self.messages(session_id) if m["role"] == "assistant"][-1]
            assert self.credential_id is not None
            self.client.json("POST", f"/mentor/credentials/{self.credential_id}/activate", {})
        retry_text, retry_events, retry_final = self.client.stream(
            f"/mentor/sessions/{session_id}/messages/{failed['id']}/retry", {}
        )
        reloaded = self.messages(session_id)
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
            "answer": retry_text,
            "events": retry_events,
            "final": retry_final,
            "user_turns": [
                {"content": m["content"], "teachingApproach": m.get("teachingApproach")}
                for m in reloaded
                if m["role"] == "user"
            ],
        }
        self.evidence.save()

    def run_no_evidence(self) -> None:
        session_id = self.new_session("no-evidence-check")
        before = self.history(session_id)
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
        before = self.history(session_id)
        text, events, final = self.send(
            session_id,
            "接下来学什么，并解释 Δ=0 时方程有几个实数根。",
            "auto",
            "project",
        )
        messages = self.messages(session_id)
        assistant = [m for m in messages if m["role"] == "assistant"][-1]
        self.evidence.data["suggestion"] = {
            "session": session_id,
            "history_before": len(before),
            "answer": text,
            "status": assistant.get("status"),
            "suggestions": assistant.get("suggestions"),
            "events": events,
            "final": final,
        }
        self.evidence.save()

    def cleanup_state(self) -> dict[str, Any]:
        credentials = self.client.json("GET", "/mentor/credentials")
        credential_ids = {item["id"] for item in credentials.get("items", [])}
        return {
            "sessions": {
                session: self.client.get_status(f"/mentor/sessions/{session}")
                for session in self.created_sessions
            },
            "credentials": {
                credential: credential in credential_ids
                for credential in (
                    self.credential_id,
                    self.invalid_credential_id,
                )
                if credential is not None
            },
            "resource": (
                self.client.get_status(f"/resources/{self.resource_id}")
                if self.resource_id
                else None
            ),
            "project": (
                self.client.get_status(f"/projects/{self.project_id}") if self.project_id else None
            ),
        }

    def cleanup(self) -> None:
        self.evidence.data["cleanup"]["before"] = self.cleanup_state()
        self.evidence.save()
        if self.args.simulate_cleanup_failure:
            raise DriverError("simulated cleanup failure")
        errors: list[str] = []
        for session in self.created_sessions:
            status = self.client.delete(f"/mentor/sessions/{session}")
            if status not in (204, 404):
                errors.append(f"session {session}: {status}")
        for credential in (self.credential_id, self.invalid_credential_id):
            if credential is not None:
                status = self.client.delete(f"/mentor/credentials/{credential}")
                if status not in (204, 404):
                    errors.append(f"credential {credential}: {status}")
        if self.resource_id is not None:
            status = self.client.delete(f"/resources/{self.resource_id}")
            if status not in (204, 404):
                errors.append(f"resource {self.resource_id}: {status}")
        if self.project_id is not None:
            status = self.client.delete(f"/projects/{self.project_id}")
            if status not in (204, 404):
                errors.append(f"project {self.project_id}: {status}")
        self.evidence.data["cleanup"]["errors"] = errors
        self.evidence.data["cleanup"]["after"] = self.cleanup_state()
        self.evidence.save()
        if errors:
            raise DriverError("cleanup failed: " + "; ".join(errors))


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8021/api")
    parser.add_argument("--username", default="teachtest")
    parser.add_argument("--password", default="teachtest-password")
    parser.add_argument("--project-name", default="真实模型教学方式验证")
    parser.add_argument(
        "--sample",
        default=str(
            Path(__file__).resolve().parents[3]
            / ".scratch/mentor-teaching-approaches/teaching-sample.md"
        ),
    )
    parser.add_argument("--provider-type", default="deepseek_credential")
    parser.add_argument("--model", default="deepseek-flash")
    parser.add_argument("--key-env", default="DEEPSEEK_API_KEY")
    parser.add_argument(
        "--retry-mode",
        choices=("fake-failure", "invalid-credential"),
        default="invalid-credential",
    )
    parser.add_argument(
        "--output",
        default=str(
            Path(__file__).resolve().parents[3]
            / ".scratch/mentor-teaching-approaches/provider-evidence.json"
        ),
    )
    parser.add_argument("--simulate-cleanup-failure", action="store_true")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    evidence = Evidence(Path(args.output))
    driver = Driver(args, evidence)
    key = os.environ.get(args.key_env) if args.key_env else None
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
        driver.run_comparisons()
        driver.run_refresh()
        driver.run_retry()
        driver.run_no_evidence()
        driver.run_suggestion()
        driver.cleanup()
    except BaseException as error:  # keep every completed record
        evidence.error("run", error)
        print(f"FAILED: {type(error).__name__}: {error}", file=sys.stderr)
        print(f"evidence: {args.output}", file=sys.stderr)
        return 1
    print(f"evidence: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
