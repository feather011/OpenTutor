# Interactive Exploration Lab — Technical Design

## 0. Local baseline (verified)

- Working tree: 220 changed/untracked paths; no commit since `008021c`. Mentor, multi-credential,
  chat-experience work is all uncommitted. This design does not modify any of it.
- Migration head: `0014_multi_credentials` at the time of writing. **Handoff (2026-11-28):**
  `0015_resource_files` and `0016_mentor_resource_learning` were applied by later changes, so this
  design's migrations move to `0022_provider_credentials` and `0023_exploration_lab`. If another
  change is applied before this one, every number here shifts to the next free pair; numbers are
  assigned when applied, not reserved. Every `0015`
  below means `0022`; every `0016` means `0023`. No Lab table, contract or test is otherwise
  touched.
  **Handoff (2026-11-30):** `immersive-reading-first-batch` takes `0022_reading_focus`,
  `0023_reading_context` and `0024_reading_context_backfill`; this design's migrations now move to
  `0025_provider_credentials` and `0026_exploration_lab`. Every `0022` below means `0025`; every
  `0023` means `0026`.
  **Handoff (2026-12-02):** `streamline-learning-experience` takes `0025_quick_practice` and
  `0026_context_resource_ids`; `mentor-session-archive-delete` takes `0027_session_archive`. This
  design's migrations now move to `0030_provider_credentials` and `0031_exploration_lab`. Every
  `0022` below means `0030`; every `0023` means `0031`.
  **Superseded (2026-12-05):** this Lab change was cancelled on 2026-12-03. `0030` and `0031` are
  now used by `guided-learning-path`; no Lab migration numbers remain reserved. The historical
  numbers in this design are not an implementation commitment.
- Main specs: only `frontend-foundation`, `frontend-shell`, `study-plan`. The former `learning-lab`
  placeholder in `product-workspace-foundation` has been removed; that change keeps only a
  `SUPERSESSION.md` handoff. No `learning-lab` main spec will be created.
- Mentor: `backend/app/domain/mentor.py` (sessions/messages/run registry/SSE/recovery),
  `backend/app/mentor/agentscope_runtime.py` (the only AgentScope import),
  `backend/app/domain/mentor_credentials.py` with table `mentor_credentials`,
  `backend/app/api/mentor.py` under `/api/mentor`.
- Knowledge/assessment evidence: `backend/app/domain/evidence.py` derives mastery **only** from
  completed assessments (`mastery_by_node`). There is no table of user-authored evidence.
- Project deletion (`ProjectService.delete_project`) explicitly deletes tasks, knowledge and
  assessments; resources survive; Mentor sessions survive because they have no project FK.
- Frontend: `/lab` and `/lab/:experimentId` currently render mock `Experiment` data
  (`pages/workspace/module-pages.tsx`, domain `experiments`); the domain registry is
  `frontend/src/api/domain/source.ts`.
- Identity, error contract (`ApiError`/camelCase schemas), router factories and database
  conventions are established and must be reused.

## 1. Corrections to the draft

1. **Credential vault naming.** The draft says "shared account credential vault", but the real table
   and service are Mentor-named (`mentor_credentials`, `MentorCredentialService`). Referencing them
   from Lab would make Lab depend on Mentor. This change therefore includes a behavior-preserving
   prerequisite: rename to `provider_credentials` / `ProviderCredentialService`, keep the existing
   `/api/mentor/credentials` API and encryption format unchanged.
2. **Table names standardized** to one `exploration_` prefix (draft mixed `lab_*`):
   `exploration_assistant_sessions/messages`, `exploration_change_proposals`,
   `exploration_settings`.
3. **No silent credential fallback.** If the Lab preference is missing, return
   `lab_credential_required` with `preferred_missing`; never silently inherit Mentor's active
   credential (that would make Lab depend on Mentor state).
4. **Evidence is not `EvidenceEntry`.** `app/domain/evidence.py` stays assessment-only and
   untouched. Exploration evidence is a new self-contained table and is never passed to
   `mastery_by_node`.
5. **Lab route reuse.** `/lab` and `/lab/:spaceId` become the real space list/workspace; the mock
   `Experiment` UI is retired. This supersedes the placeholder learning-lab requirements.
6. **Schema duplication is explicit.** The document schema/validator is implemented in Python
   (structural) and TypeScript (runtime), locked by shared golden-vector fixtures; no new
   cross-language codegen dependency.

## 2. Architecture

```text
Frontend
  /lab                      Exploration space list
  /lab/:spaceId             Workspace
    ├── authoring editor + diagnostics
    ├── safe component renderer
    ├── deterministic TypeScript runtime (AST evaluator + simulation)
    ├── state autosave / snapshots / comparison
    ├── semantic event buffer
    └── Lab assistant panel + proposal review

OpenTutor platform
  ProviderCredentialService (provider_credentials, AES-256-GCM, ownership)
    ├── Mentor consumer   /api/mentor/credentials (legacy facade, unchanged)
    └── Lab consumer      exploration_settings.preferred_credential_id
  Shared AgentScope adapter (model/Agent/Toolkit/events/cancel only)
    ├── Mentor Runtime    own sessions, prompt, tools, run registry
    └── Lab AI Runtime    own sessions, prompt, tools, proposals, run registry

OpenTutor backend
  /api/explorations/*
    ExplorationSpaceService      spaces, links, archive, deletion
    ExplorationAuthoringService  templates, prompt generation, draft edits, publish
    ExplorationRuntimeService    structural validation (schema, AST, limits)
    ExplorationStateService      optimistic per-version state
    ExplorationSnapshotService   snapshots + compatibility
    ExplorationEventService      idempotent bounded ingestion + aggregates
    ExplorationEvidenceService   snapshot → self-contained evidence
    LabAssistantService          sessions/messages/runs/proposals
      ├── LabContextBuilder
      ├── read-only Lab tools + proposal tool
      └── shared AgentScope adapter
```

### Shared AgentScope boundary (prerequisite)

Move only the low-level pieces currently in `app/mentor/agentscope_runtime.py` into
`app/agentscope_runtime/adapter.py`: credential → model construction, Agent + Toolkit
construction, event mapping, stream cancellation. `Mentor` and Lab each keep their own service,
prompt, history builder, tools, fake runtime and run registry. No generic multi-runtime layer.

This is a move, not a rewrite: existing Mentor tests (adapter event mapping, SSE, interrupt,
error mapping) must pass unchanged before and after. If the extraction cannot be behavior-neutral,
stop and keep a Lab-local adapter instead of blocking the feature (documented fallback risk).

## 3. Data model

All tables carry `user_id String(100)` and `created_at/updated_at` where applicable. Cross-domain
references are ids + snapshots, never FKs with cascade; lifetime is enforced by services (SQLite
foreign keys are not relied upon, consistent with the repo).

### Credential platformization (prerequisite)

Decision record: `docs/adr/0001-provider-credentials-platform.md`.

The vault is platform infrastructure, not Mentor state. Target ownership:

| Item | Target | Must not import |
| --- | --- | --- |
| Table | `provider_credentials` | — |
| Model | `ProviderCredentialRow` (`app/models/provider_credentials.py`) | Mentor/Lab services |
| Service | `ProviderCredentialService` (`app/domain/provider_credentials.py`) | Mentor, Lab, AgentScope, FastAPI |
| DI | one service instance injected into `MentorService` and `LabAssistantService` | either consumer importing the other |

The service owns encryption/decryption, per-account ownership, the one-active invariant, metadata
projection, and `load_by_id(user_id, credential_id)` (ownership checked). It does not know Lab
settings; a dangling Lab preference is detected by the Lab consumer, not by the vault.

#### 3.1.1 Ciphertext and AAD compatibility

- `AAD_PREFIX_V1 = "mentor-credential"` is a **wire-format constant**, not an ownership claim. It
  stays verbatim for every `format_version=1` row.
- AAD remains
  `mentor-credential|v{format_version}|{user_id}|{credential_id}|{provider}|key{key_version}`.
- Renaming the table, model or service MUST NOT change the AAD. A provider-named prefix is only
  allowed with a new `format_version` and a dual-read migration; v1 rows are never re-encrypted.
- Migration 0022 MUST NOT touch `secret_ciphertext`, `format_version` or `key_version`.
- Regression: a ciphertext fixture produced by the pre-rename code must decrypt through the new
  service; create/read round-trip uses the same AAD; a wrong-prefix AAD fails closed.

#### 3.1.2 Migration 0022

Upgrade (DDL only; no data rewrite):

1. Preflight: revision is `0024_reading_context_backfill`; `mentor_credentials` and
   `ix_mentor_credentials_user_active` exist; record row count and non-null ciphertext count;
   verify at most one active row per account (defensive check of the service invariant).
2. Rename table `mentor_credentials` → `provider_credentials`.
3. Drop `ix_mentor_credentials_user_active`; create `ix_provider_credentials_user_active`
   (portable; avoids dialect-specific index rename).
4. PostgreSQL only: optionally rename the primary-key constraint to `pk_provider_credentials`.
   SQLite has no addressable named PK constraint; a legacy name is harmless and documented.
5. Postflight: row count and non-null ciphertext count are unchanged; no data was rewritten.

Downgrade reverses the table/index (and the PG PK name if changed). Rows created while migrated
remain and are readable as Mentor credentials; the one-active invariant still holds because
creation only marks a row active when the account has none.

Failure/rollback:

- PostgreSQL DDL is transactional. SQLite DDL rollback is not guaranteed across versions, so take
  a pre-upgrade file backup.
- If any step fails, the migration must not report success. Restore the backup or complete the
  downgrade; never hand-edit a half-renamed schema.
- Startup fails closed unless the schema is exactly one of:
  `0024_reading_context_backfill + mentor_credentials` or `0025 + provider_credentials`. Mixed or missing tables are not
  served.
- Since 0022 never rewrites ciphertext, a restored backup or a downgrade does not lose credential
  material.

#### 3.1.3 API and service compatibility

- The HTTP compatibility boundary is the existing `/api/mentor/credentials` routes, response
  shapes, `activeId`, active-promotion behavior and error codes
  (`mentor_credential_required`, `mentor_credential_unavailable`, `invalid_credential`).
  Existing Mentor clients and tests must pass unchanged.
- Internal Python imports are updated atomically; no permanent `MentorCredentialService` alias.
  If a one-commit transition alias is used, it is removed before acceptance.
- The domain service raises neutral typed errors (`CredentialRequired`, `CredentialUnavailable`,
  `CredentialNotFound`, all ownership-safe). Consumer API layers map them: Mentor keeps the legacy
  `mentor_credential_*` codes; Lab emits `lab_credential_required` /
  `lab_credential_unavailable`.
- The platform service is not a new HTTP API in v1. Lab settings returns credential metadata for
  selection; Mentor keeps its existing route. A neutral platform HTTP facade can be added later
  without changing the service boundary.

#### 3.1.4 Mentor active vs Lab preferred

- `provider_credentials.is_active` remains **Mentor's** selection. It is not a global default.
- `exploration_settings.preferred_credential_id` is **Lab's** selection; nullable, no FK.
- Lab never initializes from `is_active`:
  - null → `lab_credential_required` with `reason=not_configured`;
  - dangling id → `lab_credential_required` with `reason=preferred_missing`;
  - neither case falls back to Mentor active, another credential or the Fake Runtime.
- An inactive credential may be Lab's preferred one; `is_active` is irrelevant to Lab.
- Changing the Lab preference never calls `activate`; changing Mentor active never writes Lab
  settings.
- Deletion: the vault preserves Mentor's existing promotion rule and does not know Lab. Lab
  resolves at run start; missing → required, decrypt/provider failure → unavailable, no fallback.
- Race: a delete concurrent with a Lab run affects the next run, not an already-constructed model;
  the next run fails closed with an explicit reason.

#### 3.1.5 Test plan for the prerequisite

- 0022 upgrade/downgrade round-trip on SQLite and PostgreSQL (PG at least in CI when available);
  row-count and ciphertext-invariant assertions.
- Pre-rename ciphertext fixture decrypts after the rename; wrong AAD/prefix fails.
- Existing Mentor credential/multi-credential/API/migration tests unchanged.
- Lab preference matrix: null, dangling, inactive-but-owned, deleted, undecryptable, each side
  switching independently; no fallback.
- Error-code mapping: Mentor legacy codes vs Lab codes.

### `provider_credentials` (prerequisite rename of `mentor_credentials`)

Same columns, encryption envelope, ownership and one-active semantics as the current
`mentor_credentials`; see the credential platformization section for migration and compatibility
rules. `load_by_id` is the Lab-facing read path.

### `exploration_spaces`

`id, user_id, title, description, domain_label, project_id nullable, project_name_snapshot,
status(active|archived), activity_summary_json, created_at, updated_at`.
Index `(user_id, updated_at)`, index `(user_id, project_id)`.

### `exploration_knowledge_links`

`id, user_id, space_id, knowledge_node_id nullable, knowledge_title_snapshot, created_at`.
Unique `(space_id, knowledge_node_id)`; index `(user_id, space_id)`. No FK to knowledge.

### `exploration_drafts`

`id, user_id, space_id unique, base_version_id nullable, draft_revision int, schema_version int,
engine_version int, document_json, validation_status, validation_errors_json, origin_json,
updated_at`. `origin_json` records `{kind: template|prompt|manual, templateId?, prompt?, aiGenerated}`.

### `exploration_versions`

`id, user_id, space_id, version_number int, schema_version, engine_version, document_json,
summary_json, created_at`. Unique `(space_id, version_number)`; immutable (no update route).

### `exploration_states`

`id, user_id, space_id, version_id, state_revision int, runtime_state_json,
runtime_output_summary_json, engine_version, updated_at`. Unique `(space_id, version_id)`.

### `exploration_snapshots`

`id, user_id, space_id, version_id, version_number, name, note, runtime_state_json,
output_summary_json, engine_version, created_at`. Immutable.

### `exploration_events`

`id, user_id, space_id, version_id, client_event_id, event_type, payload_json, occurred_at`.
Unique `(user_id, client_event_id)`; index `(space_id, occurred_at)`. Retention 500/space.

### Lab assistant

- `exploration_assistant_sessions`: `id, user_id, space_id unique, created_at, updated_at`.
- `exploration_assistant_messages`: `id, session_id, user_id, role, content, status, error_code,
  tool_calls_json, client_message_id nullable, heartbeat_at nullable, created_at, completed_at`;
  unique `(session_id, client_message_id)`; same status vocabulary as Mentor
  (`complete|streaming|interrupted|failed`).
- `exploration_change_proposals`: `id, user_id, space_id, assistant_message_id, base_draft_revision,
  operations_json, status(pending|applied|rejected|stale), validation_json, created_at, applied_at`.
- `exploration_settings`: `id, user_id unique, preferred_credential_id nullable, updated_at`.
- `exploration_evidence`: `id, user_id, knowledge_node_id nullable, knowledge_title_snapshot,
  space_id nullable, space_title_snapshot, version_number, snapshot_id, snapshot_name,
  snapshot_summary_json, observation, conclusion, ai_assisted bool, provenance_json, created_at`.
  No FK to space/knowledge; never read by `mastery_by_node`.

## 4. Migrations

- `0017_provider_credentials`: DDL-only rename described in §3.1.2 (table, index, optional PG PK);
  no ciphertext/format/key-version rewrite; downgrade reverses names. Existing 0013/0014 history is
  untouched.
- `0018_exploration_lab`: create the exploration tables above with indexes/constraints; no data
  backfill (new tables start empty).
- Tests: upgrade/downgrade round-trip at both revisions; preflight/postflight row and ciphertext
  counts; column/index assertions; pre-rename ciphertext fixture; existing Mentor credential tests
  updated only for the table/model name, AAD behavior unchanged.

## 5. Declarative schema v1

The normative Phase 1 contract is
`docs/architecture/interactive-exploration-lab-phase1-contract.md`. It is frozen; this section
summarizes it and must not diverge. Changes to schema semantics require a contract revision and a
`schemaVersion`/`engineVersion` decision.

Top-level document (`schemaVersion: 1`, `engineVersion: 1`):

```json
{
  "schemaVersion": 1,
  "engineVersion": 1,
  "metadata": {"title": "", "summary": "", "domain": "general",
    "assumptions": [], "limitations": [], "sources": [], "sourceStatus": "none"},
  "parameters": [], "derivedVariables": [], "stateVariables": [],
  "scenes": [], "simulation": null
}
```

- Parameter: stable id, label, type `number|boolean|enum`, `defaultValue`, min/max/step, unit,
  description, options. Fields irrelevant to the chosen `type` are forbidden by the schema
  (per-field `not required` bans, not a single `allOf`), and enum defaults must be members of
  `options` (semantic check).
- Derived/state variables: stable id, label, unit, expression AST. State carries a literal
  `initial` (which determines its type) and an optional `update`; `update` must match the
  `initial` type. Parameter-dependent initial values are deferred.
- Expression AST: literal, declared-variable ref, unary `+|-|not`, binary `+ - * / pow`,
  comparisons, `and|or`, conditional, allowlisted functions
  `abs|min|max|sqrt|exp|ln|log10|sin|cos|tan|clamp`. No property access, indexing, loops,
  recursion, definitions, identifiers outside declarations, side effects. Radians.
- Simulation: fixed `dt`, literal initial state, explicit simultaneous update expressions,
  `maxSteps`. One step is atomic: all updates and the post-step derived values are computed
  against pre-step state before anything commits. Step 0 history is recorded on first successful
  computation and is never rewritten. Each `HistorySample` is
  `{stepIndex, time, parameters, state, derived}`. A legal parameter change that makes a step or
  derived value fail rejects the whole step (no state/step/history commit, parameter retained,
  status `calculation_error`); `calculation_error` blocks `step`/`play` but allows a new valid
  parameter or `reset` to recover.
- Components: `text`, `numeric_value`, `slider`, `toggle`, `select`, `formula`, `line_chart`,
  `scatter_plot`, `bar_chart`, `table`, 2D `diagram`. **No container components in v1**; scenes
  lay out their components with `layout: {type: stack}` or `{type: grid, columns, gap}` and a
  per-component `span` (1..columns). Bindings must reference declared ids; formulas bind only to
  derived variables. Markdown-lite only; no raw HTML/CSS.
- Chart sampling is contractual: `line_chart`/`scatter_plot` use a declared `x` sweep or step
  window with a bounded, evenly spaced sample count; step charts evaluate each series against the
  `HistorySample` snapshots (`parameters/state/derived`), not today's parameters. `precision`
  (default 2) is display-only.
- Units are display labels only: no dimensional analysis, conversion or compatibility checks in
  v1.
- Limits (v1 defaults, configurable constants): document ≤ 1 MiB (UTF-8 bytes); ≤ 20 scenes;
  ≤ 80 components; ≤ 50 variables; ≤ 200 AST nodes/expression; depth ≤ 20; ≤ 5,000 simulation
  steps; finite numbers only; bounded array sizes for charts/tables. String lengths count Unicode
  code points.
- JSON Schema `default` is annotation-only. Both Python and TypeScript apply the same explicit
  default-normalization step (§1.1 of the contract) after raw shape validation and return the
  normalized document; `null` is never replaced by a default (except absent `simulation` → `null`).
- Raw JSON is parsed strictly: duplicate object keys are rejected (`duplicate_key`) before any
  validation; malformed text is `invalid_json` at path `""`.
- Version preflight runs before JSON Schema: unsupported integral `schemaVersion`/`engineVersion`
  produce `unsupported_schema_version`/`unsupported_engine_version`; missing or non-integer
  values stay schema errors (`schemaVersion: true` is `invalid_type`).
- Validation returns stable codes + JSON Pointer paths, sorted by path then code, across layers:
  parse → version preflight → JSON Schema → semantic. Semantic codes include
  `unknown_variable`, `wrong_variable_kind`, `type_mismatch`, `unknown_component`,
  `invalid_component_config`, `missing_min_max`, `unknown_function`, `invalid_arity`,
  `dependency_cycle`, `simulation_missing`, `limit_exceeded`, `chart_budget_exceeded`,
  `invalid_binding`, `unknown_parameter`, `invalid_parameter_value`, `invalid_parameter_range`,
  `duplicate_id`, `invalid_id`, plus the type/range-specific codes in the contract. Runtime codes:
  `division_by_zero`, `domain_error`, `invalid_range`, `non_finite`, `step_limit`.

## 6. Runtime and persistence

- The Phase 1 contract in `docs/architecture/interactive-exploration-lab-phase1-contract.md` is
  normative for schema, AST, numeric, simulation, component and diagnostics semantics. It is
  frozen before implementation starts.
- TypeScript runtime lives in `frontend/src/runtime/exploration/`: strict raw JSON parsing,
  schema/shape validation, default normalization, semantic validation, allowlisted AST
  evaluation, simulation stepper, renderer bindings and golden-vector tests.
- Python lives in `backend/app/domain/exploration/`: strict raw JSON parsing, the same JSON
  Schema, the same normalization registry and the same semantic validation. Backend validates
  structure/bounds/references only; it does not reimplement numerics.
- Both sides load `fixtures/exploration/golden-vectors.json`; missing/unsupported fixture or
  runtime versions fail the suite.
- State autosave is debounced; writes carry `expectedRevision`; 409 → reload/reconcile.
- Publishing a version initializes state from defaults; previous version state remains isolated.
- Reload recomputes outputs from the immutable document + saved inputs; `engineVersion` mismatch
  shows an incompatibility state.
- Snapshots copy state/output; comparison requires equal schema+engine versions.
- `HistorySample` snapshots (`stepIndex, time, parameters, state, derived`) are the basis for step
  charts and for snapshot output summaries; they are never retroactively recomputed.

## 7. Authoring

1. Template or prompt.
2. Bounded generation request with schema + component catalog + limits.
3. AgentScope returns structured JSON (same shared adapter, separate generation service/prompt).
4. Backend validates; at most one constrained repair; diagnostics stored.
5. Draft persisted with `origin_json`; never auto-published; failure preserves prior draft/version.
6. User edits supported fields; preview uses the same runtime/validator.
7. Publish revalidates, creates an immutable version and bumps version number.

## 8. API (`/api/explorations`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/spaces?projectId=&status=&limit=` | Owned spaces |
| POST | `/spaces` | Create (`title, description, domainLabel, projectId?, knowledgeNodeIds?`) |
| GET | `/spaces/{id}` | Detail + links + active draft/version summary |
| PATCH | `/spaces/{id}` | Metadata/links/archive |
| DELETE | `/spaces/{id}` | Delete dependent Lab data; evidence stays |
| POST | `/spaces/{id}/draft/generate` | Prompt/template → draft |
| GET | `/spaces/{id}/draft` | Draft + diagnostics |
| PATCH | `/spaces/{id}/draft` | Edit with `expectedRevision` |
| POST | `/spaces/{id}/draft/validate` | Validate |
| POST | `/spaces/{id}/draft/publish` | Publish |
| POST | `/spaces/{id}/versions/{versionId}/restore-draft` | Restore as new draft |
| GET | `/spaces/{id}/versions` | Version list |
| GET/PUT | `/spaces/{id}/state?versionId=` | Read/autosave state |
| GET/POST | `/spaces/{id}/snapshots` | List/create |
| GET | `/spaces/{id}/snapshots/compare?left=&right=` | Compatibility + both snapshots |
| POST | `/spaces/{id}/events` | Batch semantic events |
| GET | `/spaces/{id}/assistant/messages` | Assistant history |
| POST | `/spaces/{id}/assistant/messages` | SSE turn |
| POST | `/spaces/{id}/assistant/interrupt` | Interrupt |
| POST | `/spaces/{id}/assistant/proposals/{proposalId}/apply` | Apply |
| POST | `/spaces/{id}/assistant/proposals/{proposalId}/reject` | Reject |
| POST | `/spaces/{id}/evidence` | Snapshot → evidence |
| GET/PUT | `/settings` | Lab preferred credential |

All responses camelCase via `Schema`; all routes use the identity resolver and ownership 404.
SSE reuses the Mentor frame shape (`message_start`, `text_delta`, `tool_start`, `tool_end`,
`message_end`, `error`, heartbeat) plus `proposal` for a created proposal.

Errors: `draft_revision_conflict`/`state_revision_conflict`/`lab_run_conflict`/
`lab_credential_required` (409), `invalid_exploration_schema`/`unsupported_expression`/
`runtime_limit_exceeded`/`incompatible_snapshot_versions` (422),
`lab_runtime_unavailable`/`lab_credential_unavailable` (503), plus existing
`not_found`/`invalid_input`.

## 9. Lab AI

- One assistant session per space (unique `space_id`), created lazily.
- Context: published document summary, assumptions/limitations, formulas, saved state/output
  summary, scene, aggregates + recent milestones (not raw firehose), requested snapshots,
  explicitly linked knowledge nodes only.
- Tools (server-injected user/space scope): `get_current_exploration`, `get_linked_knowledge`,
  `get_recent_exploration_activity`, `compare_exploration_snapshots`, and
  `propose_model_change` (creates a pending proposal only).
- Proposals: typed operations against draft revision; apply revalidates and returns updated draft;
  stale → `status=stale` + 409 `draft_revision_conflict`.
- Reliability: per-space lock, heartbeat, partial persistence, interrupt/finalize, stale recovery,
  complete-turn replay only. Single worker, same as Mentor.
- Credentials: `exploration_settings.preferred_credential_id`; resolve with ownership. Null
  preference → `lab_credential_required` (`not_configured`); dangling id → `lab_credential_required`
  (`preferred_missing`); decryption/provider failure → `lab_credential_unavailable`. No Fake
  fallback and no inheritance from Mentor's active credential.

## 10. Evidence

- User action selects a snapshot and an owned knowledge node.
- Persist a self-contained copy (titles/ids/version/summary/observation/conclusion/provenance,
  `ai_assisted`). AI summaries require confirmation.
- Display in knowledge node detail as auxiliary evidence with source labels.
- Never feed `mastery_by_node`; tests assert mastery is unchanged after create/delete.

## 11. Frontend

- Routes: `/lab` list, `/lab/:spaceId` workspace; mock experiment UI retired. Keep back/404 states.
- Data domain `explorations` added to `DATA_DOMAINS`; API-backed registration and
  Mock/Hybrid parity; no API→Mock fallback; per-domain SourceNotice.
- Hooks in `use-exploration-data.ts` with identity-aware keys; invalidation on space/draft/version/
  state/snapshot mutations.
- Workspace layout: top status/actions, left scenes, center safe canvas, right parameters + Lab AI,
  bottom run controls; narrow screens collapse to tabs.
- Runtime/validator under `src/runtime/exploration/` with golden vectors shared with backend tests.
- Authoring editor only edits supported fields; preview renders through the same safe renderer.

## 12. Conflicts with existing domains

| Area | Conflict | Resolution |
| --- | --- | --- |
| Mentor credentials | Vault table/service are Mentor-named | Prerequisite rename to `provider_credentials`; Mentor API/behavior unchanged |
| Mentor sessions/SSE | Draft suggests reuse | No reuse of sessions/context; share only low-level adapter; separate run registries |
| Assessment evidence | `EvidenceEntry` is assessment-only | New self-contained evidence table; mastery untouched |
| Project deletion | Deletes knowledge/assessments/tasks | Spaces/links use snapshots and no FK; space survives |
| Knowledge deletion | Node rows removed | Links keep title snapshots; dead ids render as plain text |
| Existing `/lab` | Mock experiments + placeholder spec/tasks 8.1–8.3 | Replace with spaces; remove placeholder and record handoff in `SUPERSESSION.md` |
| Data source | `experiments` domain is mock-only | New `explorations` domain; retire experiment UI from `/lab` |

## 13. Risks

1. Vault rename touches uncommitted Mentor code and migration tests; if it destabilizes Mentor,
   stop and keep the Mentor-named vault with a documented dependency until a dedicated refactor.
2. Two active OpenSpec changes define lab behavior; archiving order must reconcile the placeholder.
3. Python/TypeScript schema duplication can drift; golden vectors and a shared fixture file are the
   guard, not a codegen dependency.
4. Deterministic simulation, safe component rendering and bounded event ingestion are the highest
   correctness risks; they need the most tests.
5. Scope is large; implementation should land in increments (schema/runtime, persistence, UI,
   Lab AI, evidence) with independent verification and human acceptance per increment.
6. Single-worker assumptions for locks/heartbeat remain; multi-worker is out of scope.
7. Real-provider quality/cost remains unverified in deterministic CI.

## 14. Verification (design phase)

- `openspec validate interactive-exploration-lab --strict`
- `openspec validate --all --strict`
- Read-only audit only: no business code, dependencies, migrations, AgentScope changes or commits.

## 15. Module boundary matrix

| Module | Owns | May depend on | Must not depend on |
| --- | --- | --- | --- |
| AgentScope Runtime (upstream) | Agent loop, model/tool orchestration | upstream only | OpenTutor tables, identity, product state |
| Shared AgentScope adapter (`app/agentscope_runtime/adapter.py`) | credential → model, Agent/Toolkit, event mapping, cancellation | AgentScope, injected provider payload | Mentor/Lab services, exploration tables |
| Mentor Runtime | Mentor sessions/messages, prompt, tools, run registry, SSE | shared adapter, `ProviderCredentialService`, learning read services | Lab sessions/proposals/state |
| Lab AI Runtime | Lab sessions/messages, prompt, tools, proposals, run registry | shared adapter, `ProviderCredentialService`, Lab context/tools | Mentor sessions/prompt/run registry |
| Provider Credentials | encrypted vault, ownership, active/passive lookup, metadata | DB, `SecretBox`, existing `ApiError` contract | Mentor, Lab, AgentScope, FastAPI routers/schemas |
| Exploration Schema (Python) | structural validation, stable codes, limits, references | stdlib/existing validation libs | TypeScript evaluator, AgentScope, DB |
| Expression AST | node contract, allowlist, limits | none at execution time | backend numeric execution |
| Experiment Runtime (TypeScript) | parser-free validation, evaluator, simulation, renderer bindings | schema/AST, browser read-only DOM | AgentScope, network, filesystem, backend DB |
| Exploration Persistence | spaces/drafts/versions/states/snapshots/events/assistant/proposals/settings/evidence | DB, identity, `ProviderCredentialService` | Mentor tables, assessment mastery |
| Exploration Evidence | self-contained evidence records/display | DB, identity, ownership checks | `mastery_by_node`, assessments, `EvidenceEntry` |

Rules:

1. **Only shared infrastructure:** Mentor and Lab share `ProviderCredentialService`, the low-level
   AgentScope adapter, identity/error/schema/DB conventions. They do not share sessions, messages,
   prompts, tools, contexts, run registries or project scope.
2. **AgentScope is not the experiment runtime.** Lab experiment execution is fully independent of
   AgentScope; an AgentScope outage must not block editing, validating, simulating, rendering or
   snapshotting an exploration.
3. **The adapter extraction is a move, not a new abstraction.** Mentor adapter/SSE/interrupt/error
   tests must pass unchanged; if the move cannot be behavior-neutral, use a Lab-local adapter and
   record the fallback instead of degrading Mentor.
4. **Identity and ownership** are resolved by the existing backend identity dependency; Lab AI
   tool closures inject user/space scope; the model never supplies another user's ids.

## 16. Shared golden vectors (Python ↔ TypeScript)

Single source of truth: `fixtures/exploration/golden-vectors.json` (no code generation). Both
`backend/tests/test_exploration_golden_vectors.py` and the frontend runtime test suite load the
same file; the fixture is reviewed like code.

- Top-level: `fixtureVersion`, `schemaVersion`, `engineVersion`.
- Categories:
  - valid documents (structure + limits), including the three reference documents under
    `fixtures/exploration/documents/`;
  - `normalization` cases: raw input → exact normalized document, covering every row of the
    contract's §1.1 default registry;
  - invalid documents with exact stable code and JSON Pointer path, including wrong types,
    unknown keys, duplicate/invalid ids, missing references, dangerous identifiers, arity/domain,
    depth/node limits, non-finite values, chart budgets, grid span, state type mismatch,
    parameter field exclusivity, version preflight, Unicode code-point length boundaries;
  - `rawJson` cases: duplicate keys and malformed text through the strict parser;
  - `diagnostics` cases: full sorted diagnostic list across layers (path, then code);
  - AST evaluation values and evaluation errors (division by zero, non-finite);
  - bounded simulation sequences, including simultaneous updates, step-0 history, parameter
    snapshots in `HistorySample`, `calculation_error` step rejection/recovery and reset
    reinitialization;
  - binding/reference errors and component catalog errors.
- Numeric rules: JSON numbers only; expected floats carry an explicit tolerance (default `1e-9`);
  non-finite outcomes are represented as expected errors, never as numbers; no locale-dependent
  formatting. Cross-engine comparison is tolerance-based; byte-identical output is promised only
  for the same engine/build.
- Both suites fail if the fixture's `schemaVersion`/`engineVersion` does not match the runtime
  version. Changing a vector requires a `fixtureVersion` bump and a note in the change.
- Backend validates structure/bounds/references; it does not reimplement numeric evaluation. The
  vectors lock the TypeScript evaluator against the schema's documented semantics.
- Fixture files are test-only; they must not become browser runtime imports.

## 17. AST safety, version immutability and evidence isolation

**AST safety.** The AST is JSON data validated by a hand-written recursive validator/evaluator.
There is no `eval`, `new Function`, `with`, template execution, property access, indexing,
prototype access or dynamic identifier lookup. Identifiers resolve only against declared
parameters/variables; dangerous names (`__proto__`, `constructor`, `prototype`, `globalThis`,
`this`, `eval`, `Function`, `require`, `import`) are rejected as undeclared/unsupported. Depth,
node count, variable count, array sizes and simulation steps are checked before and during
evaluation; division by zero and non-finite results are explicit calculation errors, never
silently replaced by zero.

**Version immutability.** Published `exploration_versions` have no update/delete route. Publishing
copies the validated draft into a new row with a monotonic `version_number`; changing the draft
never changes a published row. Restoring creates a new draft; it does not mutate history. Space
deletion may remove dependent rows, but it never edits a version's content.

**Evidence isolation.** `exploration_evidence` is a self-contained copy. It does not join
assessments or `EvidenceEntry`, is never read by `mastery_by_node`, and remains readable after the
source space or knowledge node is deleted. Only the user can create it; AI cannot.

## 18. Supersession and archive order

- **Removed:** `openspec/changes/product-workspace-foundation/specs/learning-lab/spec.md` and its
  tasks 8.1–8.3. A handoff is recorded in
  `openspec/changes/product-workspace-foundation/SUPERSESSION.md`.
- **Retained:** `product-workspace-foundation` keeps navigation, projects, resources, knowledge,
  mentor workspace, settings and data-foundation requirements. The `/lab` navigation entry and its
  current mock route remain shell fixtures until this change replaces them; the old change must not
  define experiment list/detail behavior.
- **Single authority:** `interactive-exploration-lab` is the only capability that defines `/lab`,
  exploration spaces, the workspace, the experiment runtime, Lab AI, snapshots and exploration
  evidence. No `learning-lab` main spec is created.
- **Archive order:**
  1. `mentor-credentials-multi` is the baseline multi-credential change; after its human
     acceptance, archive it so the `mentor-credentials` main spec reflects current behavior.
  2. `product-workspace-foundation` may archive when its remaining tasks are complete; it has no
     lab capability and therefore no dependency on this change.
  3. `interactive-exploration-lab` archives only after implementation acceptance; the credential
     rename is an internal refactor of the existing `mentor-credentials` capability, not a new
     main spec.
- **Do not archive** other unfinished changes or remove their unrelated capabilities. Do not
  restore the removed placeholder.

## 19. Phase 1 contract status and implementation increments

- `docs/architecture/interactive-exploration-lab-phase1-contract.md` was frozen on 2026-11-26
  after the final review fixes (history sample context, step atomicity including derived values,
  calculation-error lifecycle, strict duplicate-key parsing, diagnostic precedence/mapping/order,
  Unicode code-point lengths, version integer rules, cross-engine branch caveat).
- Phase 1 is implemented in increments. Increment 1 is limited to:
  machine-readable Schema v1, shared golden vectors, Python and TypeScript document types with
  identical default normalization, structural and semantic validators, stable diagnostics with
  JSON Pointer, and strict raw JSON input validation.
- Not part of increment 1: AST numeric evaluator, simulation, component rendering, Lab AI,
  persistence/API, migrations, AgentScope changes, Mentor behavior changes and credential
  migration. Those remain later increments and keep their own acceptance gates.
- A contract change after freeze requires a documented reason, a fixture/version decision and an
  update to this design; silent drift between the contract, validators and fixtures is a defect.

Increment 1 status (2026-11-26): **implemented and verified**.

- Python: `app/domain/exploration/` (types, strict raw JSON, normalization, JSON Schema +
  semantic validator, diagnostics) with `tests/test_exploration_schema.py`.
- TypeScript: `src/runtime/exploration/` (types, strict raw JSON via `jsonc-parser`, normalization,
  Ajv 2020-12 + discriminator + semantic validator) with `validator.test.ts`.
- Shared fixtures: `fixtures/exploration/` (schema, three documents, golden vectors).
- Verified: backend `pytest` full suite, Ruff/format/mypy; frontend full Vitest suite, ESLint,
  typecheck and production build; OpenSpec targeted + full strict validation all pass.
- Not yet implemented at 2A: AST evaluator, simulation, component rendering, preview host,
  persistence, API, Lab AI, migrations and AgentScope changes (increment 2B onward).

Increment 2B-1 status (2026-11-26): **implemented and verified**.

- `frontend/src/runtime/exploration/evaluator.ts` evaluates every allowed AST node/operator/
  function with contract numeric errors, short-circuit semantics, depth/node limits and unified
  diagnostics; no `eval`/`Function`/dynamic property access.
- Shared `expression-spec.ts` (function arities + child traversal) and `limits.ts` remove
  validator/evaluator drift; declared `dt` is rejected by both validators.
- `golden-vectors.json` `fixtureVersion` 2 adds 55 expression vectors with error paths.
- Verified: evaluator 66 tests, validator 60 tests, frontend 729 tests, backend 517 tests,
  ESLint/typecheck/build, Ruff/format/mypy, OpenSpec strict validation.
- Not yet implemented after 2B-1: Simulation Runtime, HistorySample/calculation-error lifecycle,
  component rendering and preview host (2B-2 onward).

Increment 2B-2 status (2026-11-26): **implemented and verified**.

- `frontend/src/runtime/exploration/simulation.ts` provides deterministic initialization
  (dependency-ordered derived values), atomic simultaneous `step`, `play`/`pause` batching,
  `reset`, parameter updates, 500-sample `HistorySample` history and the frozen
  `calculation_error` / `step_limit` lifecycles. No clocks, randomness or environment input
  affect computed values.
- `golden-vectors.json` `fixtureVersion` 3 adds 12 simulation vectors covering multi-step
  physics, parameter snapshots, initial/parameter/step failure recovery, simultaneous updates,
  reset semantics, pre-step derived updates, invalid parameter rejection and limits.
- Verified: simulation 31 tests, frontend 760 tests, ESLint/typecheck/build, and unchanged
  backend 517 tests + Ruff/format/mypy; OpenSpec strict validation.
- Not yet implemented after 2B-2: component registry/renderer and preview host (2B-3/2B-4).

Increment 2B-3 status (2026-11-26): **implemented and verified**.

- `frontend/src/components/exploration/` provides one controlled registry for all 10 v1 component
  types, scene stack/grid layout + span, Markdown-lite text, native parameter controls, semantic
  tables and deterministic SVG line/scatter/bar charts.
- Chart data comes from Runtime projection/sample APIs: parameter sweeps recompute derived values
  in isolation, step charts evaluate each HistorySample snapshot, and runtime values are never
  mutated by rendering. No dynamic HTML/CSS/JS, no full Markdown/Mermaid pipeline, no container
  components.
- `simulation.ts` exposes `hasVariable`, `getVariableValue` and projection/context evaluation so
  UI does not duplicate variable semantics.
- Verified: frontend 799 tests (45 files), ESLint/typecheck/build; unchanged backend 517 tests +
  Ruff/format/mypy; OpenSpec strict validation.
- Not yet implemented after 2B-3: the development preview host and the three end-to-end
  interactive experiments (2B-4).

Increment 2B-4 status (2026-11-26): **implemented and verified**.

- `/dev/exploration` is a development-only route (excluded from production builds) that loads the
  three shared fixture documents by selector, validates them, creates one Runtime per experiment
  and renders through the same registry. It adds step/play/pause/reset controls, runtime status,
  assumptions/limitations/source status, and a responsive single-column layout.
- The preview uses `maxStepsPerFrame: 2` so play/pause is observable; this is within the contract's
  ≤50 limit and does not change step semantics.
- Playwright covers mathematics parameter/chart coupling, physics step/play/pause/reset, play to
  `step_limit`, biology assumptions and output updates, narrow-viewport overflow, zero console
  errors and zero `/api` / AgentScope requests.
- Verified: frontend 803+ tests, ESLint/typecheck/build (dev preview absent from `dist`), backend
  517 tests + Ruff/format/mypy, OpenSpec strict validation, Playwright 5 passed.
