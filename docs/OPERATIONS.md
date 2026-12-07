# Operations and production boundaries

Earnings Lens is a working research application with a deterministic financial core, bounded AI analysis, durable user-owned snapshots, and explicit evidence provenance. It is a portfolio implementation with enterprise-oriented separation of responsibilities. This repository does not claim an institutional security certification, investment-model validation, or a completed live-provider integration test when credentials have not been supplied.

## Runtime and configuration

The hosted application uses the Vinext/React framework on a Cloudflare Worker, with a D1 binding named `DB`. Schema ownership is in `db/schema.ts`; commit the generated Drizzle migrations and let the supported deployment workflow apply them. Do not create or alter tables during request handling.

| Server configuration | Purpose | Required for |
| --- | --- | --- |
| `DB` | Durable records, audit events, and atomic request budgets | Saved records and all live external requests |
| `OPENAI_API_KEY` | Server-side provider credential | AI analysis and audio transcription |
| `OPENAI_ANALYSIS_MODEL` | Supported structured-output model | Optional; default `gpt-5-mini` |
| `OPENAI_TRANSCRIPTION_MODEL` | Recorded-speech model | Optional; default `gpt-transcribe` |
| `SEC_USER_AGENT` | App identity and real operator contact email | Live SEC import |

Keep keys in the hosting secret store. They must never appear in the browser bundle, tracked files, request logs, URL parameters, or exported research records. `.env.example` documents names only. The secure Platform provisioning flow is separate from source publication; no live credentials are required to run the reproducible financial demo or the test suite.

The capability endpoint truthfully distinguishes absent configuration. A present key does not prove account credit or model access. The default model aliases can change over time: record the returned provider model ID with every output, select a supported model snapshot when an evaluation requires one, and still treat model generation as nondeterministic. Frozen outputs can be replayed; new generations are not guaranteed to match.

## Authentication and access

The intended hosted deployment starts owner-private. Sites dispatch authenticates visitors and injects the stable user ID. Record queries always filter by owner. POST requests require a matching Origin. Identity and data access are enforced by the server, not by hiding controls in the frontend.

**Standalone deployment prerequisite:** replace or protect the Sites identity contract. If arbitrary clients can submit `oai-authenticated-user-id` directly to your public backend, the header is not authentication. A trusted gateway must remove incoming identity headers and inject a verified identity from your own authenticated session. Review access control before changing the audience or exposing a standalone deployment.

This release has owner isolation, not organization membership, role-based analyst/reviewer permissions, enterprise SSO, multi-person signoff, or a trade-execution role. A valuation saved by an authenticated analyst is recorded as `analyst_submitted`; it is not falsely labeled independently approved.

## Data flow and retention

1. A text transcript can be pasted or uploaded for review. Audio is optionally uploaded to the server and forwarded to the transcription provider.
2. The application validates size and structure. Audio is not retained by the application; provider retention is governed by the configured provider account and terms.
3. Two role agents read transcript evidence and critique the interpretation. `store: false` is set on Responses requests, but this is not a claim of contractual zero data retention.
4. Schema and exact-quote checks gate the output. AI never receives a write tool for the numeric model.
5. The analyst supplies financial facts and valuation assumptions. The decimal core calculates the price estimate.
6. Explicit save creates an immutable snapshot and audit event. The server recalculates the financial result before persistence. Snapshots belong to the signed-in user.

Research records are retained until an operator-managed deletion or backup policy is applied; no automatic expiry is configured. There is no public record-listing endpoint. Exported files are controlled by the recipient and can contain submitted transcripts. Do not upload restricted earnings materials without the right to process them through the selected provider.

Usage counters grow with request activity. Schedule bounded deletion of expired budget buckets in a production deployment after the intended audit-retention period. This repository does not run an undisclosed cleanup job. Establish backup/restore, user data deletion, and incident response procedures before broader business use.

## Financial governance

The financial core accepts decimal-string facts and assumptions and emits versioned deterministic results. It separates unlevered FCFF valuation from reported CFO-minus-capex metrics and keeps multiples checks separate from the DCF. Each run captures the numeric inputs, model version, fingerprint, projections, valuation bridge, and quality flags.

Sources and analyst judgment still need scrutiny. Deterministic computation cannot make forecasts certain or make inconsistent facts reliable. A transcript statement is evidence of what was said; it is not an audited financial fact. SEC imports are review candidates with accession, period, unit, and tag metadata. Custom taxonomies, amended filings, share changes, cash classification, and debt scope require reconciliation. The supplied historical NVIDIA example is not a current market quote or recommendation.

The model does not automatically apply a sentiment premium, assign an AI confidence-weighted price target, blend DCF and multiples, or convert management guidance into approved model assumptions. If an analyst changes assumptions after reading a call, the saved numeric input set and fingerprint change transparently.

## AI boundaries

The application owns a bounded, sequential two-role workflow using the public Responses API:

- Evidence analyst: proposes cited qualitative observations and open diligence questions.
- Skeptical reviewer: checks each proposed observation against the full transcript and flags omissions or unsupported conclusions.

Each role receives an explicit JSON schema and untrusted-data instructions. Neither role has tools for web access, code execution, secret access, arbitrary network requests, or valuation mutation. Runtime checks require quotes to match source segments exactly and require complete reviewer coverage. These checks establish citation integrity and workflow completion; they do not prove semantic truth or defeat every prompt-injection attempt. Unsupported findings remain labeled and are excluded from the displayed summary.

The model's free-form draft summary is not promoted as independently checked. The displayed summary is assembled from accepted or qualified reviewed observations. Questions remain suggestions, not findings. The server returns prompt version, source hash, output hash, response IDs, model IDs, and usage. Submitted qualitative content in a later saved record is labeled as a client attachment; it is not passed off as cryptographically provider-attested output.

## Request limits and failure behavior

JSON bodies are limited to 1 MB. Transcript analysis accepts 80,000 text characters, up to 600 segments, and no more than 6,000 characters per segment. Audio accepts up to 25 MB and uses a 55-second provider deadline. Analysis uses at most two provider calls, each with a 55-second deadline and a 6,000-output-token ceiling. The interface must report real failures rather than substitute fabricated results.

D1 reserves provider request capacity before sending a paid request. The per-user ceiling is 12 calls per UTC day; the deployment ceiling is 48. The user limit is checked first, so an exhausted user cannot drain the shared pool through repeated retries. Reservations are conservative: a failed attempt still consumes capacity, and a user reservation may be consumed before the global limit rejects the request. There are no automatic retries. Configure provider-side spend budgets separately because request counts are not dollar budgets.

SEC fetches use a fixed allowed host and CIK-derived path, disable redirects, validate company identity, cap returned data at 15 MB, and time out after 20 seconds. Shared D1 counters permit two SEC requests per fixed UTC second bucket for this deployment; requests on opposite sides of a bucket boundary can produce a four-request burst. Other applications on the same outbound IP or independently deployed copies can still exceed SEC's aggregate access policy; coordinate them at a shared gateway if necessary.

## Audit and integrity

Research snapshots use canonical JSON and SHA-256. Repeating identical content by one owner reuses the same content-derived run ID. A run and its audit event are written in one database batch. There is no mutation endpoint. Reading a record recomputes its digest and fails if the content no longer matches.

This is an integrity check, not an external trust anchor. A privileged database administrator can alter both content and hashes. Stronger regulated uses would require separate immutable storage, independent signing/anchoring, retention controls, access review, and an auditable approval process. The current implementation deliberately makes no stronger assurance claim.

## Validation and release checks

The repository includes meaningful tests for arithmetic invariants and financial fixtures, schema and quote rejection, complete review coverage, model refusal/error handling, upload limits, no fabricated transcription timing, SEC annual-period and filing-cutoff filters, same-origin enforcement, owner isolation, SQLite quota ceilings, replay identity, and stored-content integrity.

`tests/server-boundaries.test.mjs` uses Node's SQLite engine to execute the actual D1-compatible SQL through a thin result-shape adapter. The AI tests use explicit deterministic fixture providers, which verify application boundaries without pretending to test live model quality. A provider key and authorized small recording are required for an additional live end-to-end acceptance run.

Before operating on real research data, verify migrations, identity injection, owner isolation on the deployed surface, provider model access, output and latency limits, authorized audio processing, and a known financial fixture. Keep the first live run small and inspect its citations manually. Model changes require renewed qualitative evaluation; formula changes require a new financial model version and refreshed golden results.

## Deliberate scope limits

There is no automated trading, live price feed, broker connection, paid financial-data subscription, full point-in-time fundamentals warehouse, background transcription queue, portfolio optimizer, enterprise role hierarchy, or automatic ingestion of proprietary call transcripts. Audio segmentation and speaker attribution remain review tasks where the configured transcription API does not provide reliable metadata. The repository provides clear extension points instead of claiming these capabilities exist.

## Primary references

- [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [OpenAI speech transcription and compatibility notes](https://developers.openai.com/api/docs/guides/speech-to-text)
- [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- [SEC fair access and identifying User-Agent](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)

Technical contracts checked December 7, 2026. See [API.md](API.md), [METHODOLOGY.md](METHODOLOGY.md), and [DATA_SOURCES.md](DATA_SOURCES.md) for the model and data contracts.
