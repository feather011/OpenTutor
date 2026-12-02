# mentor-workspace Specification

## Purpose
Defines the AI mentor workspace. The mentor is a participant in a learning project, not a standalone
chat product: every conversation is attached to a project, shows the project's context, and can
surface tool activity as part of the learning record.

## Requirements

### Requirement: Conversation workspace layout

The mentor workspace SHALL present three regions at once — a session list, the message area and the
composer — and selecting a session SHALL load that session's messages.

#### Scenario: Three regions are visible together
- **WHEN** the user opens the mentor workspace
- **THEN** the session list, the message area and the composer are all present

#### Scenario: Selecting a session switches the conversation
- **WHEN** the user selects another session in the list
- **THEN** the message area shows that session's messages and the header names its project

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

Messages that involve a tool call SHALL show the tool name, its outcome and a summary of the result,
and SHALL allow the detail to be collapsed.

#### Scenario: Tool call is summarised
- **WHEN** a message contains a tool call
- **THEN** the tool name and its status are shown inline in the message

#### Scenario: Tool detail expands and collapses
- **WHEN** the user expands a tool call
- **THEN** the call's input and result summary are shown
- **AND** collapsing returns the message to its compact form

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
