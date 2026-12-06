# Tasks

> **Cancelled on 2026-12-03 by product decision.** The remaining implementation tasks are intentionally not pursued. This change and its frozen contract are retained as historical design records; checked runtime groundwork is not a delivered Lab product. Reopen only through a new explicit product decision.

> Design accepted and the Phase 1 contract frozen. Implementation proceeds in independently
> verifiable increments; only increment 2A is authorized so far. No migration, API, AgentScope
> change or Mentor behavior change is part of increment 2A.

## 0. Design and acceptance

- [x] 0.1 Audit workspace, Git status, OpenSpec specs/changes and migration head (0014).
- [x] 0.2 Audit Mentor runtime/credential/SSE, knowledge, evidence, project deletion, frontend data source.
- [x] 0.3 Reconcile draft names, tables, migrations, API prefix and conflicts with existing domains.
- [x] 0.4 Write proposal/design/spec/tasks and run targeted + full strict validation.
- [x] 0.5 Human architecture acceptance of this design.
- [x] 0.6 Apply the final contract review fixes (history sample context, step atomicity, calculation-error lifecycle, duplicate keys, diagnostic mapping/order, Unicode/version semantics, cross-engine caveat).
- [x] 0.7 Freeze `docs/architecture/interactive-exploration-lab-phase1-contract.md` after `openspec validate --strict` passes for this change and for all changes.

## 1. Prerequisite: shared credential vault

- [ ] 1.1 Rename `mentor_credentials` → `provider_credentials` and its index (migration 0015); keep ciphertext/AAD unchanged.
- [ ] 1.2 Rename model/service to `ProviderCredentialService`; keep `/api/mentor/credentials` contracts and behavior; add ownership-checked `load_by_id`.
- [ ] 1.3 Run existing Mentor credential/multi-credential/migration tests; no behavior change allowed.
- [ ] 1.4 If the rename destabilizes Mentor, stop and keep the Mentor-named vault; record the dependency risk instead of degrading Mentor.
- [ ] 1.5 Add migration preflight/postflight assertions (row count, non-null ciphertext, one-active invariant) and SQLite/PostgreSQL upgrade-downgrade round-trips.
- [ ] 1.6 Add a pre-rename ciphertext fixture; prove it decrypts through the new service with the unchanged `mentor-credential` AAD prefix; add a wrong-prefix negative test.
- [ ] 1.7 Map neutral domain errors to Mentor legacy codes; add the Lab preference matrix (null/dangling/inactive/deleted/unavailable) and no-fallback tests.

## 2. Schema and deterministic runtime

### 2A. Increment 1 — schema, normalization, validation

- [x] 2.1 Publish the machine-readable JSON Schema v1 at `fixtures/exploration/schema/v1.json`, generated from / checked against contract §2.
- [x] 2.2 Add `fixtures/exploration/documents/` with the mathematics, physics and biology reference documents; all three pass both validators.
- [x] 2.3 Add `fixtures/exploration/golden-vectors.json` (`fixtureVersion`, `schemaVersion`, `engineVersion`) with `documents`, `normalization`, `invalidDocuments`, `rawJson` and `diagnostics` categories; both suites fail on version mismatch.
- [x] 2.4 Implement Python document types and default normalization exactly matching contract §1.1 (absent-only defaults, `null` preserved, registry complete).
- [x] 2.5 Implement TypeScript document types and default normalization matching the same registry; parity is enforced by the same fixture.
- [x] 2.6 Implement the Python structural (JSON Schema 2020-12) and semantic validator with stable codes, JSON Pointer paths and path/code sorting.
- [x] 2.7 Implement the TypeScript structural and semantic validator with identical codes, paths and ordering.
- [x] 2.8 Implement strict raw JSON parsing on both sides: duplicate keys → `duplicate_key` (path `""`, `details.key`), malformed text → `invalid_json`; no later value silently wins.
- [x] 2.9 Add boundary/security vectors: unknown/duplicate ids, dangerous identifiers, property/index access, depth/node/array limits, Unicode code-point lengths, boolean/float versions, diagnostic mapping (`maxLength` vs `limit_exceeded`).
- [x] 2.10 Wire both test suites to the shared fixtures and document the commands in `fixtures/exploration/README.md` and `docs/engineering/testing.md`.

### 2B. Later increments — runtime and rendering

- [x] 2.11 Implement the allowlisted AST evaluator with security, numeric and error vectors.
- [x] 2.12 Implement bounded simultaneous-step simulation with `step/play/pause/reset`, `HistorySample` context, step atomicity and `calculation_error` recovery.
- [x] 2.13 Implement the safe component registry/renderer and binding validation; no HTML/CSS/JS.
- [x] 2.14 Validate math, physics and biology templates end-to-end, including assumptions/limitations/units/source status.
- [x] 2.15 Add the development-only `/dev/exploration` preview and prove the TypeScript runtime is independent of AgentScope.

## 3. Persistence and space lifecycle

- [ ] 3.1 Add exploration tables/migration 0016 (spaces, links, drafts, versions, states, snapshots, events, assistant, proposals, settings, evidence).
- [ ] 3.2 Implement space CRUD, archive, ownership and deletion with explicit dependent cleanup.
- [ ] 3.3 Implement project/knowledge link validation and title snapshots; deletion leaves readable labels.
- [ ] 3.4 Implement draft persistence with revision checks and immutable versions/restore-to-draft.
- [ ] 3.5 Implement per-version state with `expectedRevision` and reload semantics.
- [ ] 3.6 Implement snapshots and compatibility-aware comparison (no false deltas).
- [ ] 3.7 Implement bounded idempotent event ingestion (500/space) and aggregate summaries.
- [ ] 3.8 Add backend tests and migration upgrade/downgrade tests.
- [ ] 3.9 Prove published versions are immutable: no update/delete route, draft edits do not change published content, restore creates a new draft.

## 4. Authoring

- [ ] 4.1 Maintain templates (math/physics/biology) with provenance metadata.
- [ ] 4.2 Add bounded prompt generation through the shared AgentScope adapter, with structured output and one constrained repair.
- [ ] 4.3 Add draft edit/validate/publish APIs; invalid drafts cannot publish; publish never auto-runs.
- [ ] 4.4 Add restore-to-draft and version list.
- [ ] 4.5 Add frontend authoring UI, diagnostics panel and preview using the same runtime.

## 5. Workspace UI

- [ ] 5.1 `/lab` space list/create/detail/archive/delete; retire the mock experiment UI.
- [ ] 5.2 Workspace layout: scenes, safe canvas, parameter controls, run controls, status/version/publish.
- [ ] 5.3 Autosave, reload restoration, conflict reconciliation, snapshot save/compare.
- [ ] 5.4 Loading/empty/error/credential-required/unsupported-engine/incompatible states; no API→Mock fallback.
- [ ] 5.5 Responsive tabs for narrow screens and accessible labels.

## 6. Lab AI

- [ ] 6.1 Extract the shared low-level AgentScope adapter test-first; Mentor tests unchanged; no generic runtime abstraction.
- [ ] 6.2 Add Lab sessions/messages independent from Mentor, with complete-turn replay and no AgentState persistence.
- [ ] 6.3 Add bounded Lab context and read-only tools (current exploration, linked knowledge, recent activity, snapshot comparison).
- [ ] 6.4 Add `propose_model_change` and proposal persistence tied to the draft revision.
- [ ] 6.5 Add apply/reject with revalidation; stale proposals are never applied.
- [ ] 6.6 Add per-space run lock, streaming, interrupt, partial persistence, heartbeat and stale recovery.
- [ ] 6.7 Add Lab credential preference independent from Mentor: `not_configured` and `preferred_missing` states, inactive-but-owned credentials allowed, no silent fallback to Mentor active or Fake.
- [ ] 6.8 Add a deterministic Fake Lab runtime for tests; keep real-provider smoke tests separate.

## 7. Learning evidence

- [ ] 7.1 Add explicit snapshot-to-evidence flow with knowledge ownership validation.
- [ ] 7.2 Persist self-contained provenance and user observation/conclusion; mark AI-assisted summaries.
- [ ] 7.3 Display auxiliary evidence on knowledge nodes with source labels.
- [ ] 7.4 Prove mastery is unchanged by exploration evidence; evidence survives space deletion.
- [ ] 7.5 Prove evidence is never joined/projected into `mastery_by_node` and is distinct from assessment `EvidenceEntry`; assert mastery before/after create/update/delete.

## 8. Integration and acceptance

- [ ] 8.1 Add frontend `explorations` domain dispatch, Mock/Hybrid parity and identity-aware query keys.
- [ ] 8.2 Ensure API failures never silently fall back to Mock.
- [ ] 8.3 Add unit, integration, component and browser E2E tests (math/physics/biology, authoring, publish, reload, snapshots, Lab AI, proposals, evidence, isolation).
- [ ] 8.4 Run backend static checks/tests/migrations and frontend lint/typecheck/build/tests/E2E.
- [x] 8.5 Reconcile the `product-workspace-foundation` learning-lab placeholder: the spec and tasks 8.1–8.3 are removed; `SUPERSESSION.md` records the handoff and archive order. No `learning-lab` main spec will be created.
- [ ] 8.6 Human acceptance of the implemented increments; update architecture/README/GLOSSARY/testing docs.
- [ ] 8.7 Do not commit, push, merge, or alter unrelated working-tree changes without explicit authorization.
- [x] 8.8 Design-closeout validation: `openspec validate interactive-exploration-lab --strict` and `openspec validate --all --strict` both exit 0; update `.scratch/interactive-exploration-lab/design-review.md` with evidence.
