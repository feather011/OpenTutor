# Spec Delta

## Purpose

Give a learner a private, versioned exploration workspace where an AI-generated but constrained
declarative model runs deterministically in the browser, state and snapshots are persisted, a
separate Lab AI can explain and propose changes, and a confirmed snapshot can be stored as
auxiliary evidence without affecting assessment-derived mastery.

## ADDED Requirements

### Requirement: Private exploration spaces are owned by one user

The system SHALL provide private exploration spaces whose ownership is derived from the
authenticated identity. Every read and write SHALL be scoped to the owner.

#### Scenario: Create a private space
- **WHEN** an authenticated user creates a space
- **THEN** the space is owned by that user and hidden from other accounts

#### Scenario: Access a foreign-owned resource
- **WHEN** a user requests another user's space, draft, version, state, snapshot, evidence,
  proposal or assistant message
- **THEN** the API returns 404 without disclosing existence

#### Scenario: Delete a space
- **WHEN** the owner explicitly deletes a space
- **THEN** its drafts, versions, states, snapshots, events, assistant messages and proposals are
  deleted
- **AND** self-contained exploration evidence already saved remains readable

### Requirement: Spaces may link to owned projects and knowledge nodes

A space SHALL support an optional project link and multiple knowledge-node links. Linking SHALL
verify ownership at write time. Links SHALL keep title snapshots and SHALL NOT be hard cascade
dependencies.

#### Scenario: Link learning data
- **WHEN** the owner links an owned project or knowledge node
- **THEN** the link stores its id and current title snapshot

#### Scenario: Linked object is deleted
- **WHEN** a linked project or knowledge node is deleted
- **THEN** the space and its historical labels remain readable
- **AND** the unavailable link is not rendered as a navigable link

### Requirement: Users can create explorations from prompts or templates

The system SHALL support natural-language creation and maintained templates. Every draft SHALL
record its origin (template id, user prompt, or manual editing) and whether it is AI-generated and
awaiting verification.

#### Scenario: Create from prompt
- **WHEN** the user submits a prompt
- **THEN** the system creates a draft and never auto-publishes it

#### Scenario: Create from template
- **WHEN** the user selects a maintained template
- **THEN** the draft contains declared parameters, formulas, scenes, assumptions, limitations and
  supported components

#### Scenario: Unsupported request
- **WHEN** a requested behavior cannot be represented by the current schema
- **THEN** the system explains the limitation and does not fabricate an executable model

#### Scenario: Generation failure
- **WHEN** generation or its single constrained repair fails validation
- **THEN** the previous draft and published version remain unchanged
- **AND** diagnostics are stored on the draft

### Requirement: Exploration documents use a constrained, versioned schema

Every draft and published version SHALL carry `schemaVersion` and `engineVersion` and SHALL be
validated against the v1 declarative schema: metadata, parameters, derived variables, state
variables, scenes, an optional bounded simulation, and a component catalog. Documents SHALL NOT
contain code, executable markup, raw HTML/CSS, network or filesystem references.

#### Scenario: Unknown component or expression
- **WHEN** a document contains an unknown component, variable, function or AST node
- **THEN** validation fails with a stable error code and JSON path

#### Scenario: Duplicate key in raw JSON
- **WHEN** the raw document text repeats an object key
- **THEN** it is rejected with `duplicate_key` before any field is interpreted
- **AND** no later value silently overwrites the earlier one

#### Scenario: Optional fields are normalized
- **WHEN** optional fields are omitted
- **THEN** the validator applies the shared default-normalization rules and returns the normalized
  document
- **AND** a field with an explicit wrong type is rejected instead of replaced by a default

#### Scenario: Unsupported version
- **WHEN** `schemaVersion` or `engineVersion` is an integer the runtime does not support
- **THEN** validation fails with `unsupported_schema_version` or `unsupported_engine_version`
  before schema validation
- **AND** a non-integer version is rejected as a type error

#### Scenario: Resource limits exceeded
- **WHEN** a document exceeds configured limits (document size, scenes, components, variables,
  expression nodes/depth, simulation steps)
- **THEN** it is rejected and cannot be published

#### Scenario: Non-finite value
- **WHEN** validation finds `NaN` or infinite numbers
- **THEN** the document is rejected

### Requirement: The Runtime evaluates expressions deterministically

The browser Runtime SHALL evaluate only the allowlisted AST: literals, declared-variable
references, unary/binary arithmetic, comparisons, boolean operators, conditionals and the
allowlisted math functions. No property access, indexing, loops, recursion, definitions or side
effects. Angles are radians in v1.

#### Scenario: Parameter change
- **WHEN** the user changes a valid parameter
- **THEN** derived values and bound components update deterministically

#### Scenario: Calculation error
- **WHEN** an expression divides by zero or produces a non-finite value at runtime
- **THEN** the Runtime shows a calculation error and does not substitute zero

#### Scenario: Reopen the same version
- **WHEN** a supported version is reopened with the same saved inputs and engine version
- **THEN** it produces the same outputs

#### Scenario: Run in a different browser engine
- **WHEN** the same normalized document and inputs run in two browser engines
- **THEN** structure, statuses and errors are identical and numeric values agree within the
  documented tolerance
- **AND** the system does not claim byte-identical floating-point output across engines or
  identical discrete branch outcomes at transcendental thresholds

#### Scenario: Code-like identifiers or prototype access
- **WHEN** an expression references `eval`, `Function`, `__proto__`, `constructor`, `prototype`,
  `globalThis`, `this`, `require`, `import`, property access or indexing
- **THEN** validation rejects it and nothing is evaluated

### Requirement: The Runtime supports bounded discrete simulations

The system SHALL support deterministic, bounded simulation with declared initial state, explicit
simultaneous per-step updates, fixed `dt`, a maximum step count, and `step`/`play`/`pause`/`reset`.
It SHALL yield between batches and SHALL NOT run unbounded loops.

#### Scenario: Advance one step
- **WHEN** the user advances
- **THEN** declared state variables update according to the published update expressions
- **AND** the step commits only if its updates and post-step derived values all compute

#### Scenario: History keeps its computation context
- **WHEN** the runtime records a history sample
- **THEN** the sample carries the step index, time, parameters, state and derived values that
  produced it
- **AND** a later parameter change never rewrites earlier samples

#### Scenario: Step calculation failure
- **WHEN** a step or its post-step derived value fails to compute
- **THEN** state, step index, history and the parameter value remain unchanged
- **AND** the runtime reports a calculation error and blocks further stepping or auto-play

#### Scenario: Recover from a calculation error
- **WHEN** the user supplies a valid parameter value or resets
- **THEN** the runtime clears the calculation error and can step again
- **AND** reset clears history and records step 0 anew

#### Scenario: Step limit
- **WHEN** the maximum step count is reached
- **THEN** the Runtime stops and explains the limit

### Requirement: Users can edit drafts and preview safely

Supported component, parameter, formula and scene-order edits SHALL update a mutable draft while
the published version remains unchanged. Each successful edit SHALL increment the draft revision.

#### Scenario: Edit draft
- **WHEN** the owner edits a supported property
- **THEN** the draft revision increments

#### Scenario: Invalid preview
- **WHEN** the draft fails validation
- **THEN** diagnostics are shown and publishing is blocked

#### Scenario: Stale draft update
- **WHEN** an update uses a stale expected revision
- **THEN** the API returns 409 `draft_revision_conflict` without overwriting newer content

### Requirement: Published versions are immutable

Publishing SHALL validate the draft and create a new immutable version with a monotonically
increasing version number. Old versions SHALL be restorable only into a new draft.

#### Scenario: Publish
- **WHEN** the owner publishes a valid draft
- **THEN** a new immutable version is created

#### Scenario: Mutate a published version
- **WHEN** a client attempts to edit a published version
- **THEN** the API rejects the mutation

#### Scenario: Restore an old version
- **WHEN** the owner restores an old version
- **THEN** a new draft is created from it and the historical version is unchanged

### Requirement: Exploration state is persisted per published version

The system SHALL persist parameter values, state variables, selected scene, step index, engine
version and the last client-computed output summary for a specific published version. Writes
SHALL use an expected revision; stale writes SHALL return 409 `state_revision_conflict`. On reload
the client SHALL recompute outputs from the immutable document and the saved inputs.

#### Scenario: Autosave
- **WHEN** the user changes state
- **THEN** the client saves it with an expected revision

#### Scenario: Reload
- **WHEN** the user reopens the same version
- **THEN** the last successfully persisted state is restored and outputs recomputed

#### Scenario: State conflict
- **WHEN** an autosave uses a stale revision
- **THEN** the API returns 409 and the client reconciles instead of silently overwriting

### Requirement: Users can create immutable snapshots and compare compatible ones

A snapshot SHALL copy the exact version, engine version, parameters, state, scene, step and output
summary. Snapshots SHALL be immutable.

#### Scenario: Save a snapshot
- **WHEN** the user creates a named snapshot
- **THEN** the exact state and output summary are copied

#### Scenario: Compare compatible snapshots
- **WHEN** two snapshots share schema and engine versions
- **THEN** parameter, state and output differences are shown

#### Scenario: Compare incompatible snapshots
- **WHEN** snapshots use different schema or engine versions
- **THEN** the comparison explains the incompatibility and shows no false deltas

### Requirement: Meaningful interaction events are recorded with bounded collection

The system SHALL record only semantic events (committed parameter change, simulation
start/pause/reset/step, scene change, observation saved, snapshot created, assistant question,
proposal applied/rejected), not pointer movement or unrelated keystrokes. Ingestion SHALL be
idempotent per client event id and SHALL retain at most 500 raw events per space while keeping
aggregate counts and milestones.

#### Scenario: Duplicate delivery
- **WHEN** the same client event id is delivered twice
- **THEN** it is stored once

#### Scenario: Retention limit
- **WHEN** the retention limit is exceeded
- **THEN** old raw events are pruned and aggregate summaries remain

### Requirement: Lab AI uses independent conversations and bounded context

Lab AI SHALL use its own assistant session and messages, independent from Mentor sessions.
Context SHALL include the current published model summary, assumptions, limitations, current saved
state and output summary, current scene, bounded recent activity, explicitly requested snapshots,
and only explicitly linked knowledge nodes.

#### Scenario: Ask about the current experiment
- **WHEN** the user asks a question
- **THEN** the answer is grounded in the current exploration context

#### Scenario: Exclude unrelated learning data
- **WHEN** Lab context is assembled
- **THEN** unrelated projects, all tasks, all assessments, all Mentor messages and unrelated
  knowledge are excluded

#### Scenario: Reopen a space
- **WHEN** the user reopens a space
- **THEN** its Lab assistant history is available independently of Mentor history

### Requirement: Lab AI cannot silently change the model

Lab AI SHALL be able to explain and to create a structured change proposal tied to a draft
revision, but SHALL NOT edit documents, publish versions, mutate runtime state, create evidence or
change learning records. Applying a proposal SHALL require explicit user action and a matching
draft revision.

#### Scenario: Propose a change
- **WHEN** the user requests a model change
- **THEN** a structured proposal is stored with its base draft revision and validation result

#### Scenario: Proposal pending
- **WHEN** the user has not applied a proposal
- **THEN** the published model and runtime state remain unchanged

#### Scenario: Apply a proposal
- **WHEN** the user applies a valid proposal against the matching revision
- **THEN** only the draft changes and must be previewed and published separately

#### Scenario: Stale proposal
- **WHEN** the draft revision differs from the proposal base revision
- **THEN** the proposal is marked stale and is not applied

### Requirement: Lab credential preference is independent from Mentor

Lab SHALL reuse the account credential vault but store its own preferred credential id. Changing
the Lab preference SHALL NOT change Mentor's active credential.

#### Scenario: Select a Lab credential
- **WHEN** the user changes the Lab preferred credential
- **THEN** Mentor's active credential is unchanged

#### Scenario: Preferred credential deleted
- **WHEN** the Lab preferred credential no longer exists
- **THEN** Lab returns `lab_credential_required` with a `preferred_missing` reason and asks the
  user to choose another credential
- **AND** it does not silently fall back to Mentor's active credential

#### Scenario: No Lab preference configured
- **WHEN** the account has credentials but no Lab preference
- **THEN** Lab returns `lab_credential_required` with `not_configured`
- **AND** it does not initialize from Mentor's active credential

#### Scenario: Inactive but owned credential
- **WHEN** the user selects an owned credential that is not Mentor's active row
- **THEN** Lab accepts it as its preference without changing `is_active`

#### Scenario: Foreign credential
- **WHEN** the user selects a credential owned by another account
- **THEN** the request is reported as not found and the Lab preference is unchanged

#### Scenario: No usable credential
- **WHEN** no usable credential exists
- **THEN** Lab shows a credential-required state and does not silently use the Fake Runtime

### Requirement: AgentScope owns agent orchestration

Lab AI and draft generation SHALL use AgentScope through a single shared low-level adapter
extracted from the existing Mentor adapter. OpenTutor SHALL own business state, authorization,
persistence and tool scoping. Mentor and Lab SHALL keep separate services, prompts, sessions,
tools and contexts.

#### Scenario: Run an assistant turn
- **WHEN** a Lab assistant turn executes
- **THEN** AgentScope handles Agent/tool orchestration and OpenTutor persists messages and
  enforces ownership

#### Scenario: Tool call
- **WHEN** Lab AI invokes a tool
- **THEN** read-only tools are scoped to the current user and space by server-injected closures
- **AND** the only write-capable action creates a pending proposal

#### Scenario: Interrupt
- **WHEN** a run is interrupted or its connection closes
- **THEN** partial output is persisted as interrupted, the run lock is released, and incomplete
  turns are not replayed as complete answers

### Requirement: Exploration evidence is explicit, auxiliary, and does not affect mastery

A snapshot SHALL become evidence only through an explicit user action that selects a knowledge
node. The record SHALL be self-contained: owner, knowledge node id and title snapshot, space id
and title snapshot, version number, snapshot id, copied summary, user observation, user
conclusion, provenance and creation time. AI-assisted summaries SHALL be marked and confirmed by
the user.

#### Scenario: Save evidence
- **WHEN** the user saves a snapshot as evidence and selects an owned knowledge node
- **THEN** the self-contained record is persisted

#### Scenario: Mastery unchanged
- **WHEN** exploration evidence is created, updated or deleted
- **THEN** assessment-derived mastery is unchanged

#### Scenario: Source space deleted
- **WHEN** the source space is deleted
- **THEN** the evidence remains readable without broken links

#### Scenario: Exploration evidence is not assessment evidence
- **WHEN** mastery is computed for a knowledge node
- **THEN** exploration evidence is never joined or projected into the assessment-derived mastery

### Requirement: Provenance and limitations are explicit

Every document SHALL declare assumptions, limitations, variable units, source status
(maintained template, user-provided, AI-generated/unverified, or none) and shall mark derived
values as model-computed. The system SHALL NOT fabricate citations.

#### Scenario: AI-generated model
- **WHEN** a draft was generated by AI
- **THEN** it is labelled AI-generated/unverified until the user verifies it

#### Scenario: No external source
- **WHEN** no verifiable source exists
- **THEN** the document states that no external source is bound

#### Scenario: Units are display labels
- **WHEN** a document declares variable or component units
- **THEN** validation does not perform dimensional analysis, unit conversion or dimensional
  compatibility checks
- **AND** templates state their assumptions and units explicitly

### Requirement: Lab navigation and failure states are explicit

The `/lab` routes SHALL serve exploration spaces and the workspace instead of mock experiments.
API-backed failures SHALL be shown as errors and SHALL NOT silently fall back to Mock data.
Loading, empty, credential-required, unsupported-engine and incompatibility states SHALL be
distinct.

#### Scenario: API failure
- **WHEN** an API-backed request fails
- **THEN** the UI shows an error and does not display Mock exploration data

#### Scenario: Unsupported engine version
- **WHEN** a version requires an unsupported engine
- **THEN** the UI explains the incompatibility and does not execute different semantics
