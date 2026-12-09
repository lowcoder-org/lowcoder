package org.lowcoder.domain.plugin.client;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.domain.encryption.EncryptionServiceImpl;
import org.lowcoder.infra.js.NodeServerHelper;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfigHelper;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.contract.CollectionProbe;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.test.util.ReflectionTestUtils;
import reactor.netty.http.client.HttpClient;
import reactor.netty.resources.ConnectionProvider;

/**
 * What the forward of {@code runPluginQuery} to node-service leaves behind (P1 of the upload-memory plans): the pool of
 * the client must not keep the request body after the exchange, plain or encrypted.
 *
 * <p>Every client gets its own {@link ConnectionProvider} through the package-private constructor, so its first request
 * creates a new pool whatever other tests ran in the JVM, with the production filter and exchange strategies. Limits:
 * the node service is a recording stand-in answering a fixed body; the retention is judged through weak references, so
 * a result is only trusted when the control object of {@link CollectionProbe} was collected.
 */
class DatasourcePluginClientForwardTest {

    static final String LOG = "[DatasourcePluginClientForwardTest] ";
    static final String RUN_PATH = "/node-service/api/runPluginQuery";
    static final String JSON = "application/json";
    static final String PLUGIN = "forwardPlugin";
    static final String NODE_PASSWORD = "nodePassword";
    static final String NODE_SALT = "nodeSalt";
    static final String POOL_NAME_PREFIX = "datasource-plugin-client-forward-test-";
    static final int OK = 200;
    /** Characters of the parameter whose retention is checked: large enough that a kept copy is not a rounding error. */
    static final int RETENTION_PARAM_CHARS = 1_000_000;
    static final int ENCRYPTED_PAYLOAD_CONTROL_BYTES = 1_000_000;
    static final Duration TIMEOUT = Duration.ofSeconds(60);

    private RecordingHttpServer server;
    private ConnectionProvider pool;

    @BeforeEach
    void setUp() {
        server = RecordingHttpServer.start(Map.of(RUN_PATH, new Response(OK,
                Map.of(RecordingHttpServer.CONTENT_TYPE, List.of(JSON)), "{\"result\": \"ok\"}".getBytes(StandardCharsets.UTF_8))));
        pool = ConnectionProvider.create(POOL_NAME_PREFIX + System.nanoTime());
    }

    @AfterEach
    void tearDown() {
        pool.dispose();
        server.close();
    }

    /** A client of {@link #server} with its own pool; {@code encrypted}: with the node-service key, so bodies are encrypted. */
    private DatasourcePluginClient client(boolean encrypted, EncryptionService encryption) {
        CommonConfig commonConfig = commonConfig(encrypted);
        CommonConfigHelper commonConfigHelper = new CommonConfigHelper(commonConfig, new ConfigCenterForTest());
        NodeServerHelper nodeServerHelper = new NodeServerHelper();
        ReflectionTestUtils.setField(nodeServerHelper, "commonConfigHelper", commonConfigHelper);
        EncryptionService service = encryption == null ? new EncryptionServiceImpl(commonConfig) : encryption;
        return new DatasourcePluginClient(commonConfigHelper, commonConfig, nodeServerHelper, service,
                DatasourcePluginClient.nodeServiceWebClient(new ReactorClientHttpConnector(HttpClient.create(pool))));
    }

    private CommonConfig commonConfig(boolean encrypted) {
        CommonConfig commonConfig = new CommonConfig();
        commonConfig.getJsExecutor().setHost(server.baseUrl());
        commonConfig.getJsExecutor().setPassword(encrypted ? NODE_PASSWORD : "");
        commonConfig.getJsExecutor().setSalt(encrypted ? NODE_SALT : "");
        return commonConfig;
    }

    /** Runs one query whose only context value is a fresh string of {@code chars} characters; answers a weak reference to it. */
    private static WeakReference<String> runQueryWithParameter(DatasourcePluginClient client, int chars) {
        String parameter = "x".repeat(chars);
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("key", "file");
        entry.put("value", parameter);
        client.executeQuery(PLUGIN, Map.of("query", "run"), List.of(entry), Map.of()).block(TIMEOUT);
        return new WeakReference<>(parameter);
    }

    @Test
    void aPlainQueryIsNotKeptByThePool() throws InterruptedException {
        WeakReference<String> parameter = runQueryWithParameter(client(false, null), RETENTION_PARAM_CHARS);
        WeakReference<byte[]> control = CollectionProbe.unreferencedControl(RETENTION_PARAM_CHARS);

        boolean collected = CollectionProbe.awaitCollected(parameter, control);

        System.out.println(LOG + "plain: parameter of " + RETENTION_PARAM_CHARS + " chars collected=" + collected);
        assertThat(collected).as("the parameter of a plain query is collected").isTrue();
    }

    /** The real service, keeping a weak reference to what it hands out for node-service, which the request then carries. */
    static final class RecordingEncryptionService extends EncryptionServiceImpl {

        final AtomicReference<WeakReference<Object>> lastPayload = new AtomicReference<>();

        RecordingEncryptionService(CommonConfig commonConfig) {
            super(commonConfig);
        }

        @Override
        public String encryptStringForNodeServer(String plaintext) {
            String encrypted = super.encryptStringForNodeServer(plaintext);
            lastPayload.set(new WeakReference<>(encrypted));
            return encrypted;
        }
    }

    @Test
    void anEncryptedQueryIsNotKeptByThePool() throws InterruptedException {
        RecordingEncryptionService encryption = new RecordingEncryptionService(commonConfig(true));
        WeakReference<String> parameter = runQueryWithParameter(client(true, encryption), RETENTION_PARAM_CHARS);
        WeakReference<Object> payload = encryption.lastPayload.get();
        WeakReference<byte[]> control = CollectionProbe.unreferencedControl(ENCRYPTED_PAYLOAD_CONTROL_BYTES);

        boolean parameterCollected = CollectionProbe.awaitCollected(parameter, control);
        boolean payloadCollected = CollectionProbe.awaitCollected(payload, control);

        System.out.println(LOG + "encrypted: parameter collected=" + parameterCollected + ", encrypted payload collected=" + payloadCollected);
        assertThat(parameterCollected).as("the parameter of an encrypted query is collected").isTrue();
        assertThat(payloadCollected).as("the encrypted payload is collected").isTrue();
    }
}
