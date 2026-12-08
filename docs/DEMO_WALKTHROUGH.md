# Demo walkthrough

This guide demonstrates **Earnings Lens by D33 AI**, built by **Kellar A. Moore**. It covers a complete reproducible research workflow and shows exactly where live services begin.

## Start the application

From the repository root:

```bash
npm ci
npm run dev
```

Open the local URL printed by the server. The hosted workspace, when used, remains owner-private; the code repository is public. No API credential is needed for the synthetic financial demo.

## 1. Open the research overview

Select **Aster Systems (ASTER)**, the default fictional enterprise software company. Read the synthetic-data label before interpreting the results. The $34.50 reference price is an invented comparison point, not a market quote.

The initial DCF shows approximately **$43.04 per share**. Bear and bull cases are approximately **$31.54** and **$59.83**. Open the forecast to see the revenue and FCFF path rather than accepting the headline alone. These are scenario calculations, not probability ranges or investment recommendations.

The source inputs are `src/data/aster-financials.json`. The full-precision expected record is `src/data/aster-expected-results.json`.

## 2. Review the earnings call and its evidence

Open **Earnings call**. The sample has 12 speaker segments and clearly states that it is fictional. Timestamps demonstrate navigation; no underlying recording is claimed.

Search for **procurement**. The management answer distinguishes customer interest from signed contracts and describes a longer purchasing cycle. Search for **quarterly billing** to find a potential cash-conversion issue that would be missed by looking only at revenue and operating margin.

Open the qualitative insights and follow a source reference back to its exact segment. The six supplied findings are **authored demo analysis**, not a disguised live model response. The reviewer status describes whether the interpretation is supported by the fictional transcript; it does not certify the underlying business claim.

Notice the key product behavior: reading a positive or negative insight does not alter the valuation. There is no sentiment premium or automatic discount.

## 3. Inspect the financial inputs

Open **Fundamentals**. The Aster example contains:

| Input | Value |
| --- | ---: |
| Revenue | $1,240 million |
| EBIT | $285.2 million |
| Net income | $213.9 million |
| Operating cash flow | $270 million |
| Cash capex | $74.4 million |
| Cash and investments | $410 million |
| Debt | $180 million |
| Diluted shares | 100 million |

Historical operating cash flow less capex is a cash-generation check. The forecast DCF separately computes unlevered FCFF from after-tax operating income and reinvestment. Do not confuse the two measures.

The financial JSON import uses decimal strings and the shared model schema. Imported values must pass the same numerical validation as the built-in examples. Their sources still require review; valid formatting is not proof of financial accuracy.

## 4. Make one explicit valuation decision

Open **Valuation lab**. Examine the baseline assumptions: growth of 18%, 16%, 13%, 10% and 7%; a 25% forecast operating margin; 10% WACC; 2.5% perpetual growth; and 15% terminal ROIC.

Raise WACC from **10% to 11%** and run the valuation. Keep every other assumption unchanged. The value should fall for this positive-cash-flow example. The numerical fingerprint should change because a recognized model input changed.

Restore WACC to 10% and run again. The base result and financial fingerprint should return to their original values. Run timestamps can differ; they are not part of the deterministic economic input calculation.

Inspect the sensitivity grid and terminal value contribution. Growth is linked to terminal reinvestment through ROIC; a higher perpetual growth rate does not receive a free cash-flow increase. The separate P/E and EV/EBITDA results remain cross-checks, not a hidden blended target.

## 5. Export and replay the record

Export the research JSON bundle and the research report. The bundle contains exact decimal-string inputs, model version, numerical results, scenario assumptions, source references and separately labeled qualitative material.

Import the bundle through the financial/bundle import control. The application recomputes the economic inputs and checks a supplied financial fingerprint. Altering a financial assumption while keeping an old fingerprint should be rejected. A matching hash establishes input identity, not the truth of the original financial facts.

The command-line reference can be replayed without the UI:

```bash
npm run demo:replay
```

For the unedited Aster fixture, the canonical input hash is:

```text
b70750bb3b82bb3379577f4812d4fe66a5880c2d128086d0cf69c9a056d77628
```

The base value is `43.0429684` dollars per share. Trailing display zeros do not change the value.

If durable storage is configured and the user is authenticated, save a research snapshot. The server independently recalculates the valuation and stores an immutable draft in the selected workspace. A normal uploaded qualitative attachment remains client-submitted. An attached completed analysis execution is fetched from the caller's durable server record and checked against the transcript; this verifies application provenance, not the truth of its conclusions.

## 6. Switch to a real historical issuer

Select **NVIDIA (NVDA)**. This example uses annual facts from the [FY2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm), with the period ending January 26, 2025. Follow the source links in **Evidence & audit** and inspect the dates and statement locations.

The example is deliberately historical. Its $120 reference price and forecasts are illustrative. The app does not carry the fictional Aster call over to NVIDIA or invent a missing NVIDIA transcript. Review the notices on historical diluted shares, debt carrying values, cash classification and capex scope. [Data sources](DATA_SOURCES.md) contains the full provenance table.

## 7. Understand the live-service boundary

Open **Integrations & status**. An absent credential is shown as absent, not hidden behind a success animation. Live transcription and analysis require a server-side OpenAI key, authenticated access, a D1 binding and provider model access. Live SEC access also requires an identifying `SEC_USER_AGENT` with an operator contact.

Once configured, upload authorized audio or a text transcript, review the text, and run the qualitative analysis. The workflow calls an evidence analyst, mechanically checks its source quotes, and asks a skeptical reviewer to assess every insight. It returns execution provenance and leaves numerical assumptions unchanged.

The live operation also receives a durable execution ID. Repeating the same intended request uses its existing idempotency key and returns a committed result without another paid call. A running or uncertain outcome is shown explicitly. Inspect execution history before enabling an intentional new attempt; a new key can incur a new charge.

This release has not claimed a successful paid-provider execution. Offline tests exercise those adapters with controlled fixtures. A live acceptance run should use a small authorized recording and inspect names, numbers, negations, source quotes, reviewer outcomes and provider metadata. Long recordings may exceed the synchronous processing window; there is no background job queue in this release.

## 8. Inspect workspace controls and independent approval

Open **Evidence & audit** with an authenticated workspace. Save the current research as a draft and inspect its server-calculated hash and workflow version. Submit it for review. The author cannot approve their own record, even as the workspace owner.

To complete the workflow, use a second authenticated identity with hosting access and reviewer membership in the same workspace. The reviewer inspects the immutable snapshot and approves or rejects it. Rejection requires a note; revision creates a new snapshot. An owner can release the exact approved content. Release records an internal governance decision; it does not publish the research publicly.

Inspect the workspace audit events and the current role. A viewer can read research and audit without gaining a write or paid-analysis capability. A stale workflow version must be refreshed before another transition. Membership changes are enforced on the server, not only by hiding buttons.

This two-identity flow can be demonstrated through the [documented API](API.md) and is exercised by the HTTP/SQL integration tests. It needs no model-provider call when using the synthetic financial fixture.

## A concise demonstration for an interviewer

Show the initial $43.04 Aster result, trace the procurement insight to its exact source, and point out that the number has not moved. Change WACC explicitly and show the new calculation and fingerprint. Restore the input, replay the same result, then open the source-backed NVIDIA example and its filing dates.

Then show the workspace roles, immutable draft/review lifecycle, exact-content approval and execution history. Explain what happens if a client loses a paid-provider response: the same key recovers a committed result, and an uncertain operation is not retried automatically.

That sequence demonstrates the product's central engineering contribution: AI helps interpret evidence, a separately testable engine owns the arithmetic, and explicit access, approval and execution controls govern the research process.

## Verification commands

```bash
npm run architecture:check
npm test
npm run typecheck
npm run demo:replay
npm run build
```

These checks cover different concerns. Financial tests and replay verify calculation behavior; boundary tests verify rejection and isolation rules; type checking verifies contracts; the build verifies packaging. None substitutes for source review, forecast judgment, a deployment access-control review or a real provider acceptance run.
