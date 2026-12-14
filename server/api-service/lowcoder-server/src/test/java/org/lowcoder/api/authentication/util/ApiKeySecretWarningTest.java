package org.lowcoder.api.authentication.util;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.AuthProperties;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.config.YamlPropertiesFactoryBean;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.util.ReflectionTestUtils;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;

/**
 * The startup warning for an API key secret that is published with Lowcoder. The published value is read from the
 * shipped {@code application.yaml}; every check that involves it is a boolean, so that a failure cannot print it.
 *
 * <p>Not covered: the second published value, the example of the Traefik guide, which is not repeated here.
 */
class ApiKeySecretWarningTest {

    private static final String LOG_PREFIX = "[ApiKeySecretWarningTest] ";
    private static final String OWN_SECRET = "a-sufficiently-long-secret-for-the-hs256-test-signature";
    private static final String SETTING = "LOWCODER_API_KEY_SECRET";
    private static final String SECRET_PROPERTY = "auth.api-key.secret";
    private static final Pattern DEFAULT_OF_THE_SETTING = Pattern.compile("^\\$\\{" + SETTING + ":(?<value>[^}]+)}$");

    private final ListAppender<ILoggingEvent> events = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger("JWTUtils");

    @BeforeEach
    void capture() {
        events.start();
        logger.addAppender(events);
    }

    @AfterEach
    void release() {
        logger.detachAppender(events);
    }

    private static String shippedDefault() {
        YamlPropertiesFactoryBean yaml = new YamlPropertiesFactoryBean();
        yaml.setResources(new ClassPathResource("application.yaml"));
        Matcher matcher = DEFAULT_OF_THE_SETTING.matcher(yaml.getObject().getProperty(SECRET_PROPERTY));
        assertTrue(matcher.matches(), "application.yaml still ships a default for " + SETTING);
        return matcher.group("value");
    }

    private static AuthProperties propertiesWith(String secret) {
        AuthProperties properties = new AuthProperties();
        properties.getApiKey().setSecret(secret);
        return properties;
    }

    private List<ILoggingEvent> warningsFromSetup(String secret) {
        JWTUtils utils = new JWTUtils();
        ReflectionTestUtils.setField(utils, "authProperties", propertiesWith(secret));
        utils.setup();
        List<ILoggingEvent> warnings = events.list.stream().filter(event -> event.getLevel() == Level.WARN).toList();
        System.out.println(LOG_PREFIX + warnings.size() + " warning(s)");
        return warnings;
    }

    @Test
    void theShippedDefaultLogsOneWarningThatDoesNotHoldIt() {
        String secret = shippedDefault();

        List<ILoggingEvent> warnings = warningsFromSetup(secret);

        assertThat(warnings).hasSize(1);
        assertTrue(warnings.get(0).getFormattedMessage().contains(SETTING), "the warning names the setting");
        events.list.forEach(event -> {
            assertFalse(event.getFormattedMessage().contains(secret), "no event holds the secret");
            assertFalse(Arrays.toString(event.getArgumentArray()).contains(secret), "no log argument holds the secret");
        });
    }

    @Test
    void anOwnSecretLogsNoWarning() {
        assertThat(warningsFromSetup(OWN_SECRET)).isEmpty();
    }

    @Test
    void onlyAPublishedValueIsRecognised() {
        assertTrue(propertiesWith(shippedDefault()).getApiKey().usesPublishedSecret(), "the shipped default");
        assertFalse(propertiesWith(OWN_SECRET).getApiKey().usesPublishedSecret(), "an own secret");
        assertFalse(propertiesWith(null).getApiKey().usesPublishedSecret(), "no secret");
    }
}
