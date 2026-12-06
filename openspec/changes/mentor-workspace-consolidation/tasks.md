## 0. Design alignment

- [x] 0.1 Inspect current mentor workspace, scope, history, citation and navigation contracts.
- [x] 0.2 Confirm one combined collapsed activity/citation disclosure and entry-specific new-session scope defaults.
- [x] 0.3 Record the current behavior and preserve backend scope, history, retry, citation and archive semantics.

## 1. Workspace hierarchy

- [x] 1.1 Replace redundant page-level mentor header with compact project/session identity and a new-session action.
- [x] 1.2 Keep recent-session navigation lightweight; keep complete history and lifecycle controls in Settings.
- [x] 1.3 Remove repeated page-level data-source notices while retaining the explanation in Settings.

## 2. Answer evidence disclosure

- [x] 2.1 Merge activity and citation summary into one collapsed-by-default per-answer disclosure.
- [x] 2.2 Keep source excerpts individually collapsed and preserve server re-read, comparison and safe navigation.
- [x] 2.3 Verify keyboard behavior, `aria-expanded`, persisted history rendering and no empty disclosure for ordinary answers.

## 3. Scope and composer

- [x] 3.1 Default a new project-bound session to project-resource search when no scope is explicit.
- [x] 3.2 Preserve selected-resource default for resource-detail entry and preserve explicit general scope.
- [x] 3.3 Explain all three existing scope behaviors accurately without changing service semantics.
- [x] 3.4 Group scope, selected resources, model popover, prompt and existing actions around the composer.
- [x] 3.5 Verify retry retains the original turn scope and resource snapshot.

## 4. Responsive visual treatment

- [x] 4.1 Apply the approved restrained textbook-margin visual direction using existing fonts and tokens where practical.
- [x] 4.2 Verify desktop and 390 px layouts, long Markdown, code, formulas and filenames without horizontal overflow.
- [x] 4.3 Verify the shared message/evidence presentation in both mentor workspace and reading-side panel.
- [x] 4.4 Verify archived sessions remain visibly read-only and all existing send/stop/practice controls retain behavior.

## 5. Integration and acceptance

- [x] 5.1 Add focused unit/component coverage for scope defaults, disclosure state and control placement.
- [x] 5.2 Run affected frontend checks and mentor/reading Playwright flows.
- [x] 5.3 Run OpenSpec strict validation and document any environment-only skips.
- [x] 5.4 Complete browser acceptance of new session, resource entry, scope behavior, citations, history and mobile layout; see the 2026-12-05 run in the verification log.
