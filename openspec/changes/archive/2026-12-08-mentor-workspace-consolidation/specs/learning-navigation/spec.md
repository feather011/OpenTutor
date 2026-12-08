## MODIFIED Requirements

### Requirement: History and configuration live inside their owner pages

Full mentor history and lifecycle management SHALL be reachable from Settings. The mentor navigation
entry MAY retain a lightweight recent-session shortcut, but SHALL NOT expose a duplicate full history
list in the workspace header. Theme and model configuration SHALL be reachable from Settings. The
navigation SHALL NOT create separate top-level entries for them.

#### Scenario: History from settings
- **WHEN** the learner opens 设置 and chooses 历史会话
- **THEN** the existing history page opens with view and delete actions

#### Scenario: Recent-session shortcut
- **WHEN** the learner opens the lightweight recent-session control beside 学习导师
- **THEN** recent sessions are listed for direct navigation
- **AND** the complete list and lifecycle actions remain in 设置 → 历史会话

#### Scenario: Configuration from settings
- **WHEN** the learner opens 设置
- **THEN** theme and mentor-model links are available from that page

## MODIFIED Requirements

### Requirement: The mentor page is conversation-only

The mentor page SHALL show the conversation directly, without a sidebar session list or a duplicate page-level session list. A compact workspace header MAY show the bound project/session identity and a new-session action; the composer SHALL host answer scope, selected resources and the current model. Existing sessions SHALL remain reachable from 设置 → 历史会话, the recent-session shortcut, or their existing URLs.

#### Scenario: No session list on the mentor page
- **WHEN** the learner opens a mentor conversation
- **THEN** the page shows messages and composer only, with no sidebar session list or duplicate history list

#### Scenario: Open history from settings
- **WHEN** the learner wants an older conversation
- **THEN** 设置 → 历史会话 lists sessions and offers open/delete actions

#### Scenario: Old session link
- **WHEN** the learner opens a `/mentor?session=...` link
- **THEN** that conversation opens directly

#### Scenario: Identify the current project
- **WHEN** the learner views an existing mentor conversation
- **THEN** the workspace header or composer shows the project name bound to that session
