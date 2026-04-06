# AI Collaboration Notes

## Purpose

These notes define how agent sessions should keep the rolling cube documentation current as development continues.

## Required Behavior

When a session changes terminology, contracts, or major direction, the agent should update the relevant documentation in the same work cycle whenever practical.

## Update Rules

If terminology changes:

- update `docs/rolling-cube/02-ontology-and-glossary.md`

If controller behavior changes:

- update `docs/rolling-cube/03-state-machine-and-transition-contracts.md`

If the project direction or understanding changes:

- append a concise entry to `docs/rolling-cube/04-development-chronology.md`

If implementation catches up to or diverges from design:

- update `docs/rolling-cube/05-current-implementation-gap-analysis.md`

If a new phase starts or ends:

- update `docs/rolling-cube/06-phase-objectives-and-next-decisions.md`

## Decision Capture Standard

Do not leave major decisions only in chat history when they affect:

- ontology
- transition rules
- terrain semantics
- rendering assumptions that change gameplay readability

## Scope Guidance

Keep the rolling cube docs focused on the controller and its directly related board or terrain semantics.

Use `docs/process/` only for reusable process rules and templates.
