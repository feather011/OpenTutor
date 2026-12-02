# Design

## Data model

- `mentor_credentials`: drop `uq_mentor_credentials_user`; add `name String(100) NOT NULL DEFAULT ''`
  and `is_active Boolean NOT NULL DEFAULT false`; add index `(user_id, is_active)` for lookups.
- No database partial unique index: SQLite/PostgreSQL syntaxes differ and the MVP runs a single
  worker. The “one active per account” invariant is enforced by `MentorCredentialService` inside
  one transaction (`UPDATE ... SET is_active = false` then set the target row true).
- Encryption envelope unchanged: AAD already binds `user_id`, `credential_id`, provider and key
  version, so updating a credential re-encrypts under the same id.

## Migration 0014

Explicit table rebuild (create → copy → drop → rename) because SQLite cannot drop a named unique
constraint in place. Copy binds `active=True` as a parameter (portable boolean) and sets
`name = provider`. Downgrade keeps, per user, the row ordered by `is_active DESC, updated_at DESC`.

## Service

- `list`, `create`, `update`, `delete`, `activate`, `load` (active only).
- Create validates provider/model/params with AgentScope `CredentialFactory` before writing;
  the first row becomes active; the limit is 5 rows per account.
- Delete of the active row promotes the most recently updated remaining row.
- `load` never falls back to another row when the active one is missing; `mentor_credential_required`
  is raised instead.

## API

| Method | Path | Semantics |
| --- | --- | --- |
| GET | `/api/mentor/credentials` | `{items: [{id,name,provider,model,parameters,isActive,formatVersion,keyVersion,updatedAt}], activeId}` |
| POST | `/api/mentor/credentials` | create (201), first row active |
| PATCH | `/api/mentor/credentials/{id}` | replace secret/model/name/params |
| POST | `/api/mentor/credentials/{id}/activate` | switch active |
| DELETE | `/api/mentor/credentials/{id}` | delete, promote fallback |
| POST | `/api/mentor/credentials/test` | unchanged (form-only probe) |

No secret is ever returned. Cross-account ids are 404.

## Frontend

- Settings page: credential list (name, provider title, model, active badge, use/edit/delete) plus
  one add/edit form. Editing requires re-entering secret fields (they are not readable).
- Hooks: `useMentorCredentials`, create/update/activate/delete mutations; workspace derives
  “configured” from a non-empty list.
- E2E cleanup deletes only the credential ids created by the test.
