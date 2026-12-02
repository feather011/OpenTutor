# Proposal: Interactive Exploration Lab

## Why

OpenTutor already has learning projects, knowledge structures, assessments, evidence and an
AI Mentor. Learners still lack a place to manipulate a model, observe deterministic outcomes,
compare conditions, and ask questions grounded in a live experiment.

Chat explanations are passive; hard-coded simulations are hard to extend; unrestricted
AI-generated pages are unsafe and unverifiable. The lab needs a constrained, versioned
exploration workspace with a deterministic browser Runtime and a separate Lab AI.

## What Changes

- Add private **exploration spaces**, optionally linked to one project and several knowledge
  nodes; links keep title snapshots and never cascade-delete the space.
- Add a versioned declarative JSON document plus a restricted expression AST and a deterministic
  TypeScript browser Runtime. No arbitrary JS/Python/HTML/CSS, DOM, network or filesystem access.
- Add prompt/template authoring, draft editing, validation, preview, immutable publishing and
  restore-to-draft.
- Persist per-version state with optimistic concurrency, immutable snapshots, comparisons and
  bounded semantic events.
- Add an independent Lab assistant (own sessions/messages/proposals) using AgentScope and the
  shared account credential vault; proposals only change drafts after explicit user confirmation.
- Allow a user-confirmed snapshot to become self-contained auxiliary learning evidence. It never
  enters the assessment-derived mastery calculation.
- Platformize the credential vault as a prerequisite: `mentor_credentials` →
  `provider_credentials`, `MentorCredentialService` → `ProviderCredentialService`, while keeping
  the existing `/api/mentor/credentials` API, active behavior and AES-256-GCM AAD/ciphertext
  compatible. Mentor and Lab become consumers; Lab stores its own preferred credential and never
  inherits Mentor's active credential.
- Reuse AgentScope through one shared low-level adapter extracted test-first from
  `app/mentor/agentscope_runtime.py`; Mentor and Lab keep separate services, prompts, sessions and
  tools. No generic multi-runtime abstraction.

## Capabilities

### New Capabilities

- `interactive-exploration-lab`: private exploration spaces, declarative schema, deterministic
  browser Runtime, versioning/state/snapshots/events, Lab AI/proposals, Lab credential preference,
  and auxiliary exploration evidence.

### Prerequisite (no new capability)

- Provider credential platformization is a behavior-preserving refactor of the existing
  `mentor-credentials` capability. It does not add a second credential main spec; the existing
  Mentor credential capability remains the product contract while its implementation moves to the
  platform service.

## Supersession

`openspec/changes/product-workspace-foundation/` previously contained a placeholder
`learning-lab` spec and unimplemented tasks 8.1–8.3. This design round removes that spec and those
tasks, and records the handoff in
`openspec/changes/product-workspace-foundation/SUPERSESSION.md`. The old change keeps its
navigation entry and other product requirements; it must not define `/lab` behavior or experiment
list/detail. `interactive-exploration-lab` is the only lab capability. No `learning-lab` main spec
may be created. Archive order is defined in the design (§18); no unfinished change is archived by
this proposal.

## Out of Scope

Arbitrary code or sandbox execution, 3D/VR, collaboration/sharing, research-grade solvers,
long-term Lab memory, automated mastery inference, and automatic external-source generation.
No other chat, Mentor, assessment or project behavior is redesigned.

## Acceptance

A learner can create math, physics and biology explorations, edit and publish them, manipulate
parameters, run bounded simulations, save/compare snapshots, ask Lab AI questions grounded in the
current state, and explicitly attach a snapshot to a knowledge node as auxiliary evidence — with
account isolation and without changing mastery. Credential migration preserves every existing
ciphertext, the Mentor credential API behaves unchanged, and deleting the Lab preference asks the
user to choose again instead of falling back to Mentor.
