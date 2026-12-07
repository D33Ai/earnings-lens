# Application API

Earnings Lens exposes a small same-origin API. Responses use JSON; money and rates in the valuation contract are **plain decimal strings**, never JavaScript numbers. The framework-independent calculation engine is also callable without HTTP.

## Trust boundaries

Hosted authentication is supplied by Sites dispatch. Live AI calls, live SEC imports, and saved records require the dispatch-injected `oai-authenticated-user-id` header. The application does not accept an email address as proof of identity. A different hosting provider must replace this boundary with real authentication; never expose these handlers behind a proxy that forwards an arbitrary client-supplied identity header.

Every POST requires an `Origin` equal to the request URL origin, including command-line API clients. API responses are `Cache-Control: no-store` and never echo upstream provider errors, API keys, or submitted transcripts. JSON requests are capped at 1,000,000 bytes, measured from the body even without a trustworthy `Content-Length`.

## Endpoints

| Method | Path | Purpose | Requires identity |
| --- | --- | --- | --- |
| GET | `/api/health` | Liveness, model version, and configured mode | No |
| GET | `/api/capabilities` | Explicit availability, models, and input limits | No |
| POST | `/api/valuate` | Recalculate a deterministic valuation | No |
| POST | `/api/analyze` | Run evidence analyst and skeptical reviewer | Yes |
| POST | `/api/transcribe` | Transcribe an uploaded recording | Yes |
| GET | `/api/sec?cik=1045810&asOf=2025-03-01` | Retrieve filing candidates with provenance | Yes |
| POST | `/api/runs` | Save an immutable research snapshot | Yes |
| GET | `/api/runs` | List the current user's latest 50 snapshots | Yes |
| GET | `/api/runs?id=run_…` | Read and verify one owned snapshot | Yes |

### Capability discovery

`GET /api/capabilities` reports `mode`, `aiConfigured`, `storageConfigured`, `liveAnalysisReady`, `secConfigured`, `requiresSignIn`, `authenticated`, `analysisModel`, `transcriptionModel`, `transcriptionTimestamps`, `transcriptionSpeakers`, `limits`, and `warnings`.

`mode: "live"` means the required configuration is present; it is **not** a claim that the provider account has sufficient credit, model access, or a passing live integration test. `storageConfigured` means the binding exists; deployment migrations must still have succeeded. The default repository/demo works without an AI key.

### Deterministic valuation

Request:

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

Amounts are USD millions and shares are millions, making the valuation output dollars per share. Optional financial fields are `marketPrice`, `minorityInterest`, and `otherEquityClaims`; `marketPrice` is dollars per share. Market price is an analyst-supplied reference, not a quote service.

Response includes `modelVersion`, `financialInputHash`, `valuation`, `fundamentals`, `scenarios`, `sensitivity`, and `financialMutation: false`. Valuation contains explicit yearly projections, the enterprise-to-equity bridge, terminal-value concentration, separate multiples cross-checks, and model flags. Unknown qualitative fields are excluded from the numerical model and its fingerprint.

### Transcript analysis

Request:

```json
{
  "company": "Example Corp",
  "ticker": "EXMP",
  "segments": [
    {
      "id": "segment-001",
      "speaker": "CFO",
      "text": "Demand grew this quarter, but the backlog may not convert to revenue."
    }
  ]
}
```

Each segment has a unique alphanumeric, underscore, or hyphen ID. `role`, `startSeconds`, and `endSeconds` are optional. The entire transcript is capped at 80,000 text characters and 600 segments; each segment is capped at 6,000 characters. Timestamps must be nonnegative finite seconds and may not be reversed.

The result contains:

- `analysis.summary`: assembled from reviewed, non-rejected findings.
- `analysis.insights[]`: ID, category, direction, title, interpretation, exact quote citations, and reviewer status/reason.
- `analysis.questions[]`: open diligence questions; these remain proposed questions, not verified findings.
- `provenance`: transcript hash, output hash, prompt version, generation time, provider response IDs, actual model identifiers, and usage metadata.
- `financialMutation: false`.

Allowed categories are `growth`, `margin`, `capital`, `risk`, and `guidance`. Reviewer statuses are `supported`, `qualified`, and `unsupported`. Unsupported insights remain visible as rejected findings and are excluded from the displayed summary. A supported finding means the interpretation is supported **by that transcript**, not that management's underlying claim is objectively true.

There are exactly two provider calls in a successful analysis. The first output must pass schema and verbatim-quote validation before the reviewer is called. The reviewer must return one decision for every extracted insight. Missing citations, mismatched quotes, unknown fields, incomplete results, and provider refusals fail closed. No tool grants either role access to financial-model mutation, browsing, shell execution, or storage writes.

### Audio transcription

Send `multipart/form-data` with one file field named `audio`. Supported filename extensions are FLAC, MP3, MP4, MPEG, MPGA, M4A, OGG, WAV, and WebM. Actual file bytes must be between 1 and 25,000,000. The provider still validates whether the file contains supported decodable audio; the extension check is not a media decoder.

The default `gpt-transcribe` response supplies text. The application splits text into stable evidence segments and labels the speaker `Unassigned speaker`; it does not fabricate timestamps or diarization. Optional compatibility mode `whisper-1` requests provider-generated segment timestamps, without claiming speaker recognition. That model is deprecated and its documented shutdown date is February 26, 2027.

The response includes `text`, `segments`, and source/model/hash provenance. Uploaded audio is sent to OpenAI and is **not retained by this application**. Review numbers, speaker identity, names, and negations against the recording. Files or requests that cannot finish within the 55-second provider window must be shortened, compressed, or replaced with an existing transcript. There is no background job queue in this release.

### SEC filing candidates

`cik` must contain 1–10 decimal digits. Fetches go only to a constructed `https://data.sec.gov/api/xbrl/companyfacts/CIK##########.json` URL; arbitrary URLs and redirects are not accepted. `asOf` defaults to the current UTC calendar date and must be an ISO calendar date.

The response contains `candidates[]`, company identity, filing cutoff, source URL, fetch time, raw-source SHA-256, and review warnings. Each candidate carries the metric, XBRL tag, exact normalized decimal, unit, start/end dates, filing date, accession, and filing directory URL. Annual duration candidates must cover 330–400 days and come from a 10-K or 10-K/A filed by the cutoff. Instant balances are identified separately. Foreign issuers without standard US-GAAP facts are rejected rather than treated as comparable data.

The adapter never silently picks a restatement or combines conflicting concepts. It returns `autoApplied: false`; the analyst must reconcile period, accession, concept scope, debt components, cash/investment overlap, and current diluted shares. The filed-by filter is not a complete historical point-in-time data guarantee.

### Immutable research records

POST `/api/runs` accepts the same `financials` and `assumptions` as `/api/valuate`, plus optional `notes` (10,000 characters), `transcript` (the analysis request shape), and `qualitative` (JSON object).

Optional `sourceReferences` retains up to 40 analyst-submitted descriptors. Each has `id`, `title`, `kind`, `section`, optional HTTPS `url`, and `fields` (up to 60 names). Built-in `filing`, `synthetic`, and `assumption` descriptors also require ISO `publishedAt` and `accessedAt` dates. `kind: "imported"` permits missing dates and fields, so the application does not invent provenance for an uploaded record. Credential-bearing and non-HTTPS links are rejected. References enter the research content hash but do not change the financial fingerprint; their source contents are not fetched or verified by the save endpoint.

The transcript's company and ticker must match the financial record. This validates the analyst-supplied identifiers, not the actual identity of a voice in uploaded audio. Omit `qualitative` or use `null` when no analysis is attached.

To retain AI metadata, pass `qualitative: {origin, analysis, provenance, changesFinancialInputs: false}` using the exact `analysis` and `provenance` returned by `/api/analyze`. Alternatively, pass the analysis object directly as `qualitative` and its metadata separately as `qualitativeProvenance`. When metadata is supplied, the server checks `sourceHash` against the attached transcript and `outputHash` against the attached analysis. A stale or modified attachment is rejected. Matching hashes establish attachment consistency only; the record explicitly retains `producerAttested: false` and client-submitted metadata status.

The server normalizes inputs, reruns the valuation, and calculates the financial fingerprint; it ignores a submitted `valuation` or target price. Submitted qualitative attachments are explicitly labeled `client_submitted_attachment` and `acceptedAsVerifiedAiOutput: false`. This release does not cryptographically attest that a client attachment came from the earlier live agent endpoint.

Canonical content is hashed and the ID is derived from the owner plus content hash. Repeating the same content for the same owner returns the existing record. A run and its audit event are inserted in one D1 batch. There is no update/delete API. Read access checks both ID and owner; payload integrity is verified before the snapshot is returned. The digest detects accidental or unilateral content changes, but a database administrator capable of changing both payload and hash can defeat this check. It is not an externally anchored tamper-proof ledger.

## Errors and limits

Errors are shaped as `{"error":{"code":"CODE","message":"Human-readable explanation"}}`. Common statuses are 400 for invalid inputs, 401 for missing identity, 403 for origin mismatch, 413 for size limits, 422 for rejected evidence, 429 for quota exhaustion, 502 for upstream failures, 503 for absent configuration, and 504 for provider timeout.

Provider call reservations are atomic D1 upserts: 12 calls per user per UTC day and 48 per deployment per UTC day. One transcription reserves one call; one analysis reserves two. Failed attempts consume their reservations; there are no automatic paid retries. These are request-count ceilings, not dollar or audio-duration billing limits. SEC imports have a shared two-request/second limit and a per-user 100/day limit. Multiple independently deployed databases do not share these counters.

## Primary API references

- [OpenAI Responses creation and Structured Outputs](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [OpenAI recorded speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text)
- [GPT-5 mini model documentation](https://developers.openai.com/api/docs/models/gpt-5-mini)
- [SEC EDGAR APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- [SEC fair access requirements](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)

Interfaces checked December 7, 2026. Live provider execution requires a configured account and is separate from the offline contract and boundary tests.
