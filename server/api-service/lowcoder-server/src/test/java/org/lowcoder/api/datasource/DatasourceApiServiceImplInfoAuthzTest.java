package org.lowcoder.api.datasource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.lowcoder.domain.permission.model.ResourceAction.MANAGE_DATASOURCES;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.service.DatasourceConnectionPool;
import org.lowcoder.domain.datasource.service.impl.ClientBasedConnectionPool;
import org.lowcoder.domain.datasource.service.impl.ClientBasedConnectionPool.ClientBasedDatasourceCacheKey;
import org.lowcoder.domain.permission.model.ResourceAction;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.infra.perf.PerfHelper;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.plugin.common.sql.HikariPerfWrapper;
import org.lowcoder.sdk.util.JsonUtils;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.util.ReflectionTestUtils;

import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

/**
 * P4 of the Snowflake key-pair plan (defect N-2): {@link DatasourceApiServiceImpl#info} answers one datasource's pool statistics
 * to a visitor who may manage it, refuses any other visitor with {@code NOT_AUTHORIZED}, and refuses a missing or blank id with
 * {@code INVALID_PARAMETER} before anything is asked. The pool is the production {@link ClientBasedConnectionPool}, holding the
 * wrapper of a key-pair pool whose properties carry a {@code PrivateKey} object, so that the answer is also serialised with the
 * production mapper.
 *
 * <p>Limits: the permission service is a mock that admits {@code MANAGE_DATASOURCES} on one id; the HTTP status is the
 * controller's and is pinned by the endpoint contract test.
 */
@ExtendWith(MockitoExtension.class)
class DatasourceApiServiceImplInfoAuthzTest {

    private static final String LOG_PREFIX = "[DatasourceApiServiceImplInfoAuthzTest] ";
    private static final String VISITOR_ID = "visitor-info-authz";
    private static final String DATASOURCE_ID = "datasource-info-authz";
    private static final String OTHER_DATASOURCE_ID = "other-datasource-info-authz";
    private static final String HIKARI_PERF_WRAPPER_MAP = "HIKARI_PERF_WRAPPER_MAP";
    private static final String PASSWORD_MARKER = "info-authz-secret-password";

    @Mock
    private SessionUserService sessionUserService;
    @Mock
    private ResourcePermissionService resourcePermissionService;
    @Mock
    private DatasourceConnectionPool datasourceConnectionPool;

    @InjectMocks
    private DatasourceApiServiceImpl service;

    private ClientBasedDatasourceCacheKey registered;

    @AfterEach
    void removeTheWrapper() {
        if (registered != null) {
            wrappers().remove(registered);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<ClientBasedDatasourceCacheKey, HikariPerfWrapper> wrappers() {
        return (Map<ClientBasedDatasourceCacheKey, HikariPerfWrapper>) ReflectionTestUtils.getField(ClientBasedConnectionPool.class, HIKARI_PERF_WRAPPER_MAP);
    }

    private static void say(String format, Object... args) {
        System.out.println(LOG_PREFIX + String.format(format, args));
    }

    /** A key-pair pool of {@link #DATASOURCE_ID} in the production pool, and the service's pool answering as that pool does. */
    private void aKeyPairPoolExists() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        Properties properties = new Properties();
        properties.setProperty("db", "ANALYTICS");
        properties.setProperty("warehouse", "WH");
        properties.setProperty("user", "LOADER");
        properties.setProperty("authenticator", "SNOWFLAKE_JWT");
        properties.put("privateKey", generator.generateKeyPair().getPrivate());
        properties.setProperty("private_key_pwd", PASSWORD_MARKER);
        Datasource datasource = new Datasource();
        datasource.setId(DATASOURCE_ID);
        registered = new ClientBasedDatasourceCacheKey(DATASOURCE_ID, Instant.EPOCH, datasource);
        wrappers().put(registered, HikariPerfWrapper.wrap(datasource, () -> 4, () -> 3, () -> 1, () -> 0, () -> properties, Properties::new));
        ClientBasedConnectionPool pool = new ClientBasedConnectionPool(Mockito.mock(DatasourceMetaInfoService.class), Mockito.mock(PerfHelper.class));
        lenient().when(datasourceConnectionPool.info(any())).thenAnswer(invocation -> pool.info(invocation.getArgument(0)));
    }

    private void visitorWhoMayManage() {
        lenient().when(sessionUserService.getVisitorId()).thenReturn(Mono.just(VISITOR_ID));
        lenient().when(resourcePermissionService.checkResourcePermissionWithError(eq(VISITOR_ID), eq(DATASOURCE_ID), any(ResourceAction.class)))
                .thenAnswer(invocation -> invocation.getArgument(2) == MANAGE_DATASOURCES
                        ? Mono.<Void>empty()
                        : Mono.<Void>error(new BizException(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED")));
    }

    @Test
    void anAuthorisedManagerGetsTheStatisticsOfAKeyPairPoolWithoutAnySecret() throws Exception {
        aKeyPairPoolExists();
        visitorWhoMayManage();

        Object info = service.info(DATASOURCE_ID).block();

        String json = JsonUtils.getObjectMapper().writeValueAsString(info);
        say("manager answer: %s", json);
        assertThat(json).contains("\"total\":4", "\"db\":\"ANALYTICS\"", "\"warehouse\":\"WH\"")
                .doesNotContain(PASSWORD_MARKER, "LOADER", "SNOWFLAKE_JWT", "privateKey", "private_key_pwd", "healthCheck");
        verify(resourcePermissionService).checkResourcePermissionWithError(VISITOR_ID, DATASOURCE_ID, MANAGE_DATASOURCES);
    }

    @Test
    void aVisitorWithoutTheManagePermissionIsNotAuthorizedAndThePoolIsNotAsked() throws Exception {
        aKeyPairPoolExists();
        lenient().when(sessionUserService.getVisitorId()).thenReturn(Mono.just(VISITOR_ID));
        lenient().when(resourcePermissionService.checkResourcePermissionWithError(eq(VISITOR_ID), eq(OTHER_DATASOURCE_ID), any(ResourceAction.class)))
                .thenReturn(Mono.<Void>error(new BizException(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED")));

        StepVerifier.create(service.info(OTHER_DATASOURCE_ID))
                .expectErrorSatisfies(error -> {
                    say("denied: %s", error);
                    assertThat(error).isInstanceOf(BizException.class);
                    assertThat(((BizException) error).getError()).isEqualTo(BizError.NOT_AUTHORIZED);
                })
                .verify();

        verifyNoInteractions(datasourceConnectionPool);
    }

    @Test
    void aVisitorWhoMayOnlyUseTheDatasourceIsNotAuthorized() throws Exception {
        aKeyPairPoolExists();
        lenient().when(sessionUserService.getVisitorId()).thenReturn(Mono.just(VISITOR_ID));
        lenient().when(resourcePermissionService.checkResourcePermissionWithError(eq(VISITOR_ID), eq(DATASOURCE_ID), eq(MANAGE_DATASOURCES)))
                .thenReturn(Mono.<Void>error(new BizException(BizError.NOT_AUTHORIZED, "NOT_AUTHORIZED")));

        StepVerifier.create(service.info(DATASOURCE_ID)).expectErrorSatisfies(error ->
                assertThat(((BizException) error).getError()).isEqualTo(BizError.NOT_AUTHORIZED)).verify();

        verify(datasourceConnectionPool, never()).info(any());
    }

    @Test
    void noVisitorIsNotAuthorized() {
        lenient().when(sessionUserService.getVisitorId()).thenReturn(Mono.empty());

        StepVerifier.create(service.info(DATASOURCE_ID)).expectErrorSatisfies(error ->
                assertThat(((BizException) error).getError()).isEqualTo(BizError.NOT_AUTHORIZED)).verify();

        verifyNoInteractions(resourcePermissionService, datasourceConnectionPool);
    }

    @Test
    void anOmittedOrBlankIdIsInvalidParameterBeforeAnythingIsAsked() {
        for (String missing : new String[] {null, "", "   ", "\t"}) {
            StepVerifier.create(service.info(missing)).expectErrorSatisfies(error -> {
                say("id '%s': %s", missing, error);
                assertThat(error).isInstanceOf(BizException.class);
                assertThat(((BizException) error).getError()).isEqualTo(BizError.INVALID_PARAMETER);
            }).verify();
        }
        verifyNoInteractions(sessionUserService, resourcePermissionService, datasourceConnectionPool);
    }

    @Test
    void aSpecificIdOfAnotherDatasourceListsNothingOfTheKeyPairPool() throws Exception {
        aKeyPairPoolExists();
        lenient().when(sessionUserService.getVisitorId()).thenReturn(Mono.just(VISITOR_ID));
        lenient().when(resourcePermissionService.checkResourcePermissionWithError(eq(VISITOR_ID), eq(OTHER_DATASOURCE_ID), eq(MANAGE_DATASOURCES)))
                .thenReturn(Mono.<Void>empty());

        Object info = service.info(OTHER_DATASOURCE_ID).block();

        assertThat((List<?>) info).as("only the pool of the asked datasource is ever listed").isEmpty();
    }
}
