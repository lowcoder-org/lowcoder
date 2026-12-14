# Hocuspocus (Yjs WebSocket) server for lowcoder ChatBox.
# Build context: client/packages/lowcoder (see Dockerfile.dockerignore next to this file)
FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb

RUN mkdir -p /app/ && chown node: /app/

COPY --chown=node:node hocuspocus-server.package.json /app/package.json
COPY --chown=node:node hocuspocus-server.package-lock.json /app/package-lock.json
COPY --chown=node:node hocuspocus-server.js /app/

WORKDIR /app
USER node

# The server version and its transitive dependencies are pinned by the manifest and lockfile next to the script
# (the manifest declares "type": "module" because hocuspocus-server.js uses ESM imports)
RUN npm ci --omit=dev --ignore-scripts

# The container runs node directly; npm bundles a tar with open advisories and is not needed at runtime
USER root
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER node

EXPOSE 3006

CMD ["node", "hocuspocus-server.js"]
