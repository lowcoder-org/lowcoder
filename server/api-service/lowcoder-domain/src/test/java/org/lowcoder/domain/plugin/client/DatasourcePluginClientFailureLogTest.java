package org.lowcoder.domain.plugin.client;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.infra.js.NodeServerHelper;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfigHelper;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.exception.ServerException;
import org.slf4j.LoggerFactory;
import org.springframework.test.util.ReflectionTestUtils;

/**
 * {@link DatasourcePluginClient#executeQuery}: the three failures before the request is sent (the address cannot be built, the
 * body cannot be written, the body cannot be encrypted) are logged with a fixed message and the exception's class only,
 * because the exception may quote the host or the datasource configuration the body carries. Each failure still answers
 * with the same {@link ServerException}.
 */
class DatasourcePluginClientFailureLogTest {

    private static final String MARKER = "CLIENT-LOG-MARK-db-password";
    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String TAG = "[DatasourcePluginClientFailureLogTest] ";
    private static final String PLUGIN = "p";

    private final Logger clientLogger = (Logger) LoggerFactory.getLogger(DatasourcePluginClient.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();

    @BeforeEach
    void captureLog() {
        logs.start();
        clientLogger.addAppender(logs);
    }

    @AfterEach
    void releaseLog() {
        clientLogger.detachAppender(logs);
        logs.stop();
    }

    /** A value whose serialization fails with a message that quotes the secret, like a Jackson mapping failure. */
    public static class Unwritable {
        public String getSecret() {
            throw new IllegalStateException("cannot write " + MARKER);
        }
    }

    private static DatasourcePluginClient client(String host, boolean encrypted, EncryptionService encryption) {
        CommonConfig commonConfig = new CommonConfig();
        commonConfig.getJsExecutor().setHost(host);
        commonConfig.getJsExecutor().setPassword(encrypted ? "nodePassword" : "");
        commonConfig.getJsExecutor().setSalt(encrypted ? "nodeSalt" : "");
        CommonConfigHelper commonConfigHelper = new CommonConfigHelper(commonConfig, new ConfigCenterForTest());
        NodeServerHelper nodeServerHelper = new NodeServerHelper();
        ReflectionTestUtils.setField(nodeServerHelper, "commonConfigHelper", commonConfigHelper);
        return new DatasourcePluginClient(commonConfigHelper, commonConfig, nodeServerHelper, encryption);
    }

    private static Map<String, Object> config(Object value) {
        Map<String, Object> config = new LinkedHashMap<>();
        config.put("password", value);
        return config;
    }

    private void assertOneErrorWithClassOnly(String line, Class<?> failure) {
        logs.list.forEach(event -> System.out.println(TAG + event.getLevel() + " " + event.getFormattedMessage()
                + " throwable=" + event.getThrowableProxy()));
        assertThat(logs.list).hasSize(1);
        ILoggingEvent event = logs.list.get(0);
        assertThat(event.getLevel()).isEqualTo(Level.ERROR);
        assertThat(event.getFormattedMessage()).startsWith(line + ": ");
        assertThat(event.getFormattedMessage()).isEqualTo(line + ": " + failure.getName());
        assertThat(event.getThrowableProxy()).as("the exception, whose message may quote the value, is not logged").isNull();
        assertThat(event.getFormattedMessage() + ThrowableProxyUtil.asString(event.getThrowableProxy())).doesNotContain(MARKER);
    }

    @Test
    void anAddressThatCannotBeBuiltIsLoggedWithTheExceptionClassOnly() {
        DatasourcePluginClient client = client("http://bad host " + MARKER, false, mock(EncryptionService.class));

        assertThatThrownBy(() -> client.executeQuery(PLUGIN, Map.of(), List.of(), config("x")).block(TIMEOUT))
                .hasMessageContaining("Encryption error");

        assertThat(logs.list).hasSize(1);
        assertThat(logs.list.get(0).getFormattedMessage()).startsWith("building the node-service query address failed: ");
        assertThat(logs.list.get(0).getThrowableProxy()).isNull();
        assertThat(logs.list.get(0).getFormattedMessage() + ThrowableProxyUtil.asString(logs.list.get(0).getThrowableProxy()))
                .doesNotContain(MARKER);
    }

    @Test
    void aBodyThatCannotBeWrittenIsLoggedWithTheExceptionClassOnly() {
        DatasourcePluginClient client = client("http://localhost:1", true, mock(EncryptionService.class));

        assertThatThrownBy(() -> client.executeQuery(PLUGIN, Map.of(), List.of(), config(new Unwritable())).block(TIMEOUT))
                .hasMessageContaining("Encryption error");

        assertThat(logs.list).hasSize(1);
        ILoggingEvent event = logs.list.get(0);
        assertThat(event.getFormattedMessage()).startsWith("writing the node-service query failed: ");
        assertThat(event.getThrowableProxy()).isNull();
        assertThat(event.getFormattedMessage()).doesNotContain(MARKER);
    }

    @Test
    void aBodyThatCannotBeEncryptedIsLoggedWithTheExceptionClassOnly() {
        EncryptionService encryption = mock(EncryptionService.class);
        when(encryption.encryptBytesForNodeServer(any())).thenAnswer(invocation -> {
            throw new IllegalStateException("cannot encrypt " + new String((byte[]) invocation.getArgument(0)));
        });
        DatasourcePluginClient client = client("http://localhost:1", true, encryption);

        assertThatThrownBy(() -> client.executeQuery(PLUGIN, Map.of(), List.of(), config(MARKER)).block(TIMEOUT))
                .hasMessageContaining("Encryption error");

        assertOneErrorWithClassOnly("encrypting the node-service query failed", IllegalStateException.class);
    }
}
