# The language tier of design: asks Claude for plans (worker/designer.mjs).
# Build context: repository root.
#
# Variables: ANTHROPIC_API_KEY (without it the service idles and beings design
# by rules), STDB_URL (the SpacetimeDB service, e.g. http://spacetimedb.railway.internal:3000),
# and optionally DESIGN_MODEL, DESIGN_EFFORT, DESIGNS_PER_DAY, MIN_MINUTES_BETWEEN.
FROM node:22-bookworm-slim
WORKDIR /app
COPY worker/package.json worker/package-lock.json ./
RUN npm ci --omit=dev
COPY worker/designer.mjs ./
ENV DB_NAME=continuum
CMD ["node", "designer.mjs"]
