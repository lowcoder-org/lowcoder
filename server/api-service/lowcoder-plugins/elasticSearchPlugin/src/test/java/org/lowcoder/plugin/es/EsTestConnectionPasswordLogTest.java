package org.lowcoder.plugin.es;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.ConnectException;
import java.net.ServerSocket;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import ch.qos.logback.classic.spi.ILoggingEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.lowcoder.sdk.models.DatasourceTestResult;

/**
 * P12c (EP4 / D8 fixed): a failed {@code EsConnector.testConnection} used to log {@code JsonUtils.toJson(config)} with the
 * plaintext password at ERROR ({@code test es fail.}, {@code test es error.}). It now logs the HTTP status, or the exception
 * class, and nothing of the config: neither the password ({@code PASSWORD}), the username ({@code USER}) nor the connection
 * string appears in the formatted message or in the rendered throwable of any event of the connector or the REST adaptor.
 * Only my own loopback server on port 0 (and a port I opened and closed) is contacted.
 */
public class EsTestConnectionPasswordLogTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String USER = "ES-USER-MARK";
    private static final String PASSWORD = "s3cret-for-log";
    private static final int NO_CONTENT = 204;
    private static final String TEST_FAIL_PREFIX = "test es fail.";
    private static final String TEST_ERROR_PREFIX = "test es error.";
    private static final String LOG_PREFIX = "[EsTestConnectionPasswordLogTest] ";

    private final EsConnector connector = new EsConnector(new ConfigCenterForTest(), new CommonConfig());
    private EsLogCapture logs;

    @BeforeEach
    public void captureLog() {
        logs = new EsLogCapture();
    }

    @AfterEach
    public void releaseLog() {
        logs.close();
    }

    private void assertNoneOfTheEventsContain(String... forbidden) {
        logs.allEvents().forEach(event -> System.out.println(LOG_PREFIX + event.getLevel() + " " + EsLogCapture.rendered(event).replace(PASSWORD, "<<PASSWORD>>")));
        for (ILoggingEvent event : logs.allEvents()) {
            for (String text : forbidden) {
                assertFalse(event.getFormattedMessage().contains(text), "formatted message has " + text + ": " + event.getFormattedMessage());
                assertFalse(EsLogCapture.rendered(event).contains(text), "rendered event has " + text + ": " + EsLogCapture.rendered(event));
            }
        }
    }

    @Test
    public void aNon200AnswerLogsItsStatusAndNothingOfTheConfig() throws Exception {
        try (RecordingHttpServer server = RecordingHttpServer.start(Map.of("/", new Response(NO_CONTENT, Map.of(), null)))) {

            DatasourceTestResult result = connector.testConnection(
                    connector.resolveConfig(Map.of("connectionString", server.baseUrl(), "username", USER, "password", PASSWORD))).block(TIMEOUT);

            assertFalse(result.isSuccess());
            List<ILoggingEvent> errors = EsLogCapture.errors(logs.connectorEvents());
            assertEquals(1, errors.size(), "one ERROR event from the connector");
            assertEquals(TEST_FAIL_PREFIX + " status=" + NO_CONTENT, errors.get(0).getFormattedMessage());
            assertNoneOfTheEventsContain(PASSWORD, USER, server.baseUrl(), "127.0.0.1");
        }
    }

    @Test
    public void aFailedCallLogsTheExceptionClassAndNothingOfTheConfig() throws Exception {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0)) {
            closedPort = socket.getLocalPort();
        }
        String connectionString = "127.0.0.1:" + closedPort;

        DatasourceTestResult result = connector.testConnection(
                connector.resolveConfig(Map.of("connectionString", connectionString, "username", USER, "password", PASSWORD))).block(TIMEOUT);

        assertFalse(result.isSuccess());
        List<ILoggingEvent> errors = EsLogCapture.errors(logs.connectorEvents());
        assertEquals(1, errors.size(), "exactly one ERROR event from the connector");
        assertTrue(errors.get(0).getFormattedMessage().startsWith(TEST_ERROR_PREFIX), errors.get(0).getFormattedMessage());
        assertTrue(errors.get(0).getFormattedMessage().contains(ConnectException.class.getName()), errors.get(0).getFormattedMessage());
        assertNoneOfTheEventsContain(PASSWORD, USER, connectionString, "127.0.0.1");
    }
}
