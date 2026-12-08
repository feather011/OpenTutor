# Design: Mentor Workspace Consolidation

## Context and Current Behavior

- Every mentor session belongs to one project and cannot be moved to another project.
- `general` does not pre-search resource text. It may use the existing read-only project learning-data
  tools; its resource excerpt tool is restricted to resources selected for that session.
- `project` pre-searches readable resources currently linked to the project. `selected` searches only
  the session's selected-resource snapshot. These two modes do not attach the general-chat tools.
- New sessions currently default to `general` when no scope is supplied. Resource-detail links pass
  `selected` explicitly.
- Retry uses the saved scope and selected-resource snapshot for the original user turn. A scope
  change applies to the next new turn. History filtering and current project membership checks are
  shared by send and retry.
- Activity and citations currently have separate top-level disclosures; source excerpts have their
  own on-demand expansion and are re-read from the server before citation navigation.
- The standalone mentor and the reading-side mentor share message rendering, but the reading panel
  has less horizontal space.

These are existing semantics to preserve. This change is a presentation and default-selection design,
not a retrieval redesign.

## Decisions

### D1. Conversation-first page hierarchy

The workspace shows the conversation directly. A compact identity row names the session's bound
project and session title, with a clear new-session action. The new-session flow selects a project;
opening the page alone does not create an empty session. The existing sidebar recent-session shortcut
remains. Full history, archive, restore and permanent delete remain in Settings → History.

The page does not repeat a large “学习导师” description header, separate history button, or session
list. The project name remains visible in an existing conversation so the learner can tell which
project the mentor can access.

### D2. One disclosure for answer activity and citations

Each answer with recorded retrieval, tools, verified citations or failure has one disclosure directly
below its body. It is collapsed by default and summarizes only persisted facts: current scope,
retrieval/coverage counts when recorded, citation count, and partial/failure state. Ordinary answers
without recorded activity do not render an empty disclosure.

Expanding it reveals separate readable sections for scope, retrieval, evidence passed to the model,
tool calls and verified citations. No raw tool JSON, provider errors, secrets, prompts or unauthorized
resource text is displayed. Each citation excerpt remains individually collapsed. Opening an excerpt
re-reads the current server segment; navigation occurs only when the resource remains available and
the excerpt matches the saved citation.

The disclosure uses a native button (or equivalent accessible disclosure) with keyboard support,
`aria-expanded` and a stable controlled region. Only one top-level open/close control is shown per
answer; child excerpt controls remain independently operable.

### D3. Scope names describe actual behavior

The UI keeps the existing three values and their backend behavior:

| UI label | Actual behavior |
| --- | --- |
| 不主动搜索 | No pre-search of resource text. Existing read-only project-data tools remain available in general chat; excerpt reads remain restricted to this session's selected resources. |
| 搜索项目资料 | Pre-search readable resources currently linked to this project for each new message. |
| 只搜索已选资料 | Pre-search only the resources selected for this session; a focused question uses only its verified selected paragraph. |

The short helper text updates with the selected mode. It must not describe general chat as having no
project access, and it must distinguish pre-search from later tool reads.

### D4. Entry-specific default scope

For a new project-bound mentor session, absent an explicit scope parameter means `project` (搜索项目
资料). Entry from a resource detail continues to pass `selected` (只搜索已选资料). Existing sessions
retain the scope of each saved turn; changing the composer selection affects only the next new turn.
Retry always reuses the original saved scope and resource snapshot.

This default is a client/session-entry choice only. It does not change the API's persisted turn scope,
the retrieval algorithm, or the meaning of explicit `general` requests.

### D5. Composer groups controls by task

The composer keeps response mode, selected-resource control, active model, prompt and send/practice
actions together. Model choices and a Settings link appear only after the user opens the current-model
control. The current model name stays visible in its compact state. Resource selection can collapse to
“本轮资料 · N 份” to avoid consuming the prompt width.

Existing controls (send, stop, retry on the failed answer, generate exercise) keep their semantics.
Archived sessions remain read-only and visibly identify this state.

### D6. Data-source notice location

Repeated page-footer “真实数据 / 演示数据” notices are removed from product pages. Settings remains
the place that explains whether the current data source persists to the account. This changes only
presentation; it does not alter data source selection or storage.

### D7. Visual direction and responsive behavior

Use a quiet “textbook margin note” visual language: warm-neutral canvas, white mentor messages,
muted pale-green learner bubbles, dark green only for active/verified learning states, thin borders,
and readable Chinese line-height. Preserve the existing project font stack and Markdown/KaTeX
rendering. Avoid decorative dashboard cards, gradients and extra status badges.

On narrow screens, keep project/session identity compact, stack composer controls instead of forcing
one row, preserve message text wrapping, and retain the reading-page split/toggle behavior. No
horizontal page overflow is permitted at 390 px.

## Low-fidelity Wireframes

### Desktop

```text
┌────────────── navigation ─────────────┐┌───────────────────────────────────────────┐
│ 今天 / 项目 / 资料 / 复习              ││ 代数学习  ·  函数极限复习       [新会话] │
│ …                                      │├───────────────────────────────────────────┤
│ 学习导师 [最近会话⌄]                   ││ 你  (pale green)                           │
│ 设置                                   ││ 这段内容的核心概念是什么？                │
│                                        ││                                           │
│                                        ││ 导师 (white)                              │
│                                        ││ 用正文、列表、公式回答……                  │
│                                        ││ [本轮依据 · 搜索项目资料 · 引用 2 处  ⌄] │
│                                        │├───────────────────────────────────────────┤
│                                        ││ [搜索项目资料⌄] [本轮资料 2 份⌄] [模型⌄]│
│                                        ││ ┌───────────────────────────────────────┐ │
│                                        ││ │ 输入问题…                              │ │
│                                        ││ └───────────────────────────────────────┘ │
│                                        ││ [生成练习]                         [发送] │
└────────────────────────────────────────┘└───────────────────────────────────────────┘
```

### Narrow viewport

```text
┌──────────────────────────────────┐
│ 项目名 · 会话名              [＋] │
├──────────────────────────────────┤
│ 你（浅绿）                        │
│ 导师（白色）                      │
│ 本轮依据 · 搜索项目资料 · 引用 2 ⌄│
├──────────────────────────────────┤
│ [搜索项目资料⌄]          [模型⌄] │
│ [本轮资料 · 2 份⌄]               │
│ 输入问题…                         │
│ [练习]                      [发送]│
└──────────────────────────────────┘
```

## Risks and Mitigations

- **Scope label could imply broader access than implemented.** Keep helper descriptions tied to the
  actual service behavior and test the three modes with project, selected and unselected resources.
- **Changing the new-session default could surprise callers.** Preserve explicit URL scope; make
  resource-detail entry explicitly pass `selected`; test absent, `project` and `selected` parameters.
- **Combining disclosures could hide useful details.** Keep a one-line summary visible and expose
  separate sections after one action; preserve per-source verification controls.
- **Layout refactor could regress reading panel or archive state.** Use the shared renderer and verify
  both desktop workspace and narrow reading panel, including archived read-only sessions.

## Validation Plan

- OpenSpec strict validation for the change and full workspace.
- Tests for default scope by entry point, explicit scope preservation, retry snapshot preservation,
  one collapsed activity/citation control and independent excerpt expansion.
- Browser checks at desktop and 390 px for project identity, model popover, citation collapse,
  Markdown wrapping, and no horizontal overflow.
- No backend/database/API changes are planned; run affected backend tests only if implementation
  later crosses those boundaries.
