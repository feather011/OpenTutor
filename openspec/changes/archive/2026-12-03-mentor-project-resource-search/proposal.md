## Why

The mentor can explain a known short document through the Stage 1 resource reader. Learners also ask questions when they remember the idea but cannot identify the file, or when the answer is buried deep in a long note. The existing library search checks resource titles and source names. It cannot find evidence inside documents.

## What Changes

- Offer an explicit “按资料回答” mode in project-bound mentor chat. It opens with “项目资料” and can be restricted to “已选资料”. The resource detail “问导师” path opens in the selected-resource scope.
- Find relevant paragraphs in readable TXT and Markdown using the current question, with ranked excerpts, coverage reporting and the existing expandable citations.
- Surface no credible match, unreadable materials and partial search coverage separately. Preserve follow-up options without silently broadening scope.
- Verify the workflow with a long note, multiple files, Chinese and technical terminology, a same-title distraction, absent evidence and permission changes.

## Capabilities

### New Capabilities

- `mentor-project-resource-search`: Read-only, scoped paragraph retrieval for questions asked in resource-answering mode.

### Modified Capabilities

- The existing direct excerpt tool, general mentor conversation and Stage 1 exercise behavior retain their contracts.

## Impact

Mentor workspace controls and turn request handling, resource text and project association, retrieval results, verified citation storage and presentation. Stage 1 source controls and citation rendering are reused. The first increment needs no indexing worker, embedding provider or extension; it does need one nullable `answer_scope` column on mentor messages so retry keeps the original scope (migration number assigned at implementation). PDF extraction, global-library search, semantic retrieval and exercise integration are separate work.
