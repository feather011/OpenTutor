# reading-workspace Specification

## Purpose
Defines how a learner enters and moves through the reading workspace: a prominent start-reading entry, a reading/mentor layout on desktop and mobile, selection-to-question transitions, verified citation returns, and the handoff to practice.

## Requirements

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

### Requirement: Selected text enters the mentor composer directly

Selecting text within one paragraph SHALL attach the selected text to the mentor composer as context, switch to the mentor view on a narrow viewport, and focus the composer without requiring a second button click. The selected text is a display-only preview; the server SHALL continue to resolve and verify the source paragraph. A verified citation jump SHALL switch back to the reading view before scrolling to and highlighting the cited paragraph.

#### Scenario: Select text with the mouse
- **WHEN** the learner selects text within one paragraph
- **THEN** the mentor composer shows the selected text as a context attachment and receives focus

#### Scenario: Select text on mobile
- **WHEN** the learner selects text within one paragraph on a 390 px viewport
- **THEN** the mentor view opens, the selected text appears as context, and the composer receives focus

#### Scenario: Remove selected context
- **WHEN** the learner removes the selected-text attachment
- **THEN** the next question is sent without paragraph focus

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

Enumerated content SHALL render each item on its own line, and long message text SHALL wrap within the message bubble.

#### Scenario: Markdown answer
- **WHEN** an assistant answer contains bold, a list or a code block
- **THEN** it is rendered as formatted content rather than raw markers

#### Scenario: Enumerated answer
- **WHEN** an assistant answer lists multiple items
- **THEN** each item is a separate Markdown list item and long lines wrap inside the message bubble

### Requirement: Mentor message roles are visually distinct

User messages SHALL use a pale green bubble and mentor messages SHALL use a neutral white surface in light mode, with corresponding readable theme colors in dark mode.

#### Scenario: Distinguish speakers
- **WHEN** user and mentor messages appear in the same conversation
- **THEN** their bubble backgrounds make the two roles immediately distinguishable

### Requirement: Citations stay collapsed until expanded

The citation section SHALL be collapsed by default and SHALL let the learner collapse or expand the whole source list. Each citation SHALL also show only its source name and page or paragraph by default. Expanding an individual citation SHALL verify the current segment and show the quoted original text; collapsing it SHALL hide the whole body again. Verification failures SHALL be explained inside the citation card.

#### Scenario: Default citation
- **WHEN** an answer contains citations
- **THEN** the source list is collapsed and its toggle shows the citation count

#### Scenario: Expand and collapse the source list
- **WHEN** the learner opens and then closes the source-list toggle
- **THEN** all citation cards appear on open and are hidden on close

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

### Requirement: The reading mentor can read the open resource

The reading mentor panel SHALL identify the resource currently open. Before sending any question from that panel, it SHALL add that resource to the session's selected resources and place it first, whether or not the learner selected a paragraph.

#### Scenario: Ask about the open resource without selecting text
- **WHEN** the learner asks a question from the reading page without selecting a paragraph
- **THEN** the open resource is selected for the session before the mentor request, and the panel identifies it as readable for the question

#### Scenario: Ask about a selected paragraph
- **WHEN** the learner asks about a selected paragraph
- **THEN** the open resource is selected before the focused question is sent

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

### Requirement: The reading mentor offers the teaching approach

The reading mentor panel SHALL offer the same `auto`, `direct`, `hint` and `guided` approaches as the workspace composer, defaulting to `auto` and affecting only subsequently sent messages. The control SHALL keep the learner's choice while the panel stays open. The two composers SHALL share the control contract, not a merged input area. The control SHALL be keyboard operable and SHALL NOT cause horizontal overflow at 390 px.

#### Scenario: Focused question with a hint
- **WHEN** the learner selects text, chooses `hint` and sends from the reading panel
- **THEN** the request carries `hint`
- **AND** it still uses the selected paragraph and selected scope

#### Scenario: Selection captured at click
- **WHEN** the learner clicks send with `hint` and changes the control while the open resource is being preselected
- **THEN** the request still carries `hint`

#### Scenario: Changing the approach keeps focus
- **WHEN** the learner has a focused paragraph and changes the teaching approach
- **THEN** the focused paragraph, the open resource preselection and selected scope stay unchanged

#### Scenario: Open-resource question with guidance
- **WHEN** the learner asks about the open resource without selecting text and chooses `guided`
- **THEN** the open resource is preselected as before and the request carries `guided`

#### Scenario: Reopen the reading page
- **WHEN** the learner returns to the reading page after choosing `hint`
- **THEN** the control shows `auto`

#### Scenario: Narrow reading panel
- **WHEN** the panel is used at a 390 px viewport
- **THEN** the control remains operable without horizontal overflow
