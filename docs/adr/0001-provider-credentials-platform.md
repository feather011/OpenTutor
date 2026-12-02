# ADR 0001 — Provider Credentials as Platform Infrastructure

- Status: Proposed (design accepted for the Interactive Exploration Lab prerequisite)
- Date: 2026-11-25
- Related: `openspec/changes/interactive-exploration-lab/`,
  `openspec/changes/archive/2026-12-03-mentor-credentials-multi/`, `docs/product/interactive-exploration-lab-contract.md`

## Context

Mentor currently owns the model-provider credential vault:

- table `mentor_credentials`;
- service `MentorCredentialService` in `app/domain/mentor_credentials.py`;
- one `is_active` row per account, used by Mentor runs;
- AES-256-GCM envelope with AAD prefix `mentor-credential`.

The Lab needs the same vault but must not depend on Mentor state. A Lab preference that silently
inherits Mentor's active credential would couple the two products and make deletions ambiguous.

The existing ciphertext is already persisted. Any rename that changes the AAD prefix would make
every historical credential undecryptable.

## Decision

1. Make the vault a platform capability:
   - table `provider_credentials`;
   - model `ProviderCredentialRow` (platform models);
   - service `ProviderCredentialService` (platform domain);
   - `MentorService` and `LabAssistantService` receive the same service via DI.
2. Keep the encryption wire format unchanged:
   - AAD prefix `mentor-credential` is a **format constant** for `format_version=1`;
   - AAD remains `mentor-credential|v{format_version}|{user_id}|{credential_id}|{provider}|key{key_version}`;
   - migration 0015 does not rewrite `secret_ciphertext`, `format_version` or `key_version`.
3. Keep the Mentor HTTP contract unchanged:
   - `/api/mentor/credentials` routes, response shapes, active behavior and error codes stay;
   - the route layer delegates through `MentorService` to the platform service;
   - internal class imports are updated atomically; no permanent dual naming.
4. Separate selections:
   - Mentor uses `provider_credentials.is_active`;
   - Lab uses `exploration_settings.preferred_credential_id`;
   - neither selection writes the other; Lab never initializes from Mentor's active.
5. Fail closed:
   - null Lab preference → `lab_credential_required` (`not_configured`);
   - dangling preference → `lab_credential_required` (`preferred_missing`);
   - undecryptable/unusable → `lab_credential_unavailable`;
   - never fall back to Mentor active, another credential, or Fake.
6. Migration 0015 is DDL-only:
   - preflight row/ciphertext counts and one-active invariant;
   - rename table, replace the index, optionally rename the PostgreSQL PK constraint;
   - postflight counts unchanged;
   - downgrade reverses names and preserves rows;
   - PostgreSQL DDL is transactional; SQLite requires a pre-upgrade backup;
   - startup rejects a mixed old/new schema.

## Consequences

Positive:

- Mentor and Lab share only the vault and the low-level AgentScope adapter, not sessions, prompts,
  tools or run state.
- Existing ciphertext and the existing Mentor API remain valid.
- Deleting a Lab preference cannot silently change Mentor behavior.

Costs and risks:

- The rename touches uncommitted Mentor code and migration tests; it must be behavior-neutral.
- SQLite cannot reliably roll back all DDL, so production SQLite needs a backup step.
- A future format version may adopt a new AAD prefix only with dual-read and re-encryption.
- The main credential spec remains named `mentor-credentials` because the platform rename adds no
  new product capability. A future platform spec can be extracted when a third consumer appears.

## Alternatives considered

- **Lab reads `mentor_credentials` directly.** Rejected: creates a Mentor→Lab runtime dependency.
- **Lab inherits Mentor's active credential.** Rejected: deleting Mentor's active would silently
  change Lab; the product requires an explicit Lab choice.
- **Change AAD to `provider-credential`.** Rejected: invalidates all existing ciphertext.
- **New platform HTTP API in v1.** Deferred: the service boundary is sufficient; Mentor's route is
  the compatibility facade and Lab settings returns metadata for selection.
- **Copy credentials into a Lab table.** Rejected: duplicates secrets and breaks rotation/deletion.

## Open questions for human acceptance

- Whether the PostgreSQL primary-key constraint rename is required in 0015 or can remain legacy.
- Whether `mentor-credentials-multi` can be archived before this change; the design assumes it can
  be accepted first.
- Whether SQLite production deployments exist; if not, the backup note is still required for
  staging but the production path is PostgreSQL.
