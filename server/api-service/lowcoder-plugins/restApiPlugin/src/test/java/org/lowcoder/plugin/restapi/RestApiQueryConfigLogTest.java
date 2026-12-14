package org.lowcoder.plugin.restapi;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.restapi.model.RestApiQueryConfig;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.util.JsonUtils;
import org.slf4j.LoggerFactory;

/**
 * {@link RestApiQueryConfig#from}: a query config that cannot be deserialized is logged by {@code RestApiQueryConfig} with a
 * fixed message only; the config (headers, parameters, body: they carry credentials) never reaches that log, nor the log of
 * {@code JsonUtils} for the underlying parse failure (its Jackson message quotes the config text): that logger records nothing.
 */
class RestApiQueryConfigLogTest {

    private static final String MARKER = "REST-QUERY-MARK-bearer-secret";
    private static final String FAILED_LINE = "deserialize query config fail";
    private static final String TAG = "[RestApiQueryConfigLogTest] ";

    private final Logger configLogger = (Logger) LoggerFactory.getLogger(RestApiQueryConfig.class);
    private final Logger jsonLogger = (Logger) LoggerFactory.getLogger(JsonUtils.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private final ListAppender<ILoggingEvent> jsonLogs = new ListAppender<>();

    @BeforeEach
    void captureLog() {
        logs.start();
        configLogger.addAppender(logs);
        jsonLogs.start();
        jsonLogger.addAppender(jsonLogs);
    }

    @AfterEach
    void releaseLog() {
        configLogger.detachAppender(logs);
        logs.stop();
        jsonLogger.detachAppender(jsonLogs);
        jsonLogs.stop();
    }

    @Test
    void aQueryConfigThatCannotBeDeserializedIsLoggedWithoutItsContent() {
        Map<String, Object> config = Map.of(
                "headers", List.of(Map.of("key", "Authorization", "value", "Bearer " + MARKER)),
                "timeoutMs", "not-a-number-" + MARKER);

        assertThatThrownBy(() -> RestApiQueryConfig.from(config)).isInstanceOf(PluginException.class);

        List<ILoggingEvent> events = logs.list;
        events.forEach(event -> System.out.println(TAG + event.getLevel() + " " + event.getFormattedMessage()
                + " throwable=" + event.getThrowableProxy()));
        assertThat(events).hasSize(1);
        ILoggingEvent event = events.get(0);
        assertThat(event.getLevel()).isEqualTo(Level.ERROR);
        assertThat(event.getFormattedMessage()).isEqualTo(FAILED_LINE);
        String rendered = event.getFormattedMessage() + ThrowableProxyUtil.asString(event.getThrowableProxy());
        assertThat(rendered).doesNotContain(MARKER).doesNotContain("Authorization");
        jsonLogs.list.forEach(logged -> System.out.println(TAG + "JsonUtils " + logged.getLevel() + " " + logged.getFormattedMessage()
                + " throwable=" + ThrowableProxyUtil.asString(logged.getThrowableProxy())));
        assertThat(jsonLogs.list).as("events of the JsonUtils logger").isEmpty();
    }
}
