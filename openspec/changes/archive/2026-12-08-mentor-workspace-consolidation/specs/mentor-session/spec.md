## MODIFIED Requirements

### Requirement: Answers expose a collapsed turn activity summary

An assistant answer with recorded retrieval, tool calls, verified citations or a failure SHALL show
one combined activity-and-citation disclosure directly under its body. It SHALL be collapsed by
default, keyboard operable with `aria-expanded`, and SHALL NOT render for ordinary chat with none of
that activity. Citation excerpts inside the expanded disclosure SHALL remain individually collapsed
until opened.

#### Scenario: Ordinary chat
- **WHEN** an answer has no retrieval, tool activity, citations or failure
- **THEN** no activity module is rendered

#### Scenario: Collapsed summary
- **WHEN** an answer has recorded activity
- **THEN** the combined module is collapsed by default
- **AND** its summary shows the answer scope, retrieval coverage, citation count and any recorded
  partial or failed state

#### Scenario: Persisted history
- **WHEN** the conversation is reloaded
- **THEN** the combined module is rebuilt from persisted message fields and remains collapsed by default

### Requirement: Turn activity distinguishes scope, retrieval, evidence and citations

The expanded activity SHALL distinguish candidate scope, actual retrieval, evidence passed to the
model, and verified citations. It SHALL not infer counts or successful reads that were not
persisted, and SHALL NOT contain raw tool JSON, provider errors, secrets, system prompts or
unauthorized resource content. Raw tool input/result summaries SHALL never be shown verbatim.

#### Scenario: Expanded detail
- **WHEN** the learner expands the combined module
- **THEN** it shows candidate scope, actual retrieval, evidence count when recorded, verified
  citation count, unreadable resources with stable readable reasons, and tool calls with friendly
  names, status and duration
- **AND** it does not print raw tool JSON or provider errors

#### Scenario: General chat with a tool read
- **WHEN** a general-chat answer has tool calls or citations but no pre-retrieval
- **THEN** the activity does not claim that no material was read
- **AND** it separates pre-search evidence from tool-returned citations

#### Scenario: Unrecognized tool summary
- **WHEN** a tool input or result summary is not a recognized safe shape
- **THEN** only a generic recorded/returned label is shown

#### Scenario: Selection question
- **WHEN** the answer used a focused reading paragraph
- **THEN** the module shows the resource and paragraph/page allowed by the selection contract

#### Scenario: Failure
- **WHEN** the run or a tool call failed
- **THEN** the collapsed summary shows the failure
- **AND** expanding shows a stable human-readable reason without raw provider details

#### Scenario: Citation excerpt starts collapsed
- **WHEN** the learner expands the combined activity-and-citation disclosure
- **THEN** citation source rows are visible
- **AND** each source's full excerpt remains hidden until that source is explicitly opened
- **AND** opening a source re-reads and verifies its current text before navigation
