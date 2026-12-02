"""Deterministic validation of exercise drafts.

The model is untrusted: every branch here is a way a draft can be wrong, and
each one must produce a stable issue code instead of a stored draft.
"""

from __future__ import annotations

import json

import pytest

from app.domain.mentor_exercises import (
    MAX_SOURCE_CHARS,
    AllowedSource,
    ExerciseDraftInvalid,
    exercise_title,
    validate_exercise_output,
)

SOURCE_ONE = AllowedSource(
    resource_id="r-1",
    resource_title="特征值笔记",
    paragraph_id="p0",
    quote="矩阵作用到某些向量上时只改变长度。",
    source_name="eigen.md",
)
SOURCE_TWO = AllowedSource(
    resource_id="r-1",
    resource_title="特征值笔记",
    paragraph_id="p1",
    quote="缩放倍数就是特征值。",
    source_name="eigen.md",
)
SOURCES = [SOURCE_ONE, SOURCE_TWO]


def _question(**overrides: object) -> dict[str, object]:
    question: dict[str, object] = {
        "prompt": "以下哪一句是原文？",
        "options": ["矩阵作用到某些向量上时只改变长度。", "这一句是编造的。"],
        "correctIndex": 0,
        "explanation": "来自资料第一段。",
        "citations": [{"resourceId": "r-1", "paragraphId": "p0"}],
    }
    question.update(overrides)
    return question


def _payload(*questions: dict[str, object]) -> str:
    return json.dumps({"questions": list(questions)}, ensure_ascii=False)


def _issues(raw: str) -> list[str]:
    with pytest.raises(ExerciseDraftInvalid) as error:
        validate_exercise_output(raw, SOURCES)
    return [issue["code"] for issue in error.value.details["issues"]]


def test_valid_output_is_canonicalised_from_served_text() -> None:
    raw = _payload(
        _question(),
        _question(
            prompt="哪一句定义了特征值？",
            options=["这一句是编造的。", "缩放倍数就是特征值。"],
            correctIndex=1,
            citations=[{"resourceId": "r-1", "paragraphId": "p1", "quote": "模型改写"}],
        ).copy(),
    )
    # The model's quote must match the served paragraph exactly.
    with pytest.raises(ExerciseDraftInvalid) as error:
        validate_exercise_output(raw, SOURCES)
    assert [issue["code"] for issue in error.value.details["issues"]] == ["citation_mismatch"]

    raw = _payload(
        _question(),
        _question(
            prompt="哪一句定义了特征值？",
            options=["这一句是编造的。", "缩放倍数就是特征值。"],
            correctIndex=1,
            citations=[{"resourceId": "r-1", "paragraphId": "p1"}],
        ),
    )
    questions = validate_exercise_output(raw, SOURCES)
    assert len(questions) == 2
    # Quotes always come from the served paragraph, never from the model.
    assert questions[0]["citations"] == [
        {
            "resourceId": "r-1",
            "paragraphId": "p0",
            "quote": SOURCE_ONE.quote,
            "sourceName": "eigen.md",
        }
    ]
    assert questions[1]["citations"][0]["quote"] == SOURCE_TWO.quote


def test_code_fenced_json_is_accepted() -> None:
    raw = "```json\n" + _payload(_question(), _question(prompt="第二题")) + "\n```"
    assert len(validate_exercise_output(raw, SOURCES)) == 2


def test_non_json_output_is_rejected() -> None:
    assert _issues("这不是 JSON") == ["invalid_json"]
    assert _issues("[]") == ["invalid_json"]


def test_wrong_question_count_is_rejected() -> None:
    assert _issues(_payload(_question())) == ["question_count"]
    assert _issues(_payload(_question(), _question(prompt="二"), _question(prompt="三"))) == [
        "question_count"
    ]


def test_question_shape_is_validated() -> None:
    assert _issues(_payload(_question(prompt="   "), _question(prompt="二"))) == ["invalid_prompt"]
    assert _issues(_payload(_question(options=["只有一个"]), _question(prompt="二"))) == [
        "invalid_options"
    ]
    assert _issues(_payload(_question(options=["甲", "甲"]), _question(prompt="二"))) == [
        "duplicate_option"
    ]
    assert _issues(_payload(_question(correctIndex=5), _question(prompt="二"))) == [
        "invalid_correct_index"
    ]
    assert _issues(_payload(_question(correctIndex=True), _question(prompt="二"))) == [
        "invalid_correct_index"
    ]
    assert _issues(_payload(_question(explanation="  "), _question(prompt="二"))) == [
        "missing_explanation"
    ]
    assert _issues(_payload(_question(prompt="同样的题干"), _question(prompt=" 同样的题干 "))) == [
        "duplicate_question"
    ]


def test_citations_must_resolve_to_served_paragraphs() -> None:
    assert _issues(_payload(_question(citations=[]), _question(prompt="二"))) == [
        "missing_citation"
    ]
    unknown = _payload(
        _question(citations=[{"resourceId": "r-9", "paragraphId": "p0"}]),
        _question(prompt="二"),
    )
    assert _issues(unknown) == ["unknown_citation"]
    malformed = _payload(_question(citations=["p0"]), _question(prompt="二"))
    assert _issues(malformed) == ["invalid_citation"]


def test_long_fields_are_rejected() -> None:
    assert _issues(_payload(_question(prompt="长" * 501), _question(prompt="二"))) == [
        "prompt_too_long"
    ]
    assert _issues(_payload(_question(options=["甲" * 201, "乙"]), _question(prompt="二"))) == [
        "option_too_long"
    ]
    assert _issues(_payload(_question(explanation="解" * 1001), _question(prompt="二"))) == [
        "explanation_too_long"
    ]


def test_all_issues_are_reported_together() -> None:
    raw = _payload(
        _question(options=["只有一个"], correctIndex=0),
        _question(prompt="二", explanation=""),
    )
    with pytest.raises(ExerciseDraftInvalid) as error:
        validate_exercise_output(raw, SOURCES)
    codes = [issue["code"] for issue in error.value.details["issues"]]
    assert codes == ["invalid_options", "missing_explanation"]


def test_title_comes_from_material_not_the_model() -> None:
    assert exercise_title(SOURCES) == "特征值笔记 · 练习"
    second = AllowedSource(
        resource_id="r-2",
        resource_title="课程讲义",
        paragraph_id="p0",
        quote="另一份资料。",
        source_name="lecture.md",
    )
    assert exercise_title([SOURCE_ONE, second]) == "特征值笔记等 2 份资料 · 练习"
    assert MAX_SOURCE_CHARS >= 1000
