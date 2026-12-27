#!/bin/sh
# Start SpacetimeDB, wait until it answers, publish the module, then keep running.
set -eu
ROOT="${STDB_ROOT:-/stdb}"
PORT="${PORT:-3000}"
DB="${DB_NAME:-continuum}"
BUNDLE="${BUNDLE:-/app/server/dist/bundle.js}"
CFG="$ROOT/cli.toml"   # holds the identity that owns the database: keep it on the volume
DATA="$ROOT/data"
KEYS="$ROOT/keys"      # the server's JWT signing keys: must survive redeploys too
# Smaller commitlog segments: SpacetimeDB snapshots on every segment rotation,
# so history can be pruned more often (default is 1 GiB).
SEGMENT_BYTES="${STDB_MAX_SEGMENT_BYTES:-268435456}"
PRUNE_EVERY="${PRUNE_EVERY_SECONDS:-300}"

# Until Dec 18 the JWT keys lived in ~/.config/spacetime inside the container, so
# every redeploy made new keys and the saved identity in cli.toml stopped working
# (publish fails with "Invalid token: InvalidSignature"). A database owned by
# that lost identity can never be published to again, so start over once.
if [ ! -f "$KEYS/id_ecdsa" ] && [ -d "$DATA" ]; then
  echo "[continuum] no persisted JWT keys: resetting the data directory once"
  rm -rf "$DATA" "$CFG"
fi
mkdir -p "$DATA" "$KEYS"

# SpacetimeDB writes a default config.toml on first start; set our segment size in it.
SERVER_TOML="$DATA/config.toml"
if [ -f "$SERVER_TOML" ] && grep -q '^\[commitlog\]' "$SERVER_TOML"; then
  sed -i -E "s/^#? *max-segment-size *=.*/max-segment-size = $SEGMENT_BYTES/" "$SERVER_TOML"
  grep -q '^max-segment-size' "$SERVER_TOML" || sed -i "/^\[commitlog\]/a max-segment-size = $SEGMENT_BYTES" "$SERVER_TOML"
else
  printf '\n[commitlog]\nmax-segment-size = %s\n' "$SEGMENT_BYTES" >> "$SERVER_TOML"
fi

# SpacetimeDB 2.x keeps every commitlog segment and snapshot forever. Delete the
# history that snapshots already cover, now and every few minutes.
node /app/prune.mjs "$DATA" || true
# With each round, say what the container's memory is made of: "anon" is what programs hold (if that climbs for days,
# something leaks), "file" is files the system keeps cached and gives back when asked.
memory() {
  [ -r /sys/fs/cgroup/memory.stat ] || return 0
  awk '/^(anon|file|kernel|slab) / { printf "%s%s %d MB", sep, $1, $2 / 1048576; sep = ", " } END { print "" }' /sys/fs/cgroup/memory.stat | sed 's/^/[continuum] memory: /'
}
( while sleep "$PRUNE_EVERY"; do node /app/prune.mjs "$DATA" || true; memory || true; done ) &
PRUNER=$!

spacetime --config-path "$CFG" start --data-dir="$DATA" --listen-addr "0.0.0.0:$PORT" \
  --jwt-pub-key-path "$KEYS/id_ecdsa.pub" --jwt-priv-key-path "$KEYS/id_ecdsa" &
SERVER=$!
trap 'kill -TERM $SERVER $PRUNER 2>/dev/null' TERM INT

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
# A failed publish leaves the previous module running, so don't take the server down.
if spacetime --config-path "$CFG" publish --server "http://127.0.0.1:$PORT" "$DB" \
  --js-path "$BUNDLE" --delete-data=on-conflict --yes=all; then
  echo "[continuum] published; world is ticking"
else
  echo "[continuum] ERROR: publish failed; still serving the previously published module" >&2
fi

wait $SERVER
