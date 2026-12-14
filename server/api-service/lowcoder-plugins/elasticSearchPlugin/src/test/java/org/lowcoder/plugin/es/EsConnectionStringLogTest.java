package org.lowcoder.plugin.es;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import ch.qos.logback.classic.spi.ILoggingEvent;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.es.model.EsDatasourceConfig;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.models.DatasourceTestResult;

/**
 * P12c L3: an invalid connection string is rejected with {@code INVALID_CONNECTION_STRING}, and no log event of the
 * connector or the REST adaptor carries the string, its user-info password ({@code ES-PW-MARK}) or the exception that quotes
 * it. Two strings reach the rejection: user-info with a password ({@code user:pw@host:port}, three colon-separated parts,
 * refused by the part-count check) and a non-numeric port ({@code host:ES-PW-MARK}, refused by the port parse, which logged
 * the raw string and the {@code NumberFormatException} that quotes its text).
 */
public class EsConnectionStringLogTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String PASSWORD_MARK = "ES-PW-MARK";
    private static final String INVALID_CONNECTION_STRING = "INVALID_CONNECTION_STRING";
    private static final String PORT_PARSE_LOG = "port parse error. invalid connection string port";
    private static final String LOG_PREFIX = "[EsConnectionStringLogTest] ";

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

    private EsDatasourceConfig config(String connectionString) {
        return connector.resolveConfig(Map.of("connectionString", connectionString, "username", "elastic", "password", PASSWORD_MARK));
    }

    private void assertNoMarkerInAnyEvent() {
        for (ILoggingEvent event : logs.allEvents()) {
            System.out.println(LOG_PREFIX + event.getLevel() + " " + EsLogCapture.rendered(event));
            assertFalse(event.getFormattedMessage().contains(PASSWORD_MARK), "formatted message: " + event.getFormattedMessage());
            assertFalse(EsLogCapture.rendered(event).contains(PASSWORD_MARK), "rendered event: " + EsLogCapture.rendered(event));
        }
    }

    @Test
    public void aNonNumericPortIsRejectedAndTheLogNamesNeitherTheStringNorTheException() {
        EsDatasourceConfig config = config("https://es.example:" + PASSWORD_MARK);

        BizException thrown = assertThrows(BizException.class, () -> connector.createConnection(config).block(TIMEOUT));
        DatasourceTestResult result = connector.testConnection(config).block(TIMEOUT);

        assertEquals(INVALID_CONNECTION_STRING, thrown.getMessageKey());
        assertFalse(result.isSuccess(), "testConnection maps the rejection to a failed result");
        List<ILoggingEvent> portErrors = EsLogCapture.errors(logs.connectorEvents()).stream()
                .filter(event -> event.getFormattedMessage().startsWith("port parse error.")).toList();
        assertFalse(portErrors.isEmpty(), "the port parse ERROR event exists");
        portErrors.forEach(event -> assertEquals(PORT_PARSE_LOG, event.getFormattedMessage()));
        assertNoMarkerInAnyEvent();
    }

    @Test
    public void aConnectionStringWithUserInfoIsRejectedAndNothingIsLoggedWithItsPassword() {
        EsDatasourceConfig config = config("https://elastic:" + PASSWORD_MARK + "@es.example:9200");

        BizException thrown = assertThrows(BizException.class, () -> connector.createConnection(config).block(TIMEOUT));
        DatasourceTestResult result = connector.testConnection(config).block(TIMEOUT);

        assertEquals(INVALID_CONNECTION_STRING, thrown.getMessageKey());
        assertFalse(result.isSuccess(), "testConnection maps the rejection to a failed result");
        assertFalse(EsLogCapture.errors(logs.allEvents()).isEmpty(), "testConnection logs its ERROR event");
        assertNoMarkerInAnyEvent();
    }
}
