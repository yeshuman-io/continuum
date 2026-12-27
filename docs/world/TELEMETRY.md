# Telemetry: how the game runs on players' machines

The cloud sandboxes that build Continuum have no graphics card, so the only real frame rates are the ones players' browsers measure. Each open page reports them to the web service's logs, where a Claude thread (or anyone with the Railway project) can read them.

Everything goes through `client/src/telemetry.ts`: a GET to `/t?e=<event>&s=<session>&t=<ms since load>&…`. Caddy answers 204 and logs only those requests, as JSON, in the **web** service's Railway logs (`request.uri`). Headers, IP addresses and ports are dropped from the log (`deploy/web/Caddyfile`), so a line holds only what is in the query string. The session is a random id made when the page loads; nothing ties it to a person. Turned off in `npm run dev` and with `?telemetry=off`.

## The beacon: `frames`, once a minute

Every open page sends one `frames` event 20 seconds after it loads and then every 60 seconds (`client/src/console/frames.ts`). It covers the frames since the last one; a minute in a hidden tab sends nothing. (Before December 27, 2026 frames longer than a second were left out, so the very slowest pages looked better than they were.)

| Field | What it is |
| --- | --- |
| `n` | The page's beacon count: 0, 1, 2… |
| `mode` | `live` or `local` (offline). |
| `frames`, `secs`, `fps` | Frames counted, the seconds they covered, and frames a second. |
| `p50`, `p95`, `p99`, `worst` | Time between frames, ms: middle, 95th and 99th hundredth, worst. |
| `work`, `work95` | This page's own script work in a frame, ms (mean, 95th). The rest of a frame is the graphics card and waiting for the screen. |
| `draw` | The part of `work` spent handing the frame to the graphics card. Large when the card can't keep up. |
| `built`, `buildMs`, `repacks` | Bodies built a second, ms a second spent on it, and times the bodies' whole buffer was repacked since the last beacon. |
| `fine`, `bodyMb`, `heap` | Bodies in their finer shape now, MB of bodies' shapes on the graphics card, and MB of script memory (Chrome only). |
| `slow`, `hitches` | Share of frames under 30 a second; frames over 100 ms. |
| `calls`, `tris` | Draw calls and triangles in a frame now. |
| `w`, `h`, `pr`, `prMax` | Canvas size in drawn pixels; pixels drawn for each page pixel now, and the most allowed (`render.pixelRatio`; auto resolution lowers `pr` while frames are slow). |
| `beings`, `cam` | Beings in the world as the client has it; camera: `embodied`, `flying`, `overview`… |
| `gpu`, `vendor` | The graphics card as WebGL reports it (`WEBGL_debug_renderer_info`). |
| `screen`, `dpr`, `cores`, `mem` | Screen size, device pixel ratio, logical cores, memory in GB (Chrome rounds it). |

## Profiles: the `profile` console command

`profile` (30 s), `profile 60` (2 to 300 s), `profile stop` ends one early. While it records, every frame's gap and work are kept, and once a second what was drawn and where the wayfarer was. At the end it prints a summary with the three worst seconds and sends everything as:

- one `profile` event: `id`, `parts`, the same summary and device fields as the beacon, `start` (the scene when it began, as JSON) and `sec`, one `t:frames:calls:tris:pr:beings:cam:x:y:z` per second, space separated;
- `parts` `profile_frames` events: `id`, `part`, `of`, and `g` and `w`, 400 frames' gaps and work in ms joined by `_`.

The player gets a short id ("Tell Claude: profile k3x9q2"). `profile last` prints the summary again; `profile copy` puts the whole profile on the clipboard as JSON (useful where telemetry is off).

## Reading it

With the Railway MCP (project `continuum`, environment production), a RailQL search on the web service's logs. Keep the range to a day or less; ask for the `attributes` column, which holds the Caddy line:

```
logs{service=web @request.uri:"e=frames"}               # beacons
logs{service=web @request.uri:"e=profile&"}             # profile heads
logs{service=web @request.uri:"id=k3x9q2"}              # one profile, head and parts (limit 500)
```

Save the rows to a file and decode them (it finds every `/t?…` in any text, so the wrapping does not matter; Caddy's own log works too):

```
node scripts/telemetry.mjs frames   < rows.json    # one line per beacon
node scripts/telemetry.mjs profiles < rows.json    # profiles found, and whether all parts arrived
node scripts/telemetry.mjs profile k3x9q2 [out.json] < rows.json   # summary, frame-time histogram, second by second
node scripts/telemetry.mjs events   < rows.json    # every event decoded, one JSON per line
```

The other events in the same logs: `mode` (live or offline, and the user agent), `live_connect`, `live_connected`, `live_ready`, `live_fail`, `error`, `rejection`.

## Reading the numbers

- `work` near the frame time: the script is the limit (bodies, scenery, the HUD). `work` small but frames slow: the graphics card is (pixels, shadows, bloom, triangles); `pr` below `prMax` says auto resolution is already helping.
- `p99` and `hitches` matter more than `fps`: a steady 45 feels better than 60 with a stall every second.
- Software rendering (a `gpu` with "SwiftShader" or "llvmpipe") means the browser has no graphics acceleration; those numbers say nothing about the game.
