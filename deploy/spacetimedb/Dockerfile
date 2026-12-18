# SpacetimeDB server with the Continuum module baked in.
# Build context: repository root.
#
# On every start it launches SpacetimeDB and (re)publishes the module. The data
# and the publisher identity live on the volume at /stdb, so redeploys keep the
# world unless the table layout changes in an incompatible way.
FROM clockworklabs/spacetime:v2.18.0 AS spacetime

FROM node:22-bookworm-slim
COPY --from=spacetime /opt/spacetime /opt/spacetime
RUN ln -s /opt/spacetime/spacetimedb-cli /usr/local/bin/spacetime

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
# The tests import the client's bindings, which aren't in this image, and
# `spacetime build` type-checks everything in tsconfig. They aren't needed here.
RUN rm -rf test
RUN spacetime --config-path /tmp/build-cli.toml build

COPY deploy/spacetimedb/start.sh deploy/spacetimedb/prune.mjs /app/
ENV PORT=3000 STDB_ROOT=/stdb DB_NAME=continuum
EXPOSE 3000
CMD ["sh", "/app/start.sh"]
