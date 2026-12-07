# Architecture

Earnings Lens is a research application by **D33 AI / Kellar A. Moore**. Its central architectural decision is to isolate three kinds of work: acquiring evidence, interpreting that evidence, and calculating financial value. The application joins their outputs in a research record while preserving the distinction between them.

This is a working prototype with enterprise-oriented separation of responsibilities. It is not a claim of enterprise certification, regulated model validation, independent security assessment or completed live-provider acceptance testing.

## System boundary

```mermaid
flowchart TD
    F["Financial filings"] --> C["Candidates and source review"]
    M["Analyst facts and assumptions"] --> C
    C --> N["Deterministic decimal engine"]
    A["Audio or text call"] --> T["Reviewed transcript segments"]
    T --> E["Evidence analyst"]
    E --> Q["Schema and exact-quote checks"]
    Q --> R["Skeptical reviewer"]
    R --> K["Qualitative evidence"]
    N --> X["Reproducible research record"]
    K --> X
    X --> D["Owner-isolated D1 snapshot"]
    X --> J["JSON and research export"]
```

There is deliberately no edge from an agent to the numerical engine's input state. A person can use call evidence when choosing assumptions, but that decision must appear as an explicit assumption edit. The valuation function does not read qualitative output.

## Runtime and modules

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Analyst workspace | React 19 / TypeScript | Navigate research, review sources and calls, edit assumptions, inspect valuation and export records |
| Full-stack framework | Vinext with the existing Sites Vite integration | Render the application and build the Worker artifact |
| HTTP surface | Thin `app/api/*/route.ts` adapters | Delegate to the shared handler and return normalized errors |
| Financial domain | `src/core/decimal.ts`, `valuation.ts` | Validate numerical inputs; compute fundamentals, DCF, scenarios and sensitivity; serialize/hash input |
| Evidence domain | `src/server/transcript.ts`, `agents.ts` | Validate transcript shape, enforce source quotes, run bounded analyst/reviewer roles |
| Integration adapters | `transcription.ts`, `sec.ts` | Make narrow server-side provider calls and preserve provenance |
| Persistence | Cloudflare D1, Drizzle schema/migrations | Owner-isolated snapshots, audit events and atomic request budgets |
| Demonstration data | `src/data/` | Synthetic end-to-end example and separately labeled historical filing example |

The financial core is framework-independent. It can execute in the browser for responsive analysis, on the server before persistence, and in Node tests/replay without a network or AI credential. The backend recalculates accepted financial inputs rather than trusting a browser-submitted valuation result.

## Numerical calculation boundary

All financial inputs and rates are plain decimal strings. Monetary amounts use USD millions and shares use millions. `BigInt` fixed-point arithmetic quantizes to 12 fractional places with a documented rounding convention. Serialized results use eight decimal places; a change to formulas, precision or validation requires a financial model version change.

The core handles FCFF DCF, terminal reinvestment based on ROIC, the enterprise-to-equity bridge, transparent scenario shifts and separate multiple cross-checks. Invalid terminal spreads fail; negative mechanical equity values remain visible. Source confidence and management optimism are not numeric inputs.

The canonical valuation fingerprint covers normalized recognized fields, issuer/period metadata and model version. It intentionally excludes arbitrary qualitative annotations. This proves reproducible input identity, not authenticity or correctness of the underlying financial statements. [Methodology](METHODOLOGY.md) defines every formula and simplification.

## Bounded agent workflow

The application owns a fixed sequential workflow using **two public OpenAI Responses REST calls**. It does not use the Agents SDK, an autonomous shell agent or a hidden multi-agent orchestration service.

| Stage | Allowed output | Acceptance condition |
| --- | --- | --- |
| Evidence analyst | Summary draft, qualitative insights, quoted source references and questions | Strict JSON schema, length limits, recognized categories, unique IDs and exact substring evidence matches |
| Skeptical reviewer | One supported/qualified/unsupported decision per insight, with a reason | Complete one-to-one coverage of the accepted insight IDs and schema validation |
| Result assembly | Reviewed findings and provenance | Failed, refused, incomplete or malformed provider responses produce an error rather than a fabricated fallback |

Both roles are instructed to treat transcript text and earlier model output as untrusted evidence. Neither has tools to browse, execute code, inspect secrets, modify financial inputs or write a research record. The second role reviews against the full supplied transcript, including caveats and opposing passages. This is a useful challenge step, not statistically independent proof: both roles can share model blind spots.

Verbatim quote checking is deterministic. Semantic interpretation is not. A correct quote can support an overbroad inference, and a manager can make an inaccurate statement. Human review remains necessary. Provider response IDs, actual model IDs, prompt version, usage, transcript hash and output hash make an executed result inspectable. Frozen results are replayable; fresh inference need not repeat.

The bundled Aster qualitative analysis is an **authored fixture**, with matching quotes checked by the same validators. It is not presented as a live two-agent execution.

## Transcription and SEC adapters

Audio requests are authenticated, size-bounded multipart uploads sent to the transcription provider. The application does not retain uploaded audio. Returned text becomes source segments; where the configured API lacks timing or speaker metadata, the application does not invent it. The interface requires review before qualitative analysis. The default synchronous provider window is 55 seconds; long recordings need shorter inputs or a future background-job design.

The SEC adapter accepts a CIK, constructs a fixed-host Company Facts URL and rejects redirects. It checks company identity, bounds response size and attaches a raw-source hash. Annual candidates must be 10-K/10-K/A facts with plausible full-year duration and a filing date at or before the selected cutoff. Instant balances remain separate.

Candidates are returned with tag, units, period, filing date, accession and source URL. They are **not automatically promoted to model inputs**. Taxonomy scope, restatements, cash/investment overlap, debt composition and historical versus current shares require analyst reconciliation. An as-of filing filter is not a complete historical point-in-time warehouse. [SEC API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) and [fair-access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) define the upstream contract.

## Authentication is a deployment contract

In the intended owner-private hosted deployment, the **Sites edge authenticates the visitor and injects trusted identity headers**. The server reads the stable `oai-authenticated-user-id` and scopes all record queries to that owner. The browser does not choose an owner ID. POST requests also require a matching Origin header.

This trust assumption must not be copied blindly to an unrelated public host. On a standalone deployment, an arbitrary inbound header is attacker-controlled. A verified session or JWT authentication layer must strip any client-supplied identity headers and inject its own validated identity, or the handlers must be changed to consume a verified principal directly. Same-origin checks address a different boundary and do not replace authentication.

The current implementation provides owner isolation. It does not implement an organization hierarchy, enterprise SSO, analyst/reviewer roles or a formal two-person signoff process. A saved record is labeled analyst-submitted, not independently approved. Source publication on GitHub does not change the hosted workspace's owner-private audience.

## Durable records and integrity

| D1 table | Purpose |
| --- | --- |
| `research_runs` | Owner, issuer, model version, financial input hash, canonical payload, content hash and creation time |
| `audit_events` | Creation event bound to owner, run ID and content hash |
| `usage_budgets` | Atomic request reservations for provider and SEC operations |

Saving a record revalidates financials and assumptions, recalculates the model, and generates the canonical snapshot on the server. Client-supplied price results are ignored. Optional qualitative attachments are labeled client-submitted and are not falsely promoted to verified provider output.

A content-derived, owner-scoped run ID makes duplicate saves idempotent. The run and creation event are written in one D1 batch. There is no update/delete API. Reads use both owner and ID, recompute the payload digest, and fail if content does not match the stored hash.

This provides application-level immutability and content integrity. It is not an externally anchored, tamper-proof ledger: an administrator with database write access could replace both a payload and its digest. Independent signatures, immutable retention, backup/restore, deletion governance and access reviews are additional production responsibilities.

## Request and failure controls

JSON bodies, transcripts, individual segments, audio and upstream responses have enforced limits. Provider capacity is reserved before a paid request through an atomic SQL upsert. One transcription consumes one reserved call; one analysis consumes two. Failed attempts consume their reservations, and there are no automatic paid retries. Count ceilings are not dollar budgets, so provider-side spend limits remain necessary.

Live requests require configured credentials and D1. Missing integration settings produce a visible configuration error; demo results are not substituted for a failed provider run. Secrets remain server-side, and normal error responses do not echo provider exceptions or submitted transcript content. See [API](API.md) for exact contracts and [operations](OPERATIONS.md) for the current limits and retention implications.

## Verification strategy

The tests target boundaries with real failure consequences: independent financial fixtures and arithmetic invariants; malformed and nonmeaningful financial inputs; unchanged numerical results under qualitative additions; mismatched quotes; incomplete review coverage; provider refusals; bounded uploads; SEC period/cutoff checks; origin enforcement; owner isolation; quota ceilings and content integrity.

Provider tests use explicit controlled fixtures. Storage tests execute the D1-compatible SQL through a Node SQLite adapter. Neither is described as a paid provider smoke test or a cloud production acceptance run. Type checking, tests, replay and the build are separate gates.

## Delivery and extension points

The end-to-end engineering story is concrete: identify the research trust problem; integrate filings, transcripts and provider APIs; establish numerical and identity boundaries; exercise adverse inputs; expose reviewable results; package a runnable application and publish its source.

High-value next extensions include durable background transcription jobs, authenticated model-output storage, a reviewed financial-fact ledger, licensed data connectors, current diluted-share reconciliation, qualitative evaluation datasets, organization membership and independently approved research releases. Each should preserve the existing separation between evidence, assumptions and calculation rather than conceal it behind a single generated answer.
