package org.lowcoder.domain.plugin.client;
import tools.jackson.databind.json.JsonMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.collections4.MapUtils;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.domain.plugin.client.dto.DatasourcePluginDefinition;
import org.lowcoder.domain.plugin.client.dto.GetPluginDynamicConfigRequestDTO;
import org.lowcoder.infra.js.NodeServerClient;
import org.lowcoder.infra.js.NodeServerHelper;
import org.lowcoder.infra.util.LogUtils;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfigHelper;
import org.lowcoder.sdk.exception.ServerException;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.webclient.JacksonClientCodecs;
import org.lowcoder.sdk.webclient.RequestBodyReleasingFilter;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.core.codec.Hints;
import org.springframework.http.client.reactive.ClientHttpConnector;
import org.springframework.http.ReactiveHttpOutputMessage;
import org.springframework.http.codec.HttpMessageWriter;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.BodyInserter;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.ExchangeStrategies;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CodingErrorAction;
import java.net.URI;
import java.time.Duration;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.lowcoder.sdk.constants.GlobalContext.REQUEST;

import tools.jackson.core.JacksonException;
import tools.jackson.core.util.ByteArrayBuilder;
import tools.jackson.databind.ObjectMapper;

@Slf4j
@Component
public class DatasourcePluginClient implements NodeServerClient {

    private static final ExchangeStrategies EXCHANGE_STRATEGIES = ExchangeStrategies
            .builder()
            .codecs(configurer -> {
                JacksonClientCodecs.apply(configurer);
                configurer.defaultCodecs().maxInMemorySize(-1);
            })
            .build();

    /** The client of production: the default connector, so the pool shared by the process's default WebClients. */
    private static final WebClient WEB_CLIENT = nodeServiceWebClient(null);

    private final CommonConfigHelper commonConfigHelper;
    private final CommonConfig commonConfig;
    private final NodeServerHelper nodeServerHelper;
    private final EncryptionService encryptionService;
    private final WebClient webClient;

    @Autowired
    public DatasourcePluginClient(CommonConfigHelper commonConfigHelper, CommonConfig commonConfig,
            NodeServerHelper nodeServerHelper, EncryptionService encryptionService) {
        this(commonConfigHelper, commonConfig, nodeServerHelper, encryptionService, WEB_CLIENT);
    }

    /** For tests that need the client's own connection pool (see {@link #nodeServiceWebClient}). */
    DatasourcePluginClient(CommonConfigHelper commonConfigHelper, CommonConfig commonConfig,
            NodeServerHelper nodeServerHelper, EncryptionService encryptionService, WebClient webClient) {
        this.commonConfigHelper = commonConfigHelper;
        this.commonConfig = commonConfig;
        this.nodeServerHelper = nodeServerHelper;
        this.encryptionService = encryptionService;
        this.webClient = webClient;
    }

    /**
     * The WebClient of every call to node-service: the exchange strategies of this class and the
     * {@link RequestBodyReleasingFilter}. A {@code null} {@code connector} keeps the default one (and its shared pool).
     */
    static WebClient nodeServiceWebClient(ClientHttpConnector connector) {
        WebClient.Builder builder = WebClient.builder()
                .exchangeStrategies(EXCHANGE_STRATEGIES)
                .filter(RequestBodyReleasingFilter.INSTANCE);
        if (connector != null) {
            builder.clientConnector(connector);
        }
        return builder.build();
    }

    private static final String ENCRYPTION_ERROR = "Encryption error";
    private static final String NODE_SERVICE_URI_FAILED_LOG = "building the node-service query address failed";
    private static final String WRITING_FAILED_LOG = "writing the node-service query failed";
    private static final String ENCRYPTING_FAILED_LOG = "encrypting the node-service query failed";
    /** The exception of these failures may quote the request body (the datasource config) or the host, so only its class is logged. */
    private static final String FAILURE_CLASS_SUFFIX = ": {}";
    private static final String ENCRYPTED_HEADER = "X-Encrypted";
    /** What node-service parses an encrypted body as: the hex text, in the content type the string codec used to send. */
    private static final MediaType ENCRYPTED_BODY_TYPE = new MediaType(MediaType.TEXT_PLAIN, UTF_8);
    private static final String PLUGINS_PATH = "plugins";
    private static final String RUN_PLUGIN_QUERY = "runPluginQuery";
    private static final String VALIDATE_PLUGIN_DATA_SOURCE_CONFIG = "validatePluginDataSourceConfig";
    private static final String GET_PLUGIN_DYNAMIC_CONFIG = "getPluginDynamicConfig";

    private static final ObjectMapper OBJECT_MAPPER = JsonMapper.builderWithJackson2Defaults().build();

    public Mono<List<Object>> getPluginDynamicConfigSafely(List<GetPluginDynamicConfigRequestDTO> getPluginDynamicConfigRequestDTOS) {
        return getPluginDynamicConfig(getPluginDynamicConfigRequestDTOS)
                .onErrorResume(throwable -> {
                    log.error("request /getPluginDynamicConfig error.", throwable);
                    return Mono.just(Collections.emptyList());
                })
                .defaultIfEmpty(Collections.emptyList());
    }

    public Mono<List<Object>> getPluginDynamicConfig(List<GetPluginDynamicConfigRequestDTO> getPluginDynamicConfigRequestDTOS) {
        if (CollectionUtils.isEmpty(getPluginDynamicConfigRequestDTOS)) {
            return Mono.just(Collections.emptyList());
        }
        return getAcceptLanguage()
                .flatMap(language -> webClient
                        .post()
                        .uri(nodeServerHelper.createUri(GET_PLUGIN_DYNAMIC_CONFIG))
                        .header(HttpHeaders.ACCEPT_LANGUAGE, language)
                        .body(withoutPayloadLogging(getPluginDynamicConfigRequestDTOS))
                        .<List<Object>> exchangeToMono(response -> {
                            if (response.statusCode().is2xxSuccessful()) {
                                return response.bodyToMono(new ParameterizedTypeReference<>() {
                                });
                            }
                            log.error("request /getPluginDynamicConfig error.{},{}", describeRequests(getPluginDynamicConfigRequestDTOS), response.statusCode().value());
                            return Mono.error(new ServerException("get dynamic config error"));
                        })
                        .timeout(Duration.ofSeconds(10))
                );
    }

    /**
     * What identifies each request in a log line: data source id, plugin name and path, each on one line. Never the
     * data source configuration, which holds the credentials the user typed.
     */
    private static String describeRequests(List<GetPluginDynamicConfigRequestDTO> requests) {
        return requests.stream()
                .map(request -> "[dataSourceId=" + LogUtils.neutralize(request.getDataSourceId())
                        + ", pluginName=" + LogUtils.neutralize(request.getPluginName())
                        + ", path=" + LogUtils.neutralize(request.getPath()) + "]")
                .collect(Collectors.joining(", "));
    }

    public Mono<DatasourcePluginDefinition> getDatasourcePluginDefinition(String type) {
        return getDatasourcePluginDefinitions()
                .filter(datasourcePluginDefinition -> datasourcePluginDefinition.getId().equals(type))
                .next();
    }

    public Flux<DatasourcePluginDefinition> getDatasourcePluginDefinitions() {
        if (StringUtils.isBlank(commonConfigHelper.getHost())) {
            return Flux.empty();
        }
        return getAcceptLanguage()
                .flatMap(language -> webClient
                        .get()
                        .uri(nodeServerHelper.createUri(PLUGINS_PATH))
                        .header(HttpHeaders.ACCEPT_LANGUAGE, language)
                        .exchangeToMono(response -> {
                            if (response.statusCode().is2xxSuccessful()) {
                                return response.bodyToMono(new ParameterizedTypeReference<List<DatasourcePluginDefinition>>() {
                                });
                            }
                            log.error("request /plugins error.{}", response.statusCode().value());
                            return Mono.just(Collections.emptyList());
                        })
                        .timeout(Duration.ofSeconds(10))
                )
                .onErrorResume(throwable -> {
                    log.error("request /plugins error", throwable);
                    return Mono.just(Collections.emptyList());
                })
                .defaultIfEmpty(Collections.emptyList())
                .flatMapIterable(Function.identity());
    }

    @SuppressWarnings("unchecked")
    public Mono<QueryExecutionResult> executeQuery(String pluginName, Object queryDsl, List<Map<String, Object>> context, Object datasourceConfig) {
        return getAcceptLanguage()
                .flatMap(language -> {
                    Map<String, Object> body = Map.of(
                            "pluginName", pluginName,
                            "dsl", queryDsl,
                            "context", context,
                            "dataSourceConfig", datasourceConfig
                    );
                    boolean encryptionEnabled = !(commonConfig.getJsExecutor().getPassword().isEmpty() || commonConfig.getJsExecutor().getSalt().isEmpty());
                    URI uri;
                    try {
                        uri = nodeServerHelper.createUri(RUN_PLUGIN_QUERY);
                    } catch (RuntimeException e) {
                        // a malformed node-service host has always been answered like this
                        log.error(NODE_SERVICE_URI_FAILED_LOG + FAILURE_CLASS_SUFFIX, e.getClass().getName());
                        return Mono.error(new ServerException(ENCRYPTION_ERROR));
                    }
                    WebClient.RequestBodySpec requestSpec = webClient
                            .post()
                            .uri(uri)
                            .header(HttpHeaders.ACCEPT_LANGUAGE, language);
                    Object payload = body;
                    if (encryptionEnabled) {
                        try {
                            payload = encryptionService.encryptBytesForNodeServer(nodeServiceJson(body));
                        } catch (JacksonException | IOException e) {
                            log.error(WRITING_FAILED_LOG + FAILURE_CLASS_SUFFIX, e.getClass().getName());
                            return Mono.error(new ServerException(ENCRYPTION_ERROR));
                        } catch (IllegalArgumentException | IllegalStateException e) {
                            log.error(ENCRYPTING_FAILED_LOG + FAILURE_CLASS_SUFFIX, e.getClass().getName());
                            return Mono.error(new ServerException(ENCRYPTION_ERROR));
                        }
                        requestSpec = requestSpec.header(ENCRYPTED_HEADER, "true").contentType(ENCRYPTED_BODY_TYPE);
                    }

                    return requestSpec
                            .body(withoutPayloadLogging(payload))
                            .exchangeToMono(response -> {
                                if (response.statusCode().is2xxSuccessful()) {
                                    return response.bodyToMono(Map.class)
                                            .map(map -> map.get("result"))
                                            .map(QueryExecutionResult::success);
                                }
                                return response.bodyToMono(Map.class)
                                        .map(map -> MapUtils.getString(map, "message"))
                                        .map(QueryExecutionResult::errorWithMessage);
                            });
                });
    }

    /**
     * The JSON of {@code body} as the UTF-8 bytes {@code writeValueAsString(body).getBytes(UTF_8)} gives, written without
     * the intermediate string. Not {@code writeValueAsBytes}: that escapes a surrogate pair as two UTF-16 escapes
     * instead of writing the character, and writes a lone surrogate where the string path fails. A lone surrogate fails
     * here too (the encoder reports malformed input), as a {@link JacksonException}.
     */
    static byte[] nodeServiceJson(Object body) throws IOException {
        ByteArrayBuilder bytes = new ByteArrayBuilder();
        CharsetEncoder encoder = UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
        Writer writer = new OutputStreamWriter(bytes, encoder);
        try (writer) {
            OBJECT_MAPPER.writeValue(writer, body);
        }
        return bytes.getClearAndRelease();
    }

    @SuppressWarnings("unchecked")
    public Mono<DatasourceTestResult> test(String pluginName, Object datasourceConfig) {
        return getAcceptLanguage()
                .flatMap(language -> webClient
                        .post()
                        .uri(nodeServerHelper.createUri(VALIDATE_PLUGIN_DATA_SOURCE_CONFIG))
                        .header(HttpHeaders.ACCEPT_LANGUAGE, language)
                        .body(withoutPayloadLogging(Map.of("pluginName", pluginName, "dataSourceConfig", datasourceConfig)))
                        .exchangeToMono(response -> {
                            if (response.statusCode().is2xxSuccessful()) {
                                return response.bodyToMono(Map.class)
                                        .map(map -> {
                                            if (MapUtils.getBoolean(map, "success", false)) {
                                                return DatasourceTestResult.testSuccess();
                                            }
                                            return DatasourceTestResult.testFail(MapUtils.getString(map, "message", ""));
                                        });
                            }
                            return response.bodyToMono(Map.class)
                                    .map(map -> DatasourceTestResult.testFail(MapUtils.getString(map, "message", "")));
                        }));
    }

    /**
     * {@code BodyInserters.fromValue(body)} with Spring's logging of the encoded value suppressed: the JSON encoder formats the
     * whole value it is handed (the datasource config, with its credentials) into a DEBUG line, on a successful send too. The
     * value is still encoded by the same codec, in the same way and on the same thread. Limit: only the encoder's own value line is
     * suppressed; the {@code ExchangeFunctions} DEBUG lines (method, address, status) are not.
     */
    private static BodyInserter<Object, ReactiveHttpOutputMessage> withoutPayloadLogging(Object body) {
        BodyInserter<Object, ReactiveHttpOutputMessage> inserter = BodyInserters.fromValue(body);
        return (outputMessage, context) -> inserter.insert(outputMessage, new BodyInserter.Context() {
            @Override
            public List<HttpMessageWriter<?>> messageWriters() {
                return context.messageWriters();
            }

            @Override
            public Optional<ServerHttpRequest> serverRequest() {
                return context.serverRequest();
            }

            @Override
            public Map<String, Object> hints() {
                Map<String, Object> hints = new HashMap<>(context.hints());
                hints.put(Hints.SUPPRESS_LOGGING_HINT, Boolean.TRUE);
                return hints;
            }
        });
    }

    private Mono<String> getAcceptLanguage() {
        return Mono.deferContextual(contextView -> contextView.<ServerHttpRequest> getOrEmpty(REQUEST)
                .map(request -> request.getHeaders().getFirst(HttpHeaders.ACCEPT_LANGUAGE))
                .map(Mono::just)
                .orElse(Mono.just("")));
    }
}
