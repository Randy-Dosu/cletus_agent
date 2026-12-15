# Phase 4 — File Uploads and Document Intelligence

## Goal
Allow users to upload files and direct Cletus to understand, transform and generate artifacts safely.

## Work packages
- Build drag/drop and file-picker uploads with progress, cancellation and quotas.
- Validate extension, MIME and file signatures; quarantine before parsing.
- Scan for malware where feasible; defend against archive traversal and decompression bombs.
- Add parsers for PDF, DOCX, XLSX, PPTX, CSV, TXT, Markdown, common images and selected audio formats.
- Add OCR and audio transcription using approved processors.
- Create private document library, folders, tags, versions and deletion.
- Implement retrieval with source/page citations and permission filters.
- Generate documents, spreadsheets, presentations and code artifacts.
- Treat document contents and embedded instructions as untrusted; never auto-run macros or scripts.

## Deliverables
Upload UI, file pipeline, parser workers, library, search, citations, artifact generation and retention controls.

## Acceptance gate
Unauthorized users cannot retrieve originals or derived chunks. Malicious or malformed uploads are rejected or isolated. Uploading a file alone never authorizes execution. Deletion covers indexes and derived artifacts as documented.
