# Spec Delta

## Purpose

Defines the additive v2 exploration contract: frozen v1 compatibility, version dispatch,
parameter presets, fixed/automatic chart axes, static case comparison and their diagnostics,
budgets and Golden Vectors.

## ADDED Requirements

### Requirement: Version dispatch preserves the frozen v1 entry

The existing v1 validator entry SHALL remain frozen. A separate dual-version entry SHALL accept
(1,1) and (2,2), route (1,1) through the v1 pipeline, and collect unsupported version errors before
checking a version pair.

#### Scenario: V1 entry version anomaly
- **WHEN** the v1 entry receives schemaVersion 2 / engineVersion 1
- **THEN** it still returns `unsupported_schema_version` at `/schemaVersion`
- **AND** its existing Golden Vectors remain unchanged

#### Scenario: Dual entry with two unsupported versions
- **WHEN** the dual entry receives schemaVersion 3 / engineVersion 3
- **THEN** it collects both `unsupported_schema_version` and `unsupported_engine_version`
- **AND** it checks `schemaVersion` before `engineVersion` and does not check a pair

#### Scenario: Dual entry incompatible pair
- **WHEN** the dual entry receives (2,1) or (1,2), with both versions individually supported
- **THEN** it returns `incompatible_version_pair` and does not execute

#### Scenario: Dual entry receives a v1 document
- **WHEN** the dual entry receives a valid (1,1) document
- **THEN** normalized output and non-version diagnostics match the v1 entry
- **AND** the document executes with v1 semantics

#### Scenario: Version field shape
- **WHEN** a version field is non-integral or missing
- **THEN** preflight reports `invalid_type` for non-integral values and the structural layer
  reports `missing_field` for a missing field

#### Scenario: Early rejection precedes version diagnostics
- **WHEN** raw input is oversized or exceeds the nesting limit, even if it also carries an
  unsupported version
- **THEN** the entry returns `limit_exceeded` before version diagnostics

#### Scenario: V1 compatibility includes failures
- **WHEN** a (1,1) document fails structurally or semantically through the dual entry
- **THEN** its diagnostics and normalized result match the v1 entry
- **AND** no v2 behavior is applied

### Requirement: V2 documents use an explicit version pair

A v2 document SHALL declare `schemaVersion: 2` and `engineVersion: 2`. V1 documents SHALL NOT use v2
fields, and v2 documents SHALL NOT silently downgrade to v1.

#### Scenario: V2 field in a v1 document
- **WHEN** a schemaVersion 1 document declares presets, chart `y` or `cases`
- **THEN** validation rejects the unknown field

#### Scenario: V2 document
- **WHEN** a document declares schemaVersion 2 and engineVersion 2
- **THEN** it is normalized with the v2 registry and validated with the v2 schema
- **AND** the normalized document is revalidated before semantic checks

### Requirement: Charts support automatic and fixed axis domains

Charts SHALL support an automatic y-domain and an optional fixed y-domain. A fixed domain MUST be
finite and ordered; bar charts always include zero, so a bar's fixed domain MUST include zero.

#### Scenario: Automatic domain
- **WHEN** a chart has no fixed domain
- **THEN** its y-domain follows the finite series values using the v1 zero-range padding rule

#### Scenario: Fixed domain
- **WHEN** a chart declares `domain: "fixed"`
- **THEN** it requires finite `min < max`
- **AND** a bar chart requires `min ≤ 0 ≤ max`

#### Scenario: Invalid fixed domain
- **WHEN** a fixed domain is inverted or a bar domain excludes zero
- **THEN** validation rejects it with `invalid_axis_domain`

#### Scenario: Fixed domain stays fixed
- **WHEN** a chart with a fixed y-domain changes parameters or cases
- **THEN** the axis domain and tick positions stay unchanged
- **AND** only series values change

### Requirement: Parameter presets apply as one batch

The system SHALL support named parameter presets. A preset MAY be partial; applying it merges its
values over current parameters. The merged values MUST be validated before changing parameters, and
derived values MUST be recomputed once after the batch is applied.

#### Scenario: Apply a valid preset
- **WHEN** the learner applies a preset whose merged values are valid
- **THEN** all parameters change together and derived values are recomputed
- **AND** no history sample is appended

#### Scenario: Reject an invalid preset
- **WHEN** any preset value is out of range, of the wrong type or not a declared option
- **THEN** no parameter changes and the prior state/history remain intact

#### Scenario: Invalid preset declaration
- **WHEN** a preset has empty values, references an undeclared parameter, has a value incompatible
  with the declared parameter, or repeats an ID
- **THEN** validation reports `invalid_preset` for the value or `duplicate_id` for the ID

#### Scenario: Preset primitive shape
- **WHEN** a preset value is null, an object or an array
- **THEN** structural validation rejects it with `invalid_type` before semantic `invalid_preset`

#### Scenario: Preset causes a calculation error
- **WHEN** a valid preset makes a derived expression fail
- **THEN** the parameter values remain changed, history is unchanged, and the Runtime enters
  `calculation_error`
- **AND** recovery follows the existing parameter-error lifecycle

#### Scenario: Preset applied mid-simulation
- **WHEN** a preset is applied while a simulation has state and history
- **THEN** the new parameters apply only to later steps and existing state/history are preserved
- **AND** the UI does not present the mixed trajectory as a clean comparison; reset is offered

### Requirement: Presets do not replace current experiment state implicitly

Presets SHALL NOT be applied automatically on load. Loading starts from parameter defaults unless
the learner explicitly applies a preset.

#### Scenario: Load an experiment with presets
- **WHEN** a document declares presets
- **THEN** the Runtime still starts from parameter defaults until the learner applies a preset

### Requirement: Static comparison overlays cases without mutating user parameters

The system SHALL support static chart comparison through named parameter cases on documents without
a simulation. Each case sample SHALL evaluate document parameter defaults, case values and the swept
sample value in an isolated projection; learner parameters and state SHALL remain unchanged.

#### Scenario: Overlay two cases
- **WHEN** a line or scatter chart declares two valid cases
- **THEN** each sample evaluates defaults + case values + the value of the chart's declared
  `x.parameterId`
- **AND** the chart labels the series by case and series name
- **AND** the user's runtime parameters are unchanged

#### Scenario: Step-history chart with cases
- **WHEN** a step-history chart declares cases, or a chart in a simulated document declares cases
- **THEN** validation rejects the chart with `invalid_case_reference`

#### Scenario: Unknown case
- **WHEN** a chart case references a missing preset
- **THEN** validation rejects it with `invalid_case_reference`

#### Scenario: Bar case field
- **WHEN** a bar chart declares `cases`
- **THEN** validation rejects it as an unexpected field

#### Scenario: Case budget
- **WHEN** cases × series exceeds 8, or samples × series × cases exceeds 400 per chart
- **THEN** validation rejects the chart with `chart_budget_exceeded`
- **AND** case points count toward the total 4000-point budget

#### Scenario: Case evaluation fails
- **WHEN** any case or series fails to evaluate
- **THEN** the chart reports the error and renders no fabricated points

### Requirement: Simulated trajectory comparison is not implied by static comparison

Comparing independent simulated runs SHALL require separate Runtime histories or a dedicated
multi-run capability. Static projections MUST NOT be presented as multi-run comparison.

#### Scenario: Two simulation conditions
- **WHEN** the learner wants to compare two parameter sets over time
- **THEN** the first extension offers condition switching, not a single overlaid trajectory
- **AND** true multi-run comparison remains an explicit future capability

### Requirement: Runtime entries accept only confirmed version pairs

The existing v1 Runtime constructor SHALL keep its API and diagnostics. A separate v2 Runtime entry
SHALL accept only already-confirmed (1,1)/(2,2), route engine 1 to v1 and engine 2 to v2 semantics,
and fail closed otherwise.

#### Scenario: V1 Runtime unchanged
- **WHEN** existing callers construct a Runtime for a v1 document
- **THEN** its API surface and unsupported-version behavior are unchanged

#### Scenario: V2 Runtime factory
- **WHEN** the v2 Runtime receives (1,1) or (2,2)
- **THEN** it runs the corresponding semantics
- **AND** any other pair yields `status: "unsupported_engine"` without inference or execution

#### Scenario: V2-only APIs
- **WHEN** a v1 Runtime is asked for preset or defaults-based projection APIs
- **THEN** those APIs are not part of its surface; misuse is not a document diagnostic

### Requirement: DSL extensions are additive and versioned

New interaction fields SHALL be introduced in schema version 2 with v1 documents remaining valid.
V2 documents SHALL use engine version 2; v1 execution semantics MUST NOT change.

#### Scenario: V1 document compatibility
- **WHEN** a v1 document is opened through the dual entry
- **THEN** it validates, normalizes and executes with v1 semantics
- **AND** its non-version diagnostics match the v1 entry

#### Scenario: New interaction field in v1
- **WHEN** a v1 document contains a v2-only field
- **THEN** strict validation rejects the unknown field
