# Issue tracker: Local Markdown

`.scratch/` holds OpenTutor's lightweight working records: verification logs, review notes, and small auxiliary tickets. It is **not** a specification or design store.

## Ownership

- **OpenSpec owns specifications and design.** Change proposals, requirements, design decisions and task lists live under `openspec/changes/<change>/`. Do not copy them into `.scratch/`.
- **`.scratch/` owns execution evidence.** Browser verification logs, review notes, and tickets for small work that does not warrant an OpenSpec change.
- When the two overlap, OpenSpec wins for what should be built; `.scratch/` records what was actually observed or verified.

## Conventions

- One effort per directory: `.scratch/<feature-slug>/`.
- Verification records: `.scratch/<feature-slug>/verification-log.md`.
- Review notes: `.scratch/<feature-slug>/review-<topic>.md`.
- Optional small-work tickets: `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`. Use these only for work that has no OpenSpec change.
- Record state as a `Status:` line near the top of a ticket file.
- Append comments and conversation history to the bottom of the file under a `## Comments` heading.

## When a skill says "publish to the issue tracker"

Create a file under `.scratch/<feature-slug>/` following the conventions above. If the work is already covered by an OpenSpec change, record the evidence under the matching `.scratch/<change-name>/` directory and link to `openspec/changes/<change>/` instead of restating its specification.

## When a skill says "fetch the relevant ticket"

Read the file at the referenced path. The user will normally pass the path or the issue number directly.

## Forbidden

- Do not create `.scratch/<feature-slug>/spec.md` or `design.md`; those belong to OpenSpec.
- Do not maintain a second task list beside `openspec/changes/<change>/tasks.md`.
