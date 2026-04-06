# Phase Objectives And Next Decisions

## Current Documentation Phase

### Objective

Capture the rolling cube controller as a durable project artifact rather than leaving the design distributed across chat history and implementation details.

### Success Criteria

This phase succeeds when:

- the ontology is documented clearly
- the state machine and transition contracts are documented clearly
- the development chronology explains how the project arrived here
- current implementation gaps are named explicitly
- future sessions have a consistent documentation convention to follow

## Near-Term Controller Questions

The next substantive controller decisions likely include:

- whether `ledgeCatch` should become a real first-class transition
- how exact airborne landing contact should be resolved
- whether transition-state pairings should be strengthened in the type model
- how terrain authoring should evolve beyond `DEMO_SURFACES`

## Near-Term Gameplay Questions

The next gameplay-facing decisions likely include:

- how much rocking and overshoot should remain in settling
- whether standing jump should exist or jump should remain roll-only
- how step height and climb rules should be exposed in authored terrain
- how local surface direction should interact with future camera or board conventions

## Near-Term Rendering Questions

The next rendering-facing decisions likely include:

- whether visual tile seams should be purely edge-based or gain authored accenting
- how ramps should communicate traversal affordance most clearly
- whether different terrain variants need stronger readability differences while staying in one material family

## Recommended Next Implementation Milestones

1. Decide whether `ledgeCatch` remains planned vocabulary or becomes a real transition contract.
2. Add focused controller tests for roll chaining, settle completion, jump launch, and climb resolution.
3. Replace the most approximate airborne landing heuristics with a more explicitly authored contact model.
4. Separate prototype terrain data from reusable board or level authoring structures.

## Documentation Protocol For Future Phases

When a future phase begins:

- update this file with the current phase objective
- define what counts as done before implementation begins

When a major decision is made:

- update `02-ontology-and-glossary.md` if terminology or concepts changed
- update `03-state-machine-and-transition-contracts.md` if behavioral truth changed
- append to `04-development-chronology.md` if the phase changed direction or clarified intent
- update `05-current-implementation-gap-analysis.md` if the code moved closer to or further from the intended model

When a phase ends:

- summarize what changed
- record unresolved questions
- define the next likely entry criteria

## Entry Criteria For The Next Phase

The next implementation-heavy phase should begin only after the team is satisfied that:

- the written controller model is clear enough to constrain future work
- the remaining open questions are narrow enough to implement against
- future contributors can tell design truth from prototype detail
