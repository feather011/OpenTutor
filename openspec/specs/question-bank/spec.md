# question-bank Specification

## Purpose
把错题与练习结果沉淀为项目题库，支持复习、批量导入与按知识点关联，让练习结果成为可追踪、
可复核的学习证据，而不是一次性的答题记录。

## Requirements

### Requirement: A wrong answer can be collected into its project's question bank

The system SHALL let the owner collect a question only when their submitted answer to that question
was incorrect, and SHALL store a snapshot of the prompt, options, correct option, explanation, verified
sources and the original wrong selection with its answer time in the assessment's project. Repeating
the collection SHALL return the same bank item instead of creating another.

#### Scenario: Collect a wrong question
- **WHEN** the owner collects a question they answered incorrectly in a completed assessment
- **THEN** one bank item exists in that assessment's project with the stored content, sources and the original wrong option and time

#### Scenario: Correct answer is not collectable
- **WHEN** the owner tries to collect a question they answered correctly
- **THEN** the request is rejected with `question_not_wrong` and no bank item is created

#### Scenario: Repeat collection
- **WHEN** the owner collects the same question again, including two concurrent requests
- **THEN** exactly one bank item exists and both responses identify it

#### Scenario: Foreign question
- **WHEN** a user supplies another account's assessment or question id
- **THEN** the response is not found and does not reveal the question

### Requirement: Bank source evidence follows current project access

A bank item SHALL re-check its source citations against the resources currently linked to its project
on every read. Removed or deleted sources SHALL be marked unavailable with their quote and source name
withheld; the prompt, options, correct option and explanation remain.

#### Scenario: Source still in the project
- **WHEN** the owner opens a bank item whose source resource is still linked to the project
- **THEN** the citation shows its quote, source name and paragraph id

#### Scenario: Source removed from the project
- **WHEN** the source resource is deleted or detached and the owner reloads the bank item
- **THEN** the citation is marked unavailable and shows no quote text
- **AND** the explanation and attempts remain readable

### Requirement: A bank item can be added to review and rescheduled

The system SHALL let the owner place a bank item on a review date in the item's project. Adding the
same item again SHALL return the existing review item without moving its date; only an explicit
reschedule SHALL change the date.

#### Scenario: Add to review
- **WHEN** the owner adds a bank item to review with or without an explicit date
- **THEN** one review item exists for that bank item on the requested or default date

#### Scenario: Repeat add does not move the date
- **WHEN** the owner adds the same bank item to review again after rescheduling it
- **THEN** the same review item is returned and its adjusted date is unchanged

#### Scenario: Reschedule
- **WHEN** the owner moves a review item to another date
- **THEN** the item reports the new date and its bank item is unchanged

#### Scenario: Cross-project or foreign review access
- **WHEN** a user requests another account's review item, or filters bank items by a project they do not own
- **THEN** the response is not found and no data is disclosed

### Requirement: Review items appear in the study plan without changing task semantics

The plan range response SHALL include the owner's review items dated inside the range as an additive
`reviewEntries` list. Existing task entries, unscheduled candidates and the execution summary SHALL
keep their task-only meaning.

#### Scenario: Review item appears in range
- **WHEN** the owner queries a plan range containing a review item's date
- **THEN** `reviewEntries` includes it with its bank item, project, title and date
- **AND** the task summary counts and completion rate are unchanged

#### Scenario: Review item outside range
- **WHEN** the review date falls outside the requested range
- **THEN** it is absent from the response

#### Scenario: Open from the plan
- **WHEN** the owner opens a review entry from the study plan
- **THEN** the practice page for its bank item is shown with the current attempt history

#### Scenario: Refresh
- **WHEN** the owner reloads the question-bank page, plan or practice page
- **THEN** collected items, review dates and attempts are restored from the server

### Requirement: Practice reuses the grading rule and stores independent attempts

Submitting an answer to a bank item SHALL use the same deterministic single-choice grading rule as
assessment submission, SHALL validate the selected option, and SHALL store an independent attempt
without changing the original assessment, its answers or its score.

#### Scenario: First practice attempt
- **WHEN** the owner answers a bank item
- **THEN** the attempt stores the selected option, correctness and time
- **AND** the original assessment remains unchanged

#### Scenario: Repeated practice
- **WHEN** the owner practises the same bank item again
- **THEN** a second attempt is stored separately and both attempts remain available

#### Scenario: Invalid option
- **WHEN** the submitted option is outside the question's options
- **THEN** the request is rejected and no attempt is stored

#### Scenario: Compare attempts
- **WHEN** the owner views a bank item with multiple attempts
- **THEN** the original wrong answer is shown separately from each numbered practice attempt
- **AND** each attempt shows its selected option, correctness and order
- **AND** the explanation and currently accessible sources are shown with the item

#### Scenario: Answer stays hidden before the first attempt
- **WHEN** the owner opens a bank item that has no practice attempts
- **THEN** only the prompt and options are shown
- **AND** the correct option, explanation and sources are not returned or displayed

#### Scenario: Answer appears after submitting
- **WHEN** the owner submits the first practice attempt
- **THEN** the correct option, explanation, sources and attempt history become visible

### Requirement: Ownership, deletion and isolation

Bank items, review items and attempts SHALL be scoped to the authenticated owner and their project.
Deleting a project SHALL remove its bank items, review items and attempts. Deleting an assessment
SHALL keep the bank snapshot while clearing its assessment reference.

#### Scenario: Cross-account access
- **WHEN** any bank item, review item or attempt is requested by another account
- **THEN** the response is not found without disclosing existence

#### Scenario: Project deletion
- **WHEN** the owner deletes the project that owns a bank item
- **THEN** the bank item, its review item and its attempts are explicitly deleted in the same transaction
- **AND** no rows remain in their tables for that project
- **AND** other projects' items are unaffected

#### Scenario: Assessment deletion keeps the snapshot
- **WHEN** the original assessment is deleted
- **THEN** the bank item remains readable with its stored content, original wrong answer and source rules
- **AND** its assessment/question references are explicitly cleared in the same transaction

### Requirement: CSV preview classifies every row without writing

The system SHALL parse an uploaded UTF-8 CSV for an owned project and report each data row as
importable, duplicate or invalid with a physical line number and a stable reason. Preview SHALL NOT
create bank items.

#### Scenario: Mixed file preview
- **WHEN** the owner previews a file containing a valid row, a repeated row, an empty prompt and an
  out-of-range correct index
- **THEN** the response reports one importable, one duplicate and two invalid rows with line numbers
- **AND** the bank is unchanged

#### Scenario: Duplicate against the existing bank
- **WHEN** a row's normalized prompt/options/correct answer already exist in a bank item of the project
- **THEN** the row is reported as duplicate

#### Scenario: Collected wrong question blocks an identical import
- **WHEN** the owner first collects a wrong assessment question, then previews/confirms a CSV row with
  the same normalized prompt, options and correct answer
- **THEN** the row is duplicate and confirmation adds no item
- **AND** collecting the same content from another assessment keeps its existing per-question rule

#### Scenario: Malformed file
- **WHEN** the header is missing required columns, the body is not UTF-8, or the file exceeds the
  documented size/row limits
- **THEN** the request is rejected with a stable error and nothing is written

### Requirement: Confirmation saves only valid, non-duplicate rows

The confirm endpoint SHALL re-parse and revalidate the file server-side, insert only importable rows,
and return the server-computed counts. Re-importing the same file SHALL add no item.

#### Scenario: Confirm a mixed file
- **WHEN** the owner confirms the mixed file
- **THEN** exactly one item is created from the valid row
- **AND** the response reports the imported, duplicate and invalid counts

#### Scenario: Import the same file twice
- **WHEN** the owner confirms the same file again
- **THEN** zero items are added and every previously imported row is reported as duplicate

#### Scenario: Concurrent confirmation
- **WHEN** two confirmations of the same file arrive together
- **THEN** each question exists once and both responses report consistent counts

#### Scenario: Project disappears during import
- **WHEN** the project deletion transaction has executed but not committed, or commits before the
  import writes
- **THEN** the import waits for the project lock and then fails as not found with zero rows
- **AND** if the import writes first, the committed deletion removes the imported rows

### Requirement: Imported questions are first-class but honestly distinct

Imported items SHALL support review and practice like collected items, but SHALL have no original
assessment, original wrong answer or source citations. The UI SHALL state that they are imported and
SHALL NOT invent an original attempt.

#### Scenario: Practise an imported question
- **WHEN** the owner practises an imported item
- **THEN** attempts are stored and graded by the same rule as collected items
- **AND** the answer and explanation stay hidden until the first attempt

#### Scenario: Imported item presentation
- **WHEN** the owner opens an imported item after practising
- **THEN** it is marked as imported and no “original wrong answer” is shown

#### Scenario: Add an imported item to review
- **WHEN** the owner adds an imported item to review
- **THEN** it appears in the plan and opens the same practice page

### Requirement: Bank items link to project knowledge nodes

The owner SHALL be able to associate a bank item with knowledge nodes of the item's project and filter
the bank by node. Nodes from another account or project SHALL be rejected without disclosure.

#### Scenario: Associate nodes
- **WHEN** the owner replaces an item's node links with nodes from its project
- **THEN** the item reports those node ids and the bank can be filtered by each of them

#### Scenario: Cross-project node
- **WHEN** the owner submits a node that belongs to another project or account
- **THEN** the request is rejected as not found and the existing links are unchanged

#### Scenario: Association during an uncommitted deletion
- **WHEN** a node/chapter deletion has executed but not committed while an association request arrives
- **THEN** the association waits behind the project lock and then rejects the missing node
- **AND** if the association commits first, the deletion later removes the link and keeps the item

#### Scenario: Refresh
- **WHEN** the owner reloads the bank or item after associating nodes
- **THEN** the associations and the node filter are restored

### Requirement: Node deletion keeps questions; project deletion removes links

Deleting a knowledge node or chapter SHALL remove only the bank links to it, keeping the questions.
Deleting a project SHALL remove its bank items, review items, attempts and node links.

#### Scenario: Delete a node
- **WHEN** the owner deletes a knowledge node linked to a bank item
- **THEN** the item still exists, can be practised, and no longer reports the deleted node

#### Scenario: Delete the project
- **WHEN** the owner deletes the project owning a linked bank item
- **THEN** the item, its review entry, attempts and node links are gone
- **AND** items of other projects are unaffected

#### Scenario: Cross-account access
- **WHEN** another account imports, links nodes, or reads an imported item
- **THEN** the response is not found and does not reveal the content
