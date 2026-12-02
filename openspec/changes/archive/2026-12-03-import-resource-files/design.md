# Design

The import endpoint reads an authenticated binary upload with a 10 MiB limit. The binary content
type preserves the preflight requirement for cross-origin browser writes. The resource, original
bytes, and optional project link share the resource creation transaction. Imported metadata
includes the original filename. Listing reads file metadata with the resource and defers its bytes.

The owner downloads the original as an attachment through the existing authentication path.
Deleting the resource deletes its file. Deleting a project removes its resource link and leaves the
library resource available. Imported files are available in API-backed resource views.
