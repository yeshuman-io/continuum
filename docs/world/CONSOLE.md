# The console

An overlay over the top of the window for seeing what is going on and turning dials while the world runs. **F5** or **`** opens and closes it (so does the Console button on the wayfarer's bar; Esc closes it while you are typing). F5 no longer reloads the page: use Ctrl+R, or type `reload`.

The world keeps running underneath. A click on the world gives the keys back to your wayfarer with the console still open, so it can be watched while playing.

Code: `client/src/console/` (`index.ts` the overlay, `log.ts`, `params.ts`, `commands.ts`, `perf.ts`, `server.ts`).

## What is in it

- **The strip** along the top: frames a second, the last frames drawn as bars (taller is slower; the lines mark 60 and 30 a second), frame time, the world's tick and pace, beings, draw calls and triangles.
- **The log**: what this client did (connecting, warnings, errors), the world's chronicle as it arrives, what your wayfarer did and was told, and your commands with their answers. The three buttons switch a source off and on, the box filters by text, and a `#number` is a being: click it to pick it. The log is kept (the last 600 lines) whether or not the console is open.
- **The command line**: type `help`. Tab finishes a word; the up and down arrows bring back earlier lines.
- **Parameters**: every dial as a slider, switch or choice, grouped. A changed dial turns yellow and gets a button that puts it back.
- **Readouts**: live numbers about the frame, the world and your wayfarer.
- **Server**: how hard the world's server is working (below).

## Frame rate

Shown in three places: the console's strip and Readouts, the last row of the main panel, and, if you ask for it, a small figure that stays at the top of the window (`set ui.fps on`, or Settings, "Always show the frame rate").

"This page's work" is the time the script spends in a frame (stepping your body, building the frame, issuing draw calls). The rest of a frame is the graphics card and waiting for the screen, which a page cannot time directly.

If it is slow: `set render.pixelRatio 1`, `set render.shadows off`, `set render.bloom 0`.

`profile [seconds]` records every frame for a while and sends it to the logs under a short id, and every open page sends its frame rate there once a minute: see TELEMETRY.md.

## Server load

The Server tab, the `server` command, a figure in the strip ("server 27%") and a line in `status` all show the same thing: how long a tick takes against the 100 ms it has. While a tick fits in that time the world keeps its pace of ten ticks a second; once it does not, ticks start late and the whole world slows down. The log warns when the load passes 80% and says when it is back under 60%.

Nothing was added to the server for this. SpacetimeDB publishes its own measurements as text at `/v1/metrics`, readable by any browser, and the console reads them every 5 seconds while it is open (every 30 seconds while closed, so there is a history to open onto). Most are running totals, so two readings give what happened in between.

| Row | What it is |
| --- | --- |
| Tick time | Mean time to carry out a tick and send its changes to players, against the budget. |
| Slowest tick | No tick in the last reading took longer than this (the server keeps a histogram, not each time). |
| Pace | Ticks carried out a second, as the server counts them, against the ten it aims for. |
| Ticks start | How long after it was due a tick started. It grows when the server cannot keep up. |
| Players connected, Sent to players | Connections, and bytes a second sent to them all. |
| Written to disk, Log on disk | Bytes a second written to the database, and the size of its log on the volume. |
| Memory, Script memory | What the server holds, and the world module's own heap against its limit. |
| Beings in the water … Structures kept | Each count against the most the rules allow (`MAX_BEINGS`, `MAX_LAND_BEINGS`, `MAX_FOOD`, `MAX_PIECES`, `MAX_SITES`, `MAX_MONUMENTS`). A full one turns yellow. |

Offline, this tab is the server: the tick time is what the simulation's steps take here (all the steps of one real tick together, so `set sim.speed 16` shows as a dearer tick), and the rows about players, disk and memory are left out.

## Commands

| Command | What it does |
| --- | --- |
| `help [command]` | The list, or more about one. |
| `status`, `fps`, `where`, `sky` | The world in a few lines; the frame rate; where you are; the hour and season. |
| `profile [s]`, `profile stop\|last\|copy` | Record every frame for 30 s (or as many as asked) and send it to the logs under a short id (TELEMETRY.md). |
| `server` | The server's load: tick time, pace, traffic, memory, and how full the world is. |
| `beings [order] [n]` | List beings: `near` (default), `far`, `oldest`, `youngest`, `energy`, `generation`, `parts`, `highest`. |
| `being [#n]`, `pick #n` | Describe a being (the picked one by default); pick one as if clicked. |
| `lineages` | Each colour of life: how many, their bodies, how many live on land, where. |
| `sites`, `designs`, `vents` | Structures, designed plans and vents, with where they are. |
| `goto <place>` | Move your wayfarer at once: `goto 40 -120`, `goto 40 -120 60` (height above the sea), `goto shore`, `goto #12`, `goto site 3`, `goto vent 1`. |
| `params [word]`, `get`, `set`, `toggle`, `reset` | Read and turn the dials. `reset render` or `reset all` puts a group or everything back. |
| `hud on\|off` | Show or hide everything laid over the world: the panels, the bar, the frame rate, the aiming dot. The **H** key does the same. |
| `hud <panel> on\|off` | One panel: `world`, `chronicle`, `structures`, `being` or `bar`. |
| `pause`, `resume` | Stop and start the world (in the live world, for everyone, like the Pause button). |
| `light [n]` | Show your light, or fill it for trying things out. |
| `sql select …` | Live world only: ask the database directly, for example `sql select * from world`. Questions only. |
| `shot`, `copy`, `clear`, `close`, `reload` | Save a picture of the world; copy the log; empty it; close the console; reload the page. |

## Dials

| Group | What | Kept |
| --- | --- | --- |
| `ui.*` | How solid the panels are (`ui.opacity`), how much they blur the world (`ui.blur`), the console's height, everything on or off (`ui.hud`, the H key), each panel on or off (`ui.world`, `ui.chronicle`, `ui.structures`, `ui.being`, `ui.bar`), the frame rate always on screen (`ui.fps`). | In this browser. |
| `render.*` | Pixel ratio, shadows, exposure, and the glow's strength, radius and threshold. | In this browser. |
| `input.*`, `camera.*` | The Settings panel's own values. | In this browser (they are the same settings). |
| `sim.speed` | Offline only: steps of the world for each real tick. | No. |
| `climate.*` | The world's rules from `server/src/sim/climate.ts`. Offline they can be turned freely. In the live world they belong to the server, so they are shown and cannot be changed from a browser. | No. |
| `raft.*` | The rules for rafts from `server/src/sim/raft.ts` (see [RAFTS.md](RAFTS.md)). Like the climate: free offline, shown but locked in the live world. | No. |
| `mate.*` | The rules for mating from `server/src/sim/mate.ts` (see [MATES.md](MATES.md)). Like the climate: free offline, shown but locked in the live world. | No. |

## Not done

- The live world's rules cannot be changed from the console. That needs a reducer on the server, and a decision about who may call it.
- No touch layout: under 900 pixels wide the side panel is hidden.
- The frame meter cannot see graphics card time separately.
- The server's processor and the volume's free space are Railway's to report, not the database's, so they are not shown. Tick time against its budget is the better measure of load in any case.
