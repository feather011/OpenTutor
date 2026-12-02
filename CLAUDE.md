# OpenTutor

## Agent Skills

### Issue Tracker

Issues are local Markdown files under `.scratch/<feature-slug>/`.

See `docs/agents/issue-tracker.md`.

### Domain Documentation

Single-context documentation is maintained in:

- `GLOSSARY.md`
- `docs/adr/`

See `docs/agents/domain.md`.

---

# OpenTutor — Project Instructions

## 1. Project Identity

OpenTutor is an AI-native Personal Learning Workspace.

Its core value is helping users genuinely learn and master knowledge, not merely providing a conversational interface.

### Product Philosophy

- AI acts as a long-term learning mentor.
- The workspace organizes learning activities and resources.
- Learning progress is based on observable evidence.
- The system should support different academic and professional domains.
- Chat is an interaction method, not the entire product.

### Product Capabilities

The product is intended to support:

- Learning projects and goals.
- Learning resources and textbooks.
- Knowledge structures and relationships.
- Personalized learning tasks.
- Assessment and practice.
- Learner evidence and progress.
- Interactive learning experiences.

Do not implement all future capabilities prematurely.

Prioritize a small number of complete, verifiable learning workflows.

## 2. Technical Foundation

AgentScope is the current Agent Runtime foundation.

Before modifying or extending it:

1. Inspect the actual installed version and commit.
2. Read relevant source code and public interfaces.
3. Understand existing service, storage, session and tool architecture.
4. Prefer documented extension interfaces.
5. Avoid modifying upstream Runtime unnecessarily.

Do not assume documentation accurately describes the currently installed version.

The architecture should preserve the possibility of replacing AgentScope with another Agent Runtime in the future.

Keep product-domain logic independent of AgentScope-specific APIs where reasonably possible.

### Technology Decisions

- Inspect the actual repository before assuming a technology or implementation exists.
- Prefer existing infrastructure when it adequately solves the problem.
- Do not introduce dependencies or services without a concrete reason.
- Distinguish implemented capabilities from planned architecture.

## 3. Core Architecture Principles

### 3.1 Domain Separation

Separate the following concerns:

- Learning Domain
- Agent Runtime Integration
- Resource Processing
- Retrieval and Knowledge Services
- Assessment and Evaluation
- Frontend Presentation

Do not put all business logic inside Agent Tools or Agent prompts.

Agent Runtime should execute tasks and provide reasoning capabilities. It should not own the authoritative state of the learning product.

### 3.2 Learning Project

LearningProject is a long-lived business entity.

It must not be treated as equivalent to an Agent Session or Thread.

A Learning Project may contain:

- Multiple learning resources.
- Multiple learning sessions.
- Knowledge nodes and relationships.
- Learning tasks.
- Assessments and attempts.
- Learner evidence.

Multiple Agent Sessions may belong to the same Learning Project.

### 3.3 Learner Model

Learner state must be represented through structured, persistent business data.

Do not treat Agent Memory, conversation history, or LLM-generated summaries as authoritative learner state.

Mastery estimates should be supported by observable evidence.

Do not mark knowledge as mastered merely because an Agent claims that the user understands it.

### 3.4 Knowledge Model

Knowledge structures should support:

- Chapters and sections.
- Knowledge nodes.
- Prerequisite relationships.
- Resource references.
- Learning objectives.

Avoid building an unnecessarily complex knowledge graph before concrete product requirements justify it.

### 3.5 Assessment

Separate question generation, answer evaluation, feedback generation and mastery updates.

Use deterministic evaluation wherever possible, especially when answers have objectively verifiable results.

LLMs may assist with explanations and open-ended evaluation, but uncertainty must be explicit.

### 3.6 Resource Traceability

Learning resources must preserve source information.

For document-based learning:

- Preserve original document identity.
- Preserve chapter and section information.
- Preserve page references when available.
- Distinguish actual source references from model-generated claims.

Never fabricate page numbers or citations.

## 4. Identity, Authentication and Data Isolation

### 4.1 Identity Authority

Session-based authentication is the primary identity mechanism.

The backend is responsible for resolving the authenticated user identity.

Do not trust user identity supplied through:

- Request body fields.
- Arbitrary query parameters.
- Unverified frontend state.
- Agent-provided context.

The frontend must obtain its authenticated identity from the centralized authentication/session layer.

Do not introduce independent identity sources across different API modules.

### 4.2 Backend Identity Boundary

`backend/app/core/identity.py` is the centralized identity resolution boundary.

New business endpoints should use the established identity dependency mechanism.

Identity validation and user ownership checks must remain consistent across endpoints.

AgentScope integration requires special attention:

- AgentScope currently has its own identity handling.
- Its identity mechanism must not become an independent authority for OpenTutor business data.
- Future integration must account for mounted ASGI applications, middleware boundaries and endpoints that receive identity through route parameters.
- Dependency overrides alone must not be assumed to cover every identity path.
- Identity must be normalized and validated at the integration boundary before accessing OpenTutor user-owned data.

Keep Agent Runtime identity and OpenTutor business identity conceptually separate.

### 4.3 Data Isolation

All user-owned business data must be scoped to the authenticated user.

Queries and mutations must enforce ownership at the data access boundary.

Do not rely solely on frontend filtering or hidden UI elements.

Unauthorized access to another user's resources must not reveal their existence or sensitive information.

### 4.4 Session Security

Preserve the established authentication properties:

- Passwords are stored as salted password hashes.
- Raw session tokens are not stored in the database.
- Session tokens are persisted as cryptographic digests.
- Session cookies use appropriate security attributes.
- Logout revokes the server-side session.
- Expired and revoked sessions are rejected.

Do not weaken these properties for development convenience.

Development authentication modes must remain explicitly separated from production authentication.

Never expose the development identity mechanism as production authentication.

### 4.5 Frontend Identity and Cache

Authentication state must have a single authoritative source.

User-specific cached data must not leak across identity changes.

Query keys and cache invalidation must account for the current user identity.

On identity changes, invalidate or clear affected user-specific queries before displaying data belonging to the new identity.

## 5. Data Source and API Contracts

OpenTutor supports Mock, API and Hybrid data source modes.

These modes have different responsibilities and must remain distinguishable.

### 5.1 Mock Mode

Mock mode provides local demonstration and development data.

It must be usable without a running backend or an authenticated session.

Mock data must be clearly understood as demonstration data, not real user records or verified learning evidence.

### 5.2 API Mode

API mode uses real backend services.

It must not silently fall back to Mock when an API request fails or when an endpoint is not implemented.

Distinguish:

- Endpoint not implemented.
- Request failed.
- Authentication required.
- Resource not found.
- Valid empty result.

These states have different meanings and should produce appropriate UI behavior.

### 5.3 Hybrid Mode

Hybrid mode selects data sources by domain.

A page may contain data from different sources, so source availability must be evaluated per domain rather than per page.

Mock data and backend data must not be treated as interchangeable.

In particular:

- IDs from different data sources must not be assumed to correspond.
- An unavailable domain must not produce misleading empty-state conclusions.
- Missing data must not be represented as a measured zero.
- Source notices must accurately identify where displayed information comes from.

### 5.4 API Contracts

Frontend and backend contracts should remain consistent.

Changes involving shared domain models, validation rules, error semantics or persistence behavior must consider both sides.

Do not hide API failures by returning fabricated default values.

Do not treat a successful HTTP response as proof that the business operation succeeded.

## 6. Product Development Principles

Prioritize complete user workflows over isolated features.

For every significant feature, clarify:

- Which user problem does it solve?
- What does the user actually do?
- What does the system produce?
- What state is persisted?
- How can success be verified?
- What happens when something fails?

Prefer small, independently verifiable increments.

Do not build features merely because they are technically interesting.

Avoid premature development of:

- Complex multi-agent teaching teams.
- Large-scale knowledge graph engines.
- Fully automated course generation.
- Complicated learner psychological profiles.
- Generic workflow builders.
- Unnecessary infrastructure.

Interactive learning experiences are a potential product capability, not the sole product direction.

## 7. Technology and Dependency Rules

Before adding a new dependency or service:

1. Inspect existing capabilities.
2. Check whether the current architecture already provides it.
3. Evaluate maintenance and operational costs.
4. Explain why the addition is necessary.

Prefer:

- Clear interfaces.
- Explicit data ownership.
- Modular services.
- Reliable persistence.
- Observable execution.
- Simple deployment.

Do not introduce technologies based solely on popularity.

Do not assume a database, frontend framework or storage provider without checking the actual repository.

Database-specific behavior must be verified against the actual target database.

Passing SQLite tests does not establish PostgreSQL compatibility.

## 8. Development Workflow

Choose the development process according to the actual scope and risk of the task.

Do not impose unnecessary planning or documentation overhead on small changes.

### 8.1 Small Changes

For minor UI changes, simple fixes and small adjustments:

- Inspect relevant code.
- Implement directly.
- Run relevant checks.
- Review the diff.

Do not create unnecessary OpenSpec changes.

### 8.2 Medium Changes

For ordinary features and module extensions:

- Inspect existing architecture.
- Create a concise implementation plan.
- Identify affected components.
- Implement incrementally.
- Test and review.

Use existing project documentation and specifications rather than creating duplicates.

### 8.3 Major Changes

For new domains, data models, cross-module features and architectural modifications:

1. Explore requirements and existing code.
2. Use OpenSpec to define the change.
3. Define requirements and acceptance criteria.
4. Design data models and interfaces.
5. Review important architectural decisions.
6. Implement in verifiable increments.
7. Verify acceptance criteria.
8. Archive completed OpenSpec changes in the correct dependency order.

A change is complete only when all four hold:

- `tasks.md` has no unfinished item unless it carries an explicit handover record.
- `.scratch/<change>/verification-log.md` records the commands actually executed and their results.
- The related code is committed.
- The change is archived and `openspec validate --all --strict` passes.

Keep at most two unarchived changes in progress. Do not start a new change until the existing ones are archived or explicitly handed over.

OpenSpec is the source of truth for substantial change specifications.

Do not maintain a duplicate specification system.

### 8.4 Engineering Judgment

The Agent should use engineering judgment when choosing implementation details.

These instructions define architectural boundaries and expected outcomes, not mandatory implementation sequences.

When a better implementation satisfies the same requirements without violating project boundaries, it is acceptable.

Do not interpret every suggestion or example as a mandatory implementation requirement.

## 9. Skills Usage

Use installed Skills selectively.

- TDD: non-trivial business logic and appropriate bug fixes. TDD owns red → green → refactor, including refactoring under test.
- Diagnosing Bugs: complex debugging.
- Domain Modeling: domain boundaries and entity relationships.
- Code Review: important changes. Use the project-local `.claude/skills/code-review` — OpenTutor's default review method — which covers committed, staged, unstaged and untracked changes and reads specifications from `openspec/changes/<change>/`. A same-named user-level skill may exist; prefer the project version. Code Review reports problems; it does not perform refactoring.
- OpenSpec: substantial feature specifications. Specifications and design live under `openspec/changes/<change>/`; `.scratch/` holds verification and review records only (see `docs/agents/issue-tracker.md`).

Only use Skills that actually exist and are available in the current Claude Code session.

Do not invoke every Skill for every task.

Do not introduce additional development frameworks without a concrete problem to solve.

## 10. Testing and Verification

Testing must verify actual behavior.

### 10.1 Test Command Entry

Concrete commands, scope selection and failure handling are defined in `docs/engineering/testing.md`. Before implementing any task:

1. Identify which modules the change touches (backend / frontend / cross-layer / browser path).
2. Select the check scope from the decision table in that document; do not run every suite every time.
3. Execute the selected commands after implementation.
4. Fix failures introduced by this change.
5. If a check cannot be executed, state why; never present it as passed.
6. Report the commands actually executed and their results.

Prioritize:

- Domain unit tests.
- API integration tests.
- Database persistence tests.
- Agent integration tests.
- Frontend component tests.
- End-to-end browser tests.
- Agent evaluation cases.

For Agent features, test both successful and unsuccessful paths.

For learning workflows, verify:

- Correct persistence.
- Correct resource association.
- Assessment correctness.
- Evidence traceability.
- State recovery after restart.
- Idempotency where required.

For authentication and multi-user features, verify:

- Unauthenticated access.
- Authenticated access.
- Cross-user isolation.
- Session expiration and revocation.
- Identity changes and cache isolation.

Choose test coverage appropriate to the risk and affected behavior.

Never claim tests passed without actually executing them.

Distinguish clearly between:

- Implemented.
- Automated tests executed.
- Tests passed.
- Browser verified.
- User accepted.

A passing unit test does not replace integration or browser verification when those behaviors are relevant.

### 10.2 Delivery Report Standard

Every completed task must report at least:

- Files changed.
- What was implemented.
- Test, lint and type-check commands actually executed.
- Their results.
- What remains unverified, and why.
- Whether human acceptance is still required.

Do not describe an unexecuted test as passing. If a required check was blocked by the environment, report the task as "implemented, verification incomplete" and name the missing layer.

### 10.3 Manual verification environment

When a task needs the user to test on the real machine, start the backend and frontend if they are not
already running, verify they are reachable, and give the user the exact URL(s) plus the account or
fixture data to use. Do not leave the user to discover ports or start services themselves.

## 11. Git and Change Management

- Inspect Git status before modifying files.
- Preserve unrelated user changes.
- Use focused feature branches for substantial work when appropriate.
- Keep changes reasonably scoped.
- Provide evidence for important changes.

Never commit, push, merge, delete branches or perform destructive Git operations without explicit authorization.

Do not automatically overwrite existing user work.

Do not assume the working tree is clean.

Do not include unrelated modifications in a task's delivery.

## 12. Communication and Decision Making

Act as an engineering partner, not a blind code generator.

For significant changes:

- Explain the problem.
- Identify affected areas.
- Present the proposed design when architectural decisions are involved.
- Identify important alternatives and trade-offs.
- Explain architectural consequences.
- Wait for approval when the decision materially changes product direction, data ownership or security boundaries.

For ordinary changes, avoid unnecessary discussion.

Make reasonable decisions when ambiguity is low.

When repository facts are unknown, inspect rather than guess.

When discovering additional defects:

- Distinguish confirmed defects from potential risks.
- Explain their impact.
- Determine whether they belong to the current task.
- Avoid silently expanding scope.

Do not claim implementation, testing or acceptance that has not actually happened.

## 13. Documentation

Keep important project knowledge in the repository.

Use:

- `docs/product/` for product requirements.
- `docs/architecture/` for architecture.
- `docs/adr/` for important architectural decisions (ADR format, see domain-modeling skill).
- `docs/engineering/` for engineering practices.
- `docs/agents/` for Agent development and collaboration guidance.
- `docs/PROGRESS.md` for current project progress.
- `GLOSSARY.md` for shared domain terminology.
- `openspec/` for substantial change specifications.

Update documentation when meaningful architecture, interfaces or product behavior changes.

Avoid excessive documentation that duplicates source code or existing specifications.

Keep implementation status accurate. Planned, implemented and verified capabilities must not be conflated.

## 14. Ultimate Goal

Build OpenTutor into a reliable AI-native learning product.

At the same time, maintain a clean architecture that allows the project to evolve.

Every development task should improve at least one of:

- User learning outcomes.
- Product usability.
- Technical reliability.
- Architectural maintainability.
- Engineering understanding.