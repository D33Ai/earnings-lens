# Operations

Earnings Lens runs as a modular Worker application with a D1 database. This runbook describes implemented controls, recovery behavior and the boundary between a tested reference implementation and an institutional production deployment.

## Runtime configuration

| Server configuration | Purpose | Required for |
| --- | --- | --- |
| `DB` | Workspaces, memberships, research, governance, audit, execution results and shared quotas | Protected/persistent operations and live providers |
| `OPENAI_API_KEY` | Server-side model-provider credential | Live analysis and audio transcription |
| `OPENAI_ANALYSIS_MODEL` | Structured-output model | Optional; defaults to `gpt-5-mini` |
| `OPENAI_TRANSCRIPTION_MODEL` | Recorded-speech model | Optional; defaults to `gpt-transcribe` |
| `SEC_USER_AGENT` | Application identity with a real operator contact | Live SEC imports |
| `REQUEST_LOGGING` | Set to `off` to disable structured request events | Optional; logging is on by default |

The numerical demo and automated tests require no paid-provider credential. Keep keys in server-side secret storage or ignored local development configuration. Never place a key in a browser variable, source file, URL, transcript fixture, log or export. `.env.example` lists names without credentials.

Model aliases and provider access are external configuration. Preserve returned model identifiers and prompt versions with outputs; select a supported pinned model snapshot when an evaluation calls for one. Configuration presence does not prove billing availability, provider access or semantic model quality. `store: false` in Responses requests is not a contractual zero-retention claim.

## Start and verify locally

```sh
npm ci
npm run dev
```

Use the local URL printed by the framework. The frontend demo does not require authentication. Server persistence and live operations do: the local development gateway must supply a verified test principal; do not add a public authentication bypass to make a demo work.

```sh
npm run architecture:check
npm run typecheck
npm test
npm run demo:replay
npm run build
```

Tests execute the committed D1-compatible migrations and SQL through a SQLite adapter and inject controlled provider responses. They do not make paid provider calls. The build emits the Worker and browser assets; the source includes the deployment manifest and generated migrations.

## Identity, workspaces and approval

The hosted Site retains its configured access audience. Its edge authenticates the user and injects a stable user ID. The application resolves active membership from D1 and uses `X-Workspace-ID` only as a scope selector. Every POST also requires a matching `Origin`.

**For another hosting platform, implement verified sessions/JWTs and strip spoofable identity headers before exposing these handlers.** Trusting an arbitrary inbound `oai-authenticated-user-id` header is not authentication. The repository does not supply SAML, OIDC federation or SCIM.

A first authenticated request provisions a personal workspace and adopts the user's previously unmapped legacy research without changing snapshot payloads. Owners can create shared workspaces and assign analyst, reviewer or viewer membership using a known stable identity. Membership does not send an invitation or grant access through the host's separate sharing gate. Member-identity listings and grants/revocations are owner-only. Ownership cannot be reassigned through this API.

The application limits each creator to 25 shared workspaces and each workspace to 100 active members. Research/audit pages use keyset pagination with a default of 25 and maximum of 100 records. Execution pages default to 20 and cap at 50.

Research moves from draft to review, then approval or rejection, then owner release. Authors cannot review their own record, including owners. Rejection requires a note and is terminal for that immutable snapshot; save revised content as a new draft. Every transition requires its current version. Release binds to the approved content hash. A release is an internal governance marker; it does not publish a report externally or place a trade.

Revocation and role changes take effect on subsequent authorization and guarded writes. A review performed while a user was authorized remains a historical decision if their membership is later revoked; release uses that preserved approval. There is no retrospective approval-revocation workflow. In-flight requests already sent to a provider cannot be recalled.

## Schema changes and deployment

Schema source is in `db/schema.ts` and its research/execution modules. Generate a forward migration with `npm run db:generate`; commit the migration and metadata. Deployment applies the shipped migrations. Request handlers do not create or alter tables.

The architecture upgrade preserves the original `research_runs`, `audit_events` and `usage_budgets` tables. Workspace mappings adopt old records; the migration does not rewrite historical canonical payloads or fingerprints. New tables enforce membership roles, workflow states and valid execution-result states. Upgrade tests exercise legacy adoption and database constraints.

Deploy the checked source and the matching built artifact together. Keep the financial model version independent of the API/application version: this architecture release uses API `2.0.0` while the numerical model stays `fcff-roic-1.0.0`. A code rollback does not undo a database migration. Prefer backward-compatible forward migrations; a destructive change requires a backup and explicit recovery plan.

After deployment, check `/api/ready`, verify the authenticated workspace boundary, and run the committed numerical fixture. Readiness confirms representative tables can be queried; it is not a backup check, full schema audit or a live provider test.

## Request and resource limits

| Resource | Enforced boundary |
| --- | --- |
| JSON body | 1,000,000 measured bytes |
| Transcript analysis | 80,000 text characters, 600 segments, 6,000 characters per segment |
| Audio upload | 1–25,000,000 file bytes, bounded multipart body |
| Analysis | At most two sequential provider calls, each with a 55-second deadline and 6,000 output-token ceiling |
| Transcription | One provider call with a 55-second deadline |
| Execution result | 1,000,000 UTF-8 bytes of canonical JSON |
| Running execution lease | 180 seconds; expiry becomes uncertain, never automatically reclaimed |
| Paid-call reservations | 12/user, 24/workspace, 48/deployment per UTC day |
| New execution records | 60/user and 500/deployment per UTC day, including failed attempts |
| SEC requests | Two/deployment per fixed UTC second bucket, 100/user/day; 20-second deadline and 15 MB response cap |

Call reservations are conservative and made before sending a paid request. One analysis reserves two calls; transcription reserves one. A failed attempt can consume reserved capacity, and a later quota rejection can leave an earlier reservation consumed. There are no automatic refunds or paid retries. Configure provider-side spend controls separately: request counts do not cap dollar or audio-duration charges. Independently deployed databases do not share limits.

The SEC fixed-second limiter can allow four requests across a bucket boundary. Other applications sharing an outbound IP still count toward SEC fair-access requirements; coordinate access at a common gateway if needed. Fetches use a constructed CIK URL on a fixed SEC host and reject redirects. Source facts remain review candidates, never automatically approved inputs.

## Recovering an interrupted AI operation

The client sends a stable `Idempotency-Key` for one intended operation. The fingerprint includes the source and model/prompt configuration. Do not reuse the same key for changed input or model settings.

The browser's pending-request cache stores only a key and source/configuration fingerprint, never call text. When session storage is available, an unfinished request can recover its key after a reload. Successful responses clear the pending key; an explicit **Enable a new attempt** action clears it after the user has had a chance to inspect execution history. Server idempotency is authoritative; browser recovery cannot make a new key safe after an uncertain paid operation.

| Result or error | Operator/client action |
| --- | --- |
| Successful result was lost in transit | Read the job or repeat the exact request with the same key; committed results replay without another provider call |
| `EXECUTION_IN_PROGRESS` | Read `/api/jobs?id=…`; honor the polling hint; do not create another key automatically |
| `IDEMPOTENCY_CONFLICT` | Inspect the changed contents/settings; a new intentional operation needs a new key |
| Failed execution | Inspect the sanitized failure and configuration before choosing an intentional new attempt |
| Indeterminate/expired execution | Check the persisted record and provider usage; a timeout does not prove that no charge occurred |
| Persistence unavailable after provider response | Restore storage, then read the same job; do not treat the missing client response as permission for an automatic retry |
| Attempt or paid-call budget exhausted | Wait for the relevant UTC window; replaying a completed job remains available |

There is no background job consumer. A Worker/process loss does not resume the provider callback. An expired running record becomes `indeterminate` when accessed. A late provider completion cannot overwrite a terminal record or an expired claim. Successful results are returned only after canonical persistence and hash verification. Provider completion and D1 commit cannot be one transaction; exactly-once external side effects are not promised.

## Observability

Every response has `X-Request-ID`, `X-API-Version`, `Cache-Control: no-store`, content-type hardening and an application timing header. The request ID is generated by the server, not trusted from a client header. API error bodies include the correlation ID and, for relevant execution errors, a job ID and bounded retry hint.

Request logs allow only `event`, `requestId`, a recognized `route`, normalized `method`, `status`, `durationMs` and optional stable `errorCode`. Unknown paths become `unmatched`, so URL/query content does not enter telemetry. Transcript text, user identities, audio filenames, secrets and raw exception messages are excluded. Telemetry failure does not change the operation's result.

`/api/health` is liveness. `/api/ready` checks representative D1 tables and returns 503 when storage/schema is unavailable; it separately reports whether an AI key is configured. `/api/capabilities` describes configured features, models and limits. None sends a paid model probe. There is no external dashboard, paging integration or availability SLO configured by this repository.

## Retention, integrity and recovery

The app forwards uploaded audio to the provider and does not store its bytes. Transcription text and qualitative results are retained in execution records; saved research can include full transcripts, notes, source descriptors and review information. Execution results are private to their requester within a workspace; a deliberately saved research snapshot is visible to authorized workspace members. Exports remain under their recipient's control.

Research, execution, audit and budget data have no automatic expiry or cleanup task. Operators must define retention and deletion procedures, including the consequences for idempotency: deleting a key/result can permit that key to execute again. Keep active leases and required audit records intact. Budget-counter cleanup must preserve the current accounting window. Provider storage/retention is governed separately by the configured account and agreement.

Canonical SHA-256 checks detect mismatched payloads. They are not external signatures or a tamper-proof audit anchor. A database administrator can replace content and hashes. Backups, restore exercises, recovery targets, key rotation, monitoring/incident routing and any immutable external archive must be established and tested before institutional operation. This repository does not claim that these tasks have happened.

## Delivery and acceptance

CI runs architecture checks, type checking, domain/SQL/adverse-path tests, exact ASTER replay and the production build. It generates a CycloneDX dependency inventory. Security workflows configure CodeQL and high/critical dependency review; Action commits are pinned and Dependabot proposes updates. Require and verify those status checks in repository settings before treating them as a merge policy.

Live acceptance is separate: configure a permitted provider account, use a small authorized recording/transcript, inspect the transcription/citations and persisted execution, verify duplicate replay does not call the provider again, and exercise the reviewer/release path with two authenticated identities. Load testing and independent security review remain additional work. The offline tests and synthetic demonstration do not establish real model accuracy.

No automated trading, live price feed, full point-in-time financial warehouse, proprietary transcript subscription, background transcription queue, enterprise identity federation or compliance certification is included.

Primary references: [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), [speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text), [SEC APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data), [GitHub CodeQL](https://github.com/github/codeql-action), [dependency review](https://github.com/actions/dependency-review-action).
