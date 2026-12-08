# Release validation

This record separates numerical correctness and application-boundary checks from live-provider acceptance and deployment verification. The architecture upgrade uses API/application version `2.0.0`; the numerical model remains `fcff-roic-1.0.0`.

## Automated boundary evidence

The coordinated local verification run reports **117 passing tests**:

| Suite | Cases | What the cases establish |
| --- | ---: | --- |
| Financial valuation | 17 | Independent numerical expectations, decimal rounding, economic input validation, scenario/sensitivity behavior and financial invariants |
| Research replay | 7 | Exact saved-output reproduction, fingerprint/version mismatches, source/transcript context and malicious imported links |
| Provider and original API boundaries | 29 | Strict evidence/schema/reviewer validation, sanitized provider failures, bounded bodies, SEC periods, quotas and snapshot integrity |
| Workspace and governance SQL | 15 | Tenant/role denial, immutable snapshots, independent approval, version conflict, atomic audit, membership revocation, legacy adoption and database constraints |
| Durable execution | 23 | One concurrent claimant, same-result replay, conflicts, requester/tenant isolation, expiry, uncertain outcomes, persistence failures, result-size limits and atomic attempt caps |
| Enterprise HTTP integration | 10 | Full review/release flow, scope/role spoofing rejection, safe telemetry, readiness, provider idempotency, saved execution attestation and quota behavior |
| Client API transport | 5 | Same-origin routing, credential/redirect/cache policy, recovery metadata, network failure and unreadable response handling |
| Client request recovery | 4 | Pending-key reuse, source/model/workspace separation, success/explicit-reset semantics and blocked/corrupt storage behavior |
| Architecture gate | 7 | Protected-layer dependency direction, direct effects, clock/randomness rejection, type/re-export/dynamic imports and transitive browser/server imports |

The suite executes actual shipped D1-compatible migrations and SQL through Node's SQLite engine. Provider tests use explicit controlled fixtures; call counts and outputs are known. They do not establish live model accuracy or provider account access. The AST checker is tested against invalid source examples, not only the current repository.

The architecture gate passed after the domain/application/provider refactor. The financial replay retains the original ASTER base result `43.0429684` and canonical input hash:

```text
b70750bb3b82bb3379577f4812d4fe66a5880c2d128086d0cf69c9a056d77628
```

No formulas, precision or economic assumptions were changed by the architecture upgrade. The historical NVIDIA financial fixture remains separately sourced to its FY2025 filing and does not imply a live price or call transcript.

## Delivery gates

| Gate | Evidence/status |
| --- | --- |
| Architecture gate and adverse checker cases | Passed after the refactor |
| Combined automated suite | 117 passing cases reported above |
| CycloneDX dependency inventory | `npm sbom --sbom-format cyclonedx` completed locally; CI preserves its inventory artifact |
| Final TypeScript | Passed after integration of the workspace controls |
| Production build | Passed after final UI integration; the source workflow rebuilds the matching deployment archive |
| Workspace/governance browser QA | Integrated demo/authentication states checked; isolated UI fixtures exercised author submission, self-review restriction, reviewer acknowledgement/approval and owner release. Desktop and 390-pixel mobile layouts inspected; mobile document width matched its viewport. These UI fixtures supplement actual HTTP/SQL integration tests. |
| GitHub CI and CodeQL | Workflows configured; consult the actual run for the published commit |
| Dependency review | Configured for pull requests; a direct main-branch push does not exercise this PR-only job |
| Live paid-provider acceptance | Not performed; no configured key or paid provider run is claimed |

The initial interface had verified desktop/mobile behavior and the explicit WACC experiment: changing 10% to 12% moved ASTER's base value from $43.04 to $34.13 after recalculation, while WACC below terminal growth was rejected. The bundled screenshot shows that running interface. It is a visual example, not evidence of a paid provider call or the new two-user approval workflow.

## Reproduce the checks

```sh
npm ci
npm run architecture:check
npm run typecheck
npm test
npm run demo:replay
npm run build
```

CI runs those checks on pushes and pull requests, then generates a dependency inventory. Security analysis is a separate workflow. Source workflow files are configuration; successful published-commit runs are the evidence that GitHub executed them. Required-check/branch-protection settings must be verified independently.

For live acceptance, use an authorized small recording and an explicitly configured provider account, inspect the source/citation fidelity, verify same-key result recovery, and exercise approval with distinct authenticated identities. A test fixture can establish that the application enforces a contract; it cannot establish that real management statements or forecasts are correct.
