# Design

## Scroll anchoring

- The message list keeps `stickToBottom` in a ref, updated by the container's `onScroll`
  (distance to bottom ≤ 64px).
- `useLayoutEffect` runs after DOM commit:
  - initial/session switch: if messages are loaded and non-empty, set `scrollTop = scrollHeight`;
  - afterwards: when stick is true, follow content changes (stream text, tool cards, local user row).
- Session changes are detected with a `lastSession` ref so the mount run does not re-arm the
  initial anchor after it has already fired.
- The chat card gets a viewport-bounded height (`calc(100svh - 11rem)`, min 380px) so the
  message list is the scrolling element; without it the page grows and `scrollTop` is meaningless.
- Stream state is scoped: `transient`/`localUser` carry their `sessionId`, and the stream hook
  exposes `runningSessionId` so the spinner/stop button only appear in the session that owns the
  run; `stop()` targets that session.
- No element spacer/IntersectionObserver.

## Older history

- `GET .../messages?before=` already returns `hasMore`/`nextBefore`; the page keeps one
  `{sessionId, items, cursor}` state.
- Older items render only while their `sessionId` matches the current one, so a switch never shows
  another session's messages.
- Before loading, the page records `scrollHeight`/`scrollTop`; after the new page commits, a
  `useLayoutEffect` adjusts `scrollTop` by the added height (no rAF/commit race).

## Account-level model switcher

- Data: `useMentorCredentials` + `useMentorProviders`; the active row is the item with
  `activeId` (fallback `isActive`).
- One credential: static text. Multiple: a `<select aria-label="切换导师模型">`. None: link to
  settings. Loading: text.
- Switching calls `useActivateMentorCredential` (existing `POST .../activate`); credential
  mutations invalidate only `mentor-credential` queries (not messages), so an in-flight run is not
  refetched mid-stream and the header still reflects the backend `activeId`.
- Errors are shown inline; the select value is derived from backend data, so a failed switch keeps
  the previous selection. Runs are untouched; `send` remains disabled while streaming.

## Out of scope

Chat layout, bubble style, composer redesign, tool-card redesign, Markdown rendering, animation and
theme, responsive overhaul.
