package org.lowcoder.domain.plugin.client;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.domain.encryption.EncryptionServiceImpl;
import org.lowcoder.domain.plugin.client.dto.GetPluginDynamicConfigRequestDTO;
import org.lowcoder.infra.js.NodeServerHelper;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfigHelper;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.netty.http.client.HttpClient;
import reactor.netty.resources.ConnectionProvider;

/**
 * The datasource config that {@link DatasourcePluginClient} sends to node-service on a SUCCESSFUL request does not reach the
 * log: Spring's JSON encoder formats a value it is handed (a {@code Map}, a DTO) into a DEBUG line, so the client writes the
 * body itself and hands the codec bytes. The three sends that carry a config are covered, with node-service encryption off
 * (the encrypted body is already ciphertext bytes). The capture is proved live by a control: the same map handed to the same
 * client's WebClient as a value is logged with the marker. Limits: the logger set is {@code org.springframework} at TRACE and
 * every logger's events are captured; the node service is a recording stand-in.
 */
class DatasourcePluginClientPayloadLogTest {

    private static final String TAG = "[DatasourcePluginClientPayloadLogTest] ";
    private static final String CONFIG_MARKER = "PAYLOAD-LOG-MARK-db-password";
    private static final String PLUGIN = "payloadPlugin";
    private static final String BASE_PATH = "/node-service/api/";
    private static final String RUN_PATH = BASE_PATH + "runPluginQuery";
    private static final String VALIDATE_PATH = BASE_PATH + "validatePluginDataSourceConfig";
    private static final String DYNAMIC_PATH = BASE_PATH + "getPluginDynamicConfig";
    private static final int OK = 200;
    private static final Duration TIMEOUT = Duration.ofSeconds(60);
    /** TRACE, not DEBUG: below TRACE Spring's encoder cuts the logged value at 100 characters, which could cut the marker off. */
    private static final String LOGGER_PREFIX_TO_TRACE = "org.springframework";

    private final Logger rootLogger = (Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
    private final Logger springLogger = (Logger) LoggerFactory.getLogger(LOGGER_PREFIX_TO_TRACE);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private Level springLevel;
    private RecordingHttpServer server;
    private ConnectionProvider pool;

    @BeforeEach
    void setUp() {
        server = RecordingHttpServer.start(Map.of(
                RUN_PATH, json("{\"result\": \"ok\"}"),
                VALIDATE_PATH, json("{\"success\": true}"),
                DYNAMIC_PATH, json("[]")));
        pool = ConnectionProvider.create("datasource-plugin-client-payload-log-test-" + System.nanoTime());
        springLevel = springLogger.getLevel();
        springLogger.setLevel(Level.TRACE);
        logs.start();
        rootLogger.addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        rootLogger.detachAppender(logs);
        logs.stop();
        springLogger.setLevel(springLevel);
        pool.dispose();
        server.close();
    }

    private static Response json(String body) {
        return new Response(OK, Map.of(RecordingHttpServer.CONTENT_TYPE, List.of(MediaType.APPLICATION_JSON_VALUE)),
                body.getBytes(StandardCharsets.UTF_8));
    }

    private WebClient webClient() {
        return DatasourcePluginClient.nodeServiceWebClient(new ReactorClientHttpConnector(HttpClient.create(pool)));
    }

    private DatasourcePluginClient client() {
        CommonConfig commonConfig = new CommonConfig();
        commonConfig.getJsExecutor().setHost(server.baseUrl());
        commonConfig.getJsExecutor().setPassword("");
        commonConfig.getJsExecutor().setSalt("");
        CommonConfigHelper commonConfigHelper = new CommonConfigHelper(commonConfig, new ConfigCenterForTest());
        NodeServerHelper nodeServerHelper = new NodeServerHelper();
        ReflectionTestUtils.setField(nodeServerHelper, "commonConfigHelper", commonConfigHelper);
        EncryptionService encryption = new EncryptionServiceImpl(commonConfig);
        return new DatasourcePluginClient(commonConfigHelper, commonConfig, nodeServerHelper, encryption, webClient());
    }

    private static Map<String, Object> config() {
        return Map.of("password", CONFIG_MARKER);
    }

    private String loggedText() {
        StringBuilder text = new StringBuilder();
        logs.list.forEach(event -> text.append(event.getLoggerName()).append(' ').append(event.getLevel()).append(' ')
                .append(event.getFormattedMessage()).append('\n'));
        System.out.println(TAG + logs.list.size() + " events captured");
        return text.toString();
    }

    private void assertNodeServiceReceivedTheConfig(String path) {
        assertThat(server.requests()).filteredOn(request -> request.pathAndQuery().startsWith(path))
                .as("requests to " + path).hasSize(1)
                .allSatisfy(request -> {
                    assertThat(request.bodyText()).contains(CONFIG_MARKER);
                    assertThat(request.header("Content-Type")).singleElement().asString().startsWith(MediaType.APPLICATION_JSON_VALUE);
                });
    }

    /** Proves the capture sees the encoder: the config map handed to the WebClient as a value is logged at DEBUG, marker included. */
    @Test
    void control_aMapHandedToTheWebClientIsLoggedByTheEncoder() {
        webClient().post().uri(server.baseUrl() + RUN_PATH).bodyValue(Map.of("dataSourceConfig", config()))
                .retrieve().toBodilessEntity().block(TIMEOUT);

        assertThat(loggedText()).as("the capture sees the JSON encoder's value line").contains(CONFIG_MARKER);
    }

    @Test
    void executeQueryDoesNotLogTheConfigOfASuccessfulSend() {
        client().executeQuery(PLUGIN, Map.of("query", "run"), List.of(), config()).block(TIMEOUT);

        assertNodeServiceReceivedTheConfig(RUN_PATH);
        assertThat(loggedText()).doesNotContain(CONFIG_MARKER);
    }

    @Test
    void testDoesNotLogTheConfigOfASuccessfulSend() {
        DatasourceTestResult result = client().test(PLUGIN, config()).block(TIMEOUT);

        assertThat(result).isNotNull();
        assertThat(result.isSuccess()).isTrue();
        assertNodeServiceReceivedTheConfig(VALIDATE_PATH);
        assertThat(loggedText()).doesNotContain(CONFIG_MARKER);
    }

    @Test
    void getPluginDynamicConfigDoesNotLogTheConfigOfASuccessfulSend() {
        GetPluginDynamicConfigRequestDTO request = GetPluginDynamicConfigRequestDTO.builder()
                .dataSourceId("ds-1").pluginName(PLUGIN).path("p").dataSourceConfig(config()).build();

        client().getPluginDynamicConfig(List.of(request)).block(TIMEOUT);

        assertNodeServiceReceivedTheConfig(DYNAMIC_PATH);
        assertThat(loggedText()).doesNotContain(CONFIG_MARKER);
    }
}
