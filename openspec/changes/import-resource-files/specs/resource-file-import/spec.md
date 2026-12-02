# Resource file import

## ADDED Requirements

### Requirement: A learner can import an original file

The library and project resource pages SHALL allow an authenticated learner to import a PDF, UTF-8
TXT, or Markdown file. The import SHALL preserve bytes and filename, and link the resource to the
selected project when supplied. The service SHALL reject unsupported, empty, and oversized files.

#### Scenario: Import into an owned project

- **WHEN** a learner selects a supported local file of up to 10 MiB in their project's resources
- **THEN** the resource appears in that project and its owner's library
- **AND** the resource detail provides a download for the original

#### Scenario: Reject a file or project outside the allowed scope

- **WHEN** the file is unsupported, empty or oversized, or the requested project is not owned by the learner
- **THEN** no resource, stored file, or project link is created

### Requirement: An original file follows its resource ownership

The download endpoint SHALL require the requester to own the resource and SHALL return the
original bytes as an attachment. Deleting the resource SHALL remove the stored original.

#### Scenario: Download or delete the original

- **WHEN** the owner downloads the file
- **THEN** it retains its original filename and contents
- **AND** other accounts cannot find the original by its identifier
- **AND** deleting the resource removes the original
