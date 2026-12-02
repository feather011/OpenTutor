# mentor-chat-experience Specification

## Purpose
让导师对话在进入会话时直接展示最新内容、在阅读历史时不被拉回底部，并允许在对话页切换
账号级 active 凭据，而无需进入设置页。

## Requirements

### Requirement: Sessions open at the latest message

When a session's messages have loaded and rendered, the message container SHALL be scrolled to
the bottom. Switching to another session SHALL repeat this anchoring for the new session. An empty
session SHALL not perform a meaningless scroll.

#### Scenario: Opening a long session
- **WHEN** the user opens a session with more messages than fit the container
- **THEN** the container shows the newest message
- **AND** the browser page itself is not scrolled

#### Scenario: Switching sessions
- **WHEN** the user selects another session from the list
- **THEN** the message container is anchored to that session's newest message

### Requirement: Streaming follows only when the reader is at the bottom

While an answer is streaming, the container SHALL keep the newest content visible only if the user
was already at (or within a small distance of) the bottom. If the user scrolls up, arriving content
SHALL NOT move the viewport.

#### Scenario: Following a streaming answer
- **WHEN** the user is at the bottom and new text or tool cards arrive
- **THEN** the container stays anchored to the bottom

#### Scenario: Reading history during generation
- **WHEN** the user scrolls up while an answer is streaming
- **THEN** incoming content does not change the current scroll position

### Requirement: Loading older history preserves the reading position

Older messages SHALL be loaded through the existing `before` cursor. Prepending them SHALL keep
the previously visible message at the same viewport position; it SHALL NOT jump to the bottom.
Older messages loaded for one session SHALL NOT appear after switching sessions.

#### Scenario: Loading older messages
- **WHEN** the user activates “加载更早消息”
- **THEN** the older page is prepended
- **AND** the scroll position is adjusted by the height that was added

#### Scenario: Switching after loading older messages
- **WHEN** the user switches to another session
- **THEN** only that session's messages are rendered

### Requirement: The conversation header shows and switches the account-level model

The conversation header SHALL display the active credential's name, provider title and model.
When the account has multiple credentials it SHALL offer a selector whose options are the saved
credentials; selecting one SHALL activate it through the existing credentials API. The header
SHALL state that the model is account-level and affects new runs in all sessions.

#### Scenario: Showing the active model
- **WHEN** credentials are loaded
- **THEN** the header shows the credential whose id matches `activeId`

#### Scenario: Switching credentials
- **WHEN** the user selects another credential
- **THEN** the activate endpoint is called for that id
- **AND** the header updates to the new active credential

#### Scenario: Switching while an answer streams
- **WHEN** the user switches the active credential during a run
- **THEN** the current run is not interrupted
- **AND** subsequent runs use the new active credential

#### Scenario: Switch failure
- **WHEN** activation fails
- **THEN** the previously active credential remains selected
- **AND** an error message is shown

#### Scenario: No credentials
- **WHEN** the account has no credentials
- **THEN** the header links to the mentor settings page instead of offering a selector
- **AND** no new credential can be created from the conversation header
