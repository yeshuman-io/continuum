# Mates and taste: the second way to have young

Until now every young was a copy of one parent with a few mistakes. Now two beings can have a young together, built from both of them. Two lines' inventions can meet in one body, a bad mutation can be left behind in the other half, and a being can choose whom it has young with. Once mates choose, a display can pay for itself in mates alone, even when it costs its wearer food and safety.

The rules are in `server/src/sim/mate.ts`, with small hooks in the birth lottery in `world.ts`, a pull toward a chosen partner in `decide.ts`, and the genes in `genome.ts`.

## Two ways to have young

Division stays. A being that is ready to divide (grown up, and over the energy its `splitAt` gene asks for) rolls its `mate` gene once each time it becomes ready. That gene is the chance that it looks for a partner instead.

- **Looking.** It goes on feeding and moving as usual, and takes a partner from whoever comes within reach. (With the `court` dial up it is also drawn to its kin, and swims to the looker in sight whose display it likes best. In the runs that did more harm than good, so it is off; see below.)
- **Finding.** A partner is any other ready being within touching distance plus a short reach (1.5). It does not need to be looking itself. Each must find the other acceptable (see taste below), and the looker takes the acceptable partner it likes best.
- **Giving up.** If no acceptable partner is found within `wait` ticks (150, 15 seconds), it divides alone after all. A choosy being waits longer, up to three times as long. Once it has given up, it stops looking until it has had its young, even if the world is too full for them just then. Sex never makes a lineage sterile.
- **Paying.** Each parent pays half of what dividing would have cost: the young gets 45% of an average parent's energy, capped at what a larva can hold, and a ninth as much again is lost in the making. Two who mate make one young, where dividing would have made two, for the same energy in all. **There is no energy cost to sex, only the wait.** The young is born between its parents.

The first cells have `mate` from 0 to 0.1. Genomes saved before mates decode as 0.05, so in a world that is already running, sex has to spread on its own merits.

## Crossover

`crossover(a, b)` builds the young's genome. It then mutates like any young, and `sanitize()` checks it like every genome.

| What | How | Why |
| --- | --- | --- |
| Behaviour genes | Each gene whole from one parent or the other | A blend would pull every gene to the middle and wash out the very differences selection works on. Taking whole genes keeps variety and shuffles it. |
| Colour | Blended half way, the short way round the hue circle | A cross between two colours is a third colour you can see: red and green make yellow. Kin stay kin. |
| Body | Recombined where the two bodies match (below) | This is where two lines' inventions meet. |
| Plan, raft block, growth pace, mutation rate, lifespan, building style | Each whole from one parent | These only work together as a set. A designer's own design is always handed on, whichever parent it is. |
| Pattern; ornament; taste | Three separate picks, each whole from one parent | A pattern is one picture, and a taste (pattern liked, boldness liked, choosiness) is one preference. Splitting them three ways lets taste and display meet in new combinations. |

**The body.** Two sub-bodies match when they have the same operator and start with the same organ: a tail with a tail, a mirrored pair of fins with a mirrored pair of fins, a ring of legs with a ring of legs. Where two parts match, the young takes one parent's shape, size and direction and recombines the children of both, in turn. A sub-body that one parent has and the other does not comes along half the time. Where they do not match, one whole sub-body is taken. A body that comes out over the budget (64 parts, 24 nodes) is tried again; after three tries, one parent's body is taken whole. So a cross is always a body that can be grown.

## Kin and hybrids

Kin are recognised by colour, as everywhere else (`KIN_DISTANCE`, 0.05 of the hue circle). A being that trusts songs also judges kin by its partner's song, each partner for itself ([VOICES.md](VOICES.md)), and a being with a voice calls for a mate while it looks for one.

- **Kin are the usual partners.** A partner of another colour appeals 60% as much (`stranger`), to both of them, and must still clear their bars. So a cross happens only when the stranger's display suits very well and neither is choosy. That is rare.
- **A hybrid starts weaker.** Its larva gets 70% of the energy its parents paid (`hybridStart`). That is the price of mixing two lines that were not made for each other, and a hybrid line has to earn its place.
- **A hybrid line is counted.** The young of a cross carries a note (`birth.cross`, see below) that counts the generations since the cross. The chronicle marks a line that lasts 5, 10, 25, 50 and 100 generations.
- **Raft-mates.** Raft-mates are ready beings within reach like any others, so they may mate. The young is placed between its parents and joins a raft by the ordinary adhesion rules, through its first parent ([RAFTS.md](RAFTS.md)). Nothing in the raft rules changed.
- **Minds.** A young of two inherits remembered places from both parents: the vividest of either, as many as its slots hold, and never two of the same place ([MINDS.md](MINDS.md)).

## Display and taste

One small optional block on the genome, `display`:

| Gene | What it is |
| --- | --- |
| `pattern` | Four numbers from 0 to 1: bands, spots, a dark or pale back, and contrast (over a half: pale marks; under: dark marks) |
| `ornament` | How boldly the pattern is worn: how strongly it is drawn, and whether it shines |
| `taste` | The pattern this being likes in a partner, the same four numbers |
| `bold` | How bold it likes a partner's display |
| `choosy` | How choosy it is: how good a match it needs before it will take a partner, and how long it waits for one |

A genome saved before mates gets a display worked out from its colour, so kin share one: ornament 0.1, a liking for boldness 0.2, choosiness 0.15.

**Appeal.** How well a partner suits a chooser is a number from 0 to 1. It is 60% how close the partner's pattern is to the chooser's taste, and 40% how close the partner's ornament is to the boldness the chooser likes. A pattern is only seen as well as it is shown: on a dull body, a good match and a bad match both read as about middling. A partner is acceptable if its appeal is at least 0.4 (`floor`), or `choosy × 0.85` (`bar`) if that is higher. Consent goes both ways.

**The price of ornament.** Below 0.2 (`FAINT_ORNAMENT`) a display is faint and costs nothing, so old genomes and the first cells cost exactly what they did. Above that, ornament:

- **costs upkeep:** up to 0.1 times the share above faint, scaled by body size as flesh is (genome.ts);
- **draws hunters:** a hunter is drawn toward a bold display up to twice as hard (the `lure` dial, decide.ts). A bright body is noticed.

So ornament pays only in mates. If it grows anyway, that is taste at work: beauty that survival never paid for.

## The note of birth

The young of two carries a small non-genetic note in its genome, `birth: { of, cross }`: `of` is its second parent's id, and `cross` is the number of generations since its line was crossed between two colours, if it ever was. `sanitize` keeps the note. `mutate` drops `of` and carries `cross` on by one, so a hybrid line's age passes down through division too.

A designed young carries `birth.designed` in the same note: who designed it, with which mind, and why ([SHAPING.md](SHAPING.md)). In a mating, the young takes its castes whole from one parent, and no young inherits its parents' grafts.

This is how the second parent is on record without a new table. The genome row is already sent to every client, so the inspector can say "born of #A and #B". Nothing in the schema changed, so the live world did not have to be reset. Who is waiting for a mate, and the counts of births, are kept in memory (`World.mates`) and start empty after a restart. That costs a few seconds of waiting at most.

## What you see

- **Patterns** are drawn on soft tissue (core, flesh, tails, legs, stalks) in the body shader, in the lineage's own colour: dark marks are a deep shade of it, and pale marks a near-white tint. Bands run round the body, spots are dappled, and a dark back shades it from above. Ornament sets how strongly the marks are drawn. Pale marks on a bold display shine a little, and dark marks never glow. Armour, eyes, mouths and the other organs keep their own looks, so a body still reads as what it is. It costs two shader uniforms per body and no extra draw calls.
- **Courtship.** When a young of two appears, a thread of light runs from each parent to it, a faint ring beats twice round each parent, and a ring spreads from the young. It is drawn in the young's colour and fades in two and a half seconds.
- **The inspector** says "born of #A and #B" or "#A, by dividing", whether the being is a hybrid and how many generations back its line was crossed, its display ("banded, pale marks, bold"), its taste ("likes bold spotted partners; choosy") and how often it looks for a mate.
- **The census** in the left panel counts the share of young born of two (among those born in the last five minutes and still alive), and the hybrids alive.
- **The chronicle** marks the first young of two parents, the first cross between two colours, the first choosy chooser that passed over a nearer partner for a better match, hybrid lines that last, and a lineage whose ornament has grown bold (half and three quarters of full strength).

## The dials

All in one object, `mateRules`, changed with `setMateRules({ ... })` and shown in the console as `mate.*`:

`on` (0: every young divides, as before), `reach`, `wait`, `choosyWait`, `bar`, `floor`, `stranger`, `hybridStart`, `lure`, `court`.

## Measuring

`npm run variety` reports, each time it prints, a `mates:` line:

- the share of births that were of two, and how many were crosses;
- how many lookers waited out and divided alone, and how many choosers passed over a nearer partner;
- the mean `mate` gene and the keenest lineage's;
- how many young the young of two and the young of one went on to have;
- hybrids alive and the longest hybrid line;
- mean ornament and the boldest lineage's;
- mean choosiness;
- the correlation between taste and pattern across lineages and within them, and between liked boldness and ornament across lineages;
- how many distinct patterns there are.

`--mate on=0` runs the same world without mates.

```
cd server
npm run variety -- --ticks 30000 --seed 1 --set seaBeings=320 --set landBeings=240 --set foodRate=24 --set foodMax=450 --set ventFood=70 --set seaMinerals=80 --set rain=260
npm run variety -- --ticks 30000 --seed 1 --set ... --mate on=0
```

### What the runs showed

Three new small worlds (the flags above), 30,000 ticks each (50 minutes of world time), against the same three seeds before mates. A fourth run is the new code with `--mate on=0`. Numbers are means over the last third of each run.

| | Before mates (seeds 1, 2, 3) | With mates (seeds 1, 2, 3) |
| --- | --- | --- |
| Beings alive | 552, 553, 561 | 548, 560, 558 |
| Colour lineages | 4.8, 2.5, 3.8 | 3.0, 5.3, 6.8 |
| Highest generation | 63, 51, 75 | 63, 87, 67 |
| Body plans (common) | 38 (6.3), 54 (5), 64 (8.5) | 57 (5.3), 37 (4), 25 (4.8) |
| Rafts alive at once | 20, 30, 26 | 21, 11, 17 |
| Share of beings bonded | 38%, 48%, 39% | 35%, 27%, 33% |
| Roots, lanterns (share of beings) | 6%, 1% / 31%, 2% / 38%, 10% | 7%, 14% / 25%, 1% / 39%, 3% |
| Times life had to be restarted | 0, 0, 0 | 0, 0, 0 |
| Births that were of two | | 23%, 23%, 10% |
| Mean `mate` gene (keenest lineage) | | 0.26 (0.37), 0.23 (0.54), 0.15 (0.45) |
| Crosses between colours, whole run | | 9, 86, 19 |
| Longest hybrid line alive | | 0, 40, 9 generations |
| Mean ornament (boldest lineage) | | 0.15 (0.21), 0.24 (0.41), 0.09 (0.30) |
| Taste~pattern across lineages, within | | -0.74, -0.22 / 0.31, 0.14 / -0.56, 0.16 |
| Young had by a young of two, of one | | 1.27, 1.16 / 1.20, 1.13 / 1.03, 1.10 |

What happened in them:

- **Mating stays.** It settles at a tenth to a quarter of all births, and division stays the most common way everywhere.
- **Did sex pay? Not clearly.** A young of two goes on to have a little more young than a young of one, in two seeds out of three (and in all three in an earlier setting). But the `mate` gene does not rise above where it drifts when mating does nothing: with mating off it ends at 0.14 to 0.47, the keenest lineage at up to 0.8 (seven control runs). Two reasons, both expected. The gene only changes how its carrier's young are mixed, so it is selected only through the young it helps, and 60 to 90 generations are too few for that to show. And a partner need not be looking itself, so the gene's carriers share the benefit with those that lack it.
- **Worlds with mates are as healthy as before.** Population, colour lineages, generations and organs are in the same range. Body plans and rafts vary more from seed to seed than between the two settings: over twelve runs with mates in four settings, plans ran from 18 to 84 and rafts from 5 to 40, against 38 to 64 and 20 to 30 before. Rafts were a little fewer on average (21 against 25).
- **Hybrids happen and some lines last.** Most crosses leave no line. In seed 2 one cross founded a line of about 250 beings that was still going 40 generations on. In an earlier setting, every being alive in seed 3 descended from a single cross.
- **No runaway.** Taste and pattern do not go together within lineages (the correlation stays between -0.22 and 0.16), and across lineages it swings either way from seed to seed, as it does with mating off. Ornament does not grow: it ends about where it does with mating off (a mean of 0.09 to 0.24 here, 0.08 to 0.51 there). Most beings like a quiet display (the boldness liked averages 0.14 to 0.30), so taste does not push ornament up against its price. In these runs no lineage's mean reached half strength in the last third; in an earlier setting one reached 0.72 for a while. Choice happens among the few ready beings within touching distance, so a choosy being seldom has much to choose from.
- **Going after a partner cost more than it gave.** With `court` at 1, lookers were drawn to their kin and swam to the looker they liked best in sight. Over three seeds those worlds mated less (11%, 15%, 2% of births) and kept fewer rafts in one seed (5 against 20 to 30), than the same worlds with `court` at 0 (27%, 46%, 15%). It is off.
- **The cost is small.** On the full-size world, a tick costs 73, 56 and 82 microseconds per being with mates against 64, 72 and 61 before (seeds 1, 2, 3, 4,000 ticks, `step()` alone). That is 6.5% more on average, but the difference moves either way with how each world turns out (how much it builds, how crowded it gets). Pairing itself takes about 0.04 milliseconds a tick.

## Not done yet

- **Selection for sex is weak here.** The `mate` gene does not rise clearly above where it drifts in a world without mates (see the runs). Lives are short and a run is 60 to 90 generations, too few for a gene that only changes how its carrier's young are mixed to be picked out. Partners need not be looking themselves, so the gene's carriers share the benefit with those that lack it. A world where it paid more would need longer runs, larger lineages, or something that makes mixing matter: harsher, faster-changing conditions, or many bad mutations to clear.
- **No runaway yet.** Taste and pattern do not drift together within lineages, and ornament does not grow bold for long. Choice happens among the few ready beings within touching distance, so a choosy being seldom has much to choose between. The `court` dial lets lookers go after the partner they like best in sight, which gives taste more to work on, but in the runs it cost more than it gave and it is off.
- **One young at a time.** A pair has one young; there is no clutch, no care, no pair that stays together.
- **No sexes.** Any two ready beings can mate. Two sexes, or roles such as the one that pays more, would bring their own selection.
- **Hybrids are judged only by their start.** A cross is as fertile as anyone afterwards. Lineages that cannot interbreed (species in the strict sense) do not arise.
- **The pattern is the same everywhere on soft tissue.** There is no placement of marks by part (a banded tail, a spotted back), and no change with age or season.
- **The second parent is only a note.** If that being is still alive, the inspector names it but does not draw the line between them.
