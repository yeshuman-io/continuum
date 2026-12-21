# Voices and news: songs, the dusk chorus, faces, and words in the chronicle

Until now a being told its kin by colour alone, and a call meant only "food here" or "danger". This step gives calls a heritable song that kin can learn to trust, adds a few calls where they pay, and starts a dusk chorus in each lineage's rhythm. A being now remembers a few individuals: who fed it and who ate its kin. And a very few beings speak. What a speaker sees goes into the chronicle in its own first person: news from the inside.

The rules are in `server/src/sim/song.ts` (the pure rules and the `voiceRules` dials) and `server/src/sim/voices.ts` (what beings do with them, once a tick: `VoiceTick`). The hooks are small and sit in `step()` (world.ts), the calls (organs.ts), the pulls (decide.ts), pairing (mate.ts) and the genome (genome.ts). It builds on the voice, ear and lantern in [ORGANS.md](ORGANS.md), on taste in [MATES.md](MATES.md) and on minds in [MINDS.md](MINDS.md).

## The song

One small optional block on the genome, `song`:

| Gene | What it is |
| --- | --- |
| `phrase` | Four notes from 0 to 1: the lineage's call sign. It sets the colour of its chorus light and the direction its chorus beat runs across the world. |
| `tempo` | How quick its rhythm is: a beat every 40 ticks (4 s) at 0, every 15 at 1. |
| `trust` | How far it tells kin by song rather than colour: 0 colour alone, 1 song alone. |
| `chorus` | How often it sings on a beat at dusk. |

The first cells get a random phrase and tempo, trust 0 to 0.2 and chorus 0 to 0.3. A genome saved before songs gets a phrase and tempo worked out from its colour (so kin share one), trust 0 and chorus 0.1, so a running world goes on telling kin exactly as it did and songs have to earn their place. Mutation moves each note by about 0.03, tempo by 0.05, trust and chorus by 0.08. In a young of two the whole song comes from one parent, as a pattern does: a phrase is one call sign, and a blend would be nobody's.

Songs cost nothing to carry. Singing costs, and so does trusting (below).

## Telling kin

Every call now carries its caller's phrase, a being with a voice is heard singing it, and a lantern flashes it. A listener with ears or a voice hears a voice; one with eyes sees a lantern's flashes. How kin a being judges another to be is

`kinship = (1 - trust) × colour + trust × song`

where `colour` is 1 for the same hue falling to 0 at twice the kin distance (0.1 of the hue circle), and `song` is 1 for the same phrase, a half at a gap of `songKin` (0.12, the mean gap between notes) and 0 at twice that. Kin are those over a half. At trust 0 this is exactly the old rule.

- **A mimic of colour is found out.** A stranger that has drifted into a lineage's colour, but sings another phrase, is turned away by those who trust songs. Colour is one number on a circle, a phrase is four, so a phrase is far harder to hit by chance: passwords become names. A being that does not trust songs lets it in (counted as `letIn`).
- **Kin that drifted are still known.** A being of the same phrase whose colour has wandered is taken for kin by a trusting listener (`bySong`).
- **Silence is a little suspect.** A trusting listener with ears that hears no song from a being judges its song as `silent` (0.35) of a kin's. That is the price of trust: in a world where few sing, a trusting being turns away silent kin of its own colour (`silentAway`). Eyes alone cannot tell silence, so an eye-only listener that sees no flashes goes by colour.
- **Where it applies.** Everywhere kin matter: whom a hunter will not eat, who flocks with whom, whose calls are heeded, lantern light, and whom a being will mate with (`pairUp` now asks each partner's own judgment).

A mimic of song is possible too, imperfectly: phrases drift, and a stranger whose phrase comes within `songKin` and colour within reach passes. Nothing in the rules makes that happen; it would have to evolve.

## Calls with more meaning

A being with a voice now makes three more calls, each costing what a call of plenty does (0.3 × (0.5 + voice)), each carrying its phrase. Only kin heed them; strangers ignore them.

- **`mate`.** While it looks for a mate (see [MATES.md](MATES.md)) it calls every 3 seconds. Kin that are looking themselves are drawn to it (`a call for a mate`, a strong pull).
- **`work`.** While it works on its kin's unfinished structure (in reach, and well fed) it calls every 3 seconds. Kin with a building urge, well fed and with no site of their own, are drawn to it (`a call to work`).
- **`place`: tried, and off by default.** A being with a voice and a lobe names the most vivid place of plenty it remembers that is well away; kin with lobes that hear it remember the place, at half strength, as if they had fed there. It works (see the tests), but in three 15,000-tick runs it was made 3 times and never remembered, because a voice and a lobe in one body are too rare. It is the dial `place`, 0, for worlds where minds are common.
- **Kept from before:** `food` and `alarm` ([ORGANS.md](ORGANS.md#voice)). A being also cries alarm at one it knows ate its kin, when it comes within twice alarm range.

## The dusk chorus

At dusk (the evening, while the sun goes down through the last of its light into the first dark: about 19 seconds of each 2-minute day, see `duskAt`), a being with a voice or a lantern and the energy to spare (over 30% full) sings on the beats of its lineage's rhythm. On each beat it sings with the chance its `chorus` gene gives, times how much it is dusk. The beat is not the same everywhere at once: it runs across the world at 1.2 units a tick in the direction the phrase's first note sets, so a lineage singing together makes bands of song and light that travel across the sea, one singer to the next.

- **Why sing.** A song is a call that rings for 0.8 s. Kin that hear it are drawn to it (`the chorus`, weighted by the listener's `flock` gene, and more when it is looking for a mate or young). So at dusk kin find each other, partners meet and the young rejoin their lineage. A being that comes to a song counts as an answer.
- **The price.** Each song costs 0.1 × (0.5 + voice + lantern) energy, and a hunter with ears overhears: strangers are drawn to a song by their `hunt` gene. Singing is selected for only if what it brings in (mates, company, the safety of a crowd) is worth what it costs.
- **Worked out, not stored.** Whether a being sings on a beat comes from its id, its song, where it is and the tick (`singsAt`), so the client draws the same chorus the world hears, live or offline, with nothing sent over the wire.

## Faces: who fed it, who ate its kin

A being remembers a few individuals: one with no lobe, more with one (up to its lobe's slots, at most `known`, 4), each for `knownTicks` (3,000 ticks, five minutes). A newer meeting replaces an older.

- **Who ate its kin.** When a hunter eats a being, every being of the prey's colour within 8 units sees it and will know the hunter. It never takes that one for kin again, whatever its colour or song ("a face remembered beats a colour"), it keeps well away from it (`one that ate its kin`, a strong pull by `flee`), and it cries alarm at it.
- **Who fed it.** A being knows who fed it: one whose grip brought it food, or whose call of plenty it came to. It takes that one for kin whatever its colour, keeps near it (`one that fed it`, by `flock`), and a gripper feeds a known feeder of another colour as it would its kin (`repaid`).

All of it lives in memory (`World.voices`) and starts empty after a restart. The minds thread's `memory` table and its encoding are unchanged.

## Speakers and news

A very few beings speak: a grown body with a voice or a lantern of at least `speakerVoice` (0.04), and a lobe of at least `speakerLobe` (0.04) or the years of an elder (past 60% of its life). A lantern bearer speaks in light. When a speaker sees something worth telling it says so, at most once a minute (`speakEvery`), and the world hears words at most once in 10 seconds (`newsGap`):

| Kind | When | Words, for example |
| --- | --- | --- |
| `find` | it ate in a bloom, or a shower ashore | "The water has turned green in the north. There is food there; I have eaten." |
| `death` | it saw a hunter eat one of its kin | "#30126 took #44706, one of mine, in the south. I keep away from it now." |
| `stranger` | it turned away one of its colour that sang wrong | "#812 looks like one of us but does not sing like us." |
| `built` | its kin's structure was finished nearby | "We finished it: a ring of 7 pyramids under a slab in the south-west, 9 pieces." |
| `crossing` | it came out onto land, went back to the sea, or rose into the air | "I have left the water. The ground is under me now." |
| `fed` | another brought it food | "#204, who is not of my kin, brought me food when I was hungry. I will remember it." |
| `chorus` | it sang in a chorus of many of its kin | "At dusk I sang with 9 of my kin in the east." |

The words go to the chronicle as a new kind, `voice`: `#29153 (generation 11) said: "…"`. They are the rules' own, written from what really happened, so they need no model.

**The language model rung.** Now and then (at most one speech waiting at a time, and a new one at most once a minute) a speaker's words wait up to 15 seconds (`speechWait`) in the new `speech` table. The worker (`worker/thinker.mjs`) asks Claude Haiku to say the same thing better in the being's voice, keeping every fact and name, and sends the words back through the `utter` reducer. The world cleans them (one line, no quotation marks of their own, at most 240 characters) and puts them in the chronicle. If nothing arrives in time, the rules' words go in instead, so the world never waits on the worker. The worker's allowance is its own: at most `SPEECHES_PER_DAY` (default 100) calls a day, `SPEECH_SECONDS_BETWEEN` (default 60) apart, with `SPEECH_MODEL` defaulting to `THINK_MODEL`. Offline, nothing answers, so the rules' words go in after the wait (set `voice.listen` to 0 to skip it).

## What you see

- **The chorus.** At dusk each song is a soft band of light on the water above its singer (or the ground under it), drawn across the lineage's wave and carried on with it as it fades. The band's colour comes from the phrase, not the body, so two lineages of one colour but different songs light the dusk differently, and a mimic of colour shows up as a band of the wrong colour. The singer's body flashes on the beat. One draw for all the bands.
- **Speaking.** For eight seconds after a being's words reach the chronicle, patterns of light run along its body.
- **The chronicle.** A being's words are set in italic serif, behind a pale rule, so news from the inside reads apart from the world's own entries.
- **The census.** A `Voices` row: how many can sing, how many are in the chorus now (at dusk), how many speak.
- **The inspector.** A `Song` row next to display and taste ("a quick phrase, high-low-mid-high; tells kin by colour more than by song; sings at dusk often"), a `Speaker` row for the few that speak, and (offline) a `Knows` row: whom it remembers, and why.

## The dials

All in `voiceRules`, changed with `setVoiceRules({ ... })`, shown in the console as `voice.*`, and given to the variety tool as `--voice name=value`. `on` (0: the world as before voices: kin by colour, calls of plenty and alarm only, no chorus, no one known, no speakers), `songs` (kin by song at all), `songKin`, `silent`, `chorus`, `chorusCost`, `songTicks`, `chorusPull`, `work`, `mate`, `place` (0 by default), `known`, `knownTicks`, `speakers`, `speakerVoice`, `speakerLobe`, `elder`, `speakEvery`, `newsGap`, `listen`, `speechWait`.

## What is stored

- `speech`: a new table, so it joins a running world without resetting it. One row per speaker whose words are waiting or were said in the last minute, at most 12 rows, written a couple of times each. Nothing in an existing table changed.
- In the genome's JSON (`genome.dna`): the `song` block. Old genomes read forward with a song worked out from their colour.
- In memory only (`World.voices`): who knows whom, who spoke when, the chorus counts and the tallies the variety tool reads.

## Measuring

`npm run variety` reports a `voices` line and a `telling kin` line: distinct songs (all, common, effective), colours sung by many songs and songs worn in many colours, the mean `trust` and `chorus` genes (and the most trusting lineage), how many can sing and speak, songs sung and the share of capable beings that sang at full dusk, calls by kind and answers by kind, mimics turned away or let in, silent kin turned away, kin known by song across colours, real mimics (pairs within 10 units, of one colour, from different founders) against relatives, faces learned and acted on, and the words written, with samples.

Small world (`--set seaBeings=320 --set landBeings=240 --set foodRate=24 --set foodMax=450 --set ventFood=70 --set seaMinerals=80 --set rain=260`), 15,000 ticks (25 minutes of world time), with voices and with `--voice on=0`. Genes and shares are means over the last part of each run; calls, answers and words are counts over the whole run. (These runs had `place` on; it made 3 calls in all.)

| | With voices (seeds 1, 2, 3) | Voices off (seeds 1, 2, 3) |
| --- | --- | --- |
| Beings alive | 307, 267, 420 | 267, 259, 334 |
| Colours | 2.6, 1.8, 4.2 | 3.0, 2.4, 2.9 |
| Hunters | 6%, 2%, 19% | 12%, 4%, 9% |
| Births that were of two | 9%, 19%, 18% | 6%, 5%, 3% |
| Mean `mate` gene | 0.14, 0.27, 0.28 | 0.14, 0.14, 0.07 |
| Can sing (voice or lantern, fed) | 0.6%, 1.5%, 2.4% | 1.7%, 0.7%, 1.9% |
| Mean `trust` (most trusting lineage) | 0.10 (0.17), 0.15 (0.25), 0.17 (0.30) | 0.09 (0.13), 0.13 (0.29), 0.11 (0.24) |
| Mean `chorus` gene | 0.19, 0.35, 0.17 | 0.26, 0.28, 0.08 |
| Distinct songs (effective) | 1.0, 1.1, 2.9 | 1.3, 1.2, 1.9 |
| Songs sung, share of singers singing at full dusk | 9, 27% / 29, 34% / 31, 39% | |
| Calls for a mate (answered) | 11 (60), 67 (35), 11 (5) | |
| Calls to work (answered) | 1 (0), 7 (6), 10 (0) | |
| Songs answered | 44, 13, 24 | |
| Mimics turned away, let in; silent kin turned away | 0, 0; 159 / 18, 561; 937 / 39, 1,544; 533 | |
| Real mimics nearby (different founders, one colour) | 0, 0, 1 | 0.5, 11, 0 |
| Faces learned: ate its kin, fed it | 832, 43 / 3,629, 237 / 7,218, 9 | |
| Known biters kept away from despite their colour (sightings) | 60,841 / 46,746 / 67,205 | |
| Debts repaid across colours | 0, 0, 0 | |
| Words in the chronicle (rules' at once, after a wait) | 9 (4, 5), 7 (2, 5), 14 (6, 8) | |

So, honestly:

- **Mating rose.** In all three seeds a larger share of births were of two with voices on (9 to 19% against 3 to 6%), and the `mate` gene ended higher in two seeds of three. Calls for a mate are answered, and the chorus draws lookers together. This is the clearest thing voices did.
- **Faces are used all the time.** Witnesses learn who ate their kin by the thousand and keep away from them tens of thousands of times a run, even when the hunter wears their colour. Whether that saves lives is not clear: hunters were fewer in two seeds and more in the third.
- **Songs did not take over from colour, yet.** `trust` stays low (0.10 to 0.17 on average, under 0.3 in every lineage), about where it drifts with voices off. The reason is in the counts: real mimics of colour are rare (0 to 11 pairs at a time in these worlds), so trust seldom pays, while every trusting being with ears pays for it by turning away its own silent kin (hundreds of times a run), because so few beings have a voice. Song recognition was used (thousands of times in seed 1, mostly kin known across a colour drift) and turned away the odd mimic (18 and 39). For songs to win, colour mimicry has to be common enough to cost something, and voices common enough that silence means a stranger.
- **The chorus is small.** Voice and lantern stay rare (1 to 6% of beings), so the chorus is tens of songs a run, sung by a third of those who could sing. The `chorus` gene does not rise. In the client the dusk bands are scattered, not yet a sea of light.
- **Work calls barely pay, place calls do not happen.** Work calls are made (1 to 10 a run) and once answered 6 times. Place calls are off (above).
- **Words.** 7 to 14 entries written by beings in 25 minutes of a small world, about one every two to four minutes, mostly finds and finished structures, a few deaths. On the full-size world there are more speakers (4 words in its first 5 minutes from cold).
- **Old worlds.** A world that has been running gets songs worked out from colour and trust 0, so nothing changes until trust and voices evolve.

Cost, on the full-size world, 3,000 ticks, `step()` and the census together, with main and this code side by side on an otherwise quiet machine:

| Seed | Main: beings at the end, ms a tick, µs a being | With voices: beings at the end, ms a tick, µs a being |
| --- | --- | --- |
| 1 | 1,050, 58.2, 63.6 | 875, 50.7, 61.3 |
| 2 | 958, 42.3, 50.8 | 1,079, 47.7, 51.1 |
| 3 | 873, 41.4, 52.4 | 1,135, 59.9, 61.7 |

The worlds go different ways (seed 3 grew a third larger with voices, and a crowded world costs more a being), so a CPU profile says more: on the full-size world, seed 3, 2,000 ticks, the voice rules (`voices.ts` and `song.ts`) take 3.1% of the time outside the census, nearly all of it in judging kin (1.3%: every pair a being sees) and starting each being's turn (1.0%). Everything else (singing, calls, faces, speech) is under 0.2%. There is no new loop over pairs: witnesses are found through the neighbour grid `step()` already builds, and the chorus beat is arithmetic.

## Not done yet

- **Songs that win.** Trust needs common mimics and common voices to pay; neither is common yet. A world where colour converged (a strong benefit to one colour) would test it.
- **Songs that are learned.** A young sings its parent's phrase by inheritance only. Learning a song from neighbours (dialects, and mimicry by learning) is a later step.
- **A chorus that fills the sea.** The rules are there, but voices are rare. The chorus may grow as voices do.
- **Places by name.** The place call works but is off until voices and lobes meet in one body often enough.
- **Faces in the tables.** Who knows whom is lost on a restart (a few minutes of faces). A small table would keep them if that ever matters.
- **Speech between beings.** Speakers speak to the chronicle, not to each other. A speaker's words change nothing in the world.
- **Speakers in the live client.** The live world keeps who knows whom on the server, so the inspector's `Knows` row is offline only.
