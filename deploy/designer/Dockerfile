# The minds outside the tick (worker/): the designer asks Claude for building
# plans, the thinker answers beings that are unsure what to do next (a decision
# model first, Claude from time to time).
# Build context: repository root.
#
# Variables: STDB_URL (the SpacetimeDB service, e.g. http://spacetimedb.railway.internal:3000),
# ANTHROPIC_API_KEY (without it beings design by rules and think without words),
# TYPESAFE_API_KEY (without it the decision-model rung is skipped),
# and optionally DESIGN_MODEL, DESIGN_EFFORT, DESIGNS_PER_DAY, MIN_MINUTES_BETWEEN,
# JEV_URL, JEV_MODEL, JEV_PER_DAY, JEV_UNSURE, THINK_MODEL, THINK_EFFORT,
# THOUGHTS_PER_DAY, THOUGHT_MINUTES_BETWEEN, and the bench's own BENCH_JEV_PER_DAY,
# BENCH_THOUGHTS_PER_DAY, BENCH_THOUGHT_SECONDS_BETWEEN.
FROM node:22-bookworm-slim
WORKDIR /app
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev
COPY worker/main.mjs worker/designer.mjs worker/thinker.mjs ./
ENV DB_NAME=continuum
CMD ["node", "main.mjs"]
