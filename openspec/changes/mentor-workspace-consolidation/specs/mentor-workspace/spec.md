## REMOVED Requirements

### Requirement: Conversation workspace layout

The mentor workspace SHALL present three regions at once — a session list, the message area and the
composer — and selecting a session SHALL load that session's messages.

#### Scenario: Three regions are visible together
- **WHEN** the user opens the mentor workspace
- **THEN** the session list, the message area and the composer are all present

#### Scenario: Selecting a session switches the conversation
- **WHEN** the user selects another session in the list
- **THEN** the message area shows that session's messages and the header names its project

## ADDED Requirements

### Requirement: Conversation-first mentor workspace

The mentor workspace SHALL present the bound project and conversation directly, with the composer
available alongside the message area. It SHALL NOT require a persistent session-list region on the
workspace page. Existing sessions SHALL remain addressable from their URLs and through the recent
session shortcut; full history management SHALL remain in Settings.

#### Scenario: Open a new conversation
- **WHEN** the learner opens the mentor workspace without a session
- **THEN** a project selector and composer are shown
- **AND** no empty session is created until the first message is sent

#### Scenario: Identify an existing conversation
- **WHEN** the learner opens an existing session
- **THEN** the bound project name and session title are visible
- **AND** the session's messages and composer are shown

#### Scenario: Open full history
- **WHEN** the learner needs the complete session list or lifecycle actions
- **THEN** Settings → History provides those actions

### Requirement: Composer controls are grouped and discoverable

The composer SHALL show the active answer scope, selected-resource control when applicable, current
model and message actions in one coherent area. Model choices and model-settings navigation SHALL
appear only after the current-model control is activated. Existing send, stop, retry and practice
actions SHALL retain their behavior.

#### Scenario: Inspect model choices
- **WHEN** the learner opens a mentor conversation
- **THEN** the active model name is visible beside the composer
- **AND** other model choices are not expanded by default

#### Scenario: Open model choices
- **WHEN** the learner activates the model control
- **THEN** available models and a model-settings link are shown

#### Scenario: Narrow composer
- **WHEN** the learner uses the workspace at a 390 px viewport
- **THEN** controls wrap or stack without horizontal page overflow
- **AND** the prompt remains usable
