# Documentation Conventions

## Purpose

These conventions exist so project documentation remains consistent across development phases.

## Folder Roles

### `docs/rolling-cube/`

Use this for domain-specific design truth, chronology, implementation gaps, and current phase objectives for the rolling cube controller.

### `docs/process/`

Use this for reusable process guidance that explains how to maintain documentation across phases and sessions.

## Numbered File Convention

Use numeric prefixes for ordered document sets.

Rules:

- keep existing numbers stable once established
- add a new number only when a document has a durable role
- prefer appending to the right existing file over creating unnecessary new files
- avoid renaming files casually once other docs refer to them

## Document Roles

- `00-overview`
  Explains the set and how to read it.
- `01-discussion-synthesis`
  Captures reasoning and rejected alternatives.
- `02-ontology-and-glossary`
  Holds canonical terminology and core concepts.
- `03-state-machine-and-transition-contracts`
  Holds normative controller behavior.
- `04-development-chronology`
  Records why the design evolved over time.
- `05-current-implementation-gap-analysis`
  Maps intended design to actual code status.
- `06-phase-objectives-and-next-decisions`
  Holds current objectives, open questions, and next steps.

## Writing Style

Use these rules:

- be explicit about whether a statement is intended design or current implementation
- prefer `must`, `must not`, and `may` for behavioral contracts
- keep chronology explanatory rather than purely change-based
- use project terminology consistently
- avoid burying important decisions in broad prose

## Update Expectations

Update the docs when:

- a core term changes
- a state or transition contract changes
- a major implementation milestone changes the gap analysis
- a phase ends or a new phase begins

Do not defer important conceptual updates solely to chat history.
