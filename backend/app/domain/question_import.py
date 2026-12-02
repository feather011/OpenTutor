"""CSV parsing and row classification for question-bank import.

Pure and side-effect free: the service decides what to write after preview or
confirmation. Row statuses use physical line numbers (header is line 1).
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from typing import Literal

from app.core.errors import ApiError
from app.domain.question_fingerprint import content_fingerprint, import_fingerprint

__all__ = [
    "MAX_IMPORT_BYTES",
    "MAX_IMPORT_ROWS",
    "ImportPreview",
    "ImportResult",
    "ImportRow",
    "ImportRowStatus",
    "parse_import_csv",
]

MAX_IMPORT_BYTES = 1024 * 1024
MAX_IMPORT_ROWS = 500
MAX_PROMPT_CHARS = 500
MAX_OPTION_CHARS = 200
MIN_OPTIONS = 2
MAX_OPTIONS = 8
MAX_EXPLANATION_CHARS = 1000
REQUIRED_COLUMNS = ("prompt", "options", "correct_index", "explanation")

ImportRowStatus = Literal["importable", "duplicate", "invalid", "imported"]


@dataclass(frozen=True)
class ImportRow:
    line: int
    status: ImportRowStatus
    prompt: str
    options: tuple[str, ...]
    correct_index: int | None
    explanation: str
    content_fingerprint: str | None = None
    import_fingerprint: str | None = None
    reason: str | None = None
    message: str | None = None


@dataclass(frozen=True)
class ImportPreview:
    rows: tuple[ImportRow, ...]

    @property
    def total(self) -> int:
        return len(self.rows)

    @property
    def importable(self) -> int:
        return sum(1 for row in self.rows if row.status == "importable")

    @property
    def duplicate(self) -> int:
        return sum(1 for row in self.rows if row.status == "duplicate")

    @property
    def invalid(self) -> int:
        return sum(1 for row in self.rows if row.status == "invalid")

    def counts(self) -> dict[str, int]:
        return {
            "total": self.total,
            "importable": self.importable,
            "duplicate": self.duplicate,
            "invalid": self.invalid,
        }


class ImportFileInvalid(ApiError):
    status_code = 422
    code = "invalid_csv"


@dataclass(frozen=True)
class ImportResult:
    """Outcome of a confirmed import; row statuses are ``imported``/skipped."""

    rows: tuple[ImportRow, ...]
    imported: int
    duplicate: int
    invalid: int

    def counts(self) -> dict[str, int]:
        return {
            "total": len(self.rows),
            "imported": self.imported,
            "duplicate": self.duplicate,
            "invalid": self.invalid,
        }


def _invalid(reason: str, message: str, *, code: str = "invalid_csv") -> ImportFileInvalid:
    return ImportFileInvalid(message, code=code, details={"reason": reason})


def parse_import_csv(
    data: bytes,
    *,
    project_id: str,
    existing_fingerprints: set[str],
) -> ImportPreview:
    """Classify every data row; never returns partial writes (there are none)."""
    if len(data) > MAX_IMPORT_BYTES:
        raise _invalid("file_too_large", "CSV 文件不能超过 1 MB", code="file_too_large")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise _invalid("invalid_encoding", "CSV 必须是 UTF-8 编码") from None

    reader = csv.reader(io.StringIO(text), strict=True)
    try:
        header_row = next(reader)
    except StopIteration:
        raise _invalid("invalid_header", "CSV 为空") from None
    except csv.Error:
        raise _malformed_csv() from None
    header = [cell.strip().lower() for cell in header_row]
    if sorted(header) != sorted(REQUIRED_COLUMNS):
        raise _invalid(
            "invalid_header",
            f"CSV 表头必须包含 {', '.join(REQUIRED_COLUMNS)}",
            code="invalid_header",
        )
    indexes = {name: header.index(name) for name in REQUIRED_COLUMNS}

    rows: list[ImportRow] = []
    seen: set[str] = set(existing_fingerprints)
    data_rows = 0
    # ``reader.line_num`` is the last physical line consumed by the previous
    # record; a quoted field may span lines, so the next record starts after it.
    previous_line = reader.line_num
    try:
        for cells in reader:
            line = previous_line + 1
            previous_line = reader.line_num
            if not any(cell.strip() for cell in cells):
                continue
            data_rows += 1
            if data_rows > MAX_IMPORT_ROWS:
                raise _invalid(
                    "too_many_rows",
                    f"一次最多导入 {MAX_IMPORT_ROWS} 行",
                    code="too_many_rows",
                )
            rows.append(
                _classify_cells(
                    cells,
                    header=header,
                    indexes=indexes,
                    line=line,
                    project_id=project_id,
                    seen=seen,
                )
            )
    except csv.Error:
        # Field-size or quoting failures are user input problems, not 500s.
        raise _malformed_csv() from None
    return ImportPreview(rows=tuple(rows))


def _malformed_csv() -> ImportFileInvalid:
    return _invalid("malformed_csv", "CSV 格式无法解析，请检查引号与字段长度")


def _classify_cells(
    cells: list[str],
    *,
    header: list[str],
    indexes: dict[str, int],
    line: int,
    project_id: str,
    seen: set[str],
) -> ImportRow:
    def invalid(reason: str, message: str) -> ImportRow:
        return ImportRow(
            line=line,
            status="invalid",
            prompt=prompt,
            options=options,
            correct_index=None,
            explanation=explanation,
            reason=reason,
            message=message,
        )

    prompt = ""
    options: tuple[str, ...] = ()
    explanation = ""
    if len(cells) != len(header):
        return ImportRow(
            line=line,
            status="invalid",
            prompt="",
            options=(),
            correct_index=None,
            explanation="",
            reason="malformed_row",
            message="该行列数与表头不一致",
        )

    prompt = cells[indexes["prompt"]].strip()
    raw_options = cells[indexes["options"]]
    correct_raw = cells[indexes["correct_index"]].strip()
    explanation = cells[indexes["explanation"]].strip()
    # Keep empty segments: ``甲||乙`` is invalid input, not a two-option row.
    options = tuple(part.strip() for part in raw_options.split("|"))

    if not prompt:
        return invalid("empty_prompt", "题干不能为空")
    if len(prompt) > MAX_PROMPT_CHARS:
        return invalid("field_too_long", f"题干不能超过 {MAX_PROMPT_CHARS} 个字符")
    if any(not option for option in options) or not MIN_OPTIONS <= len(options) <= MAX_OPTIONS:
        return invalid(
            "invalid_options",
            f"选项必须是 {MIN_OPTIONS}–{MAX_OPTIONS} 个非空文本，用 | 分隔",
        )
    if any(len(option) > MAX_OPTION_CHARS for option in options):
        return invalid("field_too_long", f"每个选项不能超过 {MAX_OPTION_CHARS} 个字符")
    if len(set(options)) != len(options):
        return invalid("duplicate_option", "选项不能重复")
    if len(explanation) > MAX_EXPLANATION_CHARS:
        return invalid("field_too_long", f"解析不能超过 {MAX_EXPLANATION_CHARS} 个字符")
    try:
        correct_index = int(correct_raw)
    except ValueError:
        correct_index = -1
    if not 0 <= correct_index < len(options):
        return invalid("invalid_correct_index", "正确选项下标超出选项范围（从 0 开始）")

    content_hash = content_fingerprint(prompt, options, correct_index)
    if content_hash in seen:
        return ImportRow(
            line=line,
            status="duplicate",
            prompt=prompt,
            options=options,
            correct_index=correct_index,
            explanation=explanation,
            content_fingerprint=content_hash,
            import_fingerprint=import_fingerprint(project_id, content_hash),
            reason="duplicate",
            message="项目中已有相同内容的题目",
        )
    seen.add(content_hash)
    return ImportRow(
        line=line,
        status="importable",
        prompt=prompt,
        options=options,
        correct_index=correct_index,
        explanation=explanation,
        content_fingerprint=content_hash,
        import_fingerprint=import_fingerprint(project_id, content_hash),
    )
