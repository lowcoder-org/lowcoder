# Node 26 images ship neither Yarn nor corepack
FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb AS build

WORKDIR /lowcoder/proxy-service

RUN npm install -g --ignore-scripts yarn@1.22.22

COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --ignore-scripts

COPY . .
RUN yarn build


FROM node:26.14.0-alpine@sha256:454d0b047f8c94058fee4e5c4c05c6ff84eb61989321c334cbb6f343f295a9eb

WORKDIR /lowcoder/proxy-service

RUN apk add --no-cache curl
RUN npm install -g --ignore-scripts yarn@1.22.22

# Only the production dependencies and the built output reach the final image
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production --ignore-scripts && yarn cache clean

# The container runs node directly; npm (bundled tar) and the global yarn are not needed at runtime
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    /usr/local/lib/node_modules/yarn /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build /lowcoder/proxy-service/build ./build

EXPOSE 6070

# The service only reads its files and listens on an unprivileged port
USER node

CMD ["node", "build/server.js"]
