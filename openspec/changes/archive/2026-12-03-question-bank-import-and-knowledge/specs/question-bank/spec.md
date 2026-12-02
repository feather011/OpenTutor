# Spec Delta

## ADDED Requirements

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
