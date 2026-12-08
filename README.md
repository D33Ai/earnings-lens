# Earnings Lens

### Earnings-call evidence. Fundamental research. Reproducible valuation.

**An end-to-end equity research platform by D33 AI. Built by Kellar A. Moore.**

[![Verify research pipeline](https://github.com/D33Ai/earnings-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/D33Ai/earnings-lens/actions/workflows/ci.yml)
[![Security analysis](https://github.com/D33Ai/earnings-lens/actions/workflows/security.yml/badge.svg)](https://github.com/D33Ai/earnings-lens/actions/workflows/security.yml)

Earnings Lens turns a financial snapshot and an earnings call into a reviewable research record. A fixed-point valuation engine calculates the numbers. Bounded AI agents interpret the call, cite their evidence, and challenge each other's conclusions. Qualitative output cannot silently change a model input or a price estimate.

The platform implements a modular enterprise architecture: pure financial and policy domains, application use cases with injected ports, scoped persistence adapters, workspace RBAC, independent research approval, durable idempotent AI execution and operational telemetry. CI enforces those boundaries and tests their failure modes. This is a deployable reference implementation; institutional certification, independent security assessment and live-provider acceptance are separate requirements.

[Architecture](docs/ARCHITECTURE.md) · [Methodology](docs/METHODOLOGY.md) · [Demo walkthrough](docs/DEMO_WALKTHROUGH.md) · [API](docs/API.md) · [Validation](docs/VALIDATION.md)

![Earnings Lens research workspace](docs/assets/overview.webp)


## The problem

Financial AI demos often collapse extraction, judgment and calculation into one model response. That makes it difficult to determine whether a target price changed because of new financial facts, an analyst assumption, a formula change, or different language-model output.

Earnings Lens makes those boundaries visible. Financial facts and explicit assumptions enter a deterministic model. The call contributes separately cited qualitative observations. An analyst can change an assumption after reviewing the evidence, but the numerical change then appears in a new reproducible input set.

## What works

| Capability | Implementation |
| --- | --- |
| Research workspace | Responsive overview, call review, fundamentals, valuation lab, evidence/audit and methodology views |
| Deterministic valuation | FCFF DCF, enterprise-to-equity bridge, five-year example forecasts, terminal ROIC/reinvestment, bear/base/bull scenarios and WACC/growth sensitivity |
| Fundamental checks | Profitability, cash conversion, capital intensity, leverage and separate EV/EBITDA and P/E checks |
| Earnings-call workflow | Paste/upload text; optional audio transcription adapter; source segments with searchable evidence |
| Bounded AI analysis | Evidence analyst followed by skeptical reviewer, using structured Responses API calls and exact-quote validation |
| Source review | Dated historical filing example plus a server-side SEC Company Facts candidate adapter; no silent approval of ambiguous facts |
| Reproduction | Decimal-string inputs, versioned formulas, SHA-256 fingerprints, JSON replay and research-report export |
| Workspace authorization | Owner, analyst, reviewer and viewer roles; stored active membership; tenant-scoped queries and guarded writes |
| Research governance | Immutable draft → review → approval/rejection → owner release, independent reviewer, exact-content approval and version checks |
| Durable records | Server-recalculated D1 snapshots, legacy-record adoption, verified content hashes and atomic audit events |
| Durable AI operations | Scoped idempotency keys, atomic execution claims, persisted-result replay and explicit uncertain outcomes |
| Cost/failure boundaries | Bounded inputs, user/workspace/deployment request quotas, attempt caps, deadlines and no automatic paid retries |
| Delivery controls | AST-enforced architecture, meaningful domain/SQL/integration tests, CodeQL, dependency review and a CI-generated dependency inventory |

**The offline demo requires no API key.** Live transcription and agent calls require server-side OpenAI configuration, an authenticated deployment and D1. The adapters are implemented and tested with controlled provider fixtures; no successful paid provider run is claimed in this release. Demo insights are explicitly authored examples.

## Architecture you can inspect

| Boundary | Implementation | Failure it prevents |
| --- | --- | --- |
| Financial calculation | Versioned fixed-point domain with no provider, clock or random input | A different model response silently changing a target price |
| Application orchestration | Research, valuation, evidence and execution services consume explicit ports | Business rules coupled to HTTP, SQL or one model provider |
| Workspace scope | D1 membership and permissions, rechecked at guarded writes | A client-selected role or stale membership authorizing a write |
| Independent review | Author cannot approve their own snapshot; release binds to its approved hash | Self-approval or approval accidentally applied to changed research |
| Execution recovery | Atomic claim, fingerprint matching, canonical result persistence, no automatic lease reclamation | A lost HTTP response causing another paid model call |
| Delivery | Architecture gate, adverse-path SQL tests, replay, build and security workflows | Documented boundaries drifting away from actual code |

The deployment is a modular monolith on Cloudflare Workers/D1. AI execution remains synchronous; durable records recover committed results and expose uncertain outcomes. There is no background queue or exactly-once external-provider claim. [Architecture decisions](docs/adr/001-modular-monolith.md) explain these choices; the [threat model](docs/THREAT_MODEL.md) names their limits.

## Run locally

Use a current Node.js version satisfying `package.json` and npm. From the repository root:

```bash
npm ci
npm run dev
```

Open the local URL printed by the development server. The synthetic research workspace and deterministic calculations run without provider credentials.

```bash
npm run architecture:check
npm test
npm run typecheck
npm run demo:replay
npm run build
```

`demo:replay` recalculates the committed Aster example. Tests exercise financial invariants and server boundaries without paid model requests. Type checking and a build are separate checks; passing them does not establish financial forecast accuracy or live model quality.

The hosted runtime is React 19 and TypeScript on Vinext/Cloudflare Workers, with Drizzle-managed D1 tables. API/application architecture version `2.0.0` is separate from financial model version `fcff-roic-1.0.0`. See [operations](docs/OPERATIONS.md) for migrations, identity configuration, limits and recovery. Public source is independent of the hosted research workspace's access policy.

## Two honest examples

### Aster Systems — complete synthetic workflow

ASTER is a fictional enterprise software company. Its financials, call, people, timestamps and $34.50 reference price are original demonstration data. The 12-segment call includes management guidance, longer procurement cycles, margin assumptions and working-capital risks. Six authored qualitative findings cite eight exact source passages.

The default numerical run produces:

| Output | Value |
| --- | ---: |
| Bear value per share | $31.54 |
| Base value per share | **$43.04** |
| Bull value per share | $59.83 |
| Enterprise value | $4,074.30 million |
| Equity value | $4,304.30 million |
| Model version | `fcff-roic-1.0.0` |

The base result is `$43.04296840` before display rounding. Its canonical input SHA-256 is:

```text
b70750bb3b82bb3379577f4812d4fe66a5880c2d128086d0cf69c9a056d77628
```

These values demonstrate reproducibility, not an investment opportunity. The separate multiples checks are not blended into the DCF.

### NVIDIA — historical source-backed fundamentals

A second example uses selected annual facts from NVIDIA's [FY2025 SEC Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm), filed February 26, 2025. It contains three annual income/cash-flow periods and statement-level provenance. The future assumptions and $120 reference price are illustrative; no NVIDIA call, live quote or current recommendation is implied. [Source details and normalization choices](docs/DATA_SOURCES.md) are explicit.

## What “deterministic” does—and does not—mean

The financial core uses `BigInt` fixed-point decimal arithmetic, a defined rounding policy, validated inputs and versioned formulas. Identical normalized inputs and model version produce identical numerical results. It reads no transcript, sentiment, network state, clock or random seed.

Transcription and model reasoning remain probabilistic. Their frozen outputs can be replayed, but a fresh inference is not guaranteed to match. A source quote establishes what appears in the transcript; it does not establish that management's claim is true. Future cash flows still depend on analyst judgment.

## Repository guide

| Path | Responsibility |
| --- | --- |
| `src/core/` | Pure decimal arithmetic, financial validation, valuation and fingerprints |
| `src/domain/` | Pure evidence validation, access policy, workflow states and execution contracts |
| `src/application/` | Valuation, evidence, research and execution use cases with abstract ports |
| `src/infrastructure/` | D1 repository implementations, HTTP/provider adapters and runtime primitives |
| `src/server/` | HTTP boundaries, request context, identity adaptation and dependency composition |
| `src/data/` | Original synthetic fixtures, historical financial facts and replay inputs |
| `components/research-workspace.tsx` | Analyst-facing workspace |
| `app/api/` | Thin HTTP route adapters |
| `db/` and `drizzle/` | D1 schema and migrations |
| `tests/` | Financial, authorization, SQL, execution, HTTP and architecture-gate tests |
| `scripts/check-architecture.mjs` | AST-based import/effect and browser/server boundary checks |
| `.github/` | CI, security analysis, dependency review and update configuration |
| `docs/` | Architecture decisions, threat model, methodology, provenance, API, operations and validation |

## Engineering scope

This project demonstrates the full delivery path: define the financial research problem, integrate evidence and model services, isolate numerical logic, implement tenant and review policies, persist recoverable operations, test adverse conditions, and publish a deployable application with an inspectable engineering record.

Before exposing a self-hosted backend publicly, supply verified sessions or JWT validation at a trusted gateway. Arbitrary inbound identity headers are not authentication. The application implements workspace RBAC and independent approval; SAML/OIDC federation, SCIM, external audit anchoring, operational backup/restore exercises and independent security assessment remain deployment work. See [operations](docs/OPERATIONS.md) and [SECURITY.md](SECURITY.md).

There is no automated trading, live price feed, proprietary transcript subscription, institutional approval certification or claim of financial outperformance.

## Author and license

**Kellar A. Moore · D33 AI** · [GitHub](https://github.com/D33Ai)

Original code, documentation and synthetic fixtures are released under the [MIT License](LICENSE). Third-party dependencies and vendored support code retain their own licenses. NVIDIA statement facts link to official sources; the repository does not redistribute the company's reports or an earnings-call recording.
