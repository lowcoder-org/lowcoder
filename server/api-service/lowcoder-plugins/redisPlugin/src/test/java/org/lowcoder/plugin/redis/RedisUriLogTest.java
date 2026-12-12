package org.lowcoder.plugin.redis;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.net.URISyntaxException;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.redis.model.RedisDatasourceConfig;
import org.lowcoder.plugin.redis.utils.RedisUriUtils;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.slf4j.LoggerFactory;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;

/**
 * P12c L7: a Redis URI that does not parse is reported with its reason and index ({@code Illegal character}) and without
 * the input, which is the stored URI (URI mode) or {@code redis://user:password@host:port} (field mode). The failure message
 * of the test result, and the formatted message and the rendered throwable of every {@code RedisEngine} event, lack the
 * password ({@code RD-PW-MARK}) and name {@code Illegal character}. No Redis server or container is involved.
 */
public class RedisUriLogTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String PASSWORD_MARK = "RD-PW-MARK";
    private static final String USER_MARK = "RD-USER-MARK";
    private static final String REDIS_URL_ERROR_TEXT = "The format of the URL error";
    private static final String ILLEGAL_CHARACTER = "Illegal character";
    private static final String LOG_PREFIX = "[RedisUriLogTest] ";

    private final RedisPlugin.RedisEngine engine = new RedisPlugin.RedisEngine();
    private final Logger engineLogger = (Logger) LoggerFactory.getLogger(RedisPlugin.RedisEngine.class);
    private final ListAppender<ILoggingEvent> events = new ListAppender<>();

    @BeforeEach
    public void captureLog() {
        events.start();
        engineLogger.addAppender(events);
    }

    @AfterEach
    public void releaseLog() {
        engineLogger.detachAppender(events);
        events.stop();
    }

    private void assertTestFailsWithoutThePassword(RedisDatasourceConfig config) {
        DatasourceTestResult result = engine.testConnection(config).block(TIMEOUT);
        String message = result.getInvalidMessage(Locale.ENGLISH);

        System.out.println(LOG_PREFIX + "result message: " + message);
        assertFalse(result.isSuccess());
        assertTrue(message.contains(ILLEGAL_CHARACTER), message);
        assertFalse(message.contains(PASSWORD_MARK), message);
        List<ILoggingEvent> errors = events.list.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
        assertFalse(errors.isEmpty(), "the test ERROR event exists");
        for (ILoggingEvent event : events.list) {
            String rendered = ThrowableProxyUtil.asString(event.getThrowableProxy());
            System.out.println(LOG_PREFIX + event.getLevel() + " " + event.getFormattedMessage() + "\n" + rendered);
            assertFalse(event.getFormattedMessage().contains(PASSWORD_MARK), "formatted message: " + event.getFormattedMessage());
            assertFalse(rendered.contains(PASSWORD_MARK), "rendered throwable: " + rendered);
        }
        assertTrue(errors.stream().anyMatch(event -> ThrowableProxyUtil.asString(event.getThrowableProxy()).contains(ILLEGAL_CHARACTER)),
                "the throwable names the reason");
    }

    @Test
    public void anUnparsableStoredUriIsReportedWithoutItsPassword() {
        assertTestFailsWithoutThePassword(RedisDatasourceConfig.buildFrom(Map.of("usingUri", true, "uri", "redis://default:" + PASSWORD_MARK + "@bad host:6379")));
    }

    @Test
    public void anUnparsableFieldModeHostIsReportedWithoutThePassword() {
        assertTestFailsWithoutThePassword(RedisDatasourceConfig.buildFrom(Map.of("host", "bad host", "port", 6379, "password", PASSWORD_MARK)));
    }

    /**
     * A URI with user info and no port parses as a URI, and Jedis then refuses it with an InvalidURIException that quotes the whole
     * URI: the test result and every logged event (message and rendered throwable, causes included) lack the user name and the
     * password.
     */
    @Test
    public void aStoredUriWithoutAPortIsReportedWithoutItsUserNameAndPassword() {
        DatasourceTestResult result = engine.testConnection(RedisDatasourceConfig.buildFrom(
                Map.of("usingUri", true, "uri", "redis://" + USER_MARK + ":" + PASSWORD_MARK + "@redis.example"))).block(TIMEOUT);
        String message = result.getInvalidMessage(Locale.ENGLISH);

        System.out.println(LOG_PREFIX + "no-port result message: " + message);
        assertFalse(result.isSuccess());
        assertTrue(message.contains(REDIS_URL_ERROR_TEXT), message);
        assertFalse(message.contains(PASSWORD_MARK) || message.contains(USER_MARK), message);
        List<ILoggingEvent> errors = events.list.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
        assertFalse(errors.isEmpty(), "the test ERROR event exists");
        for (ILoggingEvent event : events.list) {
            String rendered = event.getFormattedMessage() + ThrowableProxyUtil.asString(event.getThrowableProxy());
            System.out.println(LOG_PREFIX + event.getLevel() + " " + rendered);
            assertFalse(rendered.contains(PASSWORD_MARK) || rendered.contains(USER_MARK), "rendered event: " + rendered);
        }
    }

    @Test
    public void getUriKeepsTheReasonAndTheIndexAndDropsTheInput() {
        RedisDatasourceConfig config = RedisDatasourceConfig.buildFrom(Map.of("usingUri", true, "uri", "redis://default:" + PASSWORD_MARK + "@bad host:6379"));

        URISyntaxException thrown = assertThrows(URISyntaxException.class, () -> RedisUriUtils.getURI(config));

        System.out.println(LOG_PREFIX + "getURI: " + thrown.getMessage());
        assertEquals("Illegal character in authority", thrown.getReason());
        assertTrue(thrown.getIndex() > 0, "index " + thrown.getIndex());
        assertFalse(thrown.getMessage().contains(PASSWORD_MARK), thrown.getMessage());
        assertEquals("Illegal character in authority at index " + thrown.getIndex() + ": redis URI", thrown.getMessage());
    }
}
