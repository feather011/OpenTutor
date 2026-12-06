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
