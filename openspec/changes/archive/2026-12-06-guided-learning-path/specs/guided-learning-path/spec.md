# Spec Delta

## Purpose

定义导师如何将学习目标与项目材料整理成可审核的路径草稿，以及用户确认后如何把选定资料、知识点、任务和计划安排应用到项目。

## ADDED Requirements

### Requirement: A learner can generate a project-bound learning path draft

系统 SHALL let a project owner request a path draft from a goal and bounded preferences. The draft SHALL use readable project resources and knowledge nodes, suggest external search queries, and identify sources for proposed steps. The learner SHALL be able to add selected public URLs or supported files. Draft generation or editing SHALL NOT create project learning records.

#### Scenario: Generate a draft from existing project materials
- **WHEN** an authenticated project owner submits a learning goal and selects available project materials
- **THEN** the system returns a draft with ordered steps, objectives, estimated effort, suggested dates, prerequisites, and source references
- **AND** the draft includes suggested external search queries and a clear way to add selected sources
- **AND** no project learning records are created by generation

#### Scenario: Sources are insufficient
- **WHEN** the project has no readable materials or the goal cannot be supported by available evidence
- **THEN** the system identifies the evidence gap and asks for more materials or clarification
- **AND** it does not invent source citations or mark the goal as covered

#### Scenario: Search page requires sign-in
- **WHEN** the learner opens an external search page that requires sign-in
- **THEN** sign-in occurs only on the provider's own site
- **AND** OpenTutor does not collect credentials, reuse provider cookies, or fetch login-protected content
- **AND** the learner can return with a public URL or upload a supported file

#### Scenario: Candidate bytes remain draft-only
- **WHEN** the learner adds a supported uploaded file or imports a supported public file URL into a draft
- **THEN** the source, validation status, file metadata and bounded bytes are stored against that draft
- **AND** ordinary draft JSON returns candidate metadata but never file bytes
- **AND** resources, knowledge nodes, tasks and plan entries remain unchanged

#### Scenario: Candidate write uses the reviewed draft version
- **WHEN** a candidate is added or removed using a stale draft version
- **THEN** the service returns a draft-version conflict without partially changing the draft or candidate list
- **AND** replaying an already stored identical candidate returns the existing candidate without duplication

### Requirement: A learner can review and edit the complete proposal before applying it

系统 SHALL let the project owner inspect and edit proposed steps, order, fields, prerequisites and dates before application. Source IDs and paragraph IDs SHALL remain server-resolved and read-only. Every edit SHALL use the reviewed draft version and revalidate references. No project record SHALL be written until explicit application.

#### Scenario: Remove a proposed step before applying
- **WHEN** the learner removes or reorders a proposed step
- **THEN** the saved draft reflects that edit
- **AND** no learning record is created until application

#### Scenario: Edit and reorder generated steps
- **WHEN** the learner edits step fields or order and saves with the current draft version
- **THEN** the draft stores the edited order and fields
- **AND** the server retains the original source/paragraph references rather than accepting client-supplied source metadata
- **AND** a stale version returns a draft conflict without partial changes

#### Scenario: Generated inputs change
- **WHEN** the goal, timeframe, effort or selected evidence changes after steps exist
- **THEN** the steps remain in the draft and are marked as requiring regeneration
- **AND** regenerating requires explicit confirmation that replaces them; cancelling keeps the current steps

#### Scenario: External candidate is not importable
- **WHEN** a candidate is HTML or another unsupported type
- **THEN** the system shows it as an external link with a clear non-importable status
- **AND** it is not presented as readable project evidence

### Requirement: Applying a reviewed path creates linked project learning records

On explicit confirmation, the system SHALL import only selected and supported external files, create the reviewed chapter and knowledge nodes, link their selected project resources and same-project prerequisites, create the reviewed tasks, and schedule only the tasks for which the learner accepted a date. The applied path SHALL retain a mapping to created records. The first release SHALL NOT create assessments or claim mastery without existing assessment evidence.

#### Scenario: Apply an accepted plan
- **WHEN** the project owner confirms a valid reviewed path
- **THEN** the selected resources are associated with the project
- **AND** the chapter, knowledge nodes, resource links, tasks, and accepted plan entries appear in their existing project views
- **AND** the path page links to those records

#### Scenario: A step has no accepted date
- **WHEN** the learner leaves a step unscheduled
- **THEN** its task is created without a plan entry

#### Scenario: Knowledge has no assessment evidence
- **WHEN** the applied path contains a newly created knowledge node with no completed assessment
- **THEN** the node remains “未评估” and no numeric mastery is shown

### Requirement: Path application is atomic and idempotent

Applying one draft version SHALL commit its selected resource imports, path records, knowledge records, tasks, plan entries and record mappings as one logical operation. If any required write fails, the system SHALL leave no partial applied records and SHALL keep the draft retryable. Repeating or concurrently submitting the same application SHALL return the same created record identifiers rather than duplicate records.

#### Scenario: A write fails partway through application
- **WHEN** a database error occurs after one or more proposed records have been inserted but before the application completes
- **THEN** all writes from that application are rolled back
- **AND** the draft remains available for retry

#### Scenario: The same draft is applied twice
- **WHEN** the owner repeats an application request for an already applied draft version
- **THEN** the response returns the original applied result and identifiers
- **AND** no duplicate resources, nodes, tasks or plan entries are created

#### Scenario: Two requests apply the same draft concurrently
- **WHEN** two valid requests attempt to apply the same draft version at the same time
- **THEN** one application is committed
- **AND** both requests observe the same applied result

### Requirement: Draft and application access is isolated by account and project

The system SHALL verify that the authenticated account owns the project and all referenced resources, chapters, nodes, drafts and application records. A draft SHALL remain bound to the project where it was created. A deleted or inaccessible project or source SHALL prevent application without disclosing another account’s data.

#### Scenario: Another account requests a draft
- **WHEN** a caller reads, edits, applies, or deletes another account's path draft
- **THEN** the system reports not found and reveals no draft content

#### Scenario: A source leaves the project before application
- **WHEN** a selected source is deleted or no longer associated with the draft's project before application
- **THEN** application fails with a source-unavailable response
- **AND** no partial records are created

### Requirement: Public source retrieval is bounded and treats fetched content as untrusted

External discovery SHALL open configured search pages and accept user-selected URLs/files. The application SHALL NOT scrape search results or require provider credentials. Fetching SHALL be restricted to public HTTP(S), bounded size/time, supported types, and revalidated redirects. Fetched content SHALL be treated as untrusted data and SHALL NOT authorize model tools or writes.

#### Scenario: External file is eligible for import
- **WHEN** a public candidate resolves to a readable PDF, UTF-8 TXT, or Markdown file within the configured size limit
- **THEN** it is offered for explicit user selection and its source URL is retained after import

#### Scenario: External URL targets a private address
- **WHEN** a candidate or redirect resolves to localhost, a private network, or a prohibited address
- **THEN** the fetch is rejected and no project resource is created

#### Scenario: Learner uses project materials only
- **WHEN** the learner does not add an external candidate
- **THEN** the system requires an explicit project-only choice before generating a project-material-only draft
- **AND** it does not claim that external search was completed
