#!/bin/sh
# Start SpacetimeDB, wait until it answers, publish the module, then keep running.
set -eu
ROOT="${STDB_ROOT:-/stdb}"
PORT="${PORT:-3000}"
DB="${DB_NAME:-continuum}"
BUNDLE="${BUNDLE:-/app/server/dist/bundle.js}"
CFG="$ROOT/cli.toml"   # holds the identity that owns the database: keep it on the volume
mkdir -p "$ROOT/data"

spacetime --config-path "$CFG" start --data-dir="$ROOT/data" --listen-addr "0.0.0.0:$PORT" &
SERVER=$!
trap 'kill -TERM $SERVER 2>/dev/null' TERM INT

node -e '
  const url = process.argv[1];
  (async () => {
    for (let i = 0; i < 240; i++) {
      try { if ((await fetch(url)).ok) process.exit(0); } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    console.error("SpacetimeDB did not come up"); process.exit(1);
  })();
' "http://127.0.0.1:$PORT/v1/ping"

echo "[continuum] publishing $DB"
spacetime --config-path "$CFG" publish --server "http://127.0.0.1:$PORT" "$DB" \
  --js-path "$BUNDLE" --delete-data=on-conflict --yes=all
echo "[continuum] published; world is ticking"

wait $SERVER
