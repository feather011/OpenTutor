# learning-navigation Specification

## Purpose
Defines the learner-facing navigation shell: four daily destinations, a small management group, owner pages that keep history and configuration close to their subject, preserved legacy links, and a mobile menu that is always reachable.

## Requirements

### Requirement: Daily navigation exposes four primary destinations

The primary navigation SHALL present exactly four daily destinations: 今天 (`/`), 项目 (`/projects`), 资料 (`/library`), and 复习 (`/question-bank`). On desktop each destination SHALL be one click away; on a narrow viewport the learner SHALL open the global menu and then choose the destination.

#### Scenario: Primary destinations
- **WHEN** the learner views the navigation on any page
- **THEN** 今天、项目、资料、复习 are visible and each opens its route

#### Scenario: Desktop direct entry
- **WHEN** the learner is on desktop and clicks a primary destination
- **THEN** that route opens directly

#### Scenario: Mobile menu entry
- **WHEN** the learner is on a narrow viewport
- **THEN** they open the global menu first and then choose the destination

#### Scenario: Review entry defaults to review
- **WHEN** the learner opens 复习
- **THEN** the question-bank page opens in its review view rather than the management view

### Requirement: The secondary group is limited to management work

The secondary “更多” group SHALL contain only management destinations: 学习计划, 学习任务, 知识结构, 学习导师, and one 设置 entry. It SHALL be collapsed by default and SHALL be expandable and collapsible by the learner. It SHALL NOT repeat history, theme, model, lab or read-only profile destinations as separate entries.

#### Scenario: Secondary group contents
- **WHEN** the learner opens the secondary group
- **THEN** it lists only the management destinations and no duplicate history, theme, model or lab entry

#### Scenario: Collapsed by default
- **WHEN** the learner first opens the navigation
- **THEN** the management destinations are hidden until the group is expanded

#### Scenario: Collapse again
- **WHEN** the learner collapses the expanded group
- **THEN** its management destinations are hidden again

#### Scenario: Existing management links
- **WHEN** the learner opens a listed secondary destination
- **THEN** its existing page renders without changing the page's own capabilities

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

### Requirement: Recent sessions are a lightweight shortcut

The 学习导师 entry MAY expose a compact recent-session dropdown that opens recent conversations directly. The full history list and deletion SHALL remain on the history page reached from settings.

#### Scenario: Recent dropdown
- **WHEN** the learner opens the recent-session control beside 学习导师
- **THEN** recent sessions are listed and choosing one opens it

#### Scenario: Full management
- **WHEN** the learner needs the complete list or deletion
- **THEN** 设置 → 历史会话 provides it

### Requirement: Retry is attached to the failed answer

A retry action SHALL appear only on the last failed assistant message, not as a permanent button below the composer. If the request fails before the user message is saved, the original question SHALL be restored to the composer for resending.

#### Scenario: Failed answer
- **WHEN** an assistant answer has failed and is the latest failed message
- **THEN** that message shows a retry action and no other message does

#### Scenario: Saved failure
- **WHEN** the learner retries the failed answer
- **THEN** the existing user message is reused rather than duplicated

#### Scenario: Failure before save
- **WHEN** sending fails before the user message is persisted
- **THEN** the original question is put back in the composer

### Requirement: The model picker sits beside the composer

The composer SHALL show the active model name by default. Expanding it SHALL list selectable credentials with their provider, full model id and a link to model settings. Switching SHALL affect this account's subsequent messages only.

#### Scenario: Collapsed model
- **WHEN** the mentor page loads
- **THEN** only the current model name is shown beside the composer

#### Scenario: Expand and switch
- **WHEN** the learner opens the model picker and chooses another credential
- **THEN** the active model changes and later messages use it

#### Scenario: Manage models
- **WHEN** the learner chooses 管理模型配置
- **THEN** the model settings page opens

### Requirement: A new conversation is created by its first message

Opening 学习导师 without a session SHALL show a pre-session composer with a project selector. Merely opening the page SHALL NOT create or persist an empty session. Sending the first message SHALL create exactly one session and send that message in it; choosing a session from the expanded list SHALL open that existing session.

#### Scenario: Enter without a session
- **WHEN** the learner opens 学习导师 without selecting a session
- **THEN** a project selector and composer are shown and no session is created

#### Scenario: First message creates the session
- **WHEN** the learner sends the first message after choosing a project
- **THEN** exactly one session is created and the message is sent in it

#### Scenario: Open an existing session
- **WHEN** the learner chooses a session from the sidebar list
- **THEN** that session's conversation opens without creating a new one

### Requirement: Direct-only destinations keep their existing URLs

学习实验室 and the read-only 基础设置 (together with 外观设置, 导师模型 and 历史会话) SHALL remain reachable by their existing URLs even when they are not listed in navigation.

#### Scenario: Direct lab URL
- **WHEN** the learner opens `/lab` directly
- **THEN** the existing lab page renders

#### Scenario: Direct settings URLs
- **WHEN** the learner opens `/settings`, `/settings/appearance`, `/settings/mentor` or `/mentor/history` directly
- **THEN** the corresponding existing page renders

### Requirement: Active navigation reflects the current route

The navigation SHALL highlight the destination whose route is the longest matching prefix of the current path, and SHALL highlight nothing when no destination matches.

#### Scenario: Nested project page
- **WHEN** the learner is on `/projects/p-1/tasks`
- **THEN** 项目 is highlighted

#### Scenario: Unknown path
- **WHEN** the current path matches no destination
- **THEN** no primary destination is highlighted

### Requirement: Mobile navigation is always openable

On viewports below the desktop breakpoint the navigation SHALL expose a menu trigger outside the collapsible sidebar. Activating it SHALL open the navigation sheet, and choosing a destination SHALL close it.

#### Scenario: Open mobile menu
- **WHEN** the learner at 390 px activates the menu trigger
- **THEN** the navigation sheet opens with all destinations visible and clickable

#### Scenario: Open, then navigate
- **WHEN** the learner at 390 px opens the menu and chooses a destination
- **THEN** that destination opens and the menu is closed

#### Scenario: Trigger stays reachable
- **WHEN** the learner scrolls a long reading page on a 390 px viewport
- **THEN** the menu trigger remains available without first expanding a sidebar
