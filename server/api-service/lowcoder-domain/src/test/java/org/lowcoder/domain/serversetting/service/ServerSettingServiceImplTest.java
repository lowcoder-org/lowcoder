package org.lowcoder.domain.serversetting.service;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.serversetting.model.ServerSetting;
import org.mockito.ArgumentCaptor;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import reactor.core.publisher.Mono;

import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** #1774: the published server settings must carry the value the server itself applies. */
class ServerSettingServiceImplTest {

    private static final String SIGNUP_KEY = "LOWCODER_EMAIL_SIGNUP_ENABLED";
    private static final String EXCLUDED_SET_KEY = "LOWCODER_API_KEY_SECRET";
    private static final String EXCLUDED_DEFAULTED_KEY = "LOWCODER_DB_ENCRYPTION_SALT";
    private static final String ENVIRONMENT_ONLY_KEY = "LOWCODER_X";
    private static final String TEST_ONLY_KEY = "LOWCODER_P10_TEST_ONLY_FLAG";
    private static final List<String> EXCLUDED = List.of(EXCLUDED_SET_KEY, EXCLUDED_DEFAULTED_KEY);

    private static Map<String, String> publish(Map<String, String> defaults, Map<String, String> environment) {
        Map<String, String> published = ServerSettingServiceImpl.publishedValues(defaults, environment, EXCLUDED);
        System.out.println("[ServerSettingServiceImplTest] defaults=" + defaults
                + " environment=" + environment + " published=" + published);
        return published;
    }

    private static void assertPublished(Map<String, String> published, String key, String expected) {
        assertEquals(expected, published.get(key),
                () -> key + ": expected '" + expected + "' but published '" + published.get(key) + "'");
    }

    @Test
    void anUnsetVariablePublishesItsYamlDefault() {
        assertPublished(publish(Map.of(SIGNUP_KEY, "true"), Map.of()), SIGNUP_KEY, "true");
    }

    @Test
    void aSetVariableWinsOverItsDefault() {
        assertPublished(publish(Map.of(SIGNUP_KEY, "true"), Map.of(SIGNUP_KEY, "false")), SIGNUP_KEY, "false");
    }

    @Test
    void aVariableOnlyInTheEnvironmentIsPublished() {
        assertPublished(publish(Map.of(), Map.of(ENVIRONMENT_ONLY_KEY, "1")), ENVIRONMENT_ONLY_KEY, "1");
    }

    @Test
    void anExcludedKeyIsMaskedWhetherSetOrDefaulted() {
        Map<String, String> published = publish(
                Map.of(EXCLUDED_SET_KEY, "default-secret", EXCLUDED_DEFAULTED_KEY, "default-salt"),
                Map.of(EXCLUDED_SET_KEY, "real-secret"));

        assertPublished(published, EXCLUDED_SET_KEY, ServerSettingServiceImpl.MASKED_VALUE);
        assertPublished(published, EXCLUDED_DEFAULTED_KEY, ServerSettingServiceImpl.MASKED_VALUE);
    }

    @Test
    void saveEnvironmentVariablesStoresTheDefaultOfAnUnsetVariable() {
        Assumptions.assumeTrue(System.getenv(TEST_ONLY_KEY) == null, TEST_ONLY_KEY + " is set in this environment");
        Map<String, Object> properties = Map.of("p10.flag", "${" + TEST_ONLY_KEY + ":true}");
        StandardEnvironment environment = new StandardEnvironment();
        environment.getPropertySources().addFirst(new MapPropertySource("p10", properties));
        ServerSettingRepository repository = mock(ServerSettingRepository.class);
        when(repository.save(any(ServerSetting.class)))
                .thenAnswer(invocation -> Mono.just(invocation.getArgument(0)));

        new ServerSettingServiceImpl(environment, repository).saveEnvironmentVariables();

        ArgumentCaptor<ServerSetting> saved = ArgumentCaptor.forClass(ServerSetting.class);
        verify(repository, atLeastOnce()).save(saved.capture());
        Map<String, String> stored = saved.getAllValues().stream()
                .collect(Collectors.toMap(ServerSetting::getKey, ServerSetting::getValue,
                        (first, second) -> second, TreeMap::new));
        // The process environment is the other input: its LOWCODER_ key names. Excluded keys are masked in saved.
        System.out.println("[ServerSettingServiceImplTest] properties=" + properties
                + " environment LOWCODER_ keys=" + System.getenv().keySet().stream()
                        .filter(key -> key.startsWith("LOWCODER_")).sorted().toList()
                + " saved=" + stored);
        String value = stored.get(TEST_ONLY_KEY);
        assertEquals("true", value, () -> TEST_ONLY_KEY + ": expected 'true' but saved '" + value + "'");
    }
}
