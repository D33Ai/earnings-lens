# ADR 004 — Explicit integrity and deployment trust assumptions

**Status:** Accepted

## Context

A content hash detects mismatched data but cannot identify who produced it. A platform-injected user header is trustworthy only when an authenticated gateway owns that header. Both distinctions are easy to lose when an application is copied to a new host.

## Decision

Recompute valuation on the server before saving. Scope reads by workspace and active membership; keep the original author on the immutable snapshot. Verify stored canonical payload hashes before returning content. Treat client-supplied source descriptors and qualitative attachments as unverified unless separately checked against an authorized durable execution record.

The Sites edge supplies identity in the intended deployment. An alternative host must validate its own sessions or JWTs and remove spoofable incoming identity headers. POST origin checks remain a separate browser request protection. Operational logs contain correlation and bounded status metadata, not research content or credentials.

## Consequences

Digests provide reproducibility and integrity checks, not external signatures or resistance to a database administrator replacing both data and hashes. Retention, deletion governance, backup/restore exercises, identity federation and independent assessment remain operator responsibilities. Public source publication does not change the hosted workspace's audience.
