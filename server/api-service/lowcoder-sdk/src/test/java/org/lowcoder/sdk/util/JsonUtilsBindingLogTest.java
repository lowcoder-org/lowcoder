package org.lowcoder.sdk.util;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.plugin.mysql.MysqlDatasourceConfig;
import org.slf4j.LoggerFactory;
import tools.jackson.core.type.TypeReference;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * A JSON binding failure is logged with the target type, the exception class, the path of the offending property and the
 * position, and never with Jackson's message or throwable: for a value of the wrong type the message quotes the value
 * ({@code Cannot deserialize value of type Long from String "..."}), and datasource configurations hold passwords and keys.
 */
class JsonUtilsBindingLogTest {

    private static final String SECRET_VALUE = "VAL-MARK-s3cr3t";
    private static final String PORT_PROPERTY = "port";
    private static final String NESTED_PROPERTY = "extParams";
    private static final String BAD_PORT_JSON = "{\"" + PORT_PROPERTY + "\":\"" + SECRET_VALUE + "\"}";
    private static final String MYSQL_CONFIG_TYPE = MysqlDatasourceConfig.class.getTypeName();
    /** The text of {@code INVALID_MYSQL_CONFIG} in the plugin error messages. */
    private static final String MYSQL_CONFIG_ERROR_TEXT = "Fail to parse the MySQL configuration";
    private static final String MALFORMED_JSON = "{\"password\":\"" + SECRET_VALUE + "\"";

    private final Logger jsonUtilsLogger = (Logger) LoggerFactory.getLogger(JsonUtils.class);
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();

    @BeforeEach
    void attachAppender() {
        appender.start();
        jsonUtilsLogger.addAppender(appender);
    }

    @AfterEach
    void detachAppender() {
        jsonUtilsLogger.detachAppender(appender);
        appender.stop();
    }

    /** The one ERROR event, rendered as a log file would show it: message plus throwable. */
    private String singleErrorRendered() {
        List<ILoggingEvent> errors = appender.list.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
        assertEquals(1, errors.size(), "exactly one ERROR event, got: " + errors);
        ILoggingEvent event = errors.get(0);
        String rendered = event.getFormattedMessage()
                + (event.getThrowableProxy() == null ? "" : ThrowableProxyUtil.asString(event.getThrowableProxy()));
        System.out.println("[JsonUtilsBindingLogTest] logged: " + rendered);
        assertNull(event.getThrowableProxy(), "no throwable is attached: its message and cause quote the value");
        assertFalse(rendered.contains(SECRET_VALUE), "the offending value must not be logged: " + rendered);
        return rendered;
    }

    @Test
    void fromJsonLogsTypeExceptionAndPropertyNameWithoutTheValue() {
        assertNull(JsonUtils.fromJson(BAD_PORT_JSON, MysqlDatasourceConfig.class));
        String rendered = singleErrorRendered();
        assertTrue(rendered.contains(MYSQL_CONFIG_TYPE), "names the target type: " + rendered);
        assertTrue(rendered.contains("InvalidFormatException"), "names the exception class: " + rendered);
        assertTrue(rendered.contains("path " + PORT_PROPERTY + " "), "names the offending property: " + rendered);
        assertTrue(rendered.contains("line 1 column"), "names the position: " + rendered);
    }

    @Test
    void fromJsonSafelyLogsTheTargetTypeAndPropertyNameWithoutTheValue() {
        Map<String, Long> fallback = Map.of();
        Map<String, Long> result = JsonUtils.fromJsonSafely("{\"" + PORT_PROPERTY + "\":\"" + SECRET_VALUE + "\"}",
                new TypeReference<Map<String, Long>>() {
                }, fallback);
        assertEquals(fallback, result);
        String rendered = singleErrorRendered();
        assertTrue(rendered.contains("java.util.Map<java.lang.String, java.lang.Long>"), "names the target type: " + rendered);
        assertTrue(rendered.contains("path " + PORT_PROPERTY + " "), "names the offending key: " + rendered);
    }

    @Test
    void nestedAndIndexedPathsAreNamed() {
        assertNull(JsonUtils.fromJsonList("[1,{\"" + NESTED_PROPERTY + "\":\"" + SECRET_VALUE + "\"}]", Long.class));
        String rendered = singleErrorRendered();
        assertTrue(rendered.contains("List<java.lang.Long>"), "names the list type: " + rendered);
        assertTrue(rendered.contains("path [1] "), "names the offending index: " + rendered);
    }

    @Test
    void malformedInputIsLoggedWithoutItsText() {
        assertNull(JsonUtils.fromJson(MALFORMED_JSON, MysqlDatasourceConfig.class));
        String rendered = singleErrorRendered();
        assertTrue(rendered.contains("path (root)"), "a failure without a property reports the root: " + rendered);
    }

    @Test
    void everyReadingMethodLogsWithoutTheValue() {
        assertNull(JsonUtils.fromJsonSet("[\"" + SECRET_VALUE + "\"]", Long.class));
        assertNull(JsonUtils.fromJsonMap("{\"k\":\"" + SECRET_VALUE + "\"}", String.class, Long.class));
        assertNull(JsonUtils.fromJsonList("[\"" + SECRET_VALUE + "\"]", Long.class));
        List<ILoggingEvent> errors = appender.list.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
        assertEquals(3, errors.size(), "one ERROR event per failed read");
        for (ILoggingEvent event : errors) {
            assertNull(event.getThrowableProxy(), "no throwable: " + event.getFormattedMessage());
            assertFalse(event.getFormattedMessage().contains(SECRET_VALUE), event.getFormattedMessage());
        }
        assertTrue(errors.get(0).getFormattedMessage().contains("Set<java.lang.Long>"));
        assertTrue(errors.get(1).getFormattedMessage().contains("Map<java.lang.String, java.lang.Long>"));
    }

    @Test
    void successfulReadsLogNothing() {
        assertEquals(1234L, JsonUtils.fromJson("{\"" + PORT_PROPERTY + "\":1234}", MysqlDatasourceConfig.class).getPort());
        assertTrue(appender.list.isEmpty(), "no event for a successful read: " + appender.list);
    }

    @Test
    void aRealConfigBuilderFailsWithItsOwnErrorAndLogsWithoutTheValue() {
        PluginException exception = assertThrows(PluginException.class,
                () -> MysqlDatasourceConfig.buildFrom(Map.of(PORT_PROPERTY, SECRET_VALUE)));
        assertTrue(String.valueOf(exception.getMessage()).contains(MYSQL_CONFIG_ERROR_TEXT),
                "the builder still reports its own error: " + exception);
        singleErrorRendered();
    }
}
