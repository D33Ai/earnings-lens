# Earnings Lens

### Earnings-call evidence. Fundamental research. Reproducible valuation.

**An end-to-end equity research platform by D33 AI. Built by Kellar A. Moore.**

Earnings Lens turns a financial snapshot and an earnings call into a reviewable research record. A fixed-point valuation engine calculates the numbers. Bounded AI agents interpret the call, cite their evidence, and challenge each other's conclusions. Qualitative output cannot silently change a model input or a price estimate.

This is a working research prototype with enterprise-oriented application boundaries: typed contracts, isolated calculation logic, source provenance, server-side access checks, durable snapshots, request budgets, meaningful tests and deployment configuration. It does not claim institutional certification or a completed live-provider acceptance test.

[Explore the methodology](docs/METHODOLOGY.md) · [Walk through the demo](docs/DEMO_WALKTHROUGH.md) · [Read the architecture](docs/ARCHITECTURE.md) · [Review the API](docs/API.md)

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
| Durable records | Server-recalculated, owner-isolated D1 snapshots with content checks and audit events |
| Cost/failure boundaries | Authenticated live operations, bounded uploads, atomic provider request quotas, timeouts and explicit error states |

**The offline demo requires no API key.** Live transcription and agent calls require server-side OpenAI configuration, an authenticated deployment and D1. The adapters are implemented and tested with controlled provider fixtures; no successful paid provider run is claimed in this release. Demo insights are explicitly authored examples.

## Run locally

Use a current Node.js version satisfying `package.json` and npm. From the repository root:

```bash
npm ci
npm run dev
```

Open the local URL printed by the development server. The synthetic research workspace and deterministic calculations run without provider credentials.

```bash
npm test
npm run typecheck
npm run demo:replay
npm run build
```

`demo:replay` recalculates the committed Aster example. Tests exercise financial invariants and server boundaries without paid model requests. Type checking and a build are separate checks; passing them does not establish financial forecast accuracy or live model quality.

The hosted runtime is React 19 and TypeScript on Vinext/Cloudflare Workers, with Drizzle-managed D1 tables. See [operations](docs/OPERATIONS.md) for storage migrations, model configuration, request limits and deployment prerequisites. The public repository is independent of the hosted research workspace, which remains owner-private.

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
| `src/server/` | Transcript/quote validation, bounded agents, transcription, SEC candidates, HTTP and storage controls |
| `src/data/` | Original synthetic fixtures, historical financial facts and replay inputs |
| `components/research-workspace.tsx` | Analyst-facing workspace |
| `app/api/` | Thin HTTP route adapters |
| `db/` and `drizzle/` | D1 schema and migrations |
| `tests/` | Financial and server-boundary tests |
| `docs/` | Methodology, data provenance, architecture, API, operations and demo walkthrough |

## Engineering scope

This project demonstrates the full delivery path: identify a financial research problem, integrate data and model services, isolate numerical logic, enforce evidence and authorization boundaries, test failure cases, and package a deployable application.

Before exposing a self-hosted backend publicly, replace the Sites identity contract with verified sessions or JWT validation at a trusted gateway. Arbitrary inbound identity headers are not authentication. See [architecture](docs/ARCHITECTURE.md) and [operations](docs/OPERATIONS.md) for the precise trust boundary and remaining production work.

There is no automated trading, live price feed, proprietary transcript subscription, institutional approval certification or claim of financial outperformance.

## Author and license

**Kellar A. Moore · D33 AI** · [GitHub](https://github.com/D33Ai)

Original code, documentation and synthetic fixtures are released under the [MIT License](LICENSE). Third-party dependencies and vendored support code retain their own licenses. NVIDIA statement facts link to official sources; the repository does not redistribute the company's reports or an earnings-call recording.
