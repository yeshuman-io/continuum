# Static build of the three.js client, served by Caddy.
# Build context: repository root (the client imports server/src/sim).
FROM node:22-bookworm-slim AS build
ARG VITE_SPACETIME_URL
ARG VITE_SPACETIME_DB=continuum
ENV VITE_SPACETIME_URL=$VITE_SPACETIME_URL VITE_SPACETIME_DB=$VITE_SPACETIME_DB
WORKDIR /app
COPY server/src/sim server/src/sim
# the bench page shows the hand-written bodies (docs/world/BENCH.md)
COPY docs/world/bestiary.json docs/world/bestiary.json
COPY server/src/bench server/src/bench
COPY client/package.json client/package-lock.json client/
RUN npm --prefix client ci
COPY client client
RUN npm --prefix client run build

FROM caddy:2-alpine
COPY deploy/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/client/dist /srv
