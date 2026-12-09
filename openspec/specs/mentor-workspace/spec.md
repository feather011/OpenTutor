# mentor-workspace Specification

## Purpose
Defines the AI mentor workspace. The mentor is a participant in a learning project, not a standalone
chat product: every conversation is attached to a project, shows the project's context, and can
surface tool activity as part of the learning record.

## Requirements

### Requirement: Message area handles real conversation length

The message area SHALL use the migrated scrolling container so that long conversations scroll
independently, the view can return to the latest message, and an empty conversation shows an empty
state rather than a blank region.

#### Scenario: Long conversation scrolls
- **WHEN** a session's messages exceed the visible height
- **THEN** the message area scrolls on its own while the composer stays fixed

#### Scenario: Returning to the latest message
- **WHEN** the user has scrolled away from the newest message
- **THEN** an entry returns the view to the latest message

#### Scenario: Empty conversation
- **WHEN** a session has no messages
- **THEN** the message area shows an empty state with a suggestion of what to ask

### Requirement: Tool activity is visible in the conversation

Messages that involve a tool call SHALL surface that activity through the single combined per-answer activity-and-citation disclosure. The collapsed summary SHALL show the tool call count and whether any call failed, without listing individual tools; expanding SHALL show friendly tool names, status, safe input/result summaries, duration and recorded failures. Raw tool input/result JSON, provider errors and secrets SHALL never be rendered verbatim.

#### Scenario: Tool call is summarised
- **WHEN** a message contains tool calls
- **THEN** the collapsed activity summary shows the number of tool calls and whether any failed
- **AND** the full tool detail is not expanded by default

#### Scenario: Tool detail expands and collapses
- **WHEN** the user expands the activity disclosure
- **THEN** each call's friendly name, status, safe input/result summary and duration are shown
- **AND** collapsing returns the message to its compact form

#### Scenario: Raw tool payload is never shown
- **WHEN** a recorded tool input or result is not a recognized safe shape
- **THEN** only a generic recorded/returned label is shown
- **AND** raw JSON, provider error text and secrets are not rendered

### Requirement: Sessions belong to learning projects

Every session SHALL be associated with a learning project, the association SHALL be visible in the
workspace and the history list, and the history list SHALL support filtering by project.

#### Scenario: Session shows its project
- **WHEN** the user views a session, in the workspace or in history
- **THEN** the session's learning project is named

#### Scenario: History filters by project
- **WHEN** the user filters the history list by a project
- **THEN** only that project's sessions are listed

#### Scenario: Opening a history entry
- **WHEN** the user opens a session from the history list
- **THEN** the workspace opens with that session selected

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

The composer SHALL show the active answer scope, the teaching approach, selected-resource control when applicable, current model and message actions in one coherent area. The teaching approach SHALL offer `auto`, `direct`, `hint` and `guided` and default to `auto`; it SHALL affect only subsequently sent messages. Model choices and model-settings navigation SHALL appear only after the current-model control is activated. Existing send, stop, retry and practice actions SHALL retain their behavior.

#### Scenario: Inspect model choices
- **WHEN** the learner opens a mentor conversation
- **THEN** the active model name is visible beside the composer
- **AND** other model choices are not expanded by default

#### Scenario: Open model choices
- **WHEN** the learner activates the model control
- **THEN** available models and a model-settings link are shown

#### Scenario: Choose a teaching approach
- **WHEN** the learner selects `hint` in the composer and sends a message
- **THEN** that message carries `hint`
- **AND** the control keeps `hint` for later messages until the learner changes it
- **AND** reopening the workspace starts at `auto`

#### Scenario: Narrow composer
- **WHEN** the learner uses the workspace at a 390 px viewport
- **THEN** controls wrap or stack without horizontal page overflow
- **AND** the prompt remains usable
