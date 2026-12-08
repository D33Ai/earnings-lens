# Application API

The API version is **`2.0.0`**, returned in `X-API-Version`. The deterministic financial model remains **`fcff-roic-1.0.0`**. Existing `/api/…` paths are retained. Financial amounts and rates are plain decimal strings; monetary amounts use USD millions and diluted shares use millions.

## Identity, scope and transport

Sites dispatch supplies a verified `oai-authenticated-user-id`. That header is not a portable authentication scheme: another host must validate sessions/JWTs, strip incoming identity headers and inject a verified principal. Identity is never accepted from the body as the acting user.

Protected requests resolve an active workspace membership. Send optional `X-Workspace-ID: ws_<32 lowercase hex characters>` to select a workspace. Omit it for the caller's personal workspace. The header cannot grant a role. All POSTs require an `Origin` matching the request URL origin, including non-browser clients. JSON bodies are capped at 1,000,000 measured bytes.

Responses have `Cache-Control: no-store`, `X-Request-ID`, `X-API-Version`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, an API-only restrictive content security policy and `Server-Timing`. The server generates request IDs and does not echo arbitrary upstream error text.

## Routes

| Method | Path | Purpose | Authorization |
| --- | --- | --- | --- |
| GET | `/api/health` | Liveness and versions | Public API contract; hosting gate may still apply |
| GET | `/api/ready` | Representative D1/schema readiness | Public API contract; hosting gate may still apply |
| GET | `/api/capabilities` | Configuration, limits and role model | Public API contract; hosting gate may still apply |
| POST | `/api/valuate` | Deterministic financial calculation | Same origin; no persistence |
| GET/POST | `/api/workspaces` | List/current workspace or create shared workspace | Authenticated identity |
| GET/POST | `/api/members` | List, grant, change or revoke membership | Workspace owner |
| POST | `/api/analyze` | Bounded analyst/reviewer operation | `evidence:run`; idempotency key |
| POST | `/api/transcribe` | Audio transcription operation | `evidence:run`; idempotency key |
| GET | `/api/jobs` | List own executions or recover one result | Current workspace membership and original requester |
| GET | `/api/sec` | Annual SEC filing candidates | `evidence:run` |
| POST | `/api/runs` | Save server-calculated immutable research | `research:write` |
| GET | `/api/runs` | List/read research in a workspace | `research:read` |
| GET | `/api/governance?runId=…` | Current record workflow state/version | `research:read` |
| POST | `/api/governance` | Submit, approve, reject or release | Action-specific role and independent-review rules |
| GET | `/api/audit` | Paginated workspace events | `audit:read` |

Owners have every named permission, subject to the no-self-review rule. Analysts can read/write/submit research, run evidence operations and read audit. Reviewers can read/review research, run evidence operations and read audit. Viewers can read research/audit only. Owners alone can list member identities and manage membership.

### Health, readiness and capabilities

Health returns `status: "ok"`, `apiVersion`, `modelVersion` and configured `mode`. It does not contact upstream providers.

Readiness probes `workspaces`, `execution_jobs` and `research_governance`. It returns 200 with `status: "ready"`/`database: "ready"`, or 503 with `status: "degraded"`/`database: "unavailable"`. `deterministicEngine: "available"`, `ai: "configured" | "unconfigured"` and `providerVerification: "configuration_only"` remain explicit. It is a representative schema/storage probe, not a full migration audit.

Capabilities include `aiConfigured`, `storageConfigured`, `liveAnalysisReady`, `secConfigured`, `authenticated`, `architectureVersion`, `workspaceRoles`, `independentApprovalRequired`, `durableExecutions`, `executionMode: "synchronous_with_durable_ledger"`, model names and limits. `mode: "live"` means required configuration exists; it is not a successful live-provider test.

### Workspaces and members

`GET /api/workspaces` returns `{workspaces, currentWorkspace, userId}`. Each access object includes `id`, `name`, `personal`, `role`, `memberVersion` and named `permissions`. The personal workspace is provisioned lazily; existing previously unmapped records are adopted without rewriting their contents.

`POST /api/workspaces` accepts `{"name":"D33 Research"}` and returns `{workspace}` with 201. Names are 1–80 characters. Each creator can own up to 25 shared workspaces.

`GET /api/members` returns `{members, workspaceId}`. `POST /api/members` accepts:

```json
{"userId":"known-authenticated-subject","role":"reviewer"}
```

Allowed grants are `analyst`, `reviewer` and `viewer`; use `role: null` to revoke. The stable subject must belong to the actual intended collaborator. The API does not discover an account by email, notify a person or bypass host access controls. Owner reassignment/demotion is not supported. Active membership is capped at 100 per workspace. Revocation preserves an inactive membership/version so stale contexts cannot regain authority through a re-grant.

### Deterministic valuation

`POST /api/valuate` accepts:

```json
{
  "financials": {
    "company": "Example Corp",
    "ticker": "EXMP",
    "currency": "USD",
    "periodEnd": "2025-12-31",
    "revenue": "100",
    "ebit": "20",
    "netIncome": "15",
    "depreciationAmortization": "4",
    "capitalExpenditures": "6",
    "operatingCashFlow": "20",
    "cashAndInvestments": "10",
    "totalDebt": "5",
    "dilutedShares": "10"
  },
  "assumptions": {
    "revenueGrowth": ["0.08", "0.07", "0.06", "0.05", "0.04"],
    "operatingMargin": "0.20",
    "taxRate": "0.25",
    "daToRevenue": "0.04",
    "capexToRevenue": "0.06",
    "nwcToRevenue": "0.10",
    "wacc": "0.10",
    "terminalGrowth": "0.02",
    "terminalRoic": "0.12",
    "evEbitdaMultiple": "10",
    "peMultiple": "15"
  }
}
```

Optional financial fields are `marketPrice`, `minorityInterest` and `otherEquityClaims`. `marketPrice` is dollars/share and is an analyst-supplied reference, not a live quote. The response includes `modelVersion`, `financialInputHash`, `valuation`, `fundamentals`, `scenarios`, `sensitivity` and `financialMutation: false`. The valuation contains annual projections, a valuation bridge, terminal concentration, separate multiples and flags. Unknown qualitative fields never change the model or financial fingerprint. [Methodology](METHODOLOGY.md) defines formulas and accepted ranges.

### Live-operation idempotency

Both `/api/analyze` and `/api/transcribe` require `Idempotency-Key` containing 8–128 ASCII letters, digits, dots, underscores, colons or hyphens. Generate one key per intended operation. Retain it if the response is lost; never automatically generate a new key to retry a timeout.

Keys are scoped by workspace, requesting user and operation. A matching successful request returns its persisted exact result with `execution.replayed: true`. Changed source/model/prompt configuration with the same key returns `IDEMPOTENCY_CONFLICT`. A current running record returns 409 `EXECUTION_IN_PROGRESS`, its job ID and `Retry-After: 5`. Failed or indeterminate records never automatically run again. A new key expresses a new attempt that may be charged.

Accepted responses preserve their original analysis/transcription fields and add `execution` metadata: job ID, scope, operation, status, input/output hashes, request ID, timestamps/lease and `replayed`. Request fingerprints and provider results are separate from the deterministic financial fingerprint.

### Transcript analysis

`POST /api/analyze` accepts:

```json
{
  "company": "Example Corp",
  "ticker": "EXMP",
  "segments": [
    {"id":"segment-001","speaker":"CFO","text":"Demand grew this quarter, but the backlog may not convert to revenue."}
  ]
}
```

Segment IDs must be unique alphanumeric/underscore/hyphen values. Optional `role`, `startSeconds` and `endSeconds` are retained after validation. Transcript text is limited to 80,000 characters, 600 segments and 6,000 characters per segment. Timestamps are finite nonnegative seconds and cannot be reversed.

The result includes `analysis.summary`, reviewed `analysis.insights[]`, suggested `analysis.questions[]`, `provenance`, `financialMutation: false` and `execution`. Categories are `growth`, `margin`, `capital`, `risk` and `guidance`; review states are `supported`, `qualified` and `unsupported`. Exact quotes must match their cited segment. The displayed summary is assembled from accepted/qualified findings. Unsupported observations remain available as rejected evidence.

A successful operation has two provider calls. The first output must pass validation before the second is made. The reviewer must cover each insight once. The agents have no valuation-write, shell, browser or storage tools. Provenance includes prompt/source/output fingerprints, actual model and response IDs, usage and generation time. A supported observation is supported by the transcript, not independently established as true.

### Audio transcription

`POST /api/transcribe` accepts `multipart/form-data` with file field `audio` and the idempotency header. Files must be 1–25,000,000 bytes with a supported FLAC, MP3, MP4, MPEG, MPGA, M4A, OGG, WAV or WebM filename extension. The provider validates actual decodability; the extension is not a decoder.

The response contains `text`, evidence `segments`, `provenance` and `execution`. The default `gpt-transcribe` path does not invent timestamps or diarization; segment speakers are `Unassigned speaker`. Optional `whisper-1` compatibility mode requests provider-generated timestamps, without speaker recognition. Its documented shutdown is February 26, 2027. Provider adapters use a 55-second deadline, and long recordings may need shortening or a text transcript.

Uploaded audio bytes are forwarded and not retained by this application. Transcription output is retained in the private execution record. The ledger is synchronous outcome tracking, not a background transcription queue.

### Recovering execution results

`GET /api/jobs?limit=20&cursor=…` returns `{jobs, nextCursor}`; limits range from 1 to 50. `GET /api/jobs?id=job_<32 lowercase hex characters>` returns `{job, result, integrityVerified}`. Results are returned only for succeeded records with a verified persisted content hash; other states return `result: null`.

Reads require the currently authenticated requester and selected workspace. A second member cannot read another user's private execution. Running records past their 180-second lease become `indeterminate` when accessed. There is no delete, reset, lease-reclaim or automatic retry endpoint. No full analysis input or audio bytes are stored in the ledger, but outputs can include sensitive quotes and transcript text.

### SEC filing candidates

`GET /api/sec?cik=1045810&asOf=2025-03-01` constructs a fixed-host Company Facts URL. CIK is 1–10 decimal digits; redirects and arbitrary URLs are rejected. The cutoff defaults to the current UTC date. Annual duration candidates must cover 330–400 days, be 10-K/10-K/A facts and have been filed by the cutoff. Instant balances remain separate.

Results retain metric, tag, value/unit, period, filing date, accession, source URL, fetch time and raw-source hash. `autoApplied: false` requires reconciliation of amendments, taxonomy scope, overlapping balances and share definitions. The filed-by filter is not a complete point-in-time data warehouse. Live SEC requests need a real identifying `SEC_USER_AGENT` and D1.

### Immutable research records and provenance

`POST /api/runs` accepts `financials` and `assumptions` plus optional `notes` (10,000 characters), `transcript`, `sourceReferences`, `qualitative`, `qualitativeProvenance` or `qualitativeExecutionId`. The server revalidates/recalculates the financial result; any submitted target price is ignored. New snapshots use `schemaVersion: "research-record-v2"` and begin as drafts. Identical content by the same author in the same workspace returns the existing record and its current workflow state; saving cannot reset approval or rejection.

`sourceReferences` permits up to 40 descriptors with `id`, `title`, `kind`, `section`, optional HTTPS URL and up to 60 `fields`. Non-imported built-in descriptors require ISO `publishedAt` and `accessedAt`; imported descriptors may omit them. URL credentials and active/non-HTTPS schemes are rejected. Source contents are not fetched/verified during save. The transcript's company/ticker must match the financial input; this does not verify the actual voice in an audio recording.

For a live result, pass `qualitativeExecutionId` identifying the caller's succeeded analysis in this workspace. The server fetches that stored result, verifies output integrity and matches the transcript/source hash. It labels `provenanceStatus: "server_recorded_execution"` and `producerAttested: true`. This attests an application-recorded execution and attachment consistency, **not factual truth, an external cryptographic signature or financial approval**. Client-supplied qualitative content is not used to replace the server result in this path.

Without an execution ID, qualitative attachments remain `client_submitted_attachment` with `acceptedAsVerifiedAiOutput: false`. Optional provenance hashes are checked against the attachments; matching them does not attest the producer. Omit `qualitative` or use `null` when absent.

The save response includes `id`, `workspaceId`, `createdAt`, `contentHash`, `duplicate` and `governance`. `GET /api/runs` returns `{runs, nextCursor, workspaceId}`; `limit` defaults to 25 and caps at 100. `GET /api/runs?id=run_<32 lowercase hex characters>` verifies and returns the immutable snapshot with governance. IDs derive from workspace, author and content. No snapshot update/delete endpoint exists.

### Independent approval and release

`GET /api/governance?runId=…` returns `{governance}` with `runId`, `workspaceId`, `authorId`, `state`, `version`, `contentHash`, `approvedContentHash`, `reviewedBy` and `updatedAt`.

`POST /api/governance` accepts:

```json
{"runId":"run_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","action":"approve","expectedVersion":2,"note":"Reviewed source reconciliation and explicit assumptions."}
```

| Action | State change | Required actor |
| --- | --- | --- |
| `submit` | `draft → in_review` | Author with submit permission, or owner |
| `approve` | `in_review → approved` | Reviewer/owner distinct from author |
| `reject` | `in_review → rejected` | Reviewer/owner distinct from author; nonempty note |
| `release` | `approved → released` | Owner; approval must match exact content hash |

`expectedVersion` is a positive integer matching current state. A stale request returns 409. Notes are at most 2,000 characters. A rejected record is terminal; revised content creates a new draft. Approval is a historical event and is not retroactively invalidated by a later membership revocation. Release is internal governance and does not publish externally.

`GET /api/audit?limit=25&cursor=…` returns `{events, nextCursor}` with workspace-scoped actors, actions, target IDs, bounded event details and timestamps. All active roles may read audit. Mutation and corresponding audit event are committed together. Audit integrity is application-level; a privileged database administrator remains outside that guarantee.

## Errors and quotas

Errors have `{"error":{"code":"CODE","message":"Explanation","requestId":"…"}}` and may include `jobId`. Common statuses are 400 invalid input, 401 missing identity, 403 denied role/origin, 404 inaccessible/not-found record, 409 stale/conflicting/uncertain state, 413 size limit, 422 rejected evidence, 429 quota, 502 upstream/uncertain provider failure, 503 configuration/storage readiness and 504 timeout where applicable. Use the stable code and request ID; do not parse the explanatory prose.

Daily paid-call reservations are 12/user, 24/workspace and 48/deployment, on UTC boundaries. One transcription reserves one call; analysis reserves two. Failed attempts retain reservations. New durable execution records are separately capped at 60/user and 500/deployment/day; committed-result replay remains available after the cap. These are count/storage controls, not dollar limits. SEC allows two/deployment/fixed-second bucket and 100/user/day. See [operations](OPERATIONS.md) for conservative partial reservations, fixed-bucket bursts and recovery behavior.

Primary contracts: [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), [speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text), [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces), [SEC fair access](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data).
