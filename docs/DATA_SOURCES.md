# Data sources and example provenance

## Two explicitly different examples

**Aster Systems (ASTER) is wholly fictional.** Its financial statements, speakers, business claims, reference price and transcript were authored for this repository. Segment times are illustrative navigation metadata, not timestamps recovered from audio. The accompanying qualitative findings are an authored fixture, not evidence that a live model ran. This original synthetic dataset allows the full workflow to be reproduced without redistributing a licensed earnings-call transcript.

**NVIDIA FY2025 is a historical filing example.** Selected annual statement amounts were checked against its SEC-hosted Form 10-K. The scenario assumptions, multiples and $120 reference price are illustrative analyst inputs. No NVIDIA call is included, and none of the fictional Aster statements is attributed to NVIDIA. The example does not claim to be the latest available filing, a current stock quote, or a present-day investment view.

Source checks were performed on **December 7, 2026**. That retrieval date does not make the historical information current.

## Primary NVIDIA sources

| Source | Locator | Use |
| --- | --- | --- |
| [SEC filing index](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/0001045810-25-000023-index.html) | Accession `0001045810-25-000023` | Form 10-K, filed February 26, 2025; reporting period ended January 26, 2025 |
| [NVIDIA FY2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm) | Consolidated Statements of Income, printed page 52 | Annual revenue, operating income, earnings, taxes and diluted weighted-average shares |
| [Same Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm) | Consolidated Balance Sheets, printed page 54 | Cash, marketable securities and carrying debt |
| [Same Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm) | Consolidated Statements of Cash Flows, printed page 56 | D&A, cash from operations, purchases of property, equipment and intangible assets |
| [NVIDIA FY2025 earnings release](https://nvidianews.nvidia.com/news/nvidia-announces-financial-results-for-fourth-quarter-and-fiscal-2025) | February 26, 2025; GAAP annual summary | Secondary issuer-side cross-check of FY2025 revenue, operating income and net income |

Printed page numbers refer to the annual Form 10-K, not the PDF page index of the combined annual review and proxy statement.

## Extracted annual series

All monetary amounts are **USD millions**; diluted shares are **millions of shares**, adjusted as presented in the FY2025 filing. Each income-statement and cash-flow column represents a full fiscal year. No quarterly or year-to-date value is mislabeled as annual.

| Field | FY2023 | FY2024 | FY2025 | Report row / location |
| --- | ---: | ---: | ---: | --- |
| Period end | 2023-01-29 | 2024-01-28 | 2025-01-26 | Statement column headers |
| Revenue | 26,974 | 60,922 | 130,497 | Income, p. 52: Revenue |
| EBIT | 4,224 | 32,972 | 81,453 | Income, p. 52: Operating income |
| Net income | 4,368 | 29,760 | 72,880 | Income, p. 52: Net income |
| Pretax income | 4,181 | 33,818 | 84,026 | Income, p. 52: Income before income tax |
| Tax expense / (benefit) | -187 | 4,058 | 11,146 | Income, p. 52: Income tax expense (benefit) |
| Diluted weighted-average shares | 25,070 | 24,940 | 24,804 | Income, p. 52: Weighted average shares, Diluted |
| D&A | 1,544 | 1,508 | 1,864 | Cash flows, p. 56: Depreciation and amortization |
| Operating cash flow | 5,641 | 28,090 | 64,089 | Cash flows, p. 56: Net cash provided by operating activities |
| Cash capex / intangibles | 1,833 | 1,069 | 3,236 | Cash flows, p. 56: Purchases related to property and equipment and intangible assets; displayed as a positive outflow magnitude |

FY2025 balance inputs are $8,589 million cash and equivalents plus $34,621 million marketable securities, giving $43,210 million cash and investments. Reported short-term debt is zero and long-term debt is $8,463 million, giving $8,463 million carrying debt. These amounts come from the balance sheet at January 26, 2025, not the date of this demonstration.

## Normalization and modeling choices

| Item | Implemented treatment | Implication |
| --- | --- | --- |
| Financial amount units | Decimal strings in USD millions | Dividing equity value by shares in millions yields dollars per share. |
| Share denominator | Historical annual diluted weighted average | A documented proxy for this example. A production valuation needs current fully diluted shares and an explicit treatment of outstanding awards. |
| Cash | Cash plus current marketable securities | Assumes these balances are nonoperating in the bridge. An analyst should deduct required operating cash and adjust restricted balances when appropriate. |
| Debt | Balance-sheet carrying debt | A simplification relative to the market value of debt. |
| Leases | No separate operating lease capitalization | Forecast operating income retains reported lease costs; no lease debt is silently added. A lease-adjusted model must change both earnings/cash flows and the bridge consistently. |
| Other investments | Non-marketable investments excluded | The example does not add potentially material unvalued holdings. |
| Minority interest and other claims | Explicit illustrative zero inputs | These are modeling assumptions, not a claim that every possible equity claim has been independently valued. |
| Capex | Cash purchases of property, equipment and intangibles | Acquisition spending and noncash asset purchases are excluded. This is a useful disclosed proxy, not a full replacement-cost investment estimate. |
| Tax rate | Editable normalized forecast assumption | FY2025 reported effective tax is tax expense / pretax income; it is separate from the illustrative 18% forecast rate. |
| NWC | Editable forecast ratio | Not an automatic reconstruction of all operating balance-sheet accounts or a copied change-in-assets cash-flow row. |
| Equity compensation | Remains in reported operating expense | No separate stock-compensation add-back in forecast FCFF. Future dilution is not dynamically forecast. |
| Reference price | $120 for NVDA; $34.50 for ASTER | Purely illustrative, never presented as a fetched quote or a return forecast. |
| Multiples | User-editable examples | Not peer medians or consensus estimates. No fake comparable-company universe is implied. |

## Ingestion requirements for a real company

The [SEC's API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) explains that Company Facts aggregates entity-wide values from standard taxonomies. It does not contain every company-specific tag. Fiscal periods also differ across issuers. A robust import must preserve the taxonomy, tag, unit, period start/end, filing date, accession and form. Missing facts must remain missing until supplied or reviewed; they must never become zero just to make a model run.

An annual snapshot must use full-year duration facts and same-date instant balance-sheet facts. Trailing-twelve-month construction, when added, must combine compatible quarters and avoid summing cumulative year-to-date cash flows. Restatements and later amendments need an explicit point-in-time policy. Selecting the newest value today is unsuitable for a backtest pretending to know only an earlier filing date.

Server-side SEC access should follow the [SEC fair-access guidance](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data), identify the application and a contact in the user agent, cache results, and respect rate limits. SEC Company Facts is a financial-filing source, not an earnings-call transcript or stock-price service.

## Reproduction

The checked numbers are committed in `src/data/companies.ts`, with each source's URL, publication date, retrieval date, statement locator and associated fields. The JSON examples expose exactly the financial input shape. Original transcripts can be imported separately, with their own licensing and provenance. Do not replace a dated historical fixture in place and claim the original run is unchanged; version the source snapshot and produce a new input hash.
