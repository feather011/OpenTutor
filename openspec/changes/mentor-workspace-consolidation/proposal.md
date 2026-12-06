# Mentor Workspace Consolidation

## Why

The mentor already supports project-bound sessions, three answer scopes, resource retrieval,
tool-assisted ordinary chat, citations, retries, model switching and archived-session read-only
views. The current interface spreads these controls across several rows and gives activity and
citations separate disclosure controls. Learners have also reported uncertainty about which project
they are in, how each answer scope reads resources, and whether a citation can be collapsed.

## What Changes

- Consolidate the mentor workspace around a compact project/session identity, conversation, and
  composer.
- Keep one collapsed-by-default per-answer disclosure for activity and citations; keep each source
  excerpt collapsed until explicitly opened and preserve server-side citation revalidation.
- Present the three existing answer scopes with accurate names and explanations; make a new
  project-bound session default to project-resource search while resource-detail entry continues to
  default to selected-resource search.
- Group resource selection and model selection with the composer; show model configuration only
  after an explicit click.
- Remove repeated page-level data-source notices; leave data-source explanation in Settings.
- Clarify the workspace and reading-panel presentation without changing retrieval, history,
  permission, session, archive, retry, or citation semantics.

## Capabilities

### Modified Capabilities

- `mentor-workspace`: conversation-first layout, project identity, composer controls, recent-session
  shortcut and responsive presentation.
- `mentor-session`: one activity-and-citation disclosure per answer.
- `mentor-answer-scope`: accurate scope descriptions and entry-specific default scope.
- `learning-navigation`: settings owns full history; the sidebar may retain a lightweight recent
  session shortcut.

## Out of Scope

- No backend/API/database changes, retrieval changes, new agent tools, or new answer-scope semantics.
- No changes to archive, restore, permanent-delete, assessment or quick-practice behavior.
- No new navigation destinations, visual analytics, or data-source persistence behavior.
- No product-code implementation in this design increment.
