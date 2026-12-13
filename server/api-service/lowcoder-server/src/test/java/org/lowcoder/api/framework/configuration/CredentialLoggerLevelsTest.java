package org.lowcoder.api.framework.configuration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.bind.PropertySourcesPlaceholdersResolver;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;

import com.zaxxer.hikari.HikariConfig;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;

/**
 * P12a: the loggers that print datasource credentials at DEBUG stay at INFO or higher, with and without the {@code debug}
 * profile. The merged configuration is built the way Spring Boot orders it for {@code --spring.profiles.active=debug}
 * (profile file first, base file after), the bound {@code logging.level} map is applied to Logback the way Spring Boot
 * does (ROOT first, then each named logger), and the effective levels and the real Hikari output are asserted.
 *
 * <p>Limits: this checks the YAML and Logback only; it does not start the application. Only Hikari's output is captured
 * (the Mongo, Apache HTTP and Elasticsearch client loggers are asserted by level only; the latter's output is
 * {@code EsRestClientLogTest}'s in the plugin), and other third-party DEBUG loggers are not covered.
 * An operator who sets one of these names to DEBUG gets its output back.
 */
class CredentialLoggerLevelsTest {

    private static final String BASE_CONFIG = "application.yaml";
    private static final String DEBUG_CONFIG = "application-debug.yaml";
    private static final String LEVEL_PROPERTY = "logging.level";
    private static final String ROOT_KEY = "root";
    private static final String HIKARI_CONFIG_LOGGER = "com.zaxxer.hikari.HikariConfig";
    /** The Elasticsearch REST client logs the host and the request URI at DEBUG and, for a `Warning` header, at WARN: held at ERROR. */
    private static final String ES_CLIENT_LOGGER = "org.elasticsearch.client.RestClient";
    private static final List<String> CREDENTIAL_LOGGERS = List.of(
            HIKARI_CONFIG_LOGGER,
            "com.zaxxer.hikari.util.DriverDataSource",
            "org.mongodb.driver.protocol.command",
            "org.apache.http.headers",
            "org.apache.http.wire",
            ES_CLIENT_LOGGER,
            "org.springframework.web.reactive.function.client.ExchangeFunctions",
            "reactor.netty.http.client.HttpClientConnect");
    private static final String DUMMY_JDBC_URL = "jdbc:p12a://localhost/db";
    private static final String SECRET_PROPERTY = "private_key_pwd";
    private static final String LOG_MARK = "LOG-MARK-1";
    private static final String LOG_PREFIX = "[CredentialLoggerLevelsTest] ";

    private final LoggerContext globalContext = (LoggerContext) LoggerFactory.getILoggerFactory();
    private final Map<String, Level> originalLevels = new LinkedHashMap<>();

    @AfterEach
    void restoreGlobalLevels() {
        originalLevels.forEach((name, level) -> globalContext.getLogger(name).setLevel(level));
    }

    private static Map<String, String> boundLevels(boolean debugProfile) throws IOException {
        StandardEnvironment environment = new StandardEnvironment();
        YamlPropertySourceLoader loader = new YamlPropertySourceLoader();
        List<PropertySource<?>> base = loader.load(BASE_CONFIG, new ClassPathResource(BASE_CONFIG));
        base.forEach(environment.getPropertySources()::addLast);
        if (debugProfile) {
            List<PropertySource<?>> debug = loader.load(DEBUG_CONFIG, new ClassPathResource(DEBUG_CONFIG));
            debug.forEach(environment.getPropertySources()::addFirst);
        }
        Binder binder = new Binder(ConfigurationPropertySources.from(environment.getPropertySources()),
                new PropertySourcesPlaceholdersResolver(environment));
        return binder.bind(LEVEL_PROPERTY, Bindable.mapOf(String.class, String.class)).orElseGet(Map::of);
    }

    private static String loggerName(String key) {
        return ROOT_KEY.equals(key) ? Logger.ROOT_LOGGER_NAME : key;
    }

    /** ROOT first, then each named logger, as Spring Boot's LoggingSystem does. */
    private static void applyLevels(LoggerContext context, Map<String, String> levels) {
        String rootLevel = levels.get(ROOT_KEY);
        if (rootLevel != null) {
            context.getLogger(Logger.ROOT_LOGGER_NAME).setLevel(Level.toLevel(rootLevel));
        }
        levels.forEach((key, level) -> {
            if (!ROOT_KEY.equals(key)) {
                context.getLogger(key).setLevel(Level.toLevel(level));
            }
        });
    }

    /** Applies to the JVM-wide Logback context that HikariConfig logs to; the levels are restored after the test. */
    private void applyToGlobalContext(Map<String, String> levels) {
        originalLevels.putIfAbsent(Logger.ROOT_LOGGER_NAME, globalContext.getLogger(Logger.ROOT_LOGGER_NAME).getLevel());
        originalLevels.putIfAbsent(HIKARI_CONFIG_LOGGER, globalContext.getLogger(HIKARI_CONFIG_LOGGER).getLevel());
        levels.keySet().forEach(key -> originalLevels.putIfAbsent(loggerName(key), globalContext.getLogger(loggerName(key)).getLevel()));
        applyLevels(globalContext, levels);
    }

    private static List<ILoggingEvent> hikariEventsFor(Logger hikariLogger) {
        ListAppender<ILoggingEvent> events = new ListAppender<>();
        events.start();
        hikariLogger.addAppender(events);
        try {
            HikariConfig config = new HikariConfig();
            config.setJdbcUrl(DUMMY_JDBC_URL);
            config.addDataSourceProperty(SECRET_PROPERTY, LOG_MARK);
            config.validate();
        } finally {
            hikariLogger.detachAppender(events);
            events.stop();
        }
        return events.list;
    }

    private static void assertCredentialLoggersAtInfoOrHigher(String profile, Map<String, String> levels) {
        LoggerContext fresh = new LoggerContext();
        applyLevels(fresh, levels);
        for (String name : CREDENTIAL_LOGGERS) {
            Level effective = fresh.getLogger(name).getEffectiveLevel();
            System.out.println(LOG_PREFIX + profile + " " + name + " effective " + effective);
            assertThat(effective.isGreaterOrEqual(Level.INFO)).as(profile + ": " + name + " effective level " + effective).isTrue();
        }
    }

    private static void assertEsClientLoggerAtErrorOrHigher(String profile, Map<String, String> levels) {
        LoggerContext fresh = new LoggerContext();
        applyLevels(fresh, levels);
        Level effective = fresh.getLogger(ES_CLIENT_LOGGER).getEffectiveLevel();
        System.out.println(LOG_PREFIX + profile + " " + ES_CLIENT_LOGGER + " effective " + effective);
        assertThat(effective.isGreaterOrEqual(Level.ERROR)).as(profile + ": " + ES_CLIENT_LOGGER + " effective level " + effective).isTrue();
    }

    @Test
    void theEsClientLoggerIsHeldAtErrorSoItsWarnLineWithTheUriIsDroppedToo() throws IOException {
        assertEsClientLoggerAtErrorOrHigher("default profile", boundLevels(false));
        assertEsClientLoggerAtErrorOrHigher("debug profile", boundLevels(true));
    }

    @Test
    void theDefaultProfileKeepsTheCredentialLoggersAtInfoOrHigher() throws IOException {
        assertCredentialLoggersAtInfoOrHigher("default profile", boundLevels(false));
    }

    @Test
    void theDebugProfileKeepsTheCredentialLoggersAtInfoOrHigher() throws IOException {
        Map<String, String> levels = boundLevels(true);
        assertThat(levels).as("the debug profile still sets root to debug").containsEntry(ROOT_KEY, "debug");
        assertCredentialLoggersAtInfoOrHigher("debug profile", levels);
    }

    @Test
    void hikariDoesNotLogTheDataSourcePropertiesUnderTheDebugProfile() throws IOException {
        System.out.println(LOG_PREFIX + "HikariCP version " + HikariConfig.class.getPackage().getImplementationVersion()
                + " from " + HikariConfig.class.getProtectionDomain().getCodeSource().getLocation());
        applyToGlobalContext(boundLevels(true));

        List<ILoggingEvent> events = hikariEventsFor(globalContext.getLogger(HIKARI_CONFIG_LOGGER));

        events.forEach(event -> System.out.println(LOG_PREFIX + event.getLevel() + " " + event.getFormattedMessage().replace(LOG_MARK, "<<MARK>>")));
        assertThat(events).extracting(ILoggingEvent::getFormattedMessage).noneMatch(message -> message.contains(LOG_MARK));
    }

    @Test
    void controlWithoutTheHikariKeyTheDebugProfileLogsTheMarker() throws IOException {
        Map<String, String> withoutHikariKey = new LinkedHashMap<>(boundLevels(true));
        assertThat(withoutHikariKey.remove(HIKARI_CONFIG_LOGGER)).as("the base file sets the Hikari level").isNotNull();
        applyToGlobalContext(withoutHikariKey);
        // Logback keeps a level that an earlier test set on this JVM-wide logger: inherit root's level, as the merged map says
        globalContext.getLogger(HIKARI_CONFIG_LOGGER).setLevel(null);

        List<ILoggingEvent> events = hikariEventsFor(globalContext.getLogger(HIKARI_CONFIG_LOGGER));

        assertThat(events).as("the capture works and the profile alone would leak").extracting(ILoggingEvent::getFormattedMessage)
                .anyMatch(message -> message.contains(LOG_MARK));
    }
}
