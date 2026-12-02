# Spec Delta

## Purpose

Defines how a learner enters and moves through the reading workspace: a prominent start-reading entry, a reading/mentor layout on desktop and mobile, selection-to-question transitions, verified citation returns, and the handoff to practice.

## ADDED Requirements

### Requirement: Resource detail offers start reading

For a resource with a readable file, the resource detail SHALL present 读原文 as a primary action. It SHALL open the reading page for the resource, using the only linked project or asking the learner to choose among linked projects. It SHALL NOT change the project's mentor selection merely by opening the reader.

#### Scenario: Single linked project
- **WHEN** the learner activates 读原文 on a resource linked only to project P
- **THEN** the reading page opens for that resource and P without an extra dialog

#### Scenario: Multiple linked projects
- **WHEN** the resource is linked to several projects
- **THEN** the learner chooses one and the reading page opens for that project

#### Scenario: Unlinked resource
- **WHEN** the resource has no project
- **THEN** the detail explains that it must first be linked to a project and does not offer a broken reader

### Requirement: Import preserves the learner's project context

Import started inside a project SHALL associate the new resource with that project without asking again. Global import SHALL let the learner choose one or more existing projects in the same step, or save the resource to the library without a project.

#### Scenario: Project-scoped import
- **WHEN** the learner imports a file from a project's resource area
- **THEN** the resource is linked to that project without a second project prompt

#### Scenario: Global import with projects
- **WHEN** the learner imports from the global library and selects project P
- **THEN** the resource is saved and linked to P

#### Scenario: Save without a project
- **WHEN** the learner imports globally and chooses no project
- **THEN** the resource is saved to the library and the detail explains how to link it later

### Requirement: Selection asks in the mentor and returns to the same paragraph

On a narrow viewport, asking about a selected paragraph SHALL switch to the mentor view and focus the composer. A verified citation jump SHALL switch back to the reading view before scrolling to and highlighting the cited paragraph.

#### Scenario: Ask from mobile reading view
- **WHEN** the learner selects a paragraph on a 390 px viewport and activates 就所选提问
- **THEN** the mentor view is shown and the composer receives focus

#### Scenario: Citation return on mobile
- **WHEN** a citation verifies successfully while the mentor view is shown
- **THEN** the reading view is shown first, and only after it is visible is the page scrolled to the cited paragraph and the paragraph highlighted

#### Scenario: Target is actually in view
- **WHEN** the cited paragraph was off-screen before the jump
- **THEN** it is inside the viewport after the reading view returns and is highlighted

#### Scenario: Citation verification fails
- **WHEN** the cited quote no longer matches or the resource is no longer readable
- **THEN** the page stays put and explains why the jump did not happen

### Requirement: Mentor answers render Markdown

Assistant messages SHALL render Markdown (bold, lists, code and formulas) on both the mentor workspace and the reading page through the shared message component.

#### Scenario: Markdown answer
- **WHEN** an assistant answer contains bold, a list or a code block
- **THEN** it is rendered as formatted content rather than raw markers

### Requirement: Citations stay collapsed until expanded

A citation SHALL show only its source name and page or paragraph by default. Expanding it SHALL verify the current segment and show the quoted original text; collapsing it SHALL hide the whole body again. Verification failures SHALL be explained inside the citation card.

#### Scenario: Default citation
- **WHEN** an answer contains citations
- **THEN** each citation shows only the source name and page or paragraph

#### Scenario: Expand and collapse
- **WHEN** the learner expands a citation and then collapses it
- **THEN** the original text appears on expand and disappears completely on collapse

#### Scenario: Verification fails
- **WHEN** the cited segment cannot be read or no longer matches
- **THEN** the citation card explains the failure without leaving the page

### Requirement: Reading works with cached and first-open resources

Citation repositioning SHALL work whether the target resource's text is already cached or is being opened for the first time, including a B → A → B return without a page reload.

#### Scenario: Return to a cached resource
- **WHEN** the learner opens B, jumps to A, then jumps back to B
- **THEN** B scrolls to the cited paragraph and highlights it without a refresh

#### Scenario: First opening the target
- **WHEN** the cited resource has not been opened before
- **THEN** the reader waits for its paragraphs, then scrolls to and highlights the target

### Requirement: Reading offers a project question entry without selection

When no paragraph is selected, the reading page SHALL explain how to ask about a selection and SHALL provide a direct entry to project-scoped mentor questions.

#### Scenario: No selection
- **WHEN** the learner opens the reading page without selecting text
- **THEN** the mentor panel explains paragraph selection and offers the project question entry

### Requirement: Reading offers practice only where generation is supported

The reading page SHALL offer 练两题 for TXT and Markdown resources and SHALL keep the existing reading, selection and citation behavior for text PDFs. The practice action SHALL show a generating state and, on success, take the learner to an answerable two-question page.

#### Scenario: Markdown practice entry
- **WHEN** the learner activates 练两题 on a Markdown resource
- **THEN** generation starts from that resource and success opens the answer page

#### Scenario: Leaving while generating
- **WHEN** the learner starts practice on resource A and moves to resource B before generation finishes
- **THEN** A's late result does not navigate the learner away from B

#### Scenario: PDF unchanged
- **WHEN** the learner reads a text PDF
- **THEN** paged reading, selection and citations behave as before and no unsupported practice entry is offered
