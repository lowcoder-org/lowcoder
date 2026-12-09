#!/bin/bash

set -e

export USER_ID="${LOWCODER_PUID:=9001}"
export GROUP_ID="${LOWCODER_PGID:=9001}"

# Run init script
echo "Initializing api-service..."
/lowcoder/api-service/init.sh

if [ -z "$JAVA_HOME" ]; then
    JAVA_HOME=$(dirname "$(dirname "$(readlink -f "$(which javac)")")")
fi;
APP_JAR="${APP_JAR:=/lowcoder/api-service/lowcoder-api-service.jar}"
# The heap ceiling in percent of the container's memory. It goes first into JAVA_TOOL_OPTIONS, which the JVM reads
# before its command line, so a heap option of the operator's wins: in JAVA_TOOL_OPTIONS (it comes after this one),
# JDK_JAVA_OPTIONS (an @argfile included) or JAVA_OPTS. JAVA_OPTS set, even empty, keeps the old behaviour: nothing is
# added. An empty percentage means this image's default.
readonly FALLBACK_HEAP_PERCENTAGE=50
HEAP_OPTION=""
if [ -z "${JAVA_OPTS+set}" ]; then
    HEAP_PERCENTAGE="${LOWCODER_API_SERVICE_HEAP_PERCENTAGE:-${API_SERVICE_DEFAULT_HEAP_PERCENTAGE:-${FALLBACK_HEAP_PERCENTAGE}}}"
    if ! [[ "${HEAP_PERCENTAGE}" =~ ^[0-9]{1,3}$ ]] || (( 10#${HEAP_PERCENTAGE} < 1 || 10#${HEAP_PERCENTAGE} > 100 )); then
        echo "LOWCODER_API_SERVICE_HEAP_PERCENTAGE must be a whole number from 1 to 100, not '${HEAP_PERCENTAGE}'" >&2
        exit 1
    fi
    HEAP_OPTION="-XX:MaxRAMPercentage=$((10#${HEAP_PERCENTAGE}))"
    HEAP_SOURCE="$((10#${HEAP_PERCENTAGE})) % of the container's memory, unless a heap option in JAVA_TOOL_OPTIONS or JDK_JAVA_OPTIONS sets it"
else
    HEAP_SOURCE="as JAVA_OPTS sets it"
fi
JAVA_OPTS="${JAVA_OPTS:=}"
CUSTOM_APP_PROPERTIES="${APP_PROPERTIES}"
CONTEXT_PATH=${CONTEXT_PATH:=/}

echo
echo "Running lowcoder api-server with:"
echo "  base path: ${CONTEXT_PATH}"
echo "       heap: ${HEAP_SOURCE}"

if [ "$(id -u)" -eq 0 ]; then
  # only use su if its possible, suppress for containers running non-root
  echo "    user id: ${USER_ID}"
  echo "   group id: ${GROUP_ID}"
  GOSU="gosu ${USER_ID}:${GROUP_ID}"
fi
echo
"${JAVA_HOME}/bin/java" -version
echo

if [ -n "${HEAP_OPTION}" ]; then
    # after `java -version`, so only the server's JVM gets it
    export JAVA_TOOL_OPTIONS="${HEAP_OPTION}${JAVA_TOOL_OPTIONS:+ ${JAVA_TOOL_OPTIONS}}"
fi

cd /lowcoder/api-service
exec $GOSU "${JAVA_HOME}/bin/java" \
  -Djava.util.prefs.userRoot=/tmp \
  -Djava.security.egd=file:/dev/./urandom \
  -Dhttps.protocols=TLSv1.1,TLSv1.2 \
  -Dlog4j2.formatMsgNoLookups=true \
  -Dspring.config.location="file:///lowcoder/api-service/config/application.yaml" \
  --add-opens java.base/java.nio=ALL-UNNAMED \
  --enable-native-access=ALL-UNNAMED \
  ${JAVA_OPTS} \
  -Dpf4j.pluginsDir=/lowcoder/api-service/plugins \
  -jar "${APP_JAR}" --spring.webflux.base-path="${CONTEXT_PATH}" ${CUSTOM_APP_PROPERTIES}

