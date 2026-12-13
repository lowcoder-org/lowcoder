package org.lowcoder.plugin.es;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import ch.qos.logback.classic.spi.ILoggingEvent;
import org.elasticsearch.client.ResponseException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.lowcoder.sdk.models.DatasourceTestResult;

/**
 * P12c L6: when the ES server answers 401, the REST client throws a {@code ResponseException} whose message names the host and
 * the request URI, which carries the stored path prefix ({@code ES-PREFIX-MARK}). The adaptor's and the connector's logs name
 * the exception class and the status ({@code 401}) and quote neither the host, the prefix nor the password.
 */
public class EsRequestErrorLogTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String PREFIX_MARK = "ES-PREFIX-MARK";
    private static final String PASSWORD_MARK = "ES-PW-MARK";
    private static final int UNAUTHORIZED = 401;
    private static final String LOG_PREFIX = "[EsRequestErrorLogTest] ";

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

    @Test
    public void anUnauthorizedAnswerIsLoggedWithItsStatusAndNotItsUriOrPrefix() throws Exception {
        Response unauthorized = new Response(UNAUTHORIZED, Map.of(), null);
        try (RecordingHttpServer server = RecordingHttpServer.start(Map.of("/" + PREFIX_MARK, unauthorized, "/" + PREFIX_MARK + "/", unauthorized))) {

            DatasourceTestResult result = connector.testConnection(connector.resolveConfig(
                    Map.of("connectionString", server.baseUrl() + "/" + PREFIX_MARK, "username", "elastic", "password", PASSWORD_MARK))).block(TIMEOUT);

            assertFalse(result.isSuccess());
            // the text the form shows to the editor: the status, not the exception message with the host and the prefixed URI
            String shown = result.getInvalidMessage(java.util.Locale.ENGLISH);
            System.out.println(LOG_PREFIX + "message shown: " + shown);
            assertFalse(shown.contains(PREFIX_MARK), shown);
            assertTrue(shown.contains(String.valueOf(UNAUTHORIZED)), shown);
            assertFalse(server.requests().isEmpty(), "the server was asked, under the prefix");
            assertTrue(server.requests().get(0).pathAndQuery().contains(PREFIX_MARK), server.requests().get(0).pathAndQuery());

            List<ILoggingEvent> adaptorErrors = EsLogCapture.errors(logs.adaptorEvents());
            assertEquals(1, adaptorErrors.size(), "one ERROR event from the adaptor");
            String adaptorMessage = adaptorErrors.get(0).getFormattedMessage();
            assertTrue(adaptorMessage.contains(ResponseException.class.getName()), adaptorMessage);
            assertTrue(adaptorMessage.contains(String.valueOf(UNAUTHORIZED)), adaptorMessage);
            assertFalse(EsLogCapture.errors(logs.connectorEvents()).isEmpty(), "the connector logs its own ERROR event");

            for (ILoggingEvent event : logs.allEvents()) {
                System.out.println(LOG_PREFIX + event.getLevel() + " " + EsLogCapture.rendered(event));
                for (String text : List.of(PREFIX_MARK, PASSWORD_MARK, server.baseUrl(), "127.0.0.1")) {
                    assertFalse(event.getFormattedMessage().contains(text), "formatted message has " + text + ": " + event.getFormattedMessage());
                    assertFalse(EsLogCapture.rendered(event).contains(text), "rendered event has " + text + ": " + EsLogCapture.rendered(event));
                }
            }
        }
    }
}
