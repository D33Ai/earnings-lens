# Security policy

Earnings Lens handles financial research, source transcripts and model-provider credentials. Security boundaries are part of the implementation and its tests; this repository is not a security certification or a completed independent penetration test.

## Report a vulnerability

Use the repository's **Security → Report a vulnerability** private reporting option when it is available. If private reporting is unavailable, ask the maintainer for a private contact channel without posting exploit details, credentials, transcripts or customer information in a public issue. Do not test against another person's workspace or the hosted service without permission. There is no published bug-bounty or response-time commitment.

Describe the affected commit, prerequisites, minimal reproduction, impact and a proposed fix if you have one. Use synthetic users and research fixtures. A financial-model discrepancy should include decimal-string inputs, model version, expected result and the reasoning or source behind that expectation.

## Supported code

Security fixes target the current `main` branch. Historical commits and independently modified deployments are not maintained release branches. Operators own deployment configuration, access reviews, provider billing controls and applying updates.

## Implemented boundaries

- Trusted gateway identity is resolved before workspace authorization. A client-selected workspace is only a selector; stored active membership grants a role.
- Workspace-scoped persistence and role checks protect research. Approval requires a reviewer distinct from the record's author. SQL compare-and-swap and transactional audit writes protect transitions against stale requests.
- Agent interpretation has no path to mutate the deterministic financial core. Structured output and exact quotes are validated, and rejected evidence never becomes an accepted qualitative finding.
- Live operations use bounded requests, fixed upstream hosts, shared call budgets and durable idempotency records. An unknown outcome never triggers an automatic paid retry.
- API errors and structured operational logs exclude provider secrets and submitted content. Research and execution content are visible only through authorized APIs.
- CI checks dependency direction, type safety, financial replay, authorization and adverse execution paths. CodeQL and dependency-review workflows complement these checks; their actual run results remain the evidence of execution.

## Deployment responsibilities

The intended hosted environment authenticates users at the Sites edge. **Do not trust the `oai-authenticated-user-id` header on an arbitrary internet-facing server.** A different host must validate a session or JWT, strip incoming identity headers and supply a verified principal. Workspace membership alone does not authenticate a user, and application membership does not grant access through a separate hosting access gate.

Keep `OPENAI_API_KEY` in server-side secret storage. Never add it to a browser bundle, a `NEXT_PUBLIC_` variable, source control, logs or an exported research file. Rotate exposed credentials at the provider; deleting a commit does not revoke a credential.

The application has no deletion/retention administrator or immutable external audit archive. Database administrators can change records and hashes; integrity fingerprints are not signatures. Backups, restore exercises, data residency, organization identity federation, incident routing, retention policy and independent security review must be established for an institutional production deployment. See [the threat model](docs/THREAT_MODEL.md) and [operations](docs/OPERATIONS.md).

## Supply-chain controls

The npm lockfile is committed. GitHub Action references are pinned to commits verified in their official repositories, with Dependabot configured to propose updates. CI produces a CycloneDX dependency inventory. Dependency review rejects newly introduced high or critical advisories on pull requests; it does not attest that every existing package is vulnerability-free. Required status checks and branch protection are repository settings, not established merely by adding workflow files.

References: [GitHub Actions security guidance](https://docs.github.com/en/actions/reference/security/secure-use), [CodeQL action](https://github.com/github/codeql-action), and [dependency review](https://github.com/actions/dependency-review-action).
