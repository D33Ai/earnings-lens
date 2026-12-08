# Architecture

Earnings Lens is a modular equity research application by **Kellar A. Moore / D33 AI**. Its architecture keeps financial calculation, qualitative interpretation and research approval independently inspectable. Enterprise controls are implemented as runtime behavior and tested boundaries: workspace roles, independent approval, immutable snapshots, durable execution records, guarded transitions and operational diagnostics.

It deploys as a **modular monolith** on Cloudflare Workers with D1. It does not claim enterprise certification, completed live-provider acceptance, an independently audited security posture or a distributed microservices deployment.

## Dependency direction

```mermaid
flowchart TD
    UI["Research workspace"] --> HTTP["HTTP composition root"]
    HTTP --> APP["Application use cases"]
    APP --> CORE["Deterministic financial core"]
    APP --> DOMAIN["Domain policy and evidence rules"]
    APP --> PORTS["Repository and provider ports"]
    HTTP --> D1["D1 adapters"]
    HTTP --> PROVIDER["Provider adapters"]
    D1 -. "implements" .-> PORTS
    PROVIDER -. "implements" .-> PORTS
```

The diagram shows dependency and composition boundaries; it is not a claim that the boxes are separately deployed services. Application code consumes interfaces. The composition root supplies adapters. No provider or database dependency is permitted in the financial core.

| Module | Responsibility | Permitted dependencies |
| --- | --- | --- |
| `src/core/` | Decimal arithmetic, financial validation, FCFF DCF, fundamentals, scenarios, sensitivity and replay | Other financial-core modules and deterministic platform primitives |
| `src/domain/` | Workspace permissions, research state rules, execution contracts and evidence validation | Domain/core modules; no framework, network, SQL, environment or sampled clock/randomness |
| `src/application/` | Valuation, research governance, execution and bounded evidence use cases; repository/provider ports | Application/domain/core contracts; infrastructure is injected |
| `src/infrastructure/d1/` | Actual scoped SQL, conditional mutations, atomic claims and persistence | Port contracts, domain types and D1 |
| `src/infrastructure/providers/` | Responses, transcription and SEC HTTP adapters | Fixed upstream APIs and bounded response handling |
| `src/server/` | Trusted identity adaptation, request context, HTTP parsing/errors, dependency composition and compatibility adapters | Application services and concrete infrastructure |
| `components/`, `src/data/` | Analyst interface and explicitly labeled demonstration data | Browser-safe financial/domain contracts and same-origin API responses |
| `app/api/` | Framework route entry points | Shared HTTP composition handler |

`npm run architecture:check` parses authored TypeScript/JavaScript with the TypeScript AST. It rejects invalid imports, including re-exports, type imports, dynamic imports and browser dependencies hidden behind shared barrels. It detects recognizable direct network/environment/SQL effects in protected layers and clock/randomness in pure domain code. Adversarial checker tests cover those forms. This is a review gate, not a sandbox or a formal proof against arbitrary metaprogramming. [ADR 001](adr/001-modular-monolith.md) records the choice.

## Numerical calculation boundary

Financial inputs and rates are decimal strings. Amounts are USD millions and diluted shares are millions. The core uses `BigInt` fixed-point arithmetic at 12 fractional places with a defined rounding convention; serialized results use up to eight decimals. Financial formula/precision changes require an explicit model-version decision. The current version remains `fcff-roic-1.0.0`.

The model calculates FCFF, terminal reinvestment using ROIC, enterprise-to-equity value, explicit scenario shifts and separate multiple checks. It validates the WACC/terminal-growth spread and retains negative mechanical equity values with flags. It never reads a transcript, sentiment, network, current clock or random value. A canonical fingerprint covers normalized recognized inputs and the model version.

The same function executes in the browser, in offline replay and on the server before persistence. A submitted price target is ignored; the server recomputes it. An agent cannot write financial assumptions. If a person changes an assumption after reviewing the call, that is an explicit new numerical input set. [Methodology](METHODOLOGY.md) defines formulas and limitations.

## Evidence and agent boundary

The application orchestrates two sequential, bounded role agents through a provider port. The OpenAI adapter makes public Responses API calls with strict structured-output schemas and `store: false`. This is application-owned orchestration, not an autonomous agent with shell, browser or valuation-write tools.

| Stage | Accepted output | Gate |
| --- | --- | --- |
| Evidence analyst | Qualitative observations, exact transcript quotes and diligence questions | Shape/length limits, known categories, unique IDs, exact substring matches |
| Skeptical reviewer | One supported/qualified/unsupported decision per observation | Complete one-to-one coverage and valid review schema |
| Result assembly | Reviewed evidence and provenance | Excludes unsupported observations from the displayed summary; fails on malformed, refused or incomplete results |

Both agents treat the transcript and earlier output as untrusted evidence. The reviewer sees the full supplied call, including caveats. The agents can share blind spots; the second pass is a challenge step, not independent proof of truth. A quote establishes what the transcript contains, not whether management is correct.

Model identifiers, response IDs, prompt version, usage, source hash and output hash accompany an accepted result. Frozen output can be replayed. Fresh inference and transcription remain probabilistic. The bundled Aster findings are an **authored synthetic fixture**, not a live provider execution.

## Identity and tenant boundary

The intended hosted deployment authenticates at the Sites edge, which injects a stable user ID. The server then resolves an active membership from D1. A request's workspace header selects the requested scope; it cannot assert a role or ownership. Missing access returns a controlled denial without exposing another workspace's contents.

| Role | Research access | Preparation and evidence | Independent review | Release and membership |
| --- | --- | --- | --- | --- |
| Owner | Read and audit | Save/submit; run evidence operations | May review another author's record | Release approved records; manage non-owner members |
| Analyst | Read and audit | Save/submit; run evidence operations | No | No |
| Reviewer | Read and audit | Run evidence operations | Approve/reject another author's submitted record | No |
| Viewer | Read and audit | No writes or paid evidence operations | No | No |

Mutation SQL rechecks active membership, role and membership version. An authorization decision loaded before a concurrent revocation is insufficient to write afterward. User IDs come from the trusted principal; body fields never select the acting user. Membership management does not send invitations or bypass the host's access policy. A collaborator needs both hosting access and application membership.

A personal workspace is created for an authenticated user's existing research. Legacy records are adopted through a workspace mapping; their canonical payload and hashes remain unchanged. An already mapped record cannot be pulled into a different workspace. Queries combine workspace scope with membership and, where necessary, author/requesting-user scope.

This implements application tenancy and RBAC. It does **not** implement SAML/OIDC federation, SCIM or an enterprise directory. A standalone deployment must validate its own session/JWT, remove spoofable identity headers and provide a verified principal. A same-origin check addresses a separate browser boundary and does not authenticate users. See [ADR 002](adr/002-workspace-review-governance.md).

## Immutable research and approval

Saving creates a server-recalculated canonical snapshot. Its content hash binds financial facts, assumptions, resulting valuation and retained evidence/source metadata. Source references are analyst-submitted descriptors unless independently verified. Their hashes do not establish source authenticity.

Workflow state is stored separately from the immutable snapshot:

```mermaid
stateDiagram-v2
    direction TB
    [*] --> Draft
    Draft --> InReview: Submit
    InReview --> Approved: Distinct reviewer approves
    InReview --> Rejected: Distinct reviewer rejects
    Approved --> Released: Owner releases matching content
    Rejected --> [*]
    Released --> [*]
```

The record author cannot approve their own work, including when they hold the owner role. Rejection requires a reason. Revised content creates a new snapshot; rejection is not erased by rewriting the original. Release requires approval of the exact content hash. A release is an internal research-governance state, not a public website publication or a trading instruction.

Approval remains a historical authorized decision after a reviewer's later membership revocation; this release does not implement retrospective withdrawal of approval. The current owner must still authorize release of the matching immutable content.

Every transition requires the expected workflow version. Compare-and-swap protects against stale/concurrent decisions. The successful mutation and its audit event are written atomically, and a losing transition does not create a misleading audit event. Record reads verify the payload hash before returning content. There is no API for modifying or deleting a saved financial snapshot.

## Durable AI execution

Live transcription and analysis claim a durable execution record before the provider callback. An idempotency key is scoped to the workspace, authenticated requester and operation. Its fingerprint binds source content and relevant model/prompt settings. The database's unique constraint and atomic claim select one caller.

| Observed record | Behavior on duplicate request |
| --- | --- |
| Same key, different fingerprint | Conflict; no provider call |
| Running, lease current | In-progress conflict with a polling hint; no second call |
| Succeeded | Verify and return the stored canonical result |
| Failed | Retain failed outcome; new attempt requires an intentional new key |
| Expired or indeterminate | Expose uncertain outcome; never reclaim automatically |

Execution runs synchronously within the request. The 180-second lease is an outcome-accounting boundary, not a scheduler. A worker crash can prevent completion after a provider charges; timeout or unknown errors can leave the outcome indeterminate. This architecture does not promise exactly-once provider side effects. It prevents automatic duplicate execution and allows recovery of committed results after a lost client response.

Success is returned only after the bounded result is durably stored and its hash verified. Unconfirmed persistence fails closed. Job reads/listing require the current workspace membership and the original requesting user; collaborators do not automatically inherit private execution outputs. Audio bytes and full analysis request bodies are not stored in the execution ledger. Transcription text and qualitative results are stored as execution results and are sensitive research content. See [ADR 003](adr/003-durable-execution-without-automatic-retry.md).

## Persistence

| Table | Purpose |
| --- | --- |
| `workspaces` | Tenant/workspace identity and owner |
| `workspace_memberships` | Active role and membership version |
| `research_runs` | Immutable canonical research payload, creator, model/input/content hashes |
| `workspace_research_runs` | Workspace-to-record mapping, including legacy adoption |
| `research_governance` | Versioned workflow state and approval/release metadata |
| `workspace_audit_events` | Membership, record and workflow events scoped to a workspace |
| `audit_events` | Preserved original snapshot creation events |
| `execution_jobs` | Claims, input fingerprint, status/lease, canonical result and sanitized failure code |
| `usage_budgets` | Atomic shared provider/SEC reservations |

D1 transactions/conditional SQL provide local atomicity. External providers are outside that transaction boundary. Hashes detect content mismatches; a privileged database writer can replace content and its hash. The audit trail is not externally anchored or cryptographically signed. See [ADR 004](adr/004-integrity-and-deployment-trust.md).

## Failure controls and observability

JSON, transcripts, segments, audio and upstream responses are bounded by measured bytes/characters. Upstream endpoints are fixed, SEC redirects are rejected, paid calls have deadlines, and budgets are reserved before execution. Provider count limits are shared across users in the deployment; they are not dollar limits. No automatic paid retry is used.

Each request receives a server-generated correlation identifier. Errors retain stable codes and sanitized explanations; logs record bounded operational metadata instead of transcript bodies, raw exceptions, filenames, API keys or user identities. Liveness, readiness and capabilities distinguish an available process, reachable storage/schema and configured provider settings. Configuration is not proof of provider account access or model quality.

## Delivery controls and production boundary

CI runs architecture checks, type checking, actual SQL/domain tests, the numerical golden replay and the Worker build. It produces a CycloneDX dependency inventory. Separate workflows configure CodeQL semantic security analysis and high/critical dependency review on pull requests. Official Action commits are pinned; Dependabot proposes changes to npm and Action versions. Required checks and protected branches remain repository settings that must be verified separately.

The supported extension path is explicit: add a durable queue when asynchronous transcription is required; add an independently verified identity provider when deploying outside Sites; add externally anchored audit/retention and restoration procedures when operational policy requires them. Institutional operation also requires live-provider acceptance, security assessment, load testing, access reviews and recovery exercises. These are deployment responsibilities, not inferred from folder names or a passing unit suite.

Related documents: [API](API.md), [operations](OPERATIONS.md), [threat model](THREAT_MODEL.md), [validation](VALIDATION.md), [methodology](METHODOLOGY.md).
