## ADDED Requirements

### Requirement: Scope controls describe the actual resource behavior

The mentor composer SHALL describe 普通对话 as not pre-searching resource text while retaining its
existing read-only project-data tools and selected-resource restriction for excerpt reads. It SHALL
describe 项目资料 as pre-searching readable resources linked to the current project, and 已选资料 as
pre-searching only the session's selected-resource snapshot. These descriptions SHALL NOT change the
underlying scope semantics.

#### Scenario: Explain ordinary chat
- **WHEN** the learner selects 普通对话
- **THEN** the interface says resource text is not pre-searched
- **AND** it does not claim that the mentor has no access to project learning data

#### Scenario: Explain project-resource search
- **WHEN** the learner selects 项目资料
- **THEN** the interface says each new message searches readable resources in the current project

#### Scenario: Explain selected-resource search
- **WHEN** the learner selects 已选资料
- **THEN** the interface says only resources in this session's selected snapshot are searched

### Requirement: New-session default scope depends on entry point

A new project-bound mentor session opened without an explicit scope SHALL default to project-resource
search. A resource-detail entry that explicitly requests selected scope SHALL retain selected scope.
An explicit scope SHALL take precedence over the default. Existing turn scope and retry snapshots
SHALL remain unchanged.

#### Scenario: New session from mentor navigation
- **WHEN** the learner starts a new session without an explicit scope
- **THEN** the initial answer scope is 项目资料

#### Scenario: New session from a resource detail
- **WHEN** the learner enters from a resource detail with selected scope
- **THEN** the initial answer scope is 已选资料

#### Scenario: Explicit ordinary-chat entry
- **WHEN** the learner opens a new session with an explicit general scope
- **THEN** the initial answer scope remains 普通对话

#### Scenario: Retry after changing the composer scope
- **WHEN** the learner changes the current composer scope and retries an earlier failed turn
- **THEN** the retry uses the earlier turn's saved scope and selected-resource snapshot
