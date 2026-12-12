package org.lowcoder.plugin.es;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.slf4j.LoggerFactory;

/**
 * The Elasticsearch REST client's own logger, {@code org.elasticsearch.client.RestClient}, writes the host and the request URI,
 * which carries the stored path prefix ({@code ES-CLIENT-PREFIX-MARK}), at DEBUG for every response and at WARN for a response with
 * a {@code Warning} header. {@code application.yaml} holds that logger at {@link #CONFIGURED_LEVEL} in every profile
 * ({@code CredentialLoggerLevelsTest} asserts the yaml); this test runs the real client against a loopback server, for an ordinary
 * response and for one with a {@code Warning} header, with the logger at that level (no event names the prefix) and, as
 * controls that prove the capture sees the client, at DEBUG and at WARN (the events name it). Limits: the client's
 * {@code tracer} logger (TRACE only) is not covered; the connector's and the adaptor's own events are
 * {@code EsRequestErrorLogTest}'s.
 */
public class EsRestClientLogTest {

    /** The level of {@code logging.level.org.elasticsearch.client.RestClient} in {@code application.yaml}. */
    private static final Level CONFIGURED_LEVEL = Level.ERROR;
    private static final String CLIENT_LOGGER = "org.elasticsearch.client.RestClient";
    private static final String PREFIX_MARK = "ES-CLIENT-PREFIX-MARK";
    private static final String WARNING_HEADER = "Warning";
    private static final String WARNING_VALUE = "299 Elasticsearch-9.0.0-abc \"this endpoint is deprecated\"";
    private static final int OK = 200;
    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String LOG_PREFIX = "[EsRestClientLogTest] ";

    private final EsConnector connector = new EsConnector(new ConfigCenterForTest(), new CommonConfig());
    private final Logger clientLogger = (Logger) LoggerFactory.getLogger(CLIENT_LOGGER);
    private final ListAppender<ILoggingEvent> events = new ListAppender<>();
    private Level originalLevel;

    @BeforeEach
    public void captureLog() {
        originalLevel = clientLogger.getLevel();
        events.start();
        clientLogger.addAppender(events);
    }

    @AfterEach
    public void releaseLog() {
        clientLogger.detachAppender(events);
        events.stop();
        clientLogger.setLevel(originalLevel);
    }

    /** One test connection under the prefix, answered with {@code headers}. */
    private void connect(Map<String, List<String>> headers) throws Exception {
        Response answer = new Response(OK, headers, "{}".getBytes());
        try (RecordingHttpServer server = RecordingHttpServer.start(Map.of("/" + PREFIX_MARK, answer, "/" + PREFIX_MARK + "/", answer))) {
            connector.testConnection(connector.resolveConfig(Map.of("connectionString", server.baseUrl() + "/" + PREFIX_MARK))).block(TIMEOUT);
            assertTrue(server.requests().stream().anyMatch(request -> request.pathAndQuery().contains(PREFIX_MARK)), "the server was asked, under the prefix");
        }
        events.list.forEach(event -> System.out.println(LOG_PREFIX + event.getLevel() + " " + event.getFormattedMessage()));
    }

    private boolean loggedThePrefixAt(Level level) {
        return events.list.stream().anyMatch(event -> event.getLevel() == level && event.getFormattedMessage().contains(PREFIX_MARK));
    }

    @Test
    public void controlAnOrdinaryResponseIsLoggedWithThePrefixAtDebug() throws Exception {
        clientLogger.setLevel(Level.DEBUG);

        connect(Map.of());

        assertTrue(loggedThePrefixAt(Level.DEBUG), "the capture sees the client's DEBUG line");
    }

    @Test
    public void controlAWarningHeaderResponseIsLoggedWithThePrefixAtWarn() throws Exception {
        clientLogger.setLevel(Level.WARN);

        connect(Map.of(WARNING_HEADER, List.of(WARNING_VALUE)));

        assertTrue(loggedThePrefixAt(Level.WARN), "the capture sees the client's WARN line");
    }

    @Test
    public void atTheConfiguredLevelNeitherAnOrdinaryNorAWarningResponseLogsThePrefix() throws Exception {
        clientLogger.setLevel(CONFIGURED_LEVEL);

        connect(Map.of());
        connect(Map.of(WARNING_HEADER, List.of(WARNING_VALUE)));

        for (ILoggingEvent event : events.list) {
            assertFalse(event.getFormattedMessage().contains(PREFIX_MARK), "formatted message: " + event.getFormattedMessage());
        }
        assertTrue(events.list.isEmpty(), "no event of the client at " + CONFIGURED_LEVEL);
    }
}
