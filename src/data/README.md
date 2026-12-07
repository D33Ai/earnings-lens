# Reproducible example datasets

`companies.ts` separates reported financial facts, authored examples and analyst assumptions. Financial amounts are USD millions; share counts are millions. Ratios are decimal strings, such as `"0.10"` for 10%.

| Dataset | What is real | What is illustrative |
| --- | --- | --- |
| Aster Systems (`ASTER`) | Nothing; this is an original fictional fixture | Company, financial statements, call, people, timestamps, reference price, forecast and multiples |
| NVIDIA (`NVDA`) FY2025 | Selected annual financial statement numbers, period and filing date from accession `0001045810-25-000023` | Future assumptions, valuation multiples, $120 reference price and simplifying valuation adjustments |

`transcript.ts` contains only an original synthetic Aster call. The demo never attributes those words to NVIDIA. Its timestamps demonstrate navigation and do not claim an underlying recording exists.

`aster-call.txt` is the plain-text input for testing transcript upload. `aster-financials.json` and `nvda-fy2025-financials.json` are machine-readable examples using the valuation input schema. The NVIDIA source is [the SEC-hosted FY2025 Form 10-K](https://www.sec.gov/Archives/edgar/data/1045810/000104581025000023/nvda-20250126.htm). See [the source manifest](../../docs/DATA_SOURCES.md) for row-level provenance and modeling qualifications.
