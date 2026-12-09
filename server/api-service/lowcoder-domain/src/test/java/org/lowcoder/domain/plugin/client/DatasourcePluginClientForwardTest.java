package org.lowcoder.domain.plugin.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.math.BigDecimal;
import java.security.GeneralSecurityException;
import java.security.spec.KeySpec;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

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
import org.lowcoder.sdk.contract.RecordingHttpServer.Request;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.lowcoder.sdk.exception.ServerException;
import org.springframework.core.codec.CodecException;
import org.springframework.core.codec.EncodingException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;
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
    static final String ENCRYPTION_ERROR = "Encryption error";
    static final String ENCRYPTED_HEADER = "X-Encrypted";
    static final String ENCRYPTED_CONTENT_TYPE = "text/plain;charset=UTF-8";
    /** What node-service's {@code encryption.ts} uses: AES-256-CBC, key from PBKDF2-HmacSHA1 with 1024 iterations. */
    static final String KEY_ALGORITHM = "PBKDF2WithHmacSHA1";
    static final String CIPHER_TRANSFORMATION = "AES/CBC/PKCS5Padding";
    static final String CIPHER_KEY_TYPE = "AES";
    static final int PBKDF2_ITERATIONS = 1024;
    static final int KEY_BITS = 256;
    static final int IV_BYTES = 16;
    /** Characters of the parameter in the allocation tests; bytes of the same size in Latin-1. */
    static final int ALLOCATION_PARAM_CHARS = 20_000_000;
    static final int WARM_UP_PARAM_CHARS = 1_000;
    static final double ENCRYPTED_ALLOCATION_LIMIT_IN_PARAMS = 10;
    static final double PLAIN_ALLOCATION_LIMIT_IN_PARAMS = 2;
    static final Duration FIRST_CALL_TIMEOUT = Duration.ofSeconds(120);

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
        /** When set, thrown instead of encrypting. */
        RuntimeException failWith;

        RecordingEncryptionService(CommonConfig commonConfig) {
            super(commonConfig);
        }

        @Override
        public byte[] encryptBytesForNodeServer(byte[] plaintext) {
            if (failWith != null) {
                throw failWith;
            }
            byte[] encrypted = super.encryptBytesForNodeServer(plaintext);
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

    // ---------------------------------------------------------------- the bytes node-service receives

    /** A body with every kind of value the forward carries: ASCII Base64, Latin-2, emoji, CJK, NUL, markup, time and decimals. */
    private static Map<String, Object> representativeDsl() {
        Map<String, Object> nested = new LinkedHashMap<>();
        nested.put("list", List.of(1, "two", List.of(3.5)));
        nested.put("empty", Map.of());
        Map<String, Object> dsl = new LinkedHashMap<>();
        dsl.put("base64", java.util.Base64.getEncoder().encodeToString("file bytes ÿ\u0000".getBytes(StandardCharsets.ISO_8859_1)));
        dsl.put("latin2", "žluť \"db\"");
        dsl.put("emoji", "horse 🐎 and 中文");
        dsl.put("nul", "a\u0000b");
        dsl.put("markup", "</script><b>&amp;</b>");
        dsl.put("at", Instant.parse("2026-01-02T03:04:05.678Z"));
        dsl.put("ratio", new BigDecimal("1.50"));
        dsl.put("nested", nested);
        return dsl;
    }

    private static List<Map<String, Object>> contextWith(Object value) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("key", "file");
        entry.put("value", value);
        return List.of(entry);
    }

    /** The decryption of node-service's {@code encryption.ts}: hex of IV followed by the ciphertext, key from the salt's UTF-8 bytes. */
    static byte[] decryptLikeNodeService(byte[] hexBody) throws GeneralSecurityException {
        byte[] encrypted = HexFormat.of().parseHex(new String(hexBody, StandardCharsets.US_ASCII));
        KeySpec spec = new PBEKeySpec(NODE_PASSWORD.toCharArray(), NODE_SALT.getBytes(StandardCharsets.UTF_8), PBKDF2_ITERATIONS, KEY_BITS);
        byte[] key = SecretKeyFactory.getInstance(KEY_ALGORITHM).generateSecret(spec).getEncoded();
        Cipher cipher = Cipher.getInstance(CIPHER_TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, CIPHER_KEY_TYPE), new IvParameterSpec(encrypted, 0, IV_BYTES));
        return cipher.doFinal(encrypted, IV_BYTES, encrypted.length - IV_BYTES);
    }

    @Test
    void theEncryptedBodyDecryptsLikeNodeService() throws GeneralSecurityException {
        Map<String, Object> dsl = representativeDsl();
        Map<String, Object> config = Map.of("host", "žluť");
        List<Map<String, Object>> context = contextWith("über 🐎");

        client(true, null).executeQuery(PLUGIN, dsl, context, config).block(TIMEOUT);

        Request received = server.requests().get(0);
        byte[] plaintext = decryptLikeNodeService(received.body());
        byte[] expected = JsonMapper.builderWithJackson2Defaults().build().writeValueAsString(
                Map.of("pluginName", PLUGIN, "dsl", dsl, "context", context, "dataSourceConfig", config)).getBytes(StandardCharsets.UTF_8);
        System.out.println(LOG + "encrypted body " + received.body().length + " hex bytes, plaintext " + plaintext.length
                + " bytes, expected " + expected.length + " bytes; Content-Type " + received.header(RecordingHttpServer.CONTENT_TYPE)
                + ", " + ENCRYPTED_HEADER + " " + received.header(ENCRYPTED_HEADER) + ", Content-Length " + received.header("Content-Length"));
        assertThat(plaintext).isEqualTo(expected);
        assertThat(received.header(RecordingHttpServer.CONTENT_TYPE)).containsExactly(ENCRYPTED_CONTENT_TYPE);
        assertThat(received.header(ENCRYPTED_HEADER)).containsExactly("true");
        assertThat(received.header("Content-Length")).containsExactly(String.valueOf(received.body().length));
    }

    @Test
    void nodeServiceJsonIsWriteValueAsStringInUtf8() throws IOException {
        JsonMapper reference = JsonMapper.builderWithJackson2Defaults().build();
        List<Object> bodies = List.of(representativeDsl(), Map.of("ascii", "plain"), Map.of("latin2", "žluť"), Map.of("emoji", "🐎"),
                Map.of("cjk", "中文"), Map.of("nul", "\u0000"), Map.of("markup", "</script>"), List.of(), Map.of());
        for (Object body : bodies) {
            byte[] expected = reference.writeValueAsString(body).getBytes(StandardCharsets.UTF_8);
            byte[] actual = DatasourcePluginClient.nodeServiceJson(body);
            System.out.println(LOG + "nodeServiceJson " + actual.length + " bytes, writeValueAsString " + expected.length + " bytes");
            assertThat(actual).isEqualTo(expected);
        }
        assertThatThrownBy(() -> DatasourcePluginClient.nodeServiceJson(Map.of("lone", "\uD83D"))).isInstanceOf(JacksonException.class);
        System.out.println(LOG + "nodeServiceJson of a lone surrogate fails with JacksonException");
    }

    @Test
    void aLoneSurrogateStillAnswersEncryptionError() {
        DatasourcePluginClient client = client(true, null);

        assertThatThrownBy(() -> client.executeQuery(PLUGIN, Map.of("lone", "\uD83D"), List.of(), Map.of()).block(TIMEOUT))
                .isInstanceOf(ServerException.class).hasMessage(ENCRYPTION_ERROR);
        System.out.println(LOG + "a lone surrogate answers " + ENCRYPTION_ERROR + "; requests received: " + server.requests().size());
        assertThat(server.requests()).as("nothing was sent").isEmpty();
    }

    /** A bean Jackson has no property to write for. */
    public static final class EmptyBean {
    }

    /** A bean whose getter fails while it is written. */
    public static final class FailingGetterBean {
        public String getBoom() {
            throw new IllegalStateException("getter fails");
        }
    }

    private Throwable plainFailureOf(Object contextValue) {
        DatasourcePluginClient client = client(false, null);
        Throwable failure = org.assertj.core.api.Assertions.catchThrowable(
                () -> client.executeQuery(PLUGIN, Map.of("q", "x"), contextWith(contextValue), Map.of()).block(TIMEOUT));
        System.out.println(LOG + "plain body of " + contextValue.getClass().getSimpleName() + " fails with "
                + (failure == null ? null : failure.getClass().getName() + ": " + failure.getMessage()));
        return failure;
    }

    @Test
    void aPlainBodyJacksonCannotDefine() {
        Throwable failure = plainFailureOf(new EmptyBean());

        assertThat(failure).isInstanceOf(CodecException.class);
        assertThat(failure.getMessage()).startsWith("Type definition error:");
    }

    @Test
    void aPlainBodyWhoseGetterThrows() {
        Throwable failure = plainFailureOf(new FailingGetterBean());

        assertThat(failure).isInstanceOf(EncodingException.class);
        assertThat(failure.getMessage()).isEqualTo("JSON encoding error: getter fails");
    }

    @Test
    void aNullArgument() {
        DatasourcePluginClient client = client(false, null);

        Throwable failure = org.assertj.core.api.Assertions.catchThrowable(
                () -> client.executeQuery(PLUGIN, Map.of("q", "x"), List.of(), null).block(TIMEOUT));

        System.out.println(LOG + "null datasourceConfig fails with " + (failure == null ? null : failure.getClass().getName()));
        assertThat(failure).isInstanceOf(NullPointerException.class);
    }

    @Test
    void anEncryptionFailureAnswersEncryptionError() {
        RecordingEncryptionService encryption = new RecordingEncryptionService(commonConfig(true));
        encryption.failWith = new IllegalStateException("cipher fails");
        DatasourcePluginClient client = client(true, encryption);

        assertThatThrownBy(() -> client.executeQuery(PLUGIN, Map.of("q", "x"), List.of(), Map.of()).block(TIMEOUT))
                .isInstanceOf(ServerException.class).hasMessage(ENCRYPTION_ERROR);
        System.out.println(LOG + "an encryption failure answers " + ENCRYPTION_ERROR);
    }

    // ---------------------------------------------------------------- caller-thread allocation

    private static long allocatedBytesOfThisThread() {
        com.sun.management.ThreadMXBean threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
        return threads.getThreadAllocatedBytes(Thread.currentThread().threadId());
    }

    /** One small query to another stand-in with another pool, so class loading and the cipher setup are not counted. */
    private void warmUp(boolean encrypted) {
        try (RecordingHttpServer other = RecordingHttpServer.start(Map.of(RUN_PATH, new Response(OK,
                Map.of(RecordingHttpServer.CONTENT_TYPE, List.of(JSON)), "{\"result\": \"ok\"}".getBytes(StandardCharsets.UTF_8))))) {
            RecordingHttpServer first = server;
            server = other;
            ConnectionProvider firstPool = pool;
            pool = ConnectionProvider.create(POOL_NAME_PREFIX + "warm-up-" + System.nanoTime());
            try {
                runQueryWithParameter(client(encrypted, null), WARM_UP_PARAM_CHARS);
            } finally {
                pool.dispose();
                pool = firstPool;
                server = first;
            }
        }
    }

    /** Bytes the calling thread allocated while it sent one query whose parameter has {@code chars} characters. */
    private double allocatedInParameters(boolean encrypted, int chars) {
        warmUp(encrypted);
        DatasourcePluginClient client = client(encrypted, null);
        String parameter = "x".repeat(chars);
        List<Map<String, Object>> context = contextWith(parameter);
        assertThat(((com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean()).isThreadAllocatedMemorySupported())
                .as("thread allocation accounting is supported").isTrue();
        long before = allocatedBytesOfThisThread();
        assertThat(before).as("thread allocation accounting is enabled").isNotNegative();
        client.executeQuery(PLUGIN, Map.of("query", "run"), context, Map.of()).block(FIRST_CALL_TIMEOUT);
        long allocated = allocatedBytesOfThisThread() - before;
        assertThat(allocated).as("allocated bytes measured").isPositive();
        double inParameters = (double) allocated / chars;
        System.out.println(LOG + (encrypted ? "encrypted" : "plain") + " n=" + chars + " allocated=" + allocated
                + String.format(" (%.2f n)", inParameters));
        return inParameters;
    }

    @Test
    void encryptedForwardAllocatesUnderTenTimesTheParameter() {
        assertThat(allocatedInParameters(true, ALLOCATION_PARAM_CHARS)).isLessThan(ENCRYPTED_ALLOCATION_LIMIT_IN_PARAMS);
    }

    @Test
    void plainForwardDoesNotSerializeOnTheCallerThread() {
        assertThat(allocatedInParameters(false, ALLOCATION_PARAM_CHARS)).isLessThan(PLAIN_ALLOCATION_LIMIT_IN_PARAMS);
    }
}
