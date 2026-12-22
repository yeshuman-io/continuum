# The sound

Every sound is made as it plays, from oscillators and noise. There are no recordings. It starts when you first click or press a key, because browsers keep a page silent until then. Settings (O) has a switch and a slider for each part, and the console has the same as `sound.*`.

| Part | What it is | Where |
| --- | --- | --- |
| Wind and sea | Wind that grows with height, waves that break near a shore, a low hum in the deep | `sound/soundscape.ts` |
| Voices | An Emergent's own inherited song, from where it stands, on the beats it sings at dusk and, quieter, when it speaks | `sound/soundscape.ts`, called from `onSing` in `render.ts` |
| Music | One theme in eight cues, and four short gestures | `sound/score.ts` |
| Which music, when | The rules | `sound/director.ts`, tested in `server/test/director.test.ts` |

## What plays when

The most pressing wins:

1. **Danger**: a Made within 26 metres, stronger as it nears.
2. **Something enormous**: a finished structure of 24 pieces or more, close by. The first sight of each also gets a short gesture.
3. **Meeting an Emergent**: one you picked, ride with or stand beside. The tune is that Emergent's inherited song.
4. **The deep**, then **in flight**, then **dawn**, then **night**.
5. **Exploring**.

A cue is spent after a while, for that thing and for its kind, and then waits. Exploring rests too, so that part of the time there is only the wind and what is singing. Cues hand over on a bar line. Only danger cuts in before the last cue has settled.

The gestures mark a structure finished, a birth close by, and the death of an Emergent you were watching, at most one every 15 seconds.

## Limits

At most seven voices sound at once, and none carries more than 90 metres. Emergents sing in five notes of the score's scale, so any song fits any chord.
