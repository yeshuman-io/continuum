# Minds: what a being senses, remembers and decides

Until now an Emergent lived entirely in the moment. Each tick it sensed what was within sight, its reflexes added up the pulls, and it swam. It had no past and no purpose longer than a tick. This note describes the first slice of a mind: a being notices how a place treats it, remembers a few places, and every few seconds decides whether to stay or to set out for one of them.

The rules are in `server/src/sim/memory.ts` and `server/src/sim/mind.ts`. The minds outside the tick are in `worker/thinker.mjs`.

## The loop

```
senses -> experience -> memory -> a question with typed options -> a goal -> reflexes
```

1. **Experience.** Every tick a being's mind is told what the tick cost it and what it gained from light and from eating. From that it keeps one feeling, its *ease*: how well life here pays for itself, from 0 to 1, where 0.5 is breaking even. Light is judged as it would be at noon and not at all in the dark, so a good place does not seem a bad one at night.
2. **Memory.** A being remembers as many places as its lobe holds (see [The lobe](#the-lobe) below): without one, only where it was born. Each has a meaning, a strength and the time it was last confirmed, and it fades unless confirmed again.

   | Kind | How it is made | Half-life |
   | --- | --- | --- |
   | plenty | It has been in one place for 20 seconds and its ease is above 0.6 | 10 min |
   | danger | Something that could eat it came within 7 units | 3 min |
   | home | It was born here | 20 min |
   | work | It sensed a structure its kin are raising | 10 min |
   | beacon | Reserved for landmarks seen from afar (another system calls `remember`) | 20 min |

   A memory past what its lobe holds pushes out the faintest. Back at a place of plenty, good news is believed at once and disappointment sinks in over about 15 seconds. A child starts with its birthplace and the best of what its parent knew, fainter: the start of a tradition. A young of two parents starts with the best of what either knew ([MATES.md](MATES.md)).
3. **The question.** Every five seconds a being asks itself "what now?". The options are typed: carry on here, go back to a place of plenty, go home (only when hungry), or go to its kin's work (only when well fed and a builder). Each gets a score. Staying scores by ease. A journey scores by how vividly the place is remembered, times the lineage's `recall` gene, less the distance (260 units costs as much as the best place is worth), and much less if something hunted it near there.
4. **The answer.** The rules choose at once: they take the option with the best score, and report how sure they are from how far it leads the others. That is the shape a decision model gives: one of the offered options, with a probability.
5. **The goal.** The choice becomes a goal. A being that has set out keeps to it until it arrives, comes on somewhere good on the way, or runs out of the time the journey should take (then the memory is halved: the place was not what it thought).
6. **Reflexes.** The goal and the memories join the percept (`Percept.goal`, `Percept.memory`). The reflexes in `decide.ts` add one steady pull toward the goal and a push away from any remembered danger within 14 units. Food at arm's length still pulls harder, so a being on a journey eats on the way.

`recall` is a new behaviour gene (0 to 1). At 0 a lineage lives in the moment as before. Genomes from before memory get 0.5. Whether memory is worth having is left to selection.

## The ladder

Higher rungs never steer. They answer the same question the rules answered, and their answer becomes the goal for three minutes. The reflexes do the swimming. That is what keeps slow and costly minds rare and useful: one answer moves a being for minutes.

| Rung | Mind | Where it runs | When |
| --- | --- | --- | --- |
| 0 | Reflexes and the rules above | In the tick | Every being, every tick and every 5 seconds |
| 1 | A decision model: Jev, by TypeSafe AI | `worker/thinker.mjs`, paid API | When the rules were under 62% sure; at most one new question every 10 seconds |
| 2 | A language model: Claude Haiku | `worker/thinker.mjs`, paid API | When the decision model was under 55% sure, at most once every 3 minutes and 200 times a day |
| 3 | A reasoning model | Not wired yet | The rarest moments |

When the rules are unsure, the question is written to the `thought` table: typed state (energy, ease, what is sensed, what is remembered, the lineage's drives), the options with their scores, and the same scene in words. The being does not wait: its own choice is already in force. The worker reads open questions and answers through the `resolve` reducer. The world takes an answer only if it names one of the options that were offered, and clamps everything else, so nothing sent there can make a being do what it could not have chosen for itself. If nothing arrives in 20 seconds the question closes with the rules' choice.

A language model also gives the thought in words, one sentence in the being's own voice. It shows in the inspector and goes in the chronicle: `#412 (generation 96) stopped to think: “…” It chose to go back to the place 40 units to the east where it fed well 2 minutes ago.`

## The lobe

A mind is grown, not given. `mindOf(genome)` reads the body: how much **lobe** it has (`lobe`, one of the organs in [ORGANS.md](ORGANS.md); the sum of size² over its lobe parts, a sphere counting 1.1 times).

| Lobe | Places it can hold | Highest rung it may ask |
| --- | --- | --- |
| none | 1: its birthplace, and nothing else | 0, its own rules |
| any | 1 + one for every 0.07 of lobe (at least 2), up to 8 | 0 |
| 0.05 (one part of size 0.22) | | 1, a decision model |
| 0.4 (one part of size 0.6) | | 2, a language model |
| 1 (one part of size 0.95, or several) | | 3, a reasoning model |

Without a lobe a being still lives by its rules and still goes home when hungry, but it keeps no place of plenty, no danger and no kin's work, and it never asks a mind outside the tick: its questions are not written at all. An answer is taken at no higher rung than the asker's own lobe allows, and only a body that may use language keeps the sentence. A lobe costs 0.1 energy a second for each unit of it, on top of the flesh it is made of (it was 0.25 until 21 Dec, when lobes stayed at a few percent of beings and the live world stopped asking minds outside; Daryl asked for it cheaper): a small lobe that buys a few places and the first rung adds a few percent to a small body's upkeep, a lobe big enough to reason about a quarter again: "intelligence is an ecological choice, not a reward".

The live world was born before lobes, so when this ships its beings have none and it stops asking outside minds until lobes evolve. That is meant. Lobes are reached like any organ (a new part, or a part changing its role); in fresh worlds the first lobe appears within the first 20 to 90 seconds (ticks 186 to 1,878 across seven runs). How common they then become is in [ORGANS.md](ORGANS.md#lobe): rare, because memory still pays little while lives are about a minute long. The lobe's price was halved once for that reason; it was not made free.

The lobe is drawn as a folded, rosy kernel that pulses slowly, and shines brightly while its being has a question open to an outside mind or has just chosen a goal.

## Cost

Bounded in the worker, not by good behaviour:

- Jev: at most 9,000 calls a day (`JEV_PER_DAY`), each a few hundred tokens.
- Haiku: at most 200 calls a day (`THOUGHTS_PER_DAY`), 3 minutes apart (`THOUGHT_MINUTES_BETWEEN`), at low effort.
- The bench's behaviour lab asks the same models under its own caps (`BENCH_JEV_PER_DAY` 2000, `BENCH_THOUGHTS_PER_DAY` 150, 5 s apart), through the `musing` table: see BENCH.md.
- Speakers' words ([VOICES.md](VOICES.md)): at most 100 Haiku calls a day (`SPEECHES_PER_DAY`), 60 s apart (`SPEECH_SECONDS_BETWEEN`), through the `speech` table.
- Designed young ([SHAPING.md](SHAPING.md)): a parent whose lobe reaches the language rung may put the design of its young to a language model, at most 50 calls a day (`GENOMES_PER_DAY`), 120 s apart (`GENOME_SECONDS_BETWEEN`), on `GENOME_MODEL` (Haiku by default), through the `brood` table and the `breed` reducer. Any parent with a lobe can design by its own rules, about one birth in a hundred (`shape.design`).
- Petitions ([PETITIONS.md](PETITIONS.md)): a being with a lobe (or a voice) at its people's finished structure may petition the higher system; a language model may judge, at most 20 calls a day (`PETITIONS_PER_DAY`), 300 s apart (`PETITION_SECONDS_BETWEEN`), on `PETITION_MODEL` (Haiku by default), through the `petition` table and the `judge` reducer. Without it the world's hidden rules judge.

Without `TYPESAFE_API_KEY` rung 1 is skipped. Without `ANTHROPIC_API_KEY` rung 2 is skipped. With neither the worker idles and every being decides by its own rules. The counts are kept in memory, so they start again when the service redeploys.

## What is stored

- `memory`: one row per being that remembers anything, the places and the goal as JSON. Memories change slowly and nothing depends on the rows being fresh, so at most four are written at a save (about 13 a second). A row can lag its being by some seconds. Ease is not saved: it is relearned in seconds.
- `thought`: the open and recent questions, at most 24 rows, each written twice.

Both are new tables, so they join a running world without resetting it.

## Seeing it

Select a being. The inspector shows what it remembers (kind, distance, direction, how vivid, how old), what it has set out to do, which mind chose that and how sure it was, and its thought if it had one in words. In the world, a line runs from the being to each remembered place, with a mark on each: green for plenty, red for danger, blue for home, violet for work. The line to its goal is the brightest and its mark spins.

## Measuring it

```
cd server
npm run minds -- --ticks 6000 --from snapshot.json            # with memory
npm run minds -- --ticks 6000 --from snapshot.json --memory 0  # the same world, living in the moment
```

It reports population, how fed beings are, squares of the map in use, the mean `recall` gene, memories by kind, goals by kind, and how many journeys were begun, arrived, and paid (the being found the place good again).

On a copy of the live world of 20 December (1,578 beings, 6,000 ticks a run, about ten minutes of world time; measured before blooms and roaming joined the world):

| | Mean population | On land | Squares in use | Guilds |
|---|---|---|---|---|
| Living in the moment, seeds 3 and 4 | 741, 826 | 305, 321 | 49, 52 | 7.8, 7.8 |
| With memory, seeds 3 and 4 | 1,016, 1,145 | 522, 537 | 63, 50 | 8.9, 6.8 |

The world swings by a third or more from seed to seed, so two pairs do not show a gain. They do show no harm, and the cost of a tick per being is the same with memory as without.

Across four runs with memory, a run began about 275 journeys, 15% of them arrived, and 22% of arrivals paid. About 45 questions a run went to the outside minds, which is about 6,500 a day. The `recall` gene stayed near 0.5, where it began.

(These runs were made when every being had three places for free; see the lobe above for what changed.) So in the world as it is, memory does little good, and the reason is plain in the numbers: a being lives about a minute, most journeys outlast the being or the hunger that began them, and a good place is mostly one that is uncrowded this minute. Memory will earn its keep as the world gains finds that stay put for longer than a life (blooms that return, larders, landmarks) and as lives get longer.

## Not here yet

- Seeing with a vision model and hearing speech. They need rendered views and Emergent voices.
- A reasoning-model rung, and where each model runs (player's machine, self-hosted, paid API) as a setting per rung. Today both outside rungs are paid APIs in one worker.
- Memories of what happened at a place rather than how it fed. (Memories of other beings, who fed it and who ate its kin, are in [VOICES.md](VOICES.md), in runtime memory, not the `memory` table.)
