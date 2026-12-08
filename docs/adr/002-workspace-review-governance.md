# ADR 002 — Workspace membership and independent research approval

**Status:** Accepted

## Context

Per-user records alone cannot express an analyst preparing research, another person reviewing it, and an owner releasing the reviewed version. A role received from the browser is not authorization, and an approval detached from content can approve a different report accidentally.

## Decision

Resolve authenticated identity at the hosting boundary. Resolve workspace membership and role from D1. Implement owner, analyst, reviewer and viewer roles with named permissions. Keep research snapshots immutable and store their workflow state separately with an optimistic version.

The workflow is `draft → in_review → approved/rejected → released`. Approval requires a distinct reviewer, even when the author is an owner. Release requires an owner and the approval's exact content hash. A rejected snapshot remains rejected; revised content creates a new record. Membership changes and workflow transitions write audit events atomically. Mutation SQL rechecks active membership/version instead of relying exclusively on a previously loaded role.

## Consequences

A single-user owner can calculate, save and submit research but cannot independently approve their own record. Hosting access and application membership are separate controls. This is implemented research governance, not regulated investment approval, legal signoff or enterprise identity federation.
