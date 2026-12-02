# Proposal

## Why

The resource library records titles and links. Learners also need to keep original files with a
learning project and retrieve them later.

## What Changes

- Import a local PDF, UTF-8 TXT, or Markdown file of up to 10 MiB into the library.
- Associate the imported file with the current project when the import begins from that project.
- Download the original with the original filename from the resource detail page.

## Capabilities

### New Capabilities

- `resource-file-import` allows authenticated learners to store and retrieve original files.

### Modified Capabilities

None.

## Impact

Reuses resource ownership, project links, and activity logging. Migration 0015 adds the original
file table. The existing resource list and detail responses can include original filename and size.
The original is downloaded on demand.
