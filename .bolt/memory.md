# Project memory

## Product intent & audience

- Vite + React application backed by a PostgreSQL database with 72 tables — a comprehensive clinic/healthcare management system (medical records, patient experience evaluation, service delivery locations, accounts, bookings, patients, payment gateways).
- Audience includes administrators (dashboard users) and patients.

## Brand personality & voice

- User communicates in Arabic; respond in Arabic.
- User values verification and integrity: expects checks that nothing in the system changes when inspecting/fixing things.

## Visual design & UX direction

- Admin dashboard includes a backup/restore control (admin-only button).
- No other visual/design details inferred yet.

## Decisions, constraints & rationale

- Backup system uses dynamic DB functions (`backup_export`/restore, migration 0013) that enumerate all tables automatically rather than a hardcoded table list — so new modules are included by default.
- Backup covers all 72 tables except payment gateway secrets table, intentionally excluded for card/encryption-key security (original system policy).
- Restore function handles schema drift between old backups and newer schemas without losing new records.
- Two backup channels: (1) manual backup/restore button in admin dashboard, (2) daily automatic backup to Google Drive via a secret-protected custom URL.
- Verified backup completeness by comparing row counts per table between backup and live DB: 100% match across all tables.

## Open questions & assumptions

- Assumed payment gateway secrets exclusion is acceptable to the user (presented as original security policy).
- Broader app visual design, component library, and design system choices still undefined.