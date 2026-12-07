# Valuation methodology and the AI boundary

## What “deterministic” means here

For a fixed, normalized financial snapshot, a fixed assumption set and a fixed model version, the valuation engine returns the same serialized numerical results. It does not call a model, query the web, read the clock, sample randomness or consume qualitative text. Monetary calculations use `BigInt` fixed-point decimal arithmetic with 12 fractional places and symmetric round-half-away-from-zero. Public result strings are rounded to eight places. UI number formatting is presentation only.

That guarantee concerns calculation, **not whether a forecast will come true**. Revenue growth, future profitability, reinvestment, the required return and sustainable competitive advantage remain uncertain economic assumptions. A perfectly repeatable calculation can still be based on poor data or a poor business judgment.

Speech recognition and language-model analysis are separate, potentially variable processes. Freezing a transcript and model response makes those artifacts replayable; it does not make fresh inference deterministic. The project does not claim otherwise.

## Input contract

Financial amounts use **USD millions**; diluted shares use **millions of shares**. Rates are decimal strings, so `"0.10"` means 10%. The financial snapshot contains revenue, operating income, net income, depreciation and amortization, cash capex, operating cash flow, cash and investments, debt, diluted shares and optional other claims/reference price. The reporting period and issuer identity travel with the figures.

Forecast assumptions specify one to ten annual revenue-growth rates (five in the examples), operating margin, normalized tax rate, D&A/revenue, capex/revenue, operating NWC/revenue, WACC, perpetual growth, terminal ROIC and optional valuation cross-check multiples. In this version, the margin and reinvestment ratios remain constant across the explicit forecast. A transition from the historical margin to the forecast margin therefore occurs in year one; it is not an undisclosed gradual fade.

The engine rejects malformed decimal strings, unsupported currencies, nonpositive revenue or shares, invalid calendar dates, invalid rate ranges, WACC at or below perpetual growth, and terminal growth above terminal ROIC. Operating losses and negative cash flows are permitted and flagged. Missing required data is an error, not a zero estimate.

## Historical fundamental analysis

The engine computes these transparent measures from the historical snapshot:

| Measure | Formula |
| --- | --- |
| Operating margin | EBIT / revenue |
| Net margin | Net income / revenue |
| EBITDA proxy | EBIT + D&A |
| Historical cash FCF | Cash from operations − cash capex |
| Historical cash FCF margin | Historical cash FCF / revenue |
| Cash conversion | Cash from operations / net income, when net income is positive |
| Net debt | Debt − cash and investments |
| Net debt / EBITDA | Net debt / EBITDA, when EBITDA is positive |
| Earnings per share | Net income / diluted shares |
| Reference market capitalization | Reference price × diluted shares |
| Reference enterprise value | Reference market capitalization + debt + minority interest + other claims − cash |

The `freeCashFlow` property in the historical metrics specifically means **reported CFO less the selected cash-capex proxy**. It is not silently used as unlevered FCFF in the DCF. Reported operating cash flow can contain debt-related cash items, noncash compensation adjustments and working-capital movements; those treatments must be reconciled before using it in an enterprise valuation. The forward DCF instead starts with operating income. See [Damodaran's financial measure definitions](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/definitions.html).

Ratios with nonmeaningful earnings denominators are returned as unavailable rather than infinite or misleading values. The illustrative reference price is never described as a fetched stock quote.

## Explicit forecast and discounted cash flow

For each forecast year $t$, with revenue $R_t$, growth $h_t$, operating margin $m$, tax rate $T$, depreciation ratio $d$, capex ratio $c$ and operating working-capital ratio $w$:

$$
R_t=R_{t-1}(1+h_t),\quad EBIT_t=R_t m
$$

$$
CashTax_t=\max(EBIT_t,0)T,\quad NOPAT_t=EBIT_t-CashTax_t
$$

$$
D\&A_t=R_t d,\quad Capex_t=R_t c,\quad NWC_t=R_t w
$$

$$
FCFF_t=NOPAT_t+D\&A_t-Capex_t-(NWC_t-NWC_{t-1})
$$

Opening operating working capital is normalized as $NWC_0=R_0w$. This is an explicit simplifying assumption, not a reconstructed balance-sheet fact. Negative NWC ratios can represent customer-funded operating models. Cash taxes do not assume an immediate refund when operating earnings are negative; loss carryforwards and jurisdiction-specific tax schedules are outside this model.

Each cash flow is discounted using an **end-of-year** convention:

$$
PV_{explicit}=\sum_{t=1}^{n}\frac{FCFF_t}{(1+WACC)^t}
$$

WACC is supplied by the analyst. This version does not pretend to have estimated a current risk-free rate, equity-risk premium, beta, debt cost or target capital structure. These are inputs that a production research process should support with dated sources.

## Terminal value with reinvestment

Terminal growth is not treated as free. Year $n+1$ revenue grows at the selected perpetual rate $g$, and its operating profit uses the same explicit margin and tax convention. Sustainable reinvestment is linked to the analyst's terminal return on invested capital:

$$
Reinvestment_{n+1}=NOPAT_{n+1}\frac{g}{ROIC_{terminal}}
$$

$$
FCFF_{n+1}=NOPAT_{n+1}-Reinvestment_{n+1}
$$

$$
TV_n=\frac{FCFF_{n+1}}{WACC-g},\quad PV_{terminal}=\frac{TV_n}{(1+WACC)^n}
$$

The relationship between stable growth, reinvestment and returns is discussed in [Damodaran's terminal-value paper](https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/termvalue.pdf), especially its discussion of reinvestment in stable growth. It keeps the terminal-growth assumption connected to the investment required to support it.

This is a simplified two-stage model. The terminal regime replaces the explicit-year capex/D&A/NWC ratios with ROIC-consistent aggregate reinvestment. A sharp change in reinvestment at the boundary is visible in the terminal figures and should be examined. Negative perpetual growth implies capital release under the formula; that is a modeling assumption requiring additional care. A business with nonpositive terminal earnings receives a warning because a steady-state perpetuity may be inappropriate.

## Enterprise-to-equity bridge

$$
EV=PV_{explicit}+PV_{terminal}
$$

$$
EquityValue=EV+CashAndInvestments-Debt-MinorityInterest-OtherEquityClaims
$$

$$
ValuePerShare=\frac{EquityValue}{DilutedShares}
$$

The denominator must use the same share unit as the monetary scaling. The sample uses historical annual diluted weighted-average shares as a disclosed proxy. A current valuation needs a current fully diluted equity denominator and consistent treatment of options, convertibles, employee awards and future compensation. Do not deduct the same equity claim twice through both a claim adjustment and an equivalent share dilution adjustment.

Negative mechanical equity values are preserved and flagged; the code does not hide an unfavorable result by flooring it at zero. That arithmetic outcome is not a literal negative stock price. Distressed equity's option value, liquidation waterfalls and limited liability require a different model.

## Scenarios, sensitivity and multiple cross-checks

The default scenario generator is mechanical and fully inspectable:

| Assumption | Bear | Base | Bull |
| --- | --- | --- | --- |
| Each annual growth rate | Base − 3 percentage points | Analyst input | Base + 3 percentage points |
| Operating margin | Base − 2 percentage points | Analyst input | Base + 2 percentage points |
| WACC | Base + 1 percentage point | Analyst input | Base − 1 percentage point |
| Other assumptions | Held constant | Analyst input | Held constant |

Validation bounds apply to these shifts; the WACC helper preserves a minimum 0.5 percentage-point terminal spread. These scenarios are stress cases, **not probabilities, confidence intervals or predicted price distributions**. The sensitivity grid recalculates the full DCF across combinations of WACC and terminal growth, including the growth-linked terminal reinvestment. Invalid cells show an error instead of a fabricated result.

Two separate cross-checks are also reported:

1. Historical EBITDA × selected EV/EBITDA multiple, followed by the same equity bridge and share division.
2. Historical EPS × selected P/E multiple, only when historical net income is positive.

The example multiples are analyst inputs. They are not peer medians. The engine does not average these outputs into a target price with arbitrary weights, nor label agreement between related valuation methods as independent proof.

Quality flags identify terminal-value concentration, a narrow discount-rate spread, high perpetual growth or terminal ROIC, high explicit growth, negative cash flows, nonpositive terminal profit and negative equity value. A flag is an invitation to inspect assumptions, not a statistical determination that an input is wrong.

## AI analysis and evidence

The qualitative schema separates a summary, topical insights, exact source quotes, source segment IDs, reviewer status and follow-up questions. A quote validator can establish that quoted text is present in the supplied transcript. It cannot establish that a manager's statement is true or that an analyst's interpretation is economically correct.

An insight may describe demand, margins, capital needs, risk or guidance. Management expectations must stay distinct from reported historical results. A numerical sentence in a transcript is still evidence to review, not a privileged instruction to modify the financial snapshot. The numerical model reads an allowlist of known fields; narrative, sentiment and prompt text are excluded from valuation inputs.

To reflect a qualitative view in a forecast, an analyst must make the relevant assumption explicit and rerun the model. The resulting numerical change is then attributable to that assumption edit. There is no hidden “AI premium,” sentiment multiplier, confidence-weighted price adjustment or price-target tool exposed to the qualitative agents.

The bundled Aster insights are labeled authored demo fixtures. Live transcript/model results have their own execution provenance and should never be represented by replaying those fixtures as if they were newly generated.

## Reproducibility and hashes

`serializeValuationInput` normalizes recognized financial fields and assumptions, includes `fcff-roic-1.0.0`, and serializes object keys in a canonical order. `hashValuationInput` applies SHA-256 to that representation. The fingerprint includes issuer/period metadata and the selected reference price, but excludes arbitrary qualitative annotations. Decimal spelling differences such as `"0.10"` and `"0.1"` normalize to the same numerical input.

A hash proves equality of a particular representation; it is not proof that a filing is authentic, that an input was approved, or that data is complete. To reproduce an actual research decision, retain the immutable source snapshot, transcript artifact, assumption set, numerical output, model/prompt versions and any review history. Separate transcription and inference artifacts from the economic input fingerprint.

The tests cover financial formulas, invalid inputs, scenario/sensitivity behavior, negative-result handling, rounding and invariance to qualitative additions. They do not establish forecast accuracy or live-agent quality.

## Reference run: fictional Aster Systems

Using the committed Aster financials and assumptions without edits produces:

| Result | Value |
| --- | ---: |
| Model version | `fcff-roic-1.0.0` |
| PV of explicit FCFF | $1,081.09647035 million |
| PV of terminal value | $2,993.20037008 million |
| Enterprise value | $4,074.29684042 million |
| Equity value | $4,304.29684042 million |
| Base value per share | $43.04296840 |
| Bear value per share | $31.53639655 |
| Bull value per share | $59.82730117 |
| Separate EV/EBITDA cross-check | $62.564 per share at 18× |
| Separate P/E cross-check | $51.336 per share at 24× |

The $34.50 reference price is fictional. Its comparison with modeled value demonstrates the interface; it is not an investment recommendation. For the exact source snapshot and all assumptions, see `src/data/aster-financials.json`.

## Scope of this version

This is a research-platform implementation with explicit engineering and valuation boundaries. It is not an institutional data license, a complete accounting normalization engine or a certified production control framework. Company-specific tax schedules, current dilution, lease adjustments, complex debt, acquisitions, segment models, non-USD cash flows, banks/insurers and real-option valuation require additional treatment. The input schema and versioned core are designed so those extensions can be implemented and tested explicitly.
