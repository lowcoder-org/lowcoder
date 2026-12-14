/**
 * Copyright 2021 Appsmith Inc.
 * <p>
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 * <p>
 * http://www.apache.org/licenses/LICENSE-2.0
 * <p>
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 * <p>
 */
package org.lowcoder.plugin.redis;

import jakarta.annotation.Nonnull;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.ArrayUtils;
import org.lowcoder.plugin.redis.commands.RedisCommand;
import org.lowcoder.plugin.redis.model.RedisDatasourceConfig;
import org.lowcoder.plugin.redis.model.RedisQueryExecutionContext;
import org.lowcoder.plugin.redis.utils.RedisQueryUtils;
import org.lowcoder.plugin.redis.utils.RedisUriUtils;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.plugin.common.DatasourceQueryEngine;
import org.lowcoder.sdk.plugin.common.QueryExecutionUtils;
import org.lowcoder.sdk.query.QueryVisitorContext;
import org.pf4j.Extension;
import org.pf4j.Plugin;
import org.pf4j.PluginWrapper;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;
import redis.clients.jedis.Jedis;
import redis.clients.jedis.JedisPool;
import redis.clients.jedis.JedisPoolConfig;
import redis.clients.jedis.Protocol;
import redis.clients.jedis.Protocol.Command;
import redis.clients.jedis.exceptions.InvalidURIException;
import redis.clients.jedis.exceptions.JedisException;
import redis.clients.jedis.util.SafeEncoder;

import java.net.URI;
import java.time.Duration;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static com.google.common.collect.Maps.newHashMap;
import static java.util.Objects.isNull;
import static org.lowcoder.plugin.redis.RedisError.REDIS_EXECUTION_ERROR;
import static org.lowcoder.plugin.redis.RedisError.REDIS_URL_ERROR;
import static org.lowcoder.plugin.redis.constants.RedisConstants.*;
import static org.lowcoder.plugin.redis.constants.RedisFieldName.RAW_COMMAND;
import static org.lowcoder.plugin.redis.utils.RedisQueryUtils.convertRedisFormInputToRedisCommand;
import static org.lowcoder.sdk.exception.PluginCommonError.QUERY_ARGUMENT_ERROR;
import static org.lowcoder.sdk.plugin.common.QueryExecutionUtils.getValueSafelyFromFormData;
import static org.lowcoder.sdk.util.MustacheHelper.renderMustacheArrayString;
import static org.lowcoder.sdk.util.MustacheHelper.renderMustacheStringWithoutRemoveSurroundedPar;

public class RedisPlugin extends Plugin {
    public static final int DEFAULT_QUERY_TIMEOUT_SECONDS = 8;
    private static final String CMD_KEY = "cmd";
    private static final String ARGS_KEY = "args";
    private static final String COMMAND_EMPTY_KEY = "COMMAND_EMPTY";
    private static final String INVALID_REDIS_REQUEST_KEY = "INVALID_REDIS_REQUEST";
    /** The reason given for a URI that Jedis refuses as incomplete; Jedis's own message quotes the whole URI, user info included. */
    private static final String INCOMPLETE_URI_REASON = "the URI needs a host and a port";

    public RedisPlugin(PluginWrapper wrapper) {
        super(wrapper);
    }

    @Slf4j
    @Extension
    public static class RedisEngine implements DatasourceQueryEngine<RedisDatasourceConfig, JedisPool, RedisQueryExecutionContext> {

        private final Scheduler scheduler = QueryExecutionUtils.querySharedScheduler();

        @Override
        public Mono<JedisPool> createConnection(RedisDatasourceConfig connectionConfig) {
            return Mono.fromCallable(() -> {
                        final JedisPoolConfig poolConfig = buildPoolConfig();
                        int timeout = (int) Duration.ofSeconds(DEFAULT_QUERY_TIMEOUT_SECONDS).toMillis();
                        URI uri = RedisUriUtils.getURI(connectionConfig);
                        return new JedisPool(poolConfig, uri, timeout);
                    })
                    .subscribeOn(scheduler)
                    .onErrorMap(t -> {
                        // the message of Jedis's InvalidURIException quotes the whole URI (user name and password): neither it nor
                        // the exception, as a cause, is kept
                        if (t instanceof InvalidURIException) {
                            return new PluginException(REDIS_URL_ERROR, "REDIS_URL_ERROR", INCOMPLETE_URI_REASON);
                        }
                        // Jedis refuses a user name without a password with an IllegalArgumentException (before Jedis 8, with an
                        // ArrayIndexOutOfBoundsException); the exact class excludes its subclass NumberFormatException (a bad port).
                        if (connectionConfig.isUsingUri()
                                && (t instanceof ArrayIndexOutOfBoundsException || t.getClass() == IllegalArgumentException.class)) {
                            return new PluginException(REDIS_URL_ERROR, "REDIS_URL_ERROR", t.getMessage());
                        }
                        return t;
                    });
        }

        /**
         * <a href="https://help.aliyun.com/document_detail/98726.html#section-m2c-5kr-zfb">...</a>
         */
        private JedisPoolConfig buildPoolConfig() {
            final JedisPoolConfig poolConfig = new JedisPoolConfig();
            poolConfig.setMaxTotal(JEDIS_POOL_MAX_TOTAL);
            poolConfig.setMaxIdle(JEDIS_POOL_MAX_IDLE);
            poolConfig.setMinIdle(JEDIS_POOL_MIN_IDLE);
            poolConfig.setTestOnBorrow(true);
            poolConfig.setTestOnReturn(true);
            poolConfig.setTestWhileIdle(true);
            poolConfig.setMinEvictableIdleDuration(Duration.ofSeconds(JEDIS_POOL_MIN_EVICTABLE_IDLE_MILLIS));
            poolConfig.setTimeBetweenEvictionRuns(Duration.ofSeconds(JEDIS_POOL_TIME_BETWEEN_EVICTION_RUNS_MILLIS));
            poolConfig.setBlockWhenExhausted(false);
            return poolConfig;
        }

        @Override
        public Mono<Void> destroyConnection(JedisPool jedisPool) {
            // Schedule on elastic thread pool and subscribe immediately.
            return Mono.fromRunnable(() -> {
                try {
                    if (jedisPool != null) {
                        jedisPool.destroy();
                    }
                } catch (JedisException e) {
                    log.error("Error destroying Jedis pool.");
                }
            });
        }

        @Override
        public Mono<DatasourceTestResult> testConnection(RedisDatasourceConfig connectionConfig) {
            return Mono.fromCallable(() ->
                            doCreateConnection(connectionConfig)
                                    .map(jedisPool -> {
                                        Jedis jedis = jedisPool.getResource();
                                        jedis.ping();
                                        jedisPool.destroy();
                                        return DatasourceTestResult.testSuccess();
                                    })
                                    .onErrorResume(error -> {
                                        log.error("test error", error);
                                        return Mono.just(DatasourceTestResult.testFail(error));
                                    }))
                    .timeout(Duration.ofMillis(TEST_TIMEOUT_MILLIS))
                    .flatMap(obj -> obj)
                    .subscribeOn(scheduler);
        }

        @Nonnull
        @Override
        public RedisDatasourceConfig resolveConfig(Map<String, Object> configMap) {
            return RedisDatasourceConfig.buildFrom(configMap);
        }

        @Override
        public Set<String> validateConfig(RedisDatasourceConfig connectionConfig) {
            Set<String> invalids = new HashSet<>();
            String host = connectionConfig.getHost();
            if (StringUtils.equalsIgnoreCase(host, "localhost") || StringUtils.equals(host, "127.0.0.1")) {
                invalids.add("INVALID_HOST");
            }

            if (connectionConfig.isUsingUri()) {
                if (StringUtils.isBlank(connectionConfig.getUri())) {
                    invalids.add("REDIS_URL_EMPTY");
                }
            } else {
                if (StringUtils.isBlank(host)) {
                    invalids.add("HOST_EMPTY_PLZ_CHECK");
                }
                if (isNull(connectionConfig.getPort())) {
                    invalids.add("PORT_EMPTY");
                }
            }
            return invalids;
        }

        @Override
        public RedisQueryExecutionContext buildQueryExecutionContext(RedisDatasourceConfig datasourceConfig, Map<String, Object> queryConfig,
                Map<String, Object> requestParams, QueryVisitorContext queryVisitorContext) {

            queryConfig = newHashMap(queryConfig);
            Protocol.Command protocolCommand;
            String[] args;

            if (RedisQueryUtils.isRawCommand(queryConfig)) {
                String rawCommandString = getValueSafelyFromFormData(queryConfig, RAW_COMMAND, String.class);
                String renderedCommandString = renderMustacheStringWithoutRemoveSurroundedPar(rawCommandString, requestParams);
                Map<String, Object> cmdAndArgs = getCommandAndArgs(renderedCommandString.trim());
                protocolCommand = rawProtocolCommand((String) cmdAndArgs.get(CMD_KEY));
                args = (String[]) cmdAndArgs.get(ARGS_KEY);
            } else {
                RedisCommand redisCommand = convertRedisFormInputToRedisCommand(queryConfig);
                protocolCommand = redisCommand.getProtocolCommand();
                // this method will remove quotes around {{}}
                args = renderMustacheArrayString(redisCommand.getArgs(), requestParams);
            }

            if (isNull(protocolCommand)) {
                throw new PluginException(QUERY_ARGUMENT_ERROR, COMMAND_EMPTY_KEY);
            }

            return RedisQueryExecutionContext.builder()
                    .protocolCommand(protocolCommand)
                    .args(args)
                    .build();
        }


        @Override
        public Mono<QueryExecutionResult> executeQuery(JedisPool jedisPool, RedisQueryExecutionContext context) {
            Command protocolCommand = context.getProtocolCommand();
            String[] args = context.getArgs();
            return Mono.fromCallable(() -> {
                        try (Jedis jedis = jedisPool.getResource()) {
                            Object commandOutput;
                            if (ArrayUtils.isNotEmpty(args)) {
                                commandOutput = jedis.sendCommand(protocolCommand, args);
                            } else {
                                commandOutput = jedis.sendCommand(protocolCommand);
                            }
                            return QueryExecutionResult.success(processCommandOutput(commandOutput));
                        }
                    })
                    .onErrorResume(error -> {
                        log.error("redis execute error", error);
                        return Mono.just(QueryExecutionResult.error(REDIS_EXECUTION_ERROR, "REDIS_EXECUTION_ERROR", error));
                    })
                    .subscribeOn(scheduler);
        }

        private static Map<String, Object> getCommandAndArgs(String query) {
            /*
              - This regex matches either a whole word, or anything inside double quotes. If something is inside
              single quotes then it gets matched like a whole word
              - e.g. if the query string is: set key 'test match' "my val" '{"a":"b"}', then the regex matches the following:
              (1) set
              (2) key
              (3) 'test match'
              (4) "my val"
              (5) '{"a":"b"}'
              Please note that the above example string is not a valid redis cmd and is only mentioned here for info.
             */
            String redisCmdRegex = "\"[^\"]+\"|'[^']+'|\\S+";
            Pattern pattern = Pattern.compile(redisCmdRegex);
            Matcher matcher = pattern.matcher(query);
            Map<String, Object> cmdAndArgs = new HashMap<>();
            List<String> args = new ArrayList<>();
            while (matcher.find()) {
                if (!cmdAndArgs.containsKey(CMD_KEY)) {
                    cmdAndArgs.put(CMD_KEY, matcher.group().toUpperCase(Locale.ROOT)); // BF-122: not the default locale
                } else {
                    String arg = matcher.group();
                    // a lone quote both starts and ends with a quote, but encloses nothing
                    if (arg.length() > 1 && arg.startsWith("\"") && arg.endsWith("\"")) {
                        arg = arg.substring(1, arg.length() - 1);
                    }
                    args.add(arg);
                }
            }

            if (args.size() > 0) {
                cmdAndArgs.put(ARGS_KEY, args.toArray(new String[0]));
            }

            return cmdAndArgs;
        }

        /**
         * The protocol command a raw query names (BF-121: a blank command failed with the NullPointerException and an unknown
         * one with the IllegalArgumentException of {@code Protocol.Command.valueOf}). {@code null}, which
         * {@link #getCommandAndArgs} leaves for a blank query, is QUERY_ARGUMENT_ERROR / COMMAND_EMPTY; a word that is no
         * Jedis protocol command is QUERY_ARGUMENT_ERROR / INVALID_REDIS_REQUEST naming it, as the form's dispatch does.
         * Limits: the word is checked against Jedis' {@link Protocol.Command} only; whether the server knows or allows the
         * command is decided when it runs.
         */
        static Protocol.Command rawProtocolCommand(String command) {
            if (command == null) {
                throw new PluginException(QUERY_ARGUMENT_ERROR, COMMAND_EMPTY_KEY);
            }
            try {
                return Protocol.Command.valueOf(command);
            } catch (IllegalArgumentException e) {
                throw new PluginException(QUERY_ARGUMENT_ERROR, INVALID_REDIS_REQUEST_KEY, command);
            }
        }

        // This will be updated as we encounter different outputs.
        @SuppressWarnings("unchecked")
        private Object processCommandOutput(Object commandOutput) {
            if (commandOutput == null) {
                return null;
            }
            if (commandOutput instanceof byte[]) {
                return SafeEncoder.encode((byte[]) commandOutput);
            }
            if (commandOutput instanceof List) {
                List<byte[]> commandList = (List<byte[]>) commandOutput;
                return commandList.stream()
                        .map(s -> {
                            if (isNull(s)) {
                                return null;
                            } else {
                                return SafeEncoder.encode(s);
                            }
                        })
                        .collect(Collectors.toList());
            }
            return String.valueOf(commandOutput);
        }

    }


}
