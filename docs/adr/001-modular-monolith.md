# ADR 001 — A modular monolith with a pure financial core

**Status:** Accepted

## Context

Financial calculation must remain reproducible when models, prompts, storage and interfaces change. Distributing every responsibility across services would introduce network consistency and deployment work before the research boundaries are clear.

## Decision

Deploy one Worker application with explicit modules: deterministic financial core, pure domain rules, application use cases/ports, infrastructure adapters and an HTTP composition root. The financial core can also execute in the browser and in offline replay tests. Dependencies point toward domain contracts. An AST-based CI gate checks import direction, prohibited effects and browser/server separation.

AI interpretation and valuation meet in a research snapshot, never in an implicit adjustment to a target price. A person changes assumptions explicitly; the new inputs create a new fingerprint.

## Consequences

This provides one deployment and transaction boundary while keeping provider and persistence implementations replaceable. Independent scaling, background workers and service extraction remain possible after actual operational requirements justify them. The module checker complements review and tests; it does not mathematically prove purity or financial correctness.
