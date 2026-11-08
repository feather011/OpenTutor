# OpenTutor

## Agent skills

### Issue tracker

Issues are local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.


# OpenTutor — Project Instructions

## 1. Project Identity

OpenTutor is an AI-native Personal Learning Workspace.

Its core value is helping users genuinely learn and master knowledge,
not merely providing a conversational interface.

Product philosophy:

- AI acts as a long-term learning mentor.
- The workspace organizes learning activities and resources.
- Learning progress is based on observable evidence.
- The system should support different academic and professional domains.
- Chat is an interaction method, not the entire product.

The product should eventually support:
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
2. Read the relevant source code and public interfaces.
3. Understand existing service, storage, session and tool architecture.
4. Prefer documented extension interfaces.
5. Avoid modifying upstream Runtime unnecessarily.

Do not assume documentation accurately describes the currently installed version.

The architecture should preserve the possibility of replacing
AgentScope with another Agent Runtime in the future.

Keep product-domain logic independent of AgentScope-specific APIs
where reasonably possible.

## 3. Core Architecture Principles

### Domain Separation

Separate the following concerns:

- Learning Domain
- Agent Runtime Integration
- Resource Processing
- Retrieval and Knowledge Services
- Assessment and Evaluation
- Frontend Presentation

Do not put all business logic inside Agent Tools or Agent prompts.

Agent Runtime should execute tasks and provide reasoning capabilities.
It should not own the authoritative state of the learning product.

### Learning Project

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

### Learner Model

Learner state must be represented through structured,
persistent business data.

Do not treat Agent Memory, conversation history,
or LLM-generated summaries as authoritative learner state.

Mastery estimates should be supported by observable evidence.

Do not mark knowledge as mastered merely because an Agent
claims that the user understands it.

### Knowledge Model

Knowledge structures should support:
- Chapters and sections.
- Knowledge nodes.
- Prerequisite relationships.
- Resource references.
- Learning objectives.

Avoid building an unnecessarily complex knowledge graph
before concrete product requirements justify it.

### Assessment

Separate question generation, answer evaluation,
feedback generation and mastery updates.

Use deterministic evaluation wherever possible,
especially when answers have objectively verifiable results.

LLMs may assist with explanations and open-ended evaluation,
but uncertainty must be explicit.

### Resource Traceability

Learning resources must preserve source information.

For document-based learning:
- Preserve original document identity.
- Preserve chapter and section information.
- Preserve page references when available.
- Distinguish actual source references from model-generated claims.

Never fabricate page numbers or citations.

## 4. Product Development Principles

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

Interactive learning experiences are a potential product capability,
not the sole product direction.

## 5. Technology and Dependency Rules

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

Do not assume a database, frontend framework,
or storage provider without checking the actual repository.

## 6. Development Workflow

### Small Changes

For minor UI changes, simple fixes and small adjustments:

- Inspect relevant code.
- Implement directly.
- Run relevant checks.
- Review the diff.

Do not create unnecessary OpenSpec changes.

### Medium Changes

For ordinary features and module extensions:

- Inspect existing architecture.
- Create a concise implementation plan.
- Identify affected components.
- Implement incrementally.
- Test and review.

### Major Changes

For new domains, data models, cross-module features,
and architectural modifications:

1. Explore requirements and existing code.
2. Use OpenSpec to define the change.
3. Define requirements and acceptance criteria.
4. Design data models and interfaces.
5. Review the plan before implementation.
6. Implement in verifiable increments.
7. Verify acceptance criteria.
8. Archive completed OpenSpec changes.

OpenSpec is the source of truth for substantial change specifications.

Do not maintain a duplicate specification system.

## 7. Skills Usage

Use installed Skills selectively.

- TDD: non-trivial business logic and appropriate bug fixes.
- Diagnosing Bugs: complex debugging.
- Domain Modeling: domain boundaries and entity relationships.
- Code Review: important changes.
- OpenSpec: substantial feature specifications.

Only use Skills that actually exist and are available
in the current Claude Code session.

Do not invoke every Skill for every task.

Do not introduce additional development frameworks
without a concrete problem to solve.

## 8. Testing and Verification

Testing must verify actual behavior.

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

Never claim tests passed without actually executing them.

Distinguish clearly between:
- Implemented.
- Automated tests executed.
- Tests passed.
- Browser verified.
- User accepted.

## 9. Git and Change Management

- Inspect Git status before modifying files.
- Preserve unrelated user changes.
- Use focused feature branches for substantial work.
- Keep changes reasonably small.
- Provide evidence for important changes.

Never commit, push, merge, delete branches,
or perform destructive Git operations without explicit authorization.

Do not automatically overwrite existing user work.

## 10. Communication and Decision Making

Act as an engineering partner, not a blind code generator.

For significant changes:

- Explain the problem.
- Present the proposed design.
- Identify alternatives and trade-offs.
- Explain important architectural consequences.
- Wait for approval when required.

For ordinary changes, avoid unnecessary discussion.

Make reasonable decisions when ambiguity is low.

When repository facts are unknown, inspect rather than guess.

Do not claim implementation, testing or acceptance
that has not actually happened.

## 11. Documentation

Keep important project knowledge in the repository.

Use:
- docs/product/ for product requirements.
- docs/architecture/ for architecture.
- docs/adr/ for important architectural decisions (ADR format, see domain-modeling skill).
- docs/engineering/ for engineering practices.
- docs/PROGRESS.md for current project progress.
- openspec/ for substantial change specifications.

Update documentation when meaningful architecture,
interfaces or product behavior changes.

Avoid excessive documentation that duplicates source code
or existing specifications.

## 12. Ultimate Goal

Build OpenTutor into a reliable AI-native learning product.

At the same time, maintain a clean architecture
that allows the project to evolve.

Every development task should improve at least one of:

- User learning outcomes.
- Product usability.
- Technical reliability.
- Architectural maintainability.
- Engineering understanding.