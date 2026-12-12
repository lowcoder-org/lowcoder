package org.lowcoder.domain.datasource.repository;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.model.DatasourceDO;
import org.lowcoder.domain.datasource.service.JsDatasourceHelper;
import org.lowcoder.domain.encryption.EncryptionService;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.sdk.util.JsonUtils;
import org.slf4j.LoggerFactory;
import org.springframework.test.util.ReflectionTestUtils;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import reactor.core.publisher.Mono;

/**
 * P12b: when a stored config cannot be resolved, the repository logs the datasource id, type and exception class, and
 * neither the stored map (marker {@code MAP-MARK}) nor the exception message (marker {@code CAUSE-MARK}). Both the
 * formatted message and the rendered throwable (stack trace with causes) of every captured event are searched.
 *
 * <p>Limits: the repository is real and its collaborators are mocks; the Mongo store is not involved. The
 * {@code JsonUtils} logger is captured too, but what it logs is P12d's concern, so nothing is asserted on it.
 */
class DatasourceRepositoryResolveErrorLogTest {

    private static final Duration TIMEOUT = Duration.ofSeconds(20);
    private static final String DATASOURCE_ID = "dsP12b";
    private static final String DATASOURCE_TYPE = "p12bType";
    private static final String MAP_MARK = "MAP-MARK";
    private static final String CAUSE_MARK = "CAUSE-MARK";
    private static final String LOG_PREFIX = "[DatasourceRepositoryResolveErrorLogTest] ";

    private final Logger repositoryLogger = (Logger) LoggerFactory.getLogger(DatasourceRepository.class);
    private final Logger jsonUtilsLogger = (Logger) LoggerFactory.getLogger(JsonUtils.class);
    private final ListAppender<ILoggingEvent> repositoryEvents = new ListAppender<>();
    private final ListAppender<ILoggingEvent> jsonUtilsEvents = new ListAppender<>();

    private DatasourceDORepository store;
    private DatasourceRepository repository;

    @BeforeEach
    void repositoryWithMockedCollaborators() {
        repositoryEvents.start();
        jsonUtilsEvents.start();
        repositoryLogger.addAppender(repositoryEvents);
        jsonUtilsLogger.addAppender(jsonUtilsEvents);

        store = mock(DatasourceDORepository.class);
        JsDatasourceHelper jsDatasourceHelper = mock(JsDatasourceHelper.class);
        when(jsDatasourceHelper.fillPluginDefinition(any(Datasource.class))).thenReturn(Mono.empty());
        DatasourceMetaInfoService metaInfoService = mock(DatasourceMetaInfoService.class);
        when(metaInfoService.resolveDetailConfig(any(), any())).thenThrow(new IllegalStateException(CAUSE_MARK));
        repository = new DatasourceRepository();
        ReflectionTestUtils.setField(repository, "repository", store);
        ReflectionTestUtils.setField(repository, "jsDatasourceHelper", jsDatasourceHelper);
        ReflectionTestUtils.setField(repository, "datasourceMetaInfoService", metaInfoService);
        ReflectionTestUtils.setField(repository, "encryptionService", mock(EncryptionService.class));
    }

    @AfterEach
    void releaseLogs() {
        repositoryLogger.detachAppender(repositoryEvents);
        jsonUtilsLogger.detachAppender(jsonUtilsEvents);
        repositoryEvents.stop();
        jsonUtilsEvents.stop();
    }

    private static String rendered(ILoggingEvent event) {
        return event.getFormattedMessage() + "\n" + ThrowableProxyUtil.asString(event.getThrowableProxy());
    }

    @Test
    void aStoredConfigThatFailsToResolveIsLoggedWithoutItsMapOrTheExceptionMessage() {
        DatasourceDO stored = new DatasourceDO();
        stored.setId(DATASOURCE_ID);
        stored.setType(DATASOURCE_TYPE);
        stored.setDetailConfig(Map.of("password", MAP_MARK));
        when(store.findById(DATASOURCE_ID)).thenReturn(Mono.just(stored));

        Datasource loaded = repository.findById(DATASOURCE_ID).block(TIMEOUT);

        List<ILoggingEvent> errors = repositoryEvents.list.stream().filter(event -> event.getLevel() == Level.ERROR).toList();
        errors.forEach(event -> System.out.println(LOG_PREFIX + "ERROR " + rendered(event)));
        jsonUtilsEvents.list.forEach(event -> System.out.println(LOG_PREFIX + "JsonUtils " + event.getLevel() + " " + event.getFormattedMessage()));

        assertThat(errors).as("the resolve ERROR event exists").hasSize(1);
        String message = errors.get(0).getFormattedMessage();
        assertThat(message).contains(DATASOURCE_ID).contains(DATASOURCE_TYPE).contains(IllegalStateException.class.getName());
        for (ILoggingEvent event : repositoryEvents.list) {
            assertThat(event.getFormattedMessage()).as("formatted message").doesNotContain(MAP_MARK).doesNotContain(CAUSE_MARK);
            assertThat(ThrowableProxyUtil.asString(event.getThrowableProxy())).as("rendered throwable").doesNotContain(MAP_MARK).doesNotContain(CAUSE_MARK);
        }
        assertThat(loaded).as("today's onErrorResume: the datasource comes back").isNotNull();
        assertThat(loaded.getId()).isEqualTo(DATASOURCE_ID);
        assertThat(loaded.getDetailConfig()).as("without a config").isNull();
    }

    @Test
    void controlTheRenderedThrowableCheckSeesTheExceptionMessageWhenThrowableIsLogged() {
        // proves the rendered-throwable assertion above can see the marker: log the throwable on purpose
        repositoryLogger.error("control", new IllegalStateException(CAUSE_MARK));

        ILoggingEvent event = repositoryEvents.list.get(0);
        assertThat(event.getFormattedMessage()).doesNotContain(CAUSE_MARK);
        assertThat(ThrowableProxyUtil.asString(event.getThrowableProxy())).contains(CAUSE_MARK);
    }
}
