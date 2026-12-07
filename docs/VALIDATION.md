# Release validation

Validated on December 7, 2026 against the initial published implementation.

| Check | Observed result |
| --- | --- |
| TypeScript | `npm run typecheck` passes |
| Automated suite | 53 tests pass: 17 valuation, 7 replay/integration, 29 server boundaries |
| Reproducible example | `npm run demo:replay` reproduces the stored ASTER result and input fingerprint without network or AI calls |
| Production build | Vinext produces the Worker and browser assets successfully |
| Desktop UI | Overview, call transcript, and valuation workspace render and respond to input |
| Assumption application | WACC change from 10% to 12% changes ASTER base value from $43.04 to $34.13 only after recalculation |
| Invalid assumption gate | WACC 2% against terminal growth 2.5% is rejected and the last valid valuation is retained |
| Responsive UI | Actual application inspected in a 390 × 844 CSS-pixel iframe viewport; mobile navigation and stacked cards are implemented |
| Public repository | Source publication is separate from the owner-private application audience |
| Paid live providers | Not executed: no API key was supplied or created during this build |

The tests exercise actual decimal math and D1-compatible SQL with Node's SQLite engine. AI provider tests use explicit fixture responses; they validate application boundaries, not live model quality. The annual NVIDIA source fixture was reconciled with its official filing; no current stock quote or NVIDIA earnings-call recording is bundled.

The browser screenshot in `assets/overview.webp` shows the running application. It is a visual example, not evidence that a paid provider was called.

## Repeat locally

```sh
npm ci
npm run typecheck
npm test
npm run demo:replay
npm run build
```

GitHub Actions runs these checks on pushes and pull requests. Consult the actual Actions result for the published commit; local success is not a claim that a remote CI run completed.
