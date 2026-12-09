#!/bin/bash

##
## Heap test of the api-service start script.
##
## Runs the real start script (/lowcoder/api-service/entrypoint.sh, not supervisord) of an image once per case, with
## a probe jar in place of the application, and checks the heap ceiling the JVM ends up with and the heap option that
## reaches it. The container has 1 GiB of memory and one CPU.
##
## Usage (from project root, after building the image):
##   deploy/docker/api-service/heap-test.sh [image] [expected default percentage]
##   defaults: lowcoderorg/lowcoder-ce-api-service:latest 50
##   (for the all-in-one image, which sets API_SERVICE_DEFAULT_HEAP_PERCENTAGE=25: lowcoderorg/lowcoder-ce 25)
##
## HEAP_TEST_ENTRYPOINT=<path> mounts that start script over the image's, to try a change before the image is built.
##
## Not covered: supervisord (the start script and the JVM it starts are run directly), a container without a memory
## limit, and _JAVA_OPTIONS.
##

set -uo pipefail

readonly IMAGE="${1:-lowcoderorg/lowcoder-ce-api-service:latest}"
readonly EXPECTED_DEFAULT_PERCENTAGE="${2:-50}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly SCRIPT_DIR

readonly STATUS_PASS="PASS"
readonly STATUS_FAIL="FAIL"

readonly CONTAINER_MEMORY="1g"
readonly CONTAINER_MEMORY_BYTES=$((1024 * 1024 * 1024))
readonly CONTAINER_CPUS="1"
readonly IMAGE_ENTRYPOINT="/lowcoder/api-service/entrypoint.sh"
readonly PROBE_DIR_IN_CONTAINER="/probe"
readonly PROBE_JAR="heap-probe.jar"
readonly PROBE_ARGS_FILE="heap.args"
readonly PROBE_PREFIX="HEAP_PROBE"
readonly FLAG="-XX:MaxRAMPercentage="
# a percentage case passes between (percentage - HEAP_TOLERANCE_PERCENT) % and the percentage of the memory
readonly HEAP_TOLERANCE_PERCENT=5
readonly MIB=$((1024 * 1024))
readonly SECRET_MARKER="heap-test-secret-marker"

PASSED=0
FAILED=0
WORK_DIR=""

cleanup() {
    [[ -n "$WORK_DIR" ]] && rm -rf "$WORK_DIR"
}
trap cleanup EXIT

log() {
    echo "[$(date +%H:%M:%S)] $*"
}

# report <status> <description> [details]
report() {
    local status="$1" description="$2" details="${3:-}"
    if [[ "$status" = "$STATUS_PASS" ]]; then
        PASSED=$((PASSED + 1))
        echo "  [${STATUS_PASS}] ${description}"
    else
        FAILED=$((FAILED + 1))
        echo "  [${STATUS_FAIL}] ${description}"
    fi
    if [[ -n "$details" ]]; then
        echo "$details" | sed 's/^/           | /'
    fi
}

# Compiles the probe inside the image (its JDK), as the invoking user, and lays the directory out so that the start
# script's user (UID 9001) can read it.
build_probe() {
    WORK_DIR="$(mktemp -d)"
    cp "${SCRIPT_DIR}/HeapProbe.java" "$WORK_DIR/"
    echo "${FLAG}30" > "${WORK_DIR}/${PROBE_ARGS_FILE}"
    docker run --rm --user "$(id -u):$(id -g)" --entrypoint /bin/sh -v "${WORK_DIR}:/work" "$IMAGE" -c \
        'cd /work && mkdir classes && javac -d classes HeapProbe.java && jar --create --file '"${PROBE_JAR}"' --main-class HeapProbe -C classes .' \
        || { log "cannot build the probe with the JDK of ${IMAGE}"; exit 2; }
    rm -rf "${WORK_DIR}/classes" "${WORK_DIR}/HeapProbe.java"
    chmod 0755 "$WORK_DIR"
    chmod 0644 "${WORK_DIR}"/*
}

OUTPUT=""
EXIT_CODE=0

# run_case <docker -e arguments...>: runs the start script, leaves its output in OUTPUT and its exit code in EXIT_CODE
run_case() {
    local mounts=() start=(--entrypoint "$IMAGE_ENTRYPOINT") command=()
    if [[ -n "${HEAP_TEST_ENTRYPOINT:-}" ]]; then
        # the image runs its script by its executable bit, which a mounted file may lack
        mounts=(-v "${HEAP_TEST_ENTRYPOINT}:${IMAGE_ENTRYPOINT}:ro")
        start=(--entrypoint /bin/bash)
        command=("$IMAGE_ENTRYPOINT")
    fi
    OUTPUT=$(docker run --rm --memory="$CONTAINER_MEMORY" --cpus="$CONTAINER_CPUS" "${start[@]}" \
        -e "APP_JAR=${PROBE_DIR_IN_CONTAINER}/${PROBE_JAR}" -v "${WORK_DIR}:${PROBE_DIR_IN_CONTAINER}:ro" \
        "${mounts[@]}" "$@" "$IMAGE" "${command[@]}" 2>&1)
    EXIT_CODE=$?
}

max_memory() {
    echo "$OUTPUT" | sed -n "s/^${PROBE_PREFIX} maxMemory=//p" | head -1
}

# arguments of the JVM, one per line, in order
jvm_args() {
    echo "$OUTPUT" | sed -n "s/^${PROBE_PREFIX} arg=//p"
}

# count of JVM arguments starting with the flag
flag_count() {
    jvm_args | grep -c -- "^${FLAG}" || true
}

flag_once() {
    [[ "$(flag_count)" -eq 1 ]]
}

# first_flag <value>: the first MaxRAMPercentage argument is the image's
first_flag_is() {
    local expected="$1"
    [[ "$(jvm_args | grep -- "^${FLAG}" | head -1)" = "${FLAG}${expected}" ]]
}

# last_flag_is <value>
last_flag_is() {
    local expected="$1"
    [[ "$(jvm_args | grep -- "^${FLAG}" | tail -1)" = "${FLAG}${expected}" ]]
}

# heap_within <low percent> <high percent> (of the container memory, bounds in whole percent)
heap_within_percent() {
    local low_percent="$1" high_percent="$2" heap low high
    heap=$(max_memory)
    [[ -n "$heap" ]] || return 1
    low=$((CONTAINER_MEMORY_BYTES * low_percent / 100))
    high=$((CONTAINER_MEMORY_BYTES * high_percent / 100))
    [[ "$heap" -gt "$low" ]] && [[ "$heap" -le "$high" ]]
}

# heap_within_mib <low> <high>
heap_within_mib() {
    local low_mib="$1" high_mib="$2" heap
    heap=$(max_memory)
    [[ -n "$heap" ]] || return 1
    [[ "$heap" -ge $((low_mib * MIB)) ]] && [[ "$heap" -le $((high_mib * MIB)) ]]
}

# check <description> <command...>: passes when the command succeeds; the details are the probe lines of the run
check() {
    local description="$1"
    shift
    if "$@"; then
        report "$STATUS_PASS" "$description"
    else
        report "$STATUS_FAIL" "$description" "exit ${EXIT_CODE}; maxMemory=$(max_memory); output:
$(echo "$OUTPUT" | tail -15)"
    fi
}

exit_code_is() {
    local expected="$1"
    [[ "$EXIT_CODE" -eq "$expected" ]]
}

output_contains() {
    local text="$1"
    echo "$OUTPUT" | grep -qF -- "$text"
}

# the marker may appear only in the probe's own lines (the arguments the JVM got)
secret_is_not_printed() {
    ! echo "$OUTPUT" | grep -v "^${PROBE_PREFIX}" | grep -qF -- "$SECRET_MARKER"
}

has_no_flag() {
    [[ "$(flag_count)" -eq 0 ]]
}

# percentage_case <expected percent>: the flag is first and the only one, and the heap is at that percentage
percentage_case() {
    local percentage="$1"
    check "exactly one ${FLAG} argument" flag_once
    check "the first heap flag is ${FLAG}${percentage}" first_flag_is "$percentage"
    check "the heap is at ${percentage} % of the container memory" heap_within_percent $((percentage - HEAP_TOLERANCE_PERCENT)) "$percentage"
}

log "image: ${IMAGE}, expected default: ${EXPECTED_DEFAULT_PERCENTAGE} %"
build_probe

echo "case: nothing set"
run_case
check "starts" exit_code_is 0
percentage_case "$EXPECTED_DEFAULT_PERCENTAGE"

# a default that differs from the image's, so that an empty override cannot pass by falling back to something else
readonly OTHER_DEFAULT_PERCENTAGE=40
echo "case: LOWCODER_API_SERVICE_HEAP_PERCENTAGE is empty (the image's default applies: ${OTHER_DEFAULT_PERCENTAGE} here)"
run_case -e LOWCODER_API_SERVICE_HEAP_PERCENTAGE= -e "API_SERVICE_DEFAULT_HEAP_PERCENTAGE=${OTHER_DEFAULT_PERCENTAGE}"
check "starts" exit_code_is 0
percentage_case "$OTHER_DEFAULT_PERCENTAGE"

echo "case: LOWCODER_API_SERVICE_HEAP_PERCENTAGE=70"
run_case -e LOWCODER_API_SERVICE_HEAP_PERCENTAGE=70
percentage_case 70

echo "case: LOWCODER_API_SERVICE_HEAP_PERCENTAGE=08 (not read as octal)"
run_case -e LOWCODER_API_SERVICE_HEAP_PERCENTAGE=08
check "the first heap flag is ${FLAG}8" first_flag_is 8

for wrong in abc 0 101; do
    echo "case: LOWCODER_API_SERVICE_HEAP_PERCENTAGE=${wrong}"
    run_case -e "LOWCODER_API_SERVICE_HEAP_PERCENTAGE=${wrong}"
    check "refuses to start" exit_code_is 1
    check "says what is wrong" output_contains "must be a whole number from 1 to 100, not '${wrong}'"
    check "the JVM of the server is not started" has_no_flag
done

echo "case: JAVA_OPTS=-Xmx300m"
run_case -e JAVA_OPTS=-Xmx300m
check "starts" exit_code_is 0
check "no ${FLAG} argument" has_no_flag
check "the heap is 280-300 MiB" heap_within_mib 280 300

echo "case: JAVA_OPTS empty, with a wrong percentage (JAVA_OPTS set keeps the old behaviour)"
run_case -e JAVA_OPTS= -e LOWCODER_API_SERVICE_HEAP_PERCENTAGE=abc
check "starts" exit_code_is 0
check "no ${FLAG} argument" has_no_flag
check "the heap is the JVM default, 20-25 % of the container memory" heap_within_percent 20 25

for option in "JDK_JAVA_OPTIONS=${FLAG}30" "JDK_JAVA_OPTIONS=@${PROBE_DIR_IN_CONTAINER}/${PROBE_ARGS_FILE}" "JAVA_TOOL_OPTIONS=${FLAG}30"; do
    echo "case: ${option}"
    run_case -e "$option"
    check "the image's flag comes first" first_flag_is "$EXPECTED_DEFAULT_PERCENTAGE"
    check "the operator's ${FLAG}30 comes last" last_flag_is 30
    check "the heap is at 30 %" heap_within_percent 25 30
done

for option in "JDK_JAVA_OPTIONS=-Xmx300m" "JAVA_TOOL_OPTIONS=-Xmx300m"; do
    echo "case: ${option}"
    run_case -e "$option"
    check "the heap is 280-300 MiB" heap_within_mib 280 300
done

echo "case: JAVA_TOOL_OPTIONS=-Dlabel=MaxRAMPercentage, percentage 70 (a word of another option is not a heap option)"
run_case -e JAVA_TOOL_OPTIONS=-Dlabel=MaxRAMPercentage -e LOWCODER_API_SERVICE_HEAP_PERCENTAGE=70
check "the heap is at 70 %" heap_within_percent 65 70

echo "case: JAVA_OPTS holds a secret"
run_case -e "JAVA_OPTS=-Dprobe.secret=${SECRET_MARKER}"
check "the JVM got it" output_contains "${PROBE_PREFIX} arg=-Dprobe.secret=${SECRET_MARKER}"
check "no other line prints it" secret_is_not_printed

echo
echo "passed: ${PASSED}, failed: ${FAILED}"
[[ "$FAILED" -eq 0 ]]
