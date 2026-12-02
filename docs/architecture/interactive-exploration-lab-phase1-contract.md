# Interactive Exploration Lab — Phase 1 Contract (Frozen)

Status: **FROZEN — 2026-11-26.** This contract is normative for Phase 1. It was frozen after the
final review fixes (history sample context, step atomicity including derived values,
calculation-error lifecycle, strict duplicate-key parsing, diagnostic precedence/mapping/order,
Unicode code-point lengths, version integer rules, cross-engine branch caveat) and after
`openspec validate interactive-exploration-lab --strict` and `openspec validate --all --strict`
both exited 0. Design and contract only; no business code, migrations, dependencies or AgentScope
changes are implied by this document.
Scope: Schema v1, Expression AST, numeric semantics, deterministic Runtime, bounded simulation,
component registry, golden vectors and a DB/API/AgentScope-free preview host.

This document is normative for Phase 1 implementation. Where it conflicts with the higher-level
`openspec/changes/interactive-exploration-lab/design.md`, this document wins; the reconciled edits
are recorded in §10 and §11. Any post-freeze change requires a documented reason, an update to the
design, and a `schemaVersion`/`engineVersion`/`fixtureVersion` decision.

---

## 1. Conventions

- IDs: `^[a-z][a-z0-9_]{0,63}$`. Unique within their namespace; variable IDs (parameters, derived,
  state) share one namespace.
- JSON only. Unknown keys are rejected (`additionalProperties: false`).
- String `maxLength`/`minLength` count **Unicode code points**, matching JSON Schema: Python
  `len(str)` and TypeScript `Array.from(str).length` (not UTF-16 code units). Document size is
  measured in UTF-8 bytes (`len(s.encode("utf-8"))` / `TextEncoder`).
- `schemaVersion`/`engineVersion` are non-boolean JSON numbers with integral values (`1.0` is
  accepted as 1; `true` is not an integer). Python must explicitly exclude `bool`; TypeScript
  uses `typeof === "number" && Number.isInteger`.
- All numeric values are finite IEEE-754 doubles; `NaN`/`Infinity` are never valid document values.
- Defaults are applied by the validator into a normalized document; the stored document may omit
  optional fields. Golden vectors compare normalized values.
- `schemaVersion` is the document shape; `engineVersion` is the runtime semantics. Both are
  integers and must be supported by the client. Unknown versions fail closed.
- Validation has two layers: JSON Schema (shape) and semantic validation (references, uniqueness,
  limits, type checking, arity, cycles, chart budgets). JSON Schema alone is not sufficient.

---

## 1.1 Default value normalization (binding contract)

JSON Schema `default` is **documentation only**; neither Python nor TypeScript may assume a
validator fills it. Both sides implement the same explicit normalization step and return the
normalized document.

Pipeline (identical on both sides):

1. Parse JSON with a **strict raw parser** that rejects duplicate object keys. Duplicate keys are
   never silently overwritten, and detection must happen before constructing an ordinary object.
   Python uses `json.loads(..., object_pairs_hook=...)`; TypeScript uses a mature JSON/JSONC AST
   parser (recommended: `jsonc-parser` with comments/trailing commas disabled) and walks object
   property nodes for duplicates. Do not hand-write a full JSON parser. Parse/syntax failures are
   `invalid_json`; duplicates are `duplicate_key`. Parse-level diagnostics use `path: ""` and put
   the offending key/offset in `details`; no normalized document is returned.
2. **Version preflight** (before JSON Schema): if `schemaVersion` or `engineVersion` is present
   and is an integer but not supported, return `unsupported_schema_version` /
   `unsupported_engine_version` and stop. If the field is missing or not an integer, let the JSON
   Schema report `missing_field` / `invalid_type`; do not guess a version.
3. Validate the **raw** shape with the JSON Schema (types, required fields, unknown keys). A field
   present with the wrong type is an error — it is never replaced by a default.
4. Apply defaults only where the key is **absent**. Never replace `null` (except `simulation`,
   where absent normalizes to `null`; explicit `null` is also valid). Never add defaults inside
   unknown/invalid structures.
5. Validate the normalized document with JSON Schema and semantic checks.
6. Return `{document: normalized, errors}`. Array order is preserved; object key order is not
   semantically meaningful.

Default registry (both implementations must match exactly):

| JSON Pointer | Default |
| --- | --- |
| `/parameters` | `[]` |
| `/derivedVariables` | `[]` |
| `/stateVariables` | `[]` |
| `/simulation` (absent) | `null` |
| `/metadata/summary` | `""` |
| `/metadata/domain` | `"general"` |
| `/metadata/assumptions` | `[]` |
| `/metadata/limitations` | `[]` |
| `/metadata/sourceStatus` | `"none"` |
| `/metadata/sources` | `[]` |
| `/scenes/*/layout` | `{ "type": "stack" }` |
| `/scenes/*/layout/gap` (grid) | `16` |
| `/scenes/*/components/*/span` | `1` |
| `/components` (any `numeric_value`) `precision` | `2` |
| `/components` (any `numeric_value`) `unit` | `""` |
| `/components` (any `table` row) `precision` | `2` |
| `/components` (any `line_chart`/`scatter_plot`) `xLabel` | `""` |
| `/components` (any `line_chart`/`scatter_plot`) `yLabel` | `""` |
| `/components` (any `bar_chart`) `yLabel` | `""` |
| `/components` (any `line_chart`/`scatter_plot`/`bar_chart`) `precision` | `2` |
| `/components` (any `line_chart`/`scatter_plot` with `x.kind="step"`) `x.window` | `100` |
| `/parameters/*/unit` | `""` |
| `/derivedVariables/*/unit` | `""` |
| `/stateVariables/*/unit` | `""` |
| `/simulation/maxSteps` (when simulation present) | `1000` |

Fields with no default stay absent (`title`, `description`, parameter `min/max/step` unless
provided, source `note`). In the table, `*` means any array index, and type-conditioned rows
apply only to matching component types. Defaults are applied recursively to every scene and
component, not just the first one.

Normalization is locked by golden vectors via a `normalization` section: each case gives a raw
document and the exact normalized document (numbers compared numerically, structure exactly).
Both Python and TypeScript tests must pass every case; a mismatch is a contract failure, not a
warning.

Strict parsing boundary: duplicate-key rejection belongs to the loader, not to semantic
validation. For a future HTTP API, FastAPI/Pydantic's default JSON parsing is not sufficient
because it loses duplicate-key information; the endpoint must parse the raw request body with the
same strict loader before constructing the Pydantic model.

## 2. Complete JSON Schema v1

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://opentutor.local/schemas/exploration/v1.json",
  "title": "OpenTutor Exploration Document v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schemaVersion", "engineVersion", "metadata", "scenes"],
  "properties": {
    "schemaVersion": { "const": 1 },
    "engineVersion": { "const": 1 },
    "metadata": { "$ref": "#/$defs/metadata" },
    "parameters": {
      "type": "array",
      "maxItems": 50,
      "default": [],
      "items": { "$ref": "#/$defs/parameter" }
    },
    "derivedVariables": {
      "type": "array",
      "maxItems": 50,
      "default": [],
      "items": { "$ref": "#/$defs/derivedVariable" }
    },
    "stateVariables": {
      "type": "array",
      "maxItems": 50,
      "default": [],
      "items": { "$ref": "#/$defs/stateVariable" }
    },
    "scenes": {
      "type": "array",
      "minItems": 1,
      "maxItems": 20,
      "items": { "$ref": "#/$defs/scene" }
    },
    "simulation": {
      "oneOf": [{ "$ref": "#/$defs/simulation" }, { "type": "null" }],
      "default": null
    }
  },
  "$defs": {
    "id": {
      "type": "string",
      "pattern": "^[a-z][a-z0-9_]{0,63}$"
    },
    "text": {
      "type": "string",
      "maxLength": 2000
    },
    "oneLine": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "source": {
      "type": "object",
      "additionalProperties": false,
      "required": ["label"],
      "properties": {
        "label": { "$ref": "#/$defs/oneLine" },
        "url": {
          "type": "string",
          "maxLength": 1000,
          "pattern": "^https?://"
        },
        "note": { "$ref": "#/$defs/text" }
      }
    },
    "metadata": {
      "type": "object",
      "additionalProperties": false,
      "required": ["title"],
      "properties": {
        "title": { "$ref": "#/$defs/oneLine" },
        "summary": { "type": "string", "maxLength": 2000, "default": "" },
        "domain": { "type": "string", "maxLength": 100, "default": "general" },
        "assumptions": {
          "type": "array",
          "maxItems": 20,
          "default": [],
          "items": { "$ref": "#/$defs/text" }
        },
        "limitations": {
          "type": "array",
          "maxItems": 20,
          "default": [],
          "items": { "$ref": "#/$defs/text" }
        },
        "sourceStatus": {
          "enum": ["none", "template", "user", "ai_unverified"],
          "default": "none"
        },
        "sources": {
          "type": "array",
          "maxItems": 20,
          "default": [],
          "items": { "$ref": "#/$defs/source" }
        }
      }
    },
    "parameter": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "label", "type", "defaultValue"],
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "label": { "$ref": "#/$defs/oneLine" },
        "type": { "enum": ["number", "boolean", "enum"] },
        "defaultValue": {
          "oneOf": [
            { "type": "number" },
            { "type": "boolean" },
            { "type": "string", "maxLength": 100 }
          ]
        },
        "min": { "type": "number" },
        "max": { "type": "number" },
        "step": { "type": "number", "exclusiveMinimum": 0 },
        "unit": { "type": "string", "maxLength": 20, "default": "" },
        "description": { "$ref": "#/$defs/text" },
        "options": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "uniqueItems": true,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["value", "label"],
            "properties": {
              "value": { "type": "string", "minLength": 1, "maxLength": 100 },
              "label": { "$ref": "#/$defs/oneLine" }
            }
          }
        }
      },
      "allOf": [
        {
          "if": { "properties": { "type": { "const": "number" } }, "required": ["type"] },
          "then": {
            "properties": {
              "defaultValue": { "type": "number" },
              "min": { "type": "number" },
              "max": { "type": "number" },
              "step": { "type": "number", "exclusiveMinimum": 0 }
            },
            "not": { "required": ["options"] }
          }
        },
        {
          "if": { "properties": { "type": { "const": "boolean" } }, "required": ["type"] },
          "then": {
            "properties": { "defaultValue": { "type": "boolean" } },
            "not": {
              "anyOf": [
                { "required": ["options"] },
                { "required": ["min"] },
                { "required": ["max"] },
                { "required": ["step"] }
              ]
            }
          }
        },
        {
          "if": { "properties": { "type": { "const": "enum" } }, "required": ["type"] },
          "then": {
            "properties": { "defaultValue": { "type": "string" } },
            "required": ["options"],
            "not": {
              "anyOf": [
                { "required": ["min"] },
                { "required": ["max"] },
                { "required": ["step"] }
              ]
            }
          }
        }
      ]
    },
    "derivedVariable": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "label", "expression"],
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "label": { "$ref": "#/$defs/oneLine" },
        "unit": { "type": "string", "maxLength": 20, "default": "" },
        "description": { "$ref": "#/$defs/text" },
        "expression": { "$ref": "#/$defs/expression" }
      }
    },
    "stateVariable": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "label", "initial"],
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "label": { "$ref": "#/$defs/oneLine" },
        "unit": { "type": "string", "maxLength": 20, "default": "" },
        "description": { "$ref": "#/$defs/text" },
        "initial": {
          "oneOf": [{ "type": "number" }, { "type": "boolean" }]
        },
        "update": { "$ref": "#/$defs/expression" }
      }
    },
    "expression": {
      "oneOf": [
        { "$ref": "#/$defs/literalExpression" },
        { "$ref": "#/$defs/variableExpression" },
        { "$ref": "#/$defs/unaryExpression" },
        { "$ref": "#/$defs/binaryExpression" },
        { "$ref": "#/$defs/callExpression" },
        { "$ref": "#/$defs/conditionalExpression" }
      ]
    },
    "literalExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "value"],
      "properties": {
        "type": { "const": "literal" },
        "value": {
          "oneOf": [
            { "type": "number" },
            { "type": "boolean" },
            { "type": "string", "maxLength": 200 }
          ]
        }
      }
    },
    "variableExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "id"],
      "properties": {
        "type": { "const": "variable" },
        "id": { "$ref": "#/$defs/id" }
      }
    },
    "unaryExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "op", "operand"],
      "properties": {
        "type": { "const": "unary" },
        "op": { "enum": ["neg", "not"] },
        "operand": { "$ref": "#/$defs/expression" }
      }
    },
    "binaryExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "op", "left", "right"],
      "properties": {
        "type": { "const": "binary" },
        "op": {
          "enum": [
            "add", "sub", "mul", "div", "pow",
            "lt", "lte", "gt", "gte", "eq", "neq",
            "and", "or"
          ]
        },
        "left": { "$ref": "#/$defs/expression" },
        "right": { "$ref": "#/$defs/expression" }
      }
    },
    "callExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "name", "args"],
      "properties": {
        "type": { "const": "call" },
        "name": {
          "enum": ["abs", "min", "max", "sqrt", "exp", "ln", "log10", "sin", "cos", "tan", "clamp"]
        },
        "args": {
          "type": "array",
          "minItems": 1,
          "maxItems": 8,
          "items": { "$ref": "#/$defs/expression" }
        }
      }
    },
    "conditionalExpression": {
      "type": "object",
      "additionalProperties": false,
      "required": ["type", "condition", "then", "else"],
      "properties": {
        "type": { "const": "conditional" },
        "condition": { "$ref": "#/$defs/expression" },
        "then": { "$ref": "#/$defs/expression" },
        "else": { "$ref": "#/$defs/expression" }
      }
    },
    "layout": {
      "oneOf": [
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["type"],
          "properties": { "type": { "const": "stack" } }
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["type", "columns"],
          "properties": {
            "type": { "const": "grid" },
            "columns": { "type": "integer", "minimum": 1, "maximum": 4 },
            "gap": { "type": "number", "minimum": 0, "maximum": 48, "default": 16 }
          }
        }
      ]
    },
    "scene": {
      "type": "object",
      "additionalProperties": false,
      "required": ["id", "components"],
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "title": { "$ref": "#/$defs/oneLine" },
        "layout": { "$ref": "#/$defs/layout", "default": { "type": "stack" } },
        "components": {
          "type": "array",
          "minItems": 1,
          "maxItems": 80,
          "items": { "$ref": "#/$defs/component" }
        }
      }
    },
    "componentBase": {
      "type": "object",
      "required": ["id"],
      "properties": {
        "id": { "$ref": "#/$defs/id" },
        "title": { "$ref": "#/$defs/oneLine" },
        "span": { "type": "integer", "minimum": 1, "maximum": 4, "default": 1 }
      }
    },
    "component": {
      "allOf": [
        { "$ref": "#/$defs/componentBase" },
        {
          "oneOf": [
            { "$ref": "#/$defs/textComponent" },
            { "$ref": "#/$defs/numericComponent" },
            { "$ref": "#/$defs/sliderComponent" },
            { "$ref": "#/$defs/toggleComponent" },
            { "$ref": "#/$defs/selectComponent" },
            { "$ref": "#/$defs/formulaComponent" },
            { "$ref": "#/$defs/tableComponent" },
            { "$ref": "#/$defs/lineChartComponent" },
            { "$ref": "#/$defs/scatterChartComponent" },
            { "$ref": "#/$defs/barChartComponent" }
          ]
        }
      ],
      "unevaluatedProperties": false
    },
    "textComponent": {
      "type": "object",
      "required": ["type", "text"],
      "properties": {
        "type": { "const": "text" },
        "text": { "type": "string", "maxLength": 4000 }
      }
    },
    "numericComponent": {
      "type": "object",
      "required": ["type", "variableId"],
      "properties": {
        "type": { "const": "numeric_value" },
        "variableId": { "$ref": "#/$defs/id" },
        "precision": { "type": "integer", "minimum": 0, "maximum": 12, "default": 2 },
        "unit": { "type": "string", "maxLength": 20, "default": "" }
      }
    },
    "sliderComponent": {
      "type": "object",
      "required": ["type", "parameterId"],
      "properties": {
        "type": { "const": "slider" },
        "parameterId": { "$ref": "#/$defs/id" }
      }
    },
    "toggleComponent": {
      "type": "object",
      "required": ["type", "parameterId"],
      "properties": {
        "type": { "const": "toggle" },
        "parameterId": { "$ref": "#/$defs/id" }
      }
    },
    "selectComponent": {
      "type": "object",
      "required": ["type", "parameterId"],
      "properties": {
        "type": { "const": "select" },
        "parameterId": { "$ref": "#/$defs/id" }
      }
    },
    "formulaComponent": {
      "type": "object",
      "required": ["type", "variableId"],
      "properties": {
        "type": { "const": "formula" },
        "variableId": { "$ref": "#/$defs/id" }
      }
    },
    "tableComponent": {
      "type": "object",
      "required": ["type", "rows"],
      "properties": {
        "type": { "const": "table" },
        "rows": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["label", "variableId"],
            "properties": {
              "label": { "$ref": "#/$defs/oneLine" },
              "variableId": { "$ref": "#/$defs/id" },
              "precision": { "type": "integer", "minimum": 0, "maximum": 12, "default": 2 }
            }
          }
        }
      }
    },
    "chartX": {
      "oneOf": [
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["kind", "parameterId", "samples"],
          "properties": {
            "kind": { "const": "parameter" },
            "parameterId": { "$ref": "#/$defs/id" },
            "samples": { "type": "integer", "minimum": 2, "maximum": 101 }
          }
        },
        {
          "type": "object",
          "additionalProperties": false,
          "required": ["kind"],
          "properties": {
            "kind": { "const": "step" },
            "window": { "type": "integer", "minimum": 2, "maximum": 500, "default": 100 }
          }
        }
      ]
    },
    "chartSeries": {
      "type": "object",
      "additionalProperties": false,
      "required": ["label", "expression"],
      "properties": {
        "label": { "$ref": "#/$defs/oneLine" },
        "expression": { "$ref": "#/$defs/expression" }
      }
    },
    "lineChartComponent": {
      "type": "object",
      "required": ["type", "x", "series"],
      "properties": {
        "type": { "const": "line_chart" },
        "precision": { "type": "integer", "minimum": 0, "maximum": 12, "default": 2 },
        "x": { "$ref": "#/$defs/chartX" },
        "xLabel": { "type": "string", "maxLength": 100, "default": "" },
        "yLabel": { "type": "string", "maxLength": 100, "default": "" },
        "series": {
          "type": "array",
          "minItems": 1,
          "maxItems": 8,
          "items": { "$ref": "#/$defs/chartSeries" }
        }
      }
    },
    "scatterChartComponent": {
      "type": "object",
      "required": ["type", "x", "series"],
      "properties": {
        "type": { "const": "scatter_plot" },
        "precision": { "type": "integer", "minimum": 0, "maximum": 12, "default": 2 },
        "x": { "$ref": "#/$defs/chartX" },
        "xLabel": { "type": "string", "maxLength": 100, "default": "" },
        "yLabel": { "type": "string", "maxLength": 100, "default": "" },
        "series": {
          "type": "array",
          "minItems": 1,
          "maxItems": 8,
          "items": { "$ref": "#/$defs/chartSeries" }
        }
      }
    },
    "barChartComponent": {
      "type": "object",
      "required": ["type", "bars"],
      "properties": {
        "type": { "const": "bar_chart" },
        "precision": { "type": "integer", "minimum": 0, "maximum": 12, "default": 2 },
        "yLabel": { "type": "string", "maxLength": 100, "default": "" },
        "bars": {
          "type": "array",
          "minItems": 1,
          "maxItems": 20,
          "items": {
            "type": "object",
            "additionalProperties": false,
            "required": ["label", "expression"],
            "properties": {
              "label": { "$ref": "#/$defs/oneLine" },
              "expression": { "$ref": "#/$defs/expression" }
            }
          }
        }
      }
    },
    "simulation": {
      "type": "object",
      "additionalProperties": false,
      "required": ["dt"],
      "properties": {
        "dt": { "type": "number", "exclusiveMinimum": 0, "maximum": 10 },
        "maxSteps": { "type": "integer", "minimum": 1, "maximum": 5000, "default": 1000 }
      }
    }
  }
}
```

Semantic constraints not expressible in JSON Schema (validated by both implementations):
- Total variable count (parameters + derived + state) ≤ 50; all IDs unique across those arrays.
- Scene IDs unique; component IDs unique within the document.
- Every `variableId`/`parameterId` exists and has the right kind and type.
- Expression node count ≤ 200 and depth ≤ 20 per expression.
- Function arity: `abs/sqrt/exp/ln/log10/sin/cos/tan` = 1;
  `min/max` = 2..8; `clamp` = 3.
- Derived variable dependency graph is acyclic.
- `state.update` is only allowed when `simulation` is present.
- Chart sample/series budgets: `samples × series ≤ 400` per chart; total chart points ≤ 4000.
- Enum parameter `options` non-empty, unique values, `defaultValue` one of them.
- Number parameter `min ≤ max`; `defaultValue` within `[min, max]`; step aligned not required.
- State variable type is inferred from `initial` (number or boolean); if `update` is present its
  inferred result type MUST equal that type. A boolean state cannot be updated to a number and
  vice versa (`state_update_type_mismatch`).
- Derived variable result type MUST be number or boolean; string-valued derived variables are
  rejected. `numeric_value` and each `table` row MUST bind a number variable; `formula` MUST bind
  a derived variable only (parameters/state have no displayable defining expression).
- Total components across all scenes ≤ 80 (per-scene array also capped at 80, so the global total
  is the effective limit). Total scenes ≤ 20, variables ≤ 50.
- Document size: raw JSON and normalized JSON each ≤ 1,048,576 UTF-8 bytes; JSON nesting depth
  ≤ 64. Exceeding any limit is `limit_exceeded`.
- In grid layouts, every component `span` ≤ layout `columns` (`span_exceeds_columns`); in stack
  layouts `span` is ignored.
- A slider's bound number parameter MUST have finite `min` and finite `max`; a chart parameter
  sweep requires the same and `min < max`.
- `line_chart`/`scatter_plot` with `x.kind="step"` require `simulation`; bar chart expressions and
  all chart series expressions MUST be numeric.
- The normalization table in §1.1 is part of the contract; both validators apply it identically.
- `unit` is a display label only. There is no dimensional analysis, unit conversion or
  dimensional compatibility checking in v1.

---

## 2.1 Complete example — mathematics (quadratic)

```json
{
  "schemaVersion": 1,
  "engineVersion": 1,
  "metadata": {
    "title": "二次函数参数探索",
    "summary": "改变 a、b、c 与 x，观察函数值与图像。",
    "domain": "mathematics",
    "assumptions": ["a、b、c 是常数，x 取实数。", "只讨论一个二次函数。"],
    "limitations": ["只在 x ∈ [-5, 5] 内采样。", "101 个采样点可能遗漏极窄的特征。"],
    "sourceStatus": "template",
    "sources": []
  },
  "parameters": [
    {
      "id": "x",
      "label": "x",
      "type": "number",
      "defaultValue": 0,
      "min": -5,
      "max": 5,
      "step": 0.1,
      "unit": "",
      "description": "自变量。"
    },
    {
      "id": "a",
      "label": "二次项系数 a",
      "type": "number",
      "defaultValue": 1,
      "min": -3,
      "max": 3,
      "step": 0.1,
      "unit": "",
      "description": "控制开口方向与宽窄。"
    },
    {
      "id": "b",
      "label": "一次项系数 b",
      "type": "number",
      "defaultValue": 0,
      "min": -5,
      "max": 5,
      "step": 0.1,
      "unit": "",
      "description": "影响对称轴位置。"
    },
    {
      "id": "c",
      "label": "常数项 c",
      "type": "number",
      "defaultValue": 0,
      "min": -5,
      "max": 5,
      "step": 0.1,
      "unit": "",
      "description": "控制图像上下平移。"
    }
  ],
  "derivedVariables": [
    {
      "id": "y",
      "label": "函数值 y",
      "unit": "",
      "description": "y = a·x² + b·x + c。",
      "expression": {
        "type": "binary",
        "op": "add",
        "left": {
          "type": "binary",
          "op": "add",
          "left": {
            "type": "binary",
            "op": "mul",
            "left": { "type": "variable", "id": "a" },
            "right": {
              "type": "binary",
              "op": "pow",
              "left": { "type": "variable", "id": "x" },
              "right": { "type": "literal", "value": 2 }
            }
          },
          "right": {
            "type": "binary",
            "op": "mul",
            "left": { "type": "variable", "id": "b" },
            "right": { "type": "variable", "id": "x" }
          }
        },
        "right": { "type": "variable", "id": "c" }
      }
    }
  ],
  "stateVariables": [],
  "scenes": [
    {
      "id": "main",
      "title": "图像与参数",
      "layout": { "type": "grid", "columns": 2, "gap": 16 },
      "components": [
        {
          "id": "intro",
          "type": "text",
          "span": 2,
          "text": "拖动滑块改变 a、b、c 与 x，观察函数值 y 和图像如何变化。"
        },
        { "id": "slider_x", "type": "slider", "parameterId": "x", "title": "x" },
        { "id": "slider_a", "type": "slider", "parameterId": "a", "title": "a" },
        { "id": "slider_b", "type": "slider", "parameterId": "b", "title": "b" },
        { "id": "slider_c", "type": "slider", "parameterId": "c", "title": "c" },
        {
          "id": "value_y",
          "type": "numeric_value",
          "variableId": "y",
          "precision": 3,
          "unit": "",
          "title": "当前 y"
        },
        { "id": "formula_y", "type": "formula", "variableId": "y", "title": "公式" },
        {
          "id": "chart_y",
          "type": "line_chart",
          "span": 2,
          "title": "y = a·x² + b·x + c",
          "x": { "kind": "parameter", "parameterId": "x", "samples": 101 },
          "xLabel": "x",
          "yLabel": "y",
          "series": [
            { "label": "y", "expression": { "type": "variable", "id": "y" } }
          ]
        }
      ]
    }
  ],
  "simulation": null
}
```

## 2.2 Complete example — physics (projectile motion)

```json
{
  "schemaVersion": 1,
  "engineVersion": 1,
  "metadata": {
    "title": "匀加速直线运动",
    "summary": "改变重力加速度，观察位置与速度随步数的变化。",
    "domain": "physics",
    "assumptions": ["只考虑竖直方向的一维运动。", "空气阻力忽略不计。", "初位置与初速度均为零。"],
    "limitations": ["固定时间步长 0.1 s。", "最大 1000 步，超出后停止。", "不是连续微分方程求解器。"],
    "sourceStatus": "template",
    "sources": []
  },
  "parameters": [
    {
      "id": "gravity",
      "label": "重力加速度 g",
      "type": "number",
      "defaultValue": 9.8,
      "min": -20,
      "max": 20,
      "step": 0.1,
      "unit": "m/s²",
      "description": "向下为正。"
    }
  ],
  "derivedVariables": [
    {
      "id": "speed",
      "label": "速率",
      "unit": "m/s",
      "description": "速度的绝对值。",
      "expression": {
        "type": "call",
        "name": "abs",
        "args": [{ "type": "variable", "id": "velocity" }]
      }
    }
  ],
  "stateVariables": [
    {
      "id": "position",
      "label": "位置",
      "unit": "m",
      "initial": 0,
      "update": {
        "type": "binary",
        "op": "add",
        "left": { "type": "variable", "id": "position" },
        "right": {
          "type": "binary",
          "op": "mul",
          "left": { "type": "variable", "id": "velocity" },
          "right": { "type": "variable", "id": "dt" }
        }
      }
    },
    {
      "id": "velocity",
      "label": "速度",
      "unit": "m/s",
      "initial": 0,
      "update": {
        "type": "binary",
        "op": "add",
        "left": { "type": "variable", "id": "velocity" },
        "right": {
          "type": "binary",
          "op": "mul",
          "left": { "type": "variable", "id": "gravity" },
          "right": { "type": "variable", "id": "dt" }
        }
      }
    }
  ],
  "scenes": [
    {
      "id": "main",
      "title": "运动状态",
      "layout": { "type": "grid", "columns": 2, "gap": 16 },
      "components": [
        {
          "id": "intro",
          "type": "text",
          "span": 2,
          "text": "位置与速度按同一时间步同时更新；位置使用更新前的速度。"
        },
        {
          "id": "slider_g",
          "type": "slider",
          "parameterId": "gravity",
          "title": "重力加速度"
        },
        {
          "id": "value_position",
          "type": "numeric_value",
          "variableId": "position",
          "precision": 3,
          "unit": "m",
          "title": "位置"
        },
        {
          "id": "value_velocity",
          "type": "numeric_value",
          "variableId": "velocity",
          "precision": 3,
          "unit": "m/s",
          "title": "速度"
        },
        {
          "id": "value_speed",
          "type": "numeric_value",
          "variableId": "speed",
          "precision": 3,
          "unit": "m/s",
          "title": "速率"
        },
        {
          "id": "table_state",
          "type": "table",
          "title": "当前状态",
          "rows": [
            { "label": "位置", "variableId": "position", "precision": 3 },
            { "label": "速度", "variableId": "velocity", "precision": 3 },
            { "label": "速率", "variableId": "speed", "precision": 3 }
          ]
        },
        {
          "id": "chart_motion",
          "type": "line_chart",
          "span": 2,
          "title": "位置与速度随步数变化",
          "x": { "kind": "step", "window": 200 },
          "xLabel": "步数",
          "yLabel": "数值",
          "series": [
            {
              "label": "位置 (m)",
              "expression": { "type": "variable", "id": "position" }
            },
            {
              "label": "速度 (m/s)",
              "expression": { "type": "variable", "id": "velocity" }
            }
          ]
        }
      ]
    }
  ],
  "simulation": { "dt": 0.1, "maxSteps": 1000 }
}
```

## 2.3 Complete example — biology (simplified membrane transport)

```json
{
  "schemaVersion": 1,
  "engineVersion": 1,
  "metadata": {
    "title": "简化膜运输模型",
    "summary": "用线性近似观察通透性与浓度差对通量的影响。",
    "domain": "biology",
    "assumptions": ["膜通透性在观察范围内视为常数。", "通量与浓度差近似成正比。"],
    "limitations": ["不是完整的膜运输动力学模型。", "没有考虑载体饱和、主动运输或温度。"],
    "sourceStatus": "template",
    "sources": []
  },
  "parameters": [
    {
      "id": "permeability",
      "label": "膜通透性",
      "type": "number",
      "defaultValue": 0.4,
      "min": 0,
      "max": 1,
      "step": 0.01,
      "unit": "",
      "description": "无量纲的简化系数。"
    },
    {
      "id": "concentration_difference",
      "label": "浓度差",
      "type": "number",
      "defaultValue": 3,
      "min": 0,
      "max": 10,
      "step": 0.1,
      "unit": "mmol/L",
      "description": "膜两侧的浓度差。"
    }
  ],
  "derivedVariables": [
    {
      "id": "flux",
      "label": "近似通量",
      "unit": "a.u.",
      "description": "通量 = 通透性 × 浓度差。",
      "expression": {
        "type": "binary",
        "op": "mul",
        "left": { "type": "variable", "id": "permeability" },
        "right": { "type": "variable", "id": "concentration_difference" }
      }
    }
  ],
  "stateVariables": [],
  "scenes": [
    {
      "id": "main",
      "title": "模型与结果",
      "layout": { "type": "grid", "columns": 2, "gap": 16 },
      "components": [
        {
          "id": "intro",
          "type": "text",
          "span": 2,
          "text": "这是简化模型：通量只由通透性与浓度差线性决定，不能替代真实实验。"
        },
        {
          "id": "slider_p",
          "type": "slider",
          "parameterId": "permeability",
          "title": "通透性"
        },
        {
          "id": "slider_c",
          "type": "slider",
          "parameterId": "concentration_difference",
          "title": "浓度差"
        },
        {
          "id": "value_flux",
          "type": "numeric_value",
          "variableId": "flux",
          "precision": 3,
          "unit": "a.u.",
          "title": "近似通量"
        },
        {
          "id": "bar_flux",
          "type": "bar_chart",
          "title": "近似通量",
          "yLabel": "a.u.",
          "bars": [
            { "label": "通量", "expression": { "type": "variable", "id": "flux" } }
          ]
        }
      ]
    }
  ],
  "simulation": null
}
```

## 2.4 Diagnostics

Validation returns a list of `{code, path, message}`. `path` is a JSON Pointer; `message` is a
human-readable hint and is not a contract. Error codes are stable.

| Code | Layer | Meaning |
| --- | --- | --- |
| `invalid_json` | parse | Raw input is not valid JSON (including comments/trailing commas) |
| `duplicate_key` | parse | The raw JSON object contains a repeated key; path `""` + `details.key` |
| `invalid_document` | schema | Document is not an object or required top-level fields are missing |
| `invalid_type` | schema | A field has the wrong JSON type |
| `unexpected_field` | schema | Unknown key (strict `additionalProperties`) |
| `missing_field` | schema | Required field absent |
| `invalid_value` | schema | Constraint failed (length, range, pattern, step ≤ 0) |
| `duplicate_id` | semantic | ID repeated in its namespace |
| `invalid_id` | semantic | ID does not match the allowed pattern |
| `unknown_variable` | semantic | Expression/component references an undeclared variable |
| `wrong_variable_kind` | semantic | `slider` uses a non-number parameter, `toggle` non-boolean, `formula` binds a non-derived variable, etc. |
| `state_update_type_mismatch` | semantic | A state variable's update type differs from its initial/declared type |
| `span_exceeds_columns` | semantic | Grid component `span` is larger than the grid columns |
| `invalid_chart_sampling` | semantic | Chart sweep parameter lacks finite `min < max`, or samples are invalid |
| `invalid_binding` | semantic | A component's variable/parameter binding is missing or of the wrong kind |
| `unknown_parameter` | runtime | `setParameter` used an undeclared parameter ID |
| `invalid_parameter_value` | runtime | Parameter update value is non-finite, out of range, or not a valid option |
| `duplicate_option_value` | semantic | Enum parameter has duplicate option values |
| `default_not_in_options` | semantic | Enum default is not one of its options |
| `invalid_parameter_range` | semantic | Number parameter has `min > max`, or default outside the range |
| `type_mismatch` | semantic | Operator/function operands have incompatible types |
| `unknown_component` | semantic | Component type is not in the v1 registry |
| `invalid_component_config` | semantic | Component fields are missing/conflicting |
| `missing_min_max` | semantic | A slider's number parameter lacks `min`/`max` |
| `expression_too_deep` | semantic | AST depth exceeds 20 |
| `expression_too_large` | semantic | AST node count exceeds 200 |
| `unknown_function` | semantic | Call name is not in the v1 function whitelist |
| `invalid_arity` | semantic | Function call arity is not allowed |
| `dependency_cycle` | semantic | Derived variables form a cycle |
| `simulation_missing` | semantic | A state update exists but no simulation config |
| `limit_exceeded` | semantic | Document/scene/component/variable/chart budget exceeded |
| `chart_budget_exceeded` | semantic | Chart points or series exceed the budget |
| `unsupported_schema_version` | preflight | `schemaVersion` is an integer but not supported (checked before JSON Schema) |
| `unsupported_engine_version` | preflight | `engineVersion` is an integer but not supported (checked before JSON Schema) |
| `division_by_zero` | runtime | Division by zero |
| `domain_error` | runtime | Math function input outside its domain |
| `invalid_range` | runtime | `clamp` lower bound greater than upper bound |
| `non_finite` | runtime | Calculation produced NaN/Infinity |
| `step_limit` | runtime | Simulation reached `maxSteps` |

Validation errors prevent preview/publish; runtime errors do not silently produce zero — the
component shows an error state and the runtime status becomes `calculation_error` (or
`step_limit` for simulation limits).

**Diagnostic precedence and ownership**

Layers run in this order: raw parse → version preflight → JSON Schema → semantic → runtime. A
failure in an earlier layer may stop later layers (parse/preflight do; schema may still aggregate
all shape errors). Codes are owned as follows:

- `unknown_variable` is only for expression references to undeclared IDs.
- `invalid_binding` is for a component binding whose target is missing/unknown.
- `wrong_variable_kind` is for a target that exists but has the wrong kind/type.
- `invalid_parameter_range` is for parameter range/default inconsistencies (not runtime `clamp`).
- `limit_exceeded` covers document/array/component/variable caps, including JSON Schema
  `maxItems` violations and the raw/normalized byte-size limit; string/field constraints
  (including `maxLength`) use `invalid_value`.
- `chart_budget_exceeded` is the specific chart point/series cap; all other caps are `limit_exceeded`.

JSON Schema keyword mapping (both implementations must normalize library-specific errors):

| Schema keyword | Code |
| --- | --- |
| `required` | `missing_field` |
| `type` | `invalid_type` |
| `additionalProperties` | `unexpected_field` |
| `enum`, `const`, `pattern`, `minimum`, `maximum`, `exclusiveMinimum`, `maxLength`, `minLength` | `invalid_value` |
| `maxItems` on document/arrays | `limit_exceeded` |
| `uniqueItems` on enum `options` | `duplicate_option_value` (semantic check takes precedence) |

Diagnostics are returned as a list sorted by JSON Pointer path (lexicographic), then by `code`,
then by `message`. Parse-level errors use path `""`. Golden vectors compare this exact sorted
list; Python and TypeScript must not rely on library error ordering.

## 3. Expression AST

Tagged union on `type`. Evaluation is pure, deterministic and side-effect free.

| Node | Shape | Result |
| --- | --- | --- |
| Literal | `{type:"literal", value}` | number/boolean/string literal |
| Variable | `{type:"variable", id}` | declared parameter/derived/state value; `dt` only inside state updates |
| Unary | `{type:"unary", op:"neg"\|"not", operand}` | number / boolean |
| Binary | `{type:"binary", op, left, right}` | number or boolean |
| Call | `{type:"call", name, args}` | number |
| Conditional | `{type:"conditional", condition, then, else}` | type of branches |

Allowed binary operators:

| Group | Operators | Operand types | Result |
| --- | --- | --- | --- |
| Arithmetic | `add sub mul div pow` | number, number | number |
| Comparison | `lt lte gt gte` | number, number | boolean |
| Equality | `eq neq` | same primitive type | boolean |
| Boolean | `and or` | boolean, boolean | boolean |

Rules:
- No implicit boolean↔number conversion. `true + 1` is a type error.
- Strings exist only as literals/parameter values and are usable with `eq/neq` against strings.
  A derived/state variable cannot have a string type.
- `not` requires boolean; `neg` requires number.
- `and`/`or` short-circuit left-to-right; conditions short-circuit to one branch.
- Function arguments are evaluated left-to-right; no function has side effects.
- No property access, indexing, method calls, globals, `this`, `eval`, `Function`, template
  execution, imports, loops, recursion or user-defined functions.
- Reserved identifier `dt` is available **only** inside `stateVariables[].update`; it is a number.
  It is not a declared variable and cannot be used elsewhere.
- Identifier lookup is a whitelist over declared IDs (plus `dt` in the allowed context); prototype
  and global names are simply undeclared.

Function whitelist:

| Function | Arity | Domain | Errors |
| --- | --- | --- | --- |
| `abs(x)` | 1 | all finite numbers | — |
| `sqrt(x)` | 1 | `x ≥ 0` | `domain_error` |
| `exp(x)` | 1 | finite result | `non_finite` |
| `ln(x)`, `log10(x)` | 1 | `x > 0` | `domain_error` |
| `sin/cos/tan(x)` | 1 | finite radian input | `non_finite` if result non-finite |
| `min(a,b,...)`, `max(a,b,...)` | 2..8 | finite numbers | — |
| `clamp(x, lo, hi)` | 3 | `lo ≤ hi` | `invalid_range` |

Evaluation order and errors are evaluated per expression; the first error stops that expression,
not unrelated expressions.

---

## 4. Numeric semantics

- Representation: IEEE-754 binary64 (`double`). Document literals are JSON numbers.
- Validation rejects non-finite literals; JSON itself cannot encode them, but a client must reject
  `NaN`/`Infinity` produced while normalizing or importing.
- Division: `a / 0` (including `0/0`) produces `division_by_zero`; never returns Infinity.
- `pow`: `0` to a negative exponent → `domain_error`; non-finite result → `non_finite`;
  negative base with non-integer exponent → `domain_error`.
- `sqrt` negative → `domain_error`; `ln/log10` of `≤ 0` → `domain_error`.
- Overflow (`exp`, arithmetic, `pow`) → `non_finite`.
- Comparisons require numbers; equality requires the same primitive type. `-0` and `0` compare
  equal; no tolerance is applied to runtime comparisons.
- Runtime values are not rounded. Component `precision` only affects display; copying values into
  state/snapshots keeps the raw double.
- Golden-vector numeric comparison uses absolute **and** relative tolerance `1e-9` (a value
  matches if `abs(a-b) ≤ 1e-9` or `abs(a-b) ≤ 1e-9 * max(abs(a),abs(b),1)`). Non-finite expected
  values are forbidden; they are represented as expected errors.
- Display formatting: fixed/compact decimal with `precision` (0..12), unit suffix, `—` for
  unavailable; never locale-dependent thousands separators in v1.

---

### 4.1 Cross-environment determinism

- **Same build/engine + same normalized document + same inputs** → identical output structure and
  numeric values. This is the runtime determinism promise used by same-browser replay.
- **Across browser engines** basic IEEE-754 operations (`+ - * /`, comparisons) are expected to
  agree, but transcendental functions (`sqrt`, `pow`, `exp`, `ln`, `log10`, `sin`, `cos`, `tan`)
  are implementation-approximated and are not guaranteed bit-identical. Do not promise
  byte-identical floats across engines.
- **Branch and control-flow divergence across engines is not guaranteed away.** A tolerance covers
  numeric drift; it cannot cover a comparison that lands on opposite sides in two engines. If an
  expression (or a step update feeding `clamp`/conditions) sits exactly on a branch boundary, or if
  accumulated drift moves a value across a threshold, engines may take different branches and
  produce different-but-valid results. The tolerance promise therefore applies to *continuously
  evaluated* expressions, not to discrete branch outcomes. Content that depends on exact
  threshold-crossing behavior must document it and is verified on one engine only; Golden Vectors
  must not encode a case whose expected result is a knife-edge branch in a transcendental-derived
  value. Comparisons are still exact and deterministic for values derived only from exact
  arithmetic on JSON-input doubles.
- Golden vectors compare numbers with the §4 tolerance; booleans, strings, statuses, error codes,
  paths and structure compare exactly.
- Serialized outputs normalize `-0` to `0`; `NaN`/`Infinity` never appear (they are errors). Object
  key order is not part of the contract; compare parsed structures, not raw text.
- Snapshots persist the raw doubles and the stored output summary. Reopening may recompute values
  that differ within tolerance; snapshot comparison uses the same tolerance, and display rounds
  values. A snapshot's stored summary remains authoritative for that snapshot.
- "Byte-identical" is limited to the same engine/build with the canonical serializer; it is not a
  cross-browser guarantee.

**Units are labels only.** `unit` is display metadata. V1 performs no dimensional analysis, no
unit conversion, and no dimensional compatibility check between expressions or snapshots. A model
can be internally inconsistent in its units and still validate; templates must state assumptions
and units explicitly. This is a product capability boundary, not a bug.

## 5. Simulation Runtime

Configuration: `simulation: {dt, maxSteps}`; state variables carry literal `initial` and optional
`update`.

- Initial state: each state variable = `initial`; `stepIndex = 0`; `time = 0`.
- Derived variables are recomputed from parameters + current state whenever parameters or state
  change (including initial/reset).
- One step is an atomic transaction:
  1. Evaluate every `state.update` against the **pre-step** state, parameters, pre-step derived
     values and the reserved `dt`. All updates are simultaneous; a state value never observes
     another state value's new value in the same step.
  2. If any update errors, reject the step: state and `stepIndex` stay unchanged, status is
     `calculation_error`, no history sample is added, and the errors are reported.
  3. Compute the candidate new state.
  4. Compute all derived variables from the candidate state + current parameters. If any derived
     expression fails, reject the step too: the state update is **not committed**, `stepIndex`
     and history stay unchanged, status is `calculation_error`, and the errors are reported.
     Derived outputs are part of the step's observable result; atomicity covers both updates and
     the post-step derived projection.
  5. Commit all new state values atomically; `stepIndex += 1`; `time = stepIndex * dt`; append one
     history sample (below); status is `ok`.
- `HistorySample` is the exact context used by a step chart:
  `{stepIndex, time, parameters, state, derived}` where `parameters/state/derived` are complete
  normalized maps for that moment. Step 0 is recorded on the first successful initial evaluation;
  each committed step appends one sample. No sample is recorded for a rejected step or a failed
  parameter evaluation. The runtime keeps at most 500 samples; older samples are dropped.
  Parameter updates never append, rewrite or retroactively reinterpret samples; `reset` clears the
  history and initializes a new step 0 after a successful evaluation.
- State variables without `update` keep their value.
- Initial load: state = literal initials; stepIndex=0; derived are computed. If that succeeds,
  step 0 is recorded and status is `ok`; if it fails, the document still loads with status
  `calculation_error`, no step 0 sample, and affected components show errors.
- `calculation_error` blocks `step`/`play` and stops automatic play; parameter updates and `reset`
  remain available. A later valid update that clears the error returns status to `ok`, allowing
  steps to resume; a step-0 sample is created at that point only if history was empty (the failure
  prevented step 0). State/history that already existed are never modified by a parameter change.
- `reset`: restore literal initials, `stepIndex = 0`, recompute derived, clear history, and record
  a new step 0 only if the evaluation succeeds.
- `step`: one atomic step above. `play`: repeated steps; the runtime yields between batches, at most
  `maxStepsPerFrame` (runtime constant, default 50) or ~8 ms per frame. `pause` stops scheduling.
- `maxSteps`: reaching it stops `play` with `status: "step_limit"`; further `step` is rejected
  until `reset`.
- Determinism: same document + parameters + state + engineVersion → identical output; no clocks,
  randomness, locale or environment input.
- Runtime output:

```json
{
  "schemaVersion": 1,
  "engineVersion": 1,
  "status": "ok",
  "stepIndex": 12,
  "time": 1.2,
  "parameters": { "gravity": 9.8 },
  "state": { "position": 6.468, "velocity": 11.76 },
  "derived": { "speed": 11.76 },
  "errors": []
}
```

`status` ∈ `ok | calculation_error | step_limit | unsupported_engine`. `errors` entries:
`{ code, path, message }`, path JSON Pointer. An `unsupported_engine` output never executes.

---

### 5.1 Parameter update semantics

The runtime exposes `setParameter(parameterId, value)` (and the UI controls call it). Both Python
and TypeScript validation agree on the input contract; the browser runtime is the only executor.

- Unknown ID → `unknown_parameter`; no state changes.
- `number`: `value` must be a finite JSON number and within the parameter's `[min, max]` when
  those are present. Out of range or non-finite → `invalid_parameter_value`; the value is **not**
  silently clamped or rounded. UI sliders constrain input themselves; programmatic callers get a
  rejection.
- `boolean`: value must be a boolean; otherwise `invalid_parameter_value`.
- `enum`: value must be one of the declared option values; otherwise `invalid_parameter_value`.
- `step` is a UI increment hint, not a validation rule; a value between steps is accepted.
- A successful parameter change is retained and recomputes derived variables immediately; it
  returns a new runtime output and never appends a `HistorySample`.
- **During a simulation the current state, `stepIndex` and history are preserved.** The new
  parameter value applies to subsequent steps; it never retroactively changes history and does not
  automatically reset. Existing samples keep their own `parameters/state/derived` snapshots.
  `play` may continue only while the resulting status is `ok`; a calculation error stops it.
- If a **valid** parameter value makes a derived expression fail, the parameter remains changed,
  affected derived values are unavailable, state/history/stepIndex are unchanged, no sample is
  appended, status becomes `calculation_error`, and step/play are blocked. A later valid update
  may clear the error and resume; a step-0 sample is created only if history was empty.
- Changing a parameter at `step_limit` is allowed but steps remain blocked until `reset`.
- An **invalid** update (unknown ID, wrong type, out of range, unknown enum option) is rejected and
  leaves the previous parameter value, state, history and prior output untouched.
- Parameter changes are applied between steps/batches; a step never observes a parameter change
  halfway through its simultaneous update.

## 6. Component Registry (v1 minimal set)

Static registry; only these types render. Unknown types fail validation. No raw HTML, CSS,
scripts, remote components or arbitrary props. Layouts are flat (scene `layout` + component
`span`); container components (`panel/stack/grid`) are deferred.

| Type | Config | Binding / interaction | Render & accessibility |
| --- | --- | --- | --- |
| `text` | `text` (Markdown-lite subset: paragraphs, emphasis, lists, inline code; no HTML/links/images) | none | readable text; no HTML injection |
| `numeric_value` | `variableId`, `precision`, `unit` | reads variable | formatted value; `aria-live="polite"` when it changes |
| `slider` | `parameterId` (number) | sets parameter within min/max/step | native range input + label + value text; keyboard operable |
| `toggle` | `parameterId` (boolean) | toggles parameter | checkbox/switch with label |
| `select` | `parameterId` (enum) | sets parameter | native select with option labels |
| `formula` | `variableId` (derived only) | reads a derived variable's defining expression | shows canonical expression text; no LaTeX execution |
| `table` | `rows[{label, variableId, precision}]` | reads variables | semantic table with row headers |
| `line_chart` | `x` (`parameter` sweep or `step` history), `series[{label, expression}]`, axis labels, `precision` | reads/evaluates; no data mutation | SVG polyline, axes, legend; accessible text summary/table alternative |
| `scatter_plot` | same as line chart, `precision` | same | SVG points; accessible summary |
| `bar_chart` | `bars[{label, expression}]`, `precision` | evaluates expressions in current context | SVG bars; value labels; accessible table alternative |

Binding/diagnostic rules:
- `slider` requires a number parameter with finite `min`/`max`; `toggle` boolean; `select` enum.
- `numeric_value`, `formula`, `table` require declared variables.
- Chart expressions may reference parameters/derived/state; in a parameter sweep the swept
  parameter is overridden only inside that evaluation context (derived values are recomputed for
  each sample; the user's parameter values and state are not mutated).
- `step` charts require a simulation and use runtime history.
- Diagnostics: `unknown_component`, `invalid_component_config`, `invalid_binding`,
  `missing_min_max`, `chart_budget_exceeded`.
- `span` applies to grid layouts only; in `stack` it is ignored. Components render in array order.
- `text` accepts only: paragraphs separated by blank lines, `**bold**`, `*italic*`, `-` list
  items, inline `code`. Links, images, headings, tables, raw HTML, custom CSS and scripts are
  rejected/rendered as plain text.
- Charts render an accessible `<table>` or equivalent text summary alongside the SVG; series are
  not distinguished by color alone (labels/line styles are also used).
- `line_chart`/`scatter_plot` with `x.kind="step"` require `simulation`; otherwise
  `simulation_missing`.
- A parameter used for chart sweep must be a number with finite `min` and finite `max`.
- Derived variables are evaluated in dependency order; a cycle is `dependency_cycle`. Missing
  references are rejected before evaluation.
- Charts must not rely on color alone; provide labels/legend text and an accessible table or
  summary. No animations in v1.

### 6.1 Chart sampling and axes

**Parameter sweep** (`x.kind="parameter"`):

- Requires a number parameter with finite `min`, finite `max`, `min < max`; otherwise
  `invalid_chart_sampling`.
- `samples = N` (2..101). Sample `i = 0..N-1` uses
  `x_i = min + (max - min) * i / (N - 1)`; both endpoints are included; no rounding.
- Each sample is evaluated in an isolated context: the swept parameter is overridden, derived
  variables are recomputed for that value, state is fixed, and user parameter values are not
  mutated. Series expressions must be numeric.
- If any sample or series errors, the chart reports the error and renders no fabricated points.

**Step history** (`x.kind="step"`):

- The runtime records step 0 (initial parameters/state/derived after a successful evaluation) and
  each atomically committed step; the history is capped at 500 records. A parameter change never
  appends or rewrites a record; `reset` clears and rebuilds history.
- The chart uses the most recent `window` records (2..500); x is the integer `stepIndex`. Each
  series expression is evaluated **against that sample's complete parameters/state/derived
  snapshot**, never against the current runtime values. A parameter change therefore cannot
  re-interpret past chart points. No interpolation or aggregation; missing steps are not invented.

**Axes and bars**:

- Axes are linear. The y-domain is the min/max of finite series values; if the range is zero,
  pad by `max(abs(value), 1) * 0.1` on both sides. Ticks are 4–6, labels use the component's
  `precision` formatting.
- `bar_chart` includes 0 in the y-domain, uses the array order as categories, supports negative
  values, and labels each bar with its value. No log axes in v1.

---

## 7. Golden Vectors

Directory (repository root, test-only; never imported by the browser runtime):

```text
fixtures/exploration/
  README.md
  golden-vectors.json
  documents/
    mathematics-quadratic.json
    physics-projectile.json
    biology-membrane.json
```

`golden-vectors.json` shape (the `rawJson` and `diagnostics` arrays are shown abbreviated; both are required):

```json
{
  "fixtureVersion": 1,
  "schemaVersion": 1,
  "engineVersion": 1,
  "documents": [
    { "name": "quadratic", "path": "documents/mathematics-quadratic.json", "valid": true }
  ],
  "normalization": [
    {
      "name": "minimal-defaults",
      "input": {
        "schemaVersion": 1,
        "engineVersion": 1,
        "metadata": { "title": "T" },
        "scenes": [
          { "id": "s", "components": [{ "id": "t", "type": "text", "text": "x" }] }
        ]
      },
      "expect": {
        "schemaVersion": 1,
        "engineVersion": 1,
        "metadata": {
          "title": "T",
          "summary": "",
          "domain": "general",
          "assumptions": [],
          "limitations": [],
          "sourceStatus": "none",
          "sources": []
        },
        "parameters": [],
        "derivedVariables": [],
        "stateVariables": [],
        "scenes": [
          {
            "id": "s",
            "layout": { "type": "stack" },
            "components": [{ "id": "t", "type": "text", "text": "x", "span": 1 }]
          }
        ],
        "simulation": null
      }
    }
  ],
  "invalidDocuments": [
    {
      "name": "dangerous-identifier",
      "document": { "...": "..." },
      "errors": [{ "code": "unknown_variable", "path": "/derivedVariables/0/expression/id" }]
    }
  ],
  "expressions": [
    {
      "name": "division-by-zero",
      "expression": { "type": "binary", "op": "div", "left": { "type": "literal", "value": 1 }, "right": { "type": "literal", "value": 0 } },
      "context": {},
      "error": { "code": "division_by_zero" }
    },
    {
      "name": "clamp",
      "expression": { "type": "call", "name": "clamp", "args": [{ "type": "literal", "value": 5 }, { "type": "literal", "value": 0 }, { "type": "literal", "value": 3 }] },
      "context": {},
      "value": 3
    }
  ],
  "simulations": [
    {
      "name": "projectile-5-steps",
      "path": "documents/physics-projectile.json",
      "steps": 5,
      "expect": {
        "stepIndex": 5,
        "state": { "position": 0.98, "velocity": 4.9 },
        "tolerance": 1e-9
      }
    },
    {
      "name": "history-keeps-parameter-snapshot",
      "path": "documents/physics-projectile.json",
      "steps": 3,
      "changeParameters": [{ "stepIndex": 2, "values": { "gravity": 3.6 } }],
      "expect": {
        "stepIndex": 3,
        "history": [
          { "stepIndex": 0, "parameters": { "gravity": 9.8, "initialSpeed": 14 } },
          { "stepIndex": 1, "parameters": { "gravity": 9.8, "initialSpeed": 14 } },
          { "stepIndex": 2, "parameters": { "gravity": 9.8, "initialSpeed": 14 } },
          { "stepIndex": 3, "parameters": { "gravity": 3.6, "initialSpeed": 14 } }
        ]
      }
    },
    {
      "name": "calculation-error-blocks-step",
      "path": "documents/physics-projectile.json",
      "steps": 1,
      "changeParameters": [{ "stepIndex": 0, "values": { "initialSpeed": 0 } }],
      "expectError": { "code": "division_by_zero" },
      "expectAfterRecovery": { "stepIndex": 1, "parameterRetained": true }
    }
  ],
  "rawJson": [
    {
      "name": "duplicate-key",
      "text": "{\"schemaVersion\":1,\"schemaVersion\":2}",
      "errors": [{ "code": "duplicate_key", "path": "", "details": { "key": "schemaVersion" } }]
    },
    {
      "name": "malformed",
      "text": "{",
      "errors": [{ "code": "invalid_json", "path": "" }]
    }
  ],
  "diagnostics": [
    {
      "name": "sorted-by-path-then-code",
      "path": "documents/broken-multi-error.json",
      "order": ["/scenes/0/components", "/scenes/0/id", "/stateVariables/0/update"]
    }
  ]
}
```

Rules:
- Python and TypeScript tests read the same file; both assert `schemaVersion`/`engineVersion`
  match their runtime version and fail on mismatch.
- Expected numeric values have explicit tolerance (default `1e-9`, see §4).
- Errors compare by `code` and `path` (message is not a contract). Diagnostics are additionally
  compared in **sorted order** (path, then code) so both implementations prove the same ordering.
- Normalization cases compare the raw input with the exact normalized document from §1.1
  (numbers numerically, structure exactly). The fixture MUST contain at least one case covering
  every row of the §1.1 registry (arrays, metadata, layout/span, component precisions, chart
  labels/window, units, simulation maxSteps).
- Invalid documents cover: wrong types, unknown keys, duplicate IDs, missing references,
  dangerous identifiers, function arity/domain, depth/node limits, non-finite values,
  chart budget, missing simulation for updates, unsupported versions (preflight), boolean/enum
  field exclusivity, state update type mismatch, grid span > columns, invalid chart sampling,
  invalid bindings, invalid parameter updates. They also cover:
  - **String length counted in code points**: a title at the boundary with astral-plane
    characters (e.g. emoji) is accepted, one code point over is `invalid_value`;
  - **Version integers**: `schemaVersion: true` → `invalid_type`; `schemaVersion: 1.0` → accepted;
    `schemaVersion: 2` → `unsupported_schema_version` at `/schemaVersion`;
  - **Diagnostic mapping**: `maxLength` overflow → `invalid_value`; a document/scene/component
    count over the budget → `limit_exceeded`; both are proven to use different codes.
- `rawJson` vectors feed the **raw text** through each side's strict parser (Python
  `object_pairs_hook`, TypeScript mature duplicate-aware parser). `duplicate_key` reports path
  `""` and `details.key`; `invalid_json` reports path `""`.
- `simulations` vectors may include `changeParameters` (applied after the given step) and must
  prove:
  - Step 0 is recorded on the first successful computation and never rewritten by a later
    parameter change;
  - Every `HistorySample` carries the `parameters` snapshot in force when it was produced;
  - A legal parameter change that makes the step's update or derived expression fail rejects the
    whole step: `stepIndex`, state, derived, history and the parameter value are unchanged,
    status is `calculation_error`, and `step`/`play` are blocked;
  - Supplying a valid parameter value again clears `calculation_error` and allows `step` to
    continue from the same `stepIndex`;
  - `reset` clears history and re-records step 0 with the current (reset) parameter values.
- `diagnostics` vectors assert the full sorted order across layers (parse → version preflight →
  JSON Schema → semantic), not just the presence of codes.
- Changing a vector requires a `fixtureVersion` bump and a note in the change.
- Fixture documents are also the source for the preview harness and template acceptance.

---

## 8. Minimal runnable experiment (no DB / API / AgentScope)

Host: a development-only route `/dev/exploration` (same `import.meta.env.DEV` guard as
`/dev/components`, excluded from production builds). It loads a document from
`fixtures/exploration/documents/` by selector and renders:

- parameter controls (slider/toggle/select),
- runtime output values and charts via the registry,
- `step` / `play` / `pause` / `reset` controls when a simulation exists,
- an errors panel for diagnostics.

Acceptance:
1. Changing the math slider updates the numeric value and chart deterministically.
2. Physics `step` changes position/velocity per §5; `play` stops at `maxSteps`; `reset` restores
   initial state.
3. Biology document renders text/assumptions and a static derived value.
4. Two runs in the same engine with the same normalized document and inputs produce identical
   output; cross-engine numeric differences are within the §4 tolerance and structure/errors are
   identical.
5. The preview works with the AgentScope adapter unavailable; no network/DB calls are made.
6. Python validator accepts the same three documents; invalid variants produce expected errors.
7. Changing a parameter during simulation keeps state/step/history and applies to later steps;
   an out-of-range or wrong-type update is rejected with `invalid_parameter_value` and leaves the
   previous value intact.
8. Chart precision (default 2) affects axis/value labels without changing stored numbers.

This host is a verification surface, not the product workspace. `/lab` product UI, persistence,
AI and evidence remain later phases.

---

## 9. Risks and trade-offs

1. **No containers in v1.** Flat scenes with grid/stack + span are enough for the three templates;
   nested panels can be added later without breaking documents if introduced as new component
   types with `schemaVersion` bump. Trade-off: less expressive layout.
2. **Literal initial state.** Parameter-dependent initial values are deferred to avoid an
   initialization expression language. Trade-off: templates must model initial conditions via
   updates/derived values.
3. **No boolean↔number coercion.** Prevents ambiguous semantics; requires explicit conditional
   expressions. Trade-off: slightly more verbose documents.
4. **Chart sweep overrides a parameter in an isolated context.** Powerful for function plots but
   must be implemented carefully (derived recomputation, no mutation). Alternative (inline series
   expressions only) is simpler but duplicates formulas.
5. **Two validators (Python + TS).** Required by architecture; drift risk is mitigated by the
   shared fixture, but the fixture must be enforced in CI for both suites.
6. **JSON Schema + semantic validator.** Pure JSON Schema cannot express uniqueness/reference/
   budget rules; two layers are required and must return the same codes/paths.
7. **No chart library.** SVG gives control but costs effort and accessibility work; adding a
   chart dependency would violate the current no-new-deps preference.
8. **Markdown-lite only.** Reusing the existing Streamdown/Mermaid pipeline would expand the
   untrusted rendering surface; v1 deliberately renders a small subset.
9. **Fixture loading across packages.** `fixtures/` at repo root must be read via filesystem in
   tests; it must never become a browser runtime import (build-time tests only).
10. **Performance budget.** 80 components, chart budgets and 5000 steps require caps; caps are
    part of validation, not tuning after the fact.
11. **Schema evolution.** Strict `additionalProperties:false` means additive fields require a
    schema version bump; this is intentional but costly if discovered late.
12. **`dt` reserved only in updates.** Avoids hidden globals elsewhere, but prevents derived
    expressions from referencing time; charts use history instead.
13. **Default normalization is duplicated in Python and TypeScript.** JSON Schema `default` is
    annotation-only; both sides must implement the §1.1 registry. The normalization golden
    vectors are the drift guard; a mismatch is a contract failure.
14. **Parameter mutual exclusion is expressed twice.** The schema now forbids each irrelevant
    field individually, but enum value uniqueness/default membership still need semantic
    validation; do not rely on the schema alone.
15. **State type is inferred, not declared.** `initial` determines the type and `update` must
    match. A future explicit `valueType` field would make documents clearer but is deferred to
    avoid a schema bump now.
16. **Chart sampling is now pinned but presentation is not.** Sample positions, endpoints,
    history windows and axis domains are contractual; tick count/formatting are presentation
    choices and may differ visually without changing data.
17. **Cross-browser transcendental functions are not bit-identical.** Tolerance-based vectors and
    snapshot comparison are intentional; byte-identical claims are limited to the same
    engine/build.
18. **Units are labels only.** V1 cannot detect dimensional inconsistencies; templates and
    documentation must not imply scientific unit checking.
19. **Parameter changes preserve simulation state.** This is a deliberate v1 choice: parameters
    are exogenous inputs, history is not retroactively recomputed, and `reset` is the only way to
    start over. If reviewers prefer auto-reset, that is a semantic change, not an implementation
    detail.
20. **Version preflight precedes JSON Schema.** `schemaVersion`/`engineVersion` must be checked
    before the schema so unsupported integers produce stable `unsupported_*` codes; missing or
    wrongly typed versions stay schema errors.
21. **Chart precision is display-only.** It affects tick/value labels; stored state, snapshots
    and golden-vector numerics keep full precision.

---

## 10. Applied corrections to the higher-level design

The following corrections were applied to `openspec/changes/interactive-exploration-lab/` on
2026-11-26:

- Design §0 baseline now states that the `learning-lab` placeholder was removed and superseded.
- Design §5 no longer lists `panel`/`stack`/`grid` as components; v1 defers containers and uses
  scene `layout` with `span`.
- Design §5 records `dt` visibility, derived recomputation, parameter field exclusivity, state
  initial/update type equality, global limits, grid span, formula binding, chart sampling, chart
  `precision`, default normalization, version preflight and parameter-update semantics.
- Design §9 now uses `not_configured` for a null Lab preference and `preferred_missing` for a
  dangling id, matching §3.1.4 and the product contract.
- Design §16 now lists normalization, `rawJson`, diagnostics ordering and history-simulation
  vectors, plus same-engine vs cross-engine determinism.
- Design §19 records the frozen contract and the increment boundaries.
- The product contract's runtime-boundary section now states strict JSON/duplicate-key behavior,
  atomic steps, calculation-error recovery and units-are-labels-only.
- The spec delta now covers duplicate keys, default normalization, unsupported versions, history
  context, step calculation failure/recovery, cross-engine tolerance and unit labels.
- Diagnostics gained `unknown_function`; §2.4 remains the single source for codes.

---

## 11. OpenSpec edits applied

1. `design.md` §5/§16 cite this contract as normative and summarize it without divergence.
2. `tasks.md` 0.5–0.7 record design acceptance, the review fixes and the freeze gate; 2.1–2.10
   define increment 1 (schema, fixtures, Python/TS types + normalization, two validators, stable
   diagnostics/JSON Pointer, strict raw JSON); 2.11–2.15 keep runtime/rendering as later
   increments.
3. The spec delta records stable diagnostics, duplicate-key rejection and normalized defaults at
   the requirement level; internal codes stay in design.
4. Design records the v1 container deferral, literal initial state, normalization, parameter
   field exclusivity, state type equality, limits, grid span, formula binding, chart sampling,
   precision and the units-are-labels-only boundary.
5. Detail beyond the product contract (fixture layout, cross-package loading, tolerance) lives in
   this document and will be added to `docs/engineering/testing.md` when increment 1 lands.
6. Design §0/§9 wording is corrected as described in §10.
7. The product contract explicitly states that units are display labels without dimensional
   analysis.
