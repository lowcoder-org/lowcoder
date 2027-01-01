##
## Build Lowcoder api-service application
##
FROM maven:3.10.2-eclipse-temurin-27@sha256:f290c21ed5f807f94c4d9cb4bfd7d73fa2be3b3905ee508130352935eea0e23f AS build-api-service

# Build lowcoder-api
COPY ./server/api-service /lowcoder-server
WORKDIR /lowcoder-server
RUN --mount=type=cache,target=/root/.m2 mvn -f pom.xml clean package -DskipTests

# Create required folder structure
RUN mkdir -p /lowcoder/api-service/config /lowcoder/api-service/logs /lowcoder/plugins

# Copy lowcoder server configuration
COPY server/api-service/lowcoder-server/src/main/resources/application.yaml /lowcoder/api-service/config/

# Add bootstrapfile
COPY deploy/docker/api-service/entrypoint.sh /lowcoder/api-service/entrypoint.sh
COPY deploy/docker/api-service/init.sh /lowcoder/api-service/init.sh
RUN chmod +x /lowcoder/api-service/*.sh

##
## Intermediary Lowcoder api-service image
##
## To create a separate image out of it, build it with:
##   DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t lowcoderorg/lowcoder-ce-api-service --target lowcoder-ce-api-service .
##
FROM eclipse-temurin:25.0.5.1_2-jdk-jammy@sha256:43d6f1775a0660b561c1c42edfdf8538a89672a040961acb3730c3ccc53c53de AS lowcoder-ce-api-service
LABEL maintainer="lowcoder"

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && apt-get install -y --no-install-recommends gosu \
  && rm -rf /var/lib/apt/lists/* \
  && addgroup --system --gid 9001 lowcoder \
  && adduser --system --disabled-password --no-create-home --uid 9001 --gid 9001 lowcoder


# Copy lowcoder server configuration
COPY --chown=lowcoder:lowcoder --from=build-api-service /lowcoder/api-service /lowcoder/api-service

# Copy lowcoder api service app, dependencies and libs
COPY --chown=lowcoder:lowcoder --from=build-api-service /lowcoder-server/lowcoder-server/target/lowcoder-api-service-bin/lowcoder-api-service.jar /lowcoder/api-service/lowcoder-api-service.jar
COPY --chown=lowcoder:lowcoder --from=build-api-service /lowcoder-server/lowcoder-server/target/lowcoder-api-service-bin/libs /lowcoder/api-service/libs
COPY --chown=lowcoder:lowcoder --from=build-api-service /lowcoder-server/lowcoder-server/target/lowcoder-api-service-bin/plugins /lowcoder/api-service/plugins

EXPOSE 8080
CMD [ "/bin/bash" , "/lowcoder/api-service/entrypoint.sh" ]

#############################################################################

##
## Build lowcoder node service
##
FROM ubuntu:jammy-20261114.1@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb AS build-node-service

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y curl ca-certificates build-essential gnupg

# Add nodejs repo and keys
RUN mkdir -p /etc/apt/keyrings \
  && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
  && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_26.x nodistro main" | tee /etc/apt/sources.list.d/nodesource.list

# Download nodejs and install yarn
RUN apt-get update \
  && apt-get install --no-install-recommends -y nodejs=26.14.0-1nodesource1 \
  && npm install -g --ignore-scripts yarn@1.22.22

# Copy and build the node-service app
COPY server/node-service/ /lowcoder/node-service/app/
WORKDIR /lowcoder/node-service/app/
# tree-sitter@0.21.1 has no linux-arm64 prebuild and forces -std=c++17; Node >= 24 headers need C++20
ENV CXXFLAGS=-std=c++20
RUN yarn --immutable
RUN yarn build
# The jest suite of the build is done: ship the production dependencies only
RUN yarn workspaces focus --production

# Copy startup script
COPY deploy/docker/node-service/entrypoint.sh /lowcoder/node-service/entrypoint.sh
COPY deploy/docker/node-service/init.sh /lowcoder/node-service/init.sh
RUN chmod +x /lowcoder/node-service/*.sh

##
## Intermediary Lowcoder node service image
##
## To create a separate image out of it, build it with:
##   DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t lowcoderorg/lowcoder-ce-node-service --target lowcoder-ce-node-service .
##
FROM ubuntu:jammy-20261114.1@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb AS lowcoder-ce-node-service
LABEL maintainer="lowcoder"

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y curl ca-certificates gnupg

# Add nodejs repo and keys
RUN mkdir -p /etc/apt/keyrings \
  && curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg \
  && echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_26.x nodistro main" | tee /etc/apt/sources.list.d/nodesource.list

# Download nodejs and install yarn
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y nodejs=26.14.0-1nodesource1 gosu \
  && npm install -g --ignore-scripts yarn@1.22.22 \
  && rm -rf /usr/lib/node_modules/npm /usr/bin/npm /usr/bin/npx \
  && rm -rf /var/lib/apt/lists/* \
  && addgroup --system --gid 9001 lowcoder \
  && adduser --system --disabled-password --no-create-home --uid 9001 --gid 9001 lowcoder

COPY --from=build-node-service /lowcoder/node-service /lowcoder/node-service

# Automatic marketplace layout captures. Use Playwright's matching Chromium build.
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/lowcoder-browsers
RUN cd /lowcoder/node-service/app && node node_modules/playwright/cli.js install --with-deps chromium \
  && chmod -R a+rX /opt/lowcoder-browsers \
  && rm -rf /var/lib/apt/lists/*


EXPOSE 6060
CMD [ "/bin/sh", "/lowcoder/node-service/entrypoint.sh" ]

#############################################################################

##
## Build lowcoder proxy service (for all-in-one image)
##
## Standalone image is built from server/proxy-service/Dockerfile
##
FROM node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build-proxy-service

# Copy only the build inputs, so local build/ and node_modules folders are never picked up
COPY server/proxy-service/package.json server/proxy-service/yarn.lock server/proxy-service/tsconfig.json /lowcoder/proxy-service/app/
COPY server/proxy-service/scripts /lowcoder/proxy-service/app/scripts
COPY server/proxy-service/src /lowcoder/proxy-service/app/src
WORKDIR /lowcoder/proxy-service/app
# Node 26 images ship no Yarn
RUN npm install -g --ignore-scripts yarn@1.22.22
RUN yarn install --frozen-lockfile --ignore-scripts
RUN yarn build
# Keep only runtime dependencies
RUN rm -rf node_modules \
  && yarn install --frozen-lockfile --production --ignore-scripts \
  && yarn cache clean

# Copy startup script
COPY deploy/docker/proxy-service/entrypoint.sh /lowcoder/proxy-service/entrypoint.sh
RUN chmod +x /lowcoder/proxy-service/*.sh

#############################################################################

##
## Build agora token service (for all-in-one image)
##
## Standalone image is built from deploy/docker/agora-token-service/Dockerfile
##
FROM node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build-agora-token-service

WORKDIR /lowcoder/agora-token-service/app
COPY deploy/docker/agora-token-service/package.json deploy/docker/agora-token-service/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY deploy/docker/agora-token-service/server.js ./

# Copy startup script
COPY deploy/docker/agora-token-service/entrypoint.sh /lowcoder/agora-token-service/entrypoint.sh
RUN chmod +x /lowcoder/agora-token-service/*.sh

#############################################################################

##
## Build hocuspocus server (for all-in-one image)
##
## Standalone image is built from deploy/docker/hocuspocus/Dockerfile; both install from
## client/packages/lowcoder/hocuspocus-server.package.json and its lockfile, which pin the version.
## @hocuspocus/server 4.x requires node >= 22.
##
FROM node:26.14.0-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build-hocuspocus

WORKDIR /lowcoder/hocuspocus/app
COPY client/packages/lowcoder/hocuspocus-server.package.json ./package.json
COPY client/packages/lowcoder/hocuspocus-server.package-lock.json ./package-lock.json
RUN npm ci --omit=dev --ignore-scripts
COPY client/packages/lowcoder/hocuspocus-server.js ./

# Copy startup script
COPY deploy/docker/hocuspocus/entrypoint.sh /lowcoder/hocuspocus/entrypoint.sh
RUN chmod +x /lowcoder/hocuspocus/*.sh

#############################################################################

##
## Build lowcoder client application
##
FROM node:22.23.5-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build-client

# curl is required for yarn build to succeed, because it calls it while building client
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates

# Build client
COPY ./client /lowcoder-client
WORKDIR /lowcoder-client
RUN yarn --immutable

ARG REACT_APP_COMMIT_ID=test
ARG REACT_APP_ENV=production
ARG REACT_APP_EDITION=community
ARG REACT_APP_DISABLE_JS_SANDBOX=true
# Hocuspocus websocket URL and shared secret baked into the client (empty = ws://localhost:3006, no auth).
# The secret ends up in the public JS bundle - it must match LOWCODER_HOCUSPOCUS_SECRET of hocuspocus.
ARG REACT_APP_HOCUSPOCUS_URL=
ARG REACT_APP_HOCUSPOCUS_SECRET=
RUN yarn build

# Build lowcoder-comps
WORKDIR /lowcoder-client/packages/lowcoder-comps
RUN yarn install
RUN yarn build
RUN tar -zxf lowcoder-comps-*.tgz && mv package lowcoder-comps

# Build lowcoder-sdk
WORKDIR /lowcoder-client/packages/lowcoder-sdk
RUN yarn install
RUN yarn build

WORKDIR /lowcoder-client/packages/lowcoder-sdk-webpack-bundle
RUN yarn install
RUN yarn build

##
## Intermediary Lowcoder client image
##
## To create a separate image out of it, build it with:
##   DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t lowcoderorg/lowcoder-ce-frontend --target lowcoder-ce-frontend .
##
FROM nginx:1.31.10@sha256:a786635fd3c7b9a57ea089ab1c0713e510f3b548b65fe699ce3d59e4a926b37e AS lowcoder-ce-frontend
LABEL maintainer="lowcoder"

# Hold the nginx.org packages of the base image so the distribution upgrade cannot move nginx or its modules
RUN apt-get update \
  && apt-mark hold $(dpkg-query -W -f='${db:Status-Abbrev} ${Package}\n' 'nginx*' | awk '$1 == "ii" {print $2}') \
  && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && rm -rf /var/lib/apt/lists/*

# Change default nginx user into lowcoder user and remove default nginx config
RUN usermod --login lowcoder --uid 9001 nginx \
  && groupmod --new-name lowcoder --gid 9001 nginx \
  && rm -f /etc/nginx/nginx.conf \
  && mkdir -p /lowcoder/assets

# Copy lowcoder client
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder/build/ /lowcoder/client
# Copy lowcoder components
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-comps/lowcoder-comps /lowcoder/client-comps
# Copy lowcoder SDK
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-sdk/dist /lowcoder/client-sdk/dist
# Copy lowcoder SDK webpack bundle
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-sdk-webpack-bundle/dist /lowcoder/client-embed


# Copy additional nginx init scripts
COPY deploy/docker/frontend/00-change-nginx-user.sh /docker-entrypoint.d/00-change-nginx-user.sh
COPY deploy/docker/frontend/01-update-nginx-conf.sh /docker-entrypoint.d/01-update-nginx-conf.sh

RUN chmod +x /docker-entrypoint.d/00-change-nginx-user.sh && \
    chmod +x /docker-entrypoint.d/01-update-nginx-conf.sh

COPY deploy/docker/frontend/server.conf /etc/nginx/server.conf
COPY deploy/docker/frontend/nginx-http.conf /etc/nginx/nginx-http.conf
COPY deploy/docker/frontend/nginx-https.conf /etc/nginx/nginx-https.conf
COPY deploy/docker/frontend/ssl-certificate.conf /etc/nginx/ssl-certificate.conf
COPY deploy/docker/frontend/ssl-params.conf /etc/nginx/ssl-params.conf


EXPOSE 3000
EXPOSE 3443

#############################################################################

##
## Build lowcoder client (Enterprise) application
##
FROM node:22.23.5-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build-client-ee

# curl is required for yarn build to succeed, because it calls it while building client
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates

# Build client
COPY ./client /lowcoder-client-ee
WORKDIR /lowcoder-client-ee
RUN yarn --immutable

ARG REACT_APP_COMMIT_ID=test
ARG REACT_APP_ENV=production
ARG REACT_APP_EDITION=enterprise
ARG REACT_APP_DISABLE_JS_SANDBOX=true
# Hocuspocus websocket URL and shared secret baked into the client (empty = ws://localhost:3006, no auth).
# The secret ends up in the public JS bundle - it must match LOWCODER_HOCUSPOCUS_SECRET of hocuspocus.
ARG REACT_APP_HOCUSPOCUS_URL=
ARG REACT_APP_HOCUSPOCUS_SECRET=
RUN yarn build:ee

# Build lowcoder-comps
WORKDIR /lowcoder-client-ee/packages/lowcoder-comps
RUN yarn install
RUN yarn build
RUN tar -zxf lowcoder-comps-*.tgz && mv package lowcoder-comps

# Build lowcoder-sdk
WORKDIR /lowcoder-client-ee/packages/lowcoder-sdk
RUN yarn install
RUN yarn build

WORKDIR /lowcoder-client-ee/packages/lowcoder-sdk-webpack-bundle
RUN yarn install
RUN yarn build

##
## Intermediary Lowcoder client (Enterprise) image
##
## To create a separate image out of it, build it with:
##   DOCKER_BUILDKIT=1 docker build -f deploy/docker/Dockerfile -t lowcoderorg/lowcoder-ee-frontend --target lowcoder-ee-frontend .
##
FROM nginx:1.31.10@sha256:a786635fd3c7b9a57ea089ab1c0713e510f3b548b65fe699ce3d59e4a926b37e AS lowcoder-enterprise-frontend
LABEL maintainer="lowcoder"

# Hold the nginx.org packages of the base image so the distribution upgrade cannot move nginx or its modules
RUN apt-get update \
  && apt-mark hold $(dpkg-query -W -f='${db:Status-Abbrev} ${Package}\n' 'nginx*' | awk '$1 == "ii" {print $2}') \
  && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && rm -rf /var/lib/apt/lists/*

# Change default nginx user into lowcoder user and remove default nginx config
RUN usermod --login lowcoder --uid 9001 nginx \
  && groupmod --new-name lowcoder --gid 9001 nginx \
  && rm -f /etc/nginx/nginx.conf \
  && mkdir -p /lowcoder/assets

# Copy lowcoder client
COPY --chown=lowcoder:lowcoder --from=build-client-ee /lowcoder-client-ee/packages/lowcoder/build/ /lowcoder/client
# Copy lowcoder components
COPY --chown=lowcoder:lowcoder --from=build-client-ee /lowcoder-client-ee/packages/lowcoder-comps/lowcoder-comps /lowcoder/client-comps
# Copy lowcoder SDK
COPY --chown=lowcoder:lowcoder --from=build-client-ee /lowcoder-client-ee/packages/lowcoder-sdk/dist /lowcoder/client-sdk/dist
# Copy lowcoder SDK webpack bundle
COPY --chown=lowcoder:lowcoder --from=build-client-ee /lowcoder-client-ee/packages/lowcoder-sdk-webpack-bundle/dist /lowcoder/client-embed


# Copy additional nginx init scripts
COPY deploy/docker/frontend/00-change-nginx-user.sh /docker-entrypoint.d/00-change-nginx-user.sh
COPY deploy/docker/frontend/01-update-nginx-conf.sh /docker-entrypoint.d/01-update-nginx-conf.sh

RUN chmod +x /docker-entrypoint.d/00-change-nginx-user.sh && \
    chmod +x /docker-entrypoint.d/01-update-nginx-conf.sh

COPY deploy/docker/frontend/server.conf /etc/nginx/server.conf
COPY deploy/docker/frontend/nginx-http.conf /etc/nginx/nginx-http.conf
COPY deploy/docker/frontend/nginx-https.conf /etc/nginx/nginx-https.conf
COPY deploy/docker/frontend/ssl-certificate.conf /etc/nginx/ssl-certificate.conf
COPY deploy/docker/frontend/ssl-params.conf /etc/nginx/ssl-params.conf


EXPOSE 3000
EXPOSE 3444

#############################################################################

##
## Build Lowcoder all-in-one image
##
FROM ubuntu:jammy-20261114.1@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb
LABEL maintainer="lowcoder"

# Install essential tools
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
  && DEBIAN_FRONTEND=noninteractive apt-get install --no-install-recommends -y curl ca-certificates gnupg bash lsb-release \
  && rm -rf /var/cache/apt/lists /var/lib/apt/lists/* /var/log/dpkg.log \
  && apt-get clean

# Add required apt repositories and signing keys
RUN curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor -o /usr/share/keyrings/nodesource-keyring.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/nodesource-keyring.gpg] https://deb.nodesource.com/node_26.x nodistro main" | tee /etc/apt/sources.list.d/nodesource.list \
  && curl -fsSL https://packages.redis.io/keys/deb | gpg --dearmor -o /usr/share/keyrings/redis-archive-keyring.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/redis-archive-keyring.gpg] https://packages.redis.io/deb `lsb_release -cs` main" | tee /etc/apt/sources.list.d/redis.list \
  && curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb-archive-keyring.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/mongodb-archive-keyring.gpg] https://repo.mongodb.org/apt/ubuntu `lsb_release -cs`/mongodb-org/7.0 multiverse" | tee /etc/apt/sources.list.d/mongodb-org-7.0.list \
  && curl -fsSL https://nginx.org/keys/nginx_signing.key | gpg --dearmor -o /usr/share/keyrings/nginx-archive-keyring.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/nginx-archive-keyring.gpg] http://nginx.org/packages/mainline/ubuntu `lsb_release -cs` nginx" | tee /etc/apt/sources.list.d/nginx.list


# Install required packages
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get -y install --no-install-recommends -y \
      nginx=1.31.10-1~jammy \
      mongodb-org-server=7.0.48 \
      mongodb-mongosh=2.14.3 \
      redis=6:8.12.1-1rl1~jammy1 \
      redis-server=6:8.12.1-1rl1~jammy1 \
      redis-tools=6:8.12.1-1rl1~jammy1 \
      supervisor \
      gosu \
      nodejs=26.14.0-1nodesource1 \
      openjdk-25-jdk-headless \
  && java -version 2>&1 | grep -Eq 'version "25\.0\.([6-9]|[1-9][0-9]|5\.[1-9])' \
  && npm install -g --ignore-scripts yarn@1.22.22 \
  && rm -rf /usr/lib/node_modules/npm /usr/bin/npm /usr/bin/npx \
  && rm -rf /var/cache/apt/lists /var/lib/apt/lists/* /var/log/dpkg.log \
  && apt-get clean \
  && rm -rf /tmp/*

# Use configuration setup from official nginx image
RUN rm -rf /etc/nginx/nginx.conf
COPY --from=nginx:1.31.10@sha256:a786635fd3c7b9a57ea089ab1c0713e510f3b548b65fe699ce3d59e4a926b37e /docker-entrypoint.d /docker-entrypoint.d
COPY --from=nginx:1.31.10@sha256:a786635fd3c7b9a57ea089ab1c0713e510f3b548b65fe699ce3d59e4a926b37e /docker-entrypoint.sh /docker-entrypoint.sh

# Add lowcoder user
RUN usermod --login lowcoder --uid 9001 nginx \
  && groupmod --new-name lowcoder --gid 9001 nginx

# Copy additional nginx init scripts and configs
COPY --chmod=0755 deploy/docker/frontend/00-change-nginx-user.sh /docker-entrypoint.d/00-change-nginx-user.sh
COPY --chmod=0755 deploy/docker/frontend/01-update-nginx-conf.sh /docker-entrypoint.d/01-update-nginx-conf.sh
COPY deploy/docker/frontend/server.conf /etc/nginx/server.conf
COPY deploy/docker/frontend/nginx-http.conf /etc/nginx/nginx-http.conf
COPY deploy/docker/frontend/nginx-https.conf /etc/nginx/nginx-https.conf
COPY deploy/docker/frontend/ssl-certificate.conf /etc/nginx/ssl-certificate.conf
COPY deploy/docker/frontend/ssl-params.conf /etc/nginx/ssl-params.conf


# Add lowcoder frontend
#    copy lowcoder client
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder/build/ /lowcoder/client
#    copy lowcoder components
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-comps/lowcoder-comps /lowcoder/client-comps
#    copy lowcoder SDK
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-sdk/dist /lowcoder/client-sdk/dist
#    copy lowcoder SDK webpack bundle
COPY --chown=lowcoder:lowcoder --from=build-client /lowcoder-client/packages/lowcoder-sdk-webpack-bundle/dist /lowcoder/client-embed
RUN mkdir -p /lowcoder/assets/ && chown lowcoder:lowcoder /lowcoder/assets/

# Add lowcoder api-service
COPY --chown=lowcoder:lowcoder --from=lowcoder-ce-api-service /lowcoder/api-service /lowcoder/api-service
# The all-in-one container shares its memory with the other services: the api-service JVM takes a quarter of it.
# Not a LOWCODER_* name, so the entrypoint loader never touches it; LOWCODER_API_SERVICE_HEAP_PERCENTAGE overrides it.
ENV API_SERVICE_DEFAULT_HEAP_PERCENTAGE=25
RUN mkdir -p /lowcoder/plugins/ && chown lowcoder:lowcoder /lowcoder/plugins/

# Add lowcoder node-service
COPY --chown=lowcoder:lowcoder --from=lowcoder-ce-node-service /lowcoder/node-service /lowcoder/node-service
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/lowcoder-browsers
COPY --from=lowcoder-ce-node-service /opt/lowcoder-browsers /opt/lowcoder-browsers
RUN cd /lowcoder/node-service/app && node node_modules/playwright/cli.js install-deps chromium \
  && rm -rf /var/lib/apt/lists/*


# Add lowcoder proxy-service
COPY --chown=lowcoder:lowcoder --from=build-proxy-service /lowcoder/proxy-service /lowcoder/proxy-service

# Add agora token service
COPY --chown=lowcoder:lowcoder --from=build-agora-token-service /lowcoder/agora-token-service /lowcoder/agora-token-service

# Add hocuspocus server
COPY --chown=lowcoder:lowcoder --from=build-hocuspocus /lowcoder/hocuspocus /lowcoder/hocuspocus

# Add services configuration
COPY --chown=lowcoder:lowcoder deploy/docker/all-in-one/etc /lowcoder/etc

# Add startup script
COPY --chown=lowcoder:lowcoder --chmod=0755 deploy/docker/all-in-one/entrypoint.sh /lowcoder/entrypoint.sh

# Copy default environment properties
COPY --chown=lowcoder:lowcoder deploy/docker/default.env /lowcoder/etc/default.env

# Fixes for OpenShift compatibility (after all files are copied)
RUN echo  \
  && adduser lowcoder root \
  && mkdir -p /lowcoder-stacks \
  && for i in /lowcoder-stacks /lowcoder/assets /lowcoder/api-service/logs /lowcoder/etc/supervisord; do \
       chmod -R g+rw "$i"; \
       chown -R lowcoder:root "$i"; \
     done \
  && chown -R lowcoder:root /var/log \
  && chmod -R g+rw /run /etc/nginx /var/cache/nginx /var/log

EXPOSE 27017
EXPOSE 3000
EXPOSE 3443
# hocuspocus (websocket URL is baked into the client, browsers connect directly)
EXPOSE 3006
# agora token service
EXPOSE 8081

ENTRYPOINT [ "/bin/sh" , "/lowcoder/entrypoint.sh" ]
CMD ["/usr/bin/supervisord", "-n" , "-c" , "/lowcoder/etc/supervisord.conf"]

