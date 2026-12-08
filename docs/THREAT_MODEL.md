# Threat model

This document identifies the implemented trust boundaries and remaining operational assumptions. It is a design assessment, not an independent penetration-test report. Scope includes the analyst browser, HTTP application, D1 persistence, the hosting identity gateway, OpenAI and SEC adapters, and the public source/CI pipeline.

## Assets and assumptions

Protect provider credentials, private call text, research snapshots, execution results, workspace membership, reviewer decisions and numerical model integrity. Financial forecasts can be wrong even when all security controls work. Management statements and uploaded source descriptors are untrusted evidence.

The intended Sites gateway authenticates visitors and owns identity headers. D1 and its administrator are trusted for availability and storage administration; the application does not defend against an administrator replacing data and its hashes. HTTPS and hosting access policies are platform responsibilities. Public repository readers must not receive private research or credentials.

## Threats and controls

| Threat | Implemented control | Residual limitation |
| --- | --- | --- |
| Spoofed user or role | Trusted-edge identity; active D1 membership; roles never accepted from the acting user's body | A standalone host must supply verified sessions/JWTs and strip spoofed headers |
| Cross-workspace record access | Scoped SQL, membership checks, unguessable record identifiers and denial tests | Workspace membership does not itself grant hosting access |
| Revocation during a write | Conditional mutation SQL checks active membership/role/version again | In-flight external provider work cannot be un-sent after revocation |
| Author approving their own target price | Distinct reviewer rule applies even to owners; owner-only release | Human reviewer quality and conflicts of interest remain outside automated verification |
| Stale or racing approval | Expected workflow version, content-bound approval, compare-and-swap with atomic audit | Database administrators can bypass application controls directly |
| Prompt injection in a call | Transcript treated as evidence; no autonomous tools; strict output shape, exact quotes, reviewer coverage | Semantic model errors and shared reviewer blind spots remain possible |
| Hallucinated valuation or silent assumptions | Pure financial core, server recomputation, no agent write path, unchanged-input replay tests | Explicit analyst assumptions can still be unrealistic or sourced incorrectly |
| Duplicate paid model requests | Scoped idempotency claim, fingerprint conflict, stored-result replay, no automatic retries | Provider completion and persistence are not atomic; uncertain outcomes require investigation |
| Provider timeout or worker loss | Indeterminate state after uncertain outcome/lease expiry; no automatic lease reclamation | Synchronous execution cannot survive process loss as a background task |
| Quota exhaustion or oversized request | Measured size bounds, fixed operation scope, atomic daily call quotas and deadlines | Request counts are not spend caps; operator/provider billing limits remain necessary |
| SSRF or source-URL abuse | Fixed provider/SEC hosts, constructed CIK URL, SEC redirect rejection; HTTPS source links reject embedded credentials | A cited HTTPS website can still publish false information; links are not fetched during save |
| Research modified in storage | Canonical content hashes verified on read; immutable application snapshots | Hashes are not external signatures and do not protect against coordinated privileged changes |
| Leakage through logs or errors | Correlation IDs and bounded metadata, sanitized error codes, no submitted content or secret logging | Platform/provider logs and retention need separate operator review |
| Supply-chain change | Committed npm lockfile, pinned official Action commits, dependency inventory, CodeQL and dependency review configuration | Scans do not prove absence of vulnerabilities; actual run results and update review matter |
| Malicious client importing server logic | AST-based dependency/effect check, transitive client import inspection, framework build | A static syntax check is not a JavaScript sandbox or a complete information-flow proof |

## Abuse and failure tests

The automated suite exercises isolation, role denial, independent approval, stale versions, atomic audit behavior, duplicate paid operations, mismatched fingerprints, expired leases, persistence failures, modified hashes, prompt-injection shapes and bounded bodies. The architecture checker itself is tested against direct/type/re-export/dynamic imports and a transitive client barrel. Provider responses are controlled fixtures; these tests do not establish live model quality or external uptime.

## Production work that remains explicit

Choose and exercise backup/restore and retention/deletion procedures; configure access reviews and secret rotation; validate a real provider account against a small authorized fixture; load-test realistic call sizes; establish monitoring/incident routing; and conduct independent application security review. Add enterprise federation and lifecycle provisioning when operating outside the current gateway. A compliance or availability claim requires evidence beyond this repository.

See [SECURITY.md](../SECURITY.md) for reporting and [operations](OPERATIONS.md) for failure handling.
