# Tasks

## 1. Persistence and API

- [x] 1.1 Add nullable `archived_at` and owner/status/update-time index; assign migration from actual Alembic head and update migration handoff documents
- [x] 1.2 Extend session summaries and listing with `archivedAt` and `status=active|archived` (default active)
- [x] 1.3 Add owner-scoped idempotent archive and restore operations; reject archive during an active run
- [x] 1.4 Make archived sessions read-only across send, retry, interrupt, resource selection, and mentor-draft creation
- [x] 1.5 Extend permanent deletion transaction to remove session messages and all session-owned mentor drafts; preserve confirmed assessments, attempts, and evidence
- [x] 1.6 Add backend tests for active/archived filters, authorization, idempotency, active-run conflict, read-only enforcement, rollback, and no residual session rows/messages/drafts
- [x] 1.7 Add migration tests for existing sessions defaulting active and upgrade/downgrade behavior

## 2. Interface

- [x] 2.1 Add archive action to active history; after success remove the row from active list and show a restore-location notice
- [x] 2.2 Add Settings → Archived sessions list with project filter, read-only open, restore, and permanent delete
- [x] 2.3 Hide archived sessions from recent-session menu, active workspace session selection, and active project session summaries
- [x] 2.4 Display archived state in a read-only conversation and provide an explicit restore action
- [x] 2.5 Make permanent deletion confirmation explicit about messages, citations, associated mentor drafts, retained independent assessments, and irreversibility; cancel leaves data unchanged
- [x] 2.6 Add frontend tests for archive/restore navigation, read-only archived view, and confirm/cancel delete

## 3. Verification and acceptance

- [x] 3.1 Add API/E2E coverage for archive → Settings list → open → restore → active history
- [x] 3.2 Add E2E coverage for deletion of an empty orphan session and a session with confirmed assessment; assert all session-owned rows are gone while independent assessment data is preserved
- [x] 3.3 Verify cross-account archive/restore/delete isolation and active-run conflict
- [x] 3.4 Run backend/frontend tests, static checks, migration checks, and OpenSpec strict validation
- [x] 3.5 Manual acceptance of archive, restore, and permanent delete confirmation (2026-12-03; see `.scratch/mentor-session-archive-delete/verification-log.md`)
