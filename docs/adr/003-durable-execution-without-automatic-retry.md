# ADR 003 — Durable execution records without automatic paid retries

**Status:** Accepted

## Context

A network retry can duplicate a paid model call. Provider completion and a database commit cannot be made into one transaction, so claiming exactly-once remote execution would conceal an uncertainty window.

## Decision

Before a live operation, atomically claim an idempotency key scoped to workspace, authenticated user and operation. Bind that key to a fingerprint including source content and relevant model/prompt configuration. Persist successful canonical results and their hash before returning success. A matching completed request returns that result; a changed fingerprint conflicts.

Keep execution synchronous in the HTTP request. A 180-second lease bounds the running record. Concurrent duplicate, failed, expired and uncertain attempts do not start another provider call. Timeouts and unknown outcomes become `indeterminate`; an explicit new key is an intentional new attempt that may incur another charge. No background worker or queue is claimed.

## Consequences

Lost client responses can be recovered from durable storage, and duplicate requests do not automatically spend again. Worker death and provider/database partial failure remain observable uncertainty. Operators must investigate uncertain outcomes before retrying; a future queue must preserve these semantics rather than blindly re-deliver paid calls. Input audio is never retained in the ledger; transcription output is research content and is retained.
