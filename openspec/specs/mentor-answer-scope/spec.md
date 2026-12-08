# mentor-answer-scope Specification

## Purpose
Defines what "普通对话", "项目资料" and "已选资料" each search and replay, so answers use only material the learner can currently open and citations keep their PDF page.

## Requirements

### Requirement: Resource scopes search TXT, Markdown and text PDFs

项目资料 and 已选资料 SHALL search readable TXT, Markdown and text PDF resources. PDF hits SHALL keep their physical page number in the evidence and citation. Files that cannot be read SHALL be reported with a reason in the turn's retrieval coverage instead of being silently skipped.

#### Scenario: Text PDF in project scope
- **WHEN** a text PDF belongs to the project and matches the question
- **THEN** the answer may cite it and the citation carries its physical page

#### Scenario: Text PDF in selected scope
- **WHEN** the learner selected a text PDF and asks in 已选资料
- **THEN** the PDF is searched and any citation keeps its page

#### Scenario: Unreadable file mixed with readable files
- **WHEN** one selected file is a scanned PDF and another is readable
- **THEN** readable material is still searched and the turn reports why the scanned file was skipped

### Requirement: History replay follows the current scope and project

History sent to the model SHALL be filtered by the current answer mode and current project membership. 普通对话 SHALL NOT replay resource-grounded turns; 项目资料 SHALL replay only turns whose sources are still linked to the project; 已选资料 SHALL replay only selected-scope turns within the current selection whose sources remain linked. The same checks SHALL apply to send and retry.

#### Scenario: General dialogue stays general
- **WHEN** a previous turn was grounded in files and the learner now asks in 普通对话
- **THEN** that turn's question and answer are not replayed into the model context

#### Scenario: Removed file is not replayed
- **WHEN** a resource is removed from the project after an answer used it
- **THEN** that turn is excluded from later 项目资料 or 已选资料 history

#### Scenario: Retry uses current membership
- **WHEN** a failed resource answer is retried after its source left the project
- **THEN** the retry's history is filtered with the current membership, not the old snapshot

### Requirement: Overview questions receive bounded representative evidence

When an overview question ("总结这些资料", "概览", "主要内容", etc.) has no keyword hit, the scope SHALL return a bounded sample of early paragraphs per resource so the model still receives citable material. Specific questions SHALL continue to use keyword ranking only.

#### Scenario: Overview without keyword overlap
- **WHEN** the learner asks to summarize a readable note whose words do not overlap the question
- **THEN** the turn receives a bounded set of representative paragraphs with citations

#### Scenario: Specific question with no hit
- **WHEN** a specific question has no qualifying keyword match
- **THEN** the deterministic no-evidence answer is returned instead of an arbitrary sample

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
