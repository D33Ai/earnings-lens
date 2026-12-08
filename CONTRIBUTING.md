# Contributing

Earnings Lens is maintained by Kellar A. Moore / D33 AI. Changes should make the research record easier to reproduce, evaluate and operate. Keep fictional examples labeled, preserve source provenance, and distinguish a provider fixture from a live-provider result.

## Development

Use Node 24 or a version satisfying `package.json`.

```sh
npm ci
npm run dev
```

The demonstration works without provider credentials. Copy configuration names from `.env.example` into an ignored local configuration file only if you need an authorized live integration. Never put a real key in a test fixture.

Before submitting a code change:

```sh
npm run architecture:check
npm run typecheck
npm test
npm run demo:replay
npm run build
```

These commands are independent gates. A successful build alone does not establish model correctness, tenant isolation or live-provider quality.

## Keep the architecture enforceable

`src/core/` owns deterministic financial arithmetic. `src/domain/` owns pure rules and types. `src/application/` owns use cases and abstract ports. `src/infrastructure/` implements persistence and provider access. `src/server/` composes dependencies and adapts HTTP. The client imports public domain types, financial functions and demo data; it must not import database or credential-bearing modules.

The AST-based architecture check rejects invalid import directions, recognizable network/environment/SQL effects in protected layers, and server imports reached through client-side barrels. It is a review aid, not a sandbox against arbitrary JavaScript metaprogramming. New infrastructure should implement a port rather than adding a conditional `fetch` to a use case.

## Changes with financial consequences

Changing a financial formula, precision, rounding policy, or recognized input semantics requires a deliberate model-version decision, independently reasoned numerical expectations and updated methodology. Do not regenerate a golden file merely to make a test pass. Explain why the old result was wrong or why the new model is different. Qualitative prompts and provider defaults have separate versions; changing either must not alter financial results for the same inputs.

Use explicit decimal strings, units, reporting periods and share definitions. Do not label estimates as reported facts, import a management guidance number silently, blend multiples into the DCF without a new explicit model contract, or imply that deterministic arithmetic establishes forecast accuracy.

## Authorization, persistence and integrations

Add adverse-path tests for changes to authorization or state transitions: another tenant, a revoked membership, the wrong role, self-approval, stale versions and duplicate requests. Exercise the actual SQL through the SQLite test adapter. Keep record mutations and their audit events atomic. Do not weaken isolation by filtering unscoped rows after fetching them.

Provider tests use injected fixture implementations and assert call counts. A lost response, expired execution lease or timeout must not cause an automatic second paid request. A successful live smoke test is additional evidence and must state the provider/model, fixture, time and limits without publishing secrets or private content.

For schema changes, update the Drizzle source and generate a new forward migration. Preserve prior migrations and test an upgrade from existing records. Destructive migrations require an explicit data-migration and recovery plan; rolling back application code does not roll back its database.

## Pull requests

Explain the problem, resulting behavior and verification. Include a screenshot for visible changes, a migration note for storage changes, and an architecture decision record when changing a system boundary. Keep third-party reports and licensed recordings out of the public fixtures. Follow [SECURITY.md](SECURITY.md) for sensitive disclosures.
