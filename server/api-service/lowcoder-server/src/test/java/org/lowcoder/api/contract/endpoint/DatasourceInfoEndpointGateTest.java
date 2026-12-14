package org.lowcoder.api.contract.endpoint;

import static org.assertj.core.api.Assertions.assertThat;
import static org.lowcoder.domain.permission.model.ResourceAction.MANAGE_DATASOURCES;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;

import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.security.KeyPairGenerator;
import java.time.Instant;
import java.util.Map;
import java.util.Properties;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.contract.support.ContractTestClient;
import org.lowcoder.api.contract.support.EndpointContract;
import org.lowcoder.api.datasource.DatasourceApiService;
import org.lowcoder.api.datasource.DatasourceApiServiceImpl;
import org.lowcoder.api.datasource.DatasourceController;
import org.lowcoder.api.datasource.DatasourceEndpoints;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.api.util.GidService;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.model.DatasourceDO;
import org.lowcoder.domain.datasource.repository.DatasourceDORepository;
import org.lowcoder.domain.datasource.service.DatasourceConnectionPool;
import org.lowcoder.domain.datasource.service.impl.ClientBasedConnectionPool;
import org.lowcoder.domain.datasource.service.impl.ClientBasedConnectionPool.ClientBasedDatasourceCacheKey;
import org.lowcoder.domain.permission.model.ResourceAction;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.infra.perf.PerfHelper;
import org.lowcoder.sdk.constants.Authentication;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.plugin.common.sql.HikariPerfWrapper;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.EntityExchangeResult;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * P4 of the Snowflake key-pair plan, over HTTP: {@code GET /api/datasources/info} through the production
 * {@link DatasourceController}, the production {@link DatasourceApiServiceImpl} (so its real permission gate), the production
 * {@link GidService} and the production {@link ClientBasedConnectionPool} holding a key-pair pool whose properties carry a
 * {@code PrivateKey} object. A manager gets 200 and no secret; a visitor who may not manage gets NOT_AUTHORIZED; a gid that names
 * no datasource gets that same NOT_AUTHORIZED, instead of an empty success that skips the gate; no id is INVALID_PARAMETER.
 *
 * <p>Limits: the permission service and the session are mocks (the answer of the gate, not its rules, is what is pinned), and
 * the harness serialises with the production mapper but runs without the security filter chain.
 */
class DatasourceInfoEndpointGateTest {

    private static final EndpointContract CONTRACT = new EndpointContract(DatasourceEndpoints.class);
    /** The harness's default visitor. */
    private static final String VISITOR_ID = Authentication.ANONYMOUS_USER_ID;
    private static final String MANAGED_ID = "datasourceInfoGateManaged";
    private static final String FOREIGN_ID = "datasourceInfoGateForeign";
    private static final String FOREIGN_GID = "gid-info-gate-foreign";
    private static final String UNKNOWN_GID = "gid-info-gate-unknown";
    private static final String DATASOURCE_ID_PARAMETER = "datasourceId";
    private static final String NOT_AUTHORIZED_KEY = "NOT_AUTHORIZED";
    private static final String HIKARI_PERF_WRAPPER_MAP = "HIKARI_PERF_WRAPPER_MAP";
    private static final String SECRET_MARKER = "info-gate-secret";

    private ClientBasedDatasourceCacheKey registered;
    private ResourcePermissionService permissionGate;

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

    private void registerKeyPairPool() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        Properties properties = new Properties();
        properties.setProperty("db", "ANALYTICS");
        properties.setProperty("role", "ANALYST");
        properties.setProperty("authenticator", "SNOWFLAKE_JWT");
        properties.put("privateKey", generator.generateKeyPair().getPrivate());
        properties.setProperty("private_key_pwd", SECRET_MARKER);
        Datasource datasource = new Datasource();
        datasource.setId(MANAGED_ID);
        registered = new ClientBasedDatasourceCacheKey(MANAGED_ID, Instant.EPOCH, datasource);
        wrappers().put(registered, HikariPerfWrapper.wrap(datasource, () -> 4, () -> 3, () -> 1, () -> 0, () -> properties, Properties::new));
    }

    /** A client over the real controller, service, gid service and pool; only the session, the permission service and the stores are mocks. */
    private ContractTestClient client() {
        ContractTestClient.Builder builder = ContractTestClient.builder();
        SessionUserService session = builder.mock(SessionUserService.class);
        ResourcePermissionService permissions = builder.mock(ResourcePermissionService.class);
        permissionGate = permissions;
        Mockito.when(permissions.checkResourcePermissionWithError(anyString(), anyString(), any(ResourceAction.class)))
                .thenReturn(Mono.error(new BizException(BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY)));
        Mockito.when(permissions.checkResourcePermissionWithError(eq(VISITOR_ID), eq(MANAGED_ID), eq(MANAGE_DATASOURCES))).thenReturn(Mono.empty());

        DatasourceDORepository store = Mockito.mock(DatasourceDORepository.class);
        Mockito.when(store.findByGid(anyString())).thenReturn(Flux.empty());
        DatasourceDO foreign = new DatasourceDO();
        foreign.setId(FOREIGN_ID);
        foreign.setGid(FOREIGN_GID);
        Mockito.when(store.findByGid(FOREIGN_GID)).thenReturn(Flux.just(foreign));
        GidService gidService = new GidService();
        ReflectionTestUtils.setField(gidService, "datasourceDORepository", store);
        builder.singleton("gidService", gidService);

        ClientBasedConnectionPool clientPool = new ClientBasedConnectionPool(Mockito.mock(DatasourceMetaInfoService.class), Mockito.mock(PerfHelper.class));
        DatasourceConnectionPool pool = Mockito.mock(DatasourceConnectionPool.class);
        Mockito.when(pool.info(any())).thenAnswer(invocation -> clientPool.info(invocation.getArgument(0)));
        builder.singleton("datasourceApiService", serviceOf(session, permissions, pool));
        return builder.controllerWithMockedDependencies(DatasourceController.class).build();
    }

    /** The production service; its collaborators other than these three are unused on the {@code info} path and left null. */
    private static DatasourceApiService serviceOf(SessionUserService session, ResourcePermissionService permissions, DatasourceConnectionPool pool) {
        Constructor<?> constructor = DatasourceApiServiceImpl.class.getDeclaredConstructors()[0];
        Object[] arguments = new Object[constructor.getParameterCount()];
        Class<?>[] types = constructor.getParameterTypes();
        for (int i = 0; i < types.length; i++) {
            if (types[i] == SessionUserService.class) {
                arguments[i] = session;
            } else if (types[i] == ResourcePermissionService.class) {
                arguments[i] = permissions;
            } else if (types[i] == DatasourceConnectionPool.class) {
                arguments[i] = pool;
            }
        }
        try {
            return (DatasourceApiService) constructor.newInstance(arguments);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void aManagerGets200AndTheStatisticsOfAKeyPairPoolWithoutAnySecret() throws Exception {
        registerKeyPairPool();
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> result = CONTRACT.exchange(client, "info", Map.of(DATASOURCE_ID_PARAMETER, MANAGED_ID), null);

            String body = new String(result.getResponseBodyContent(), StandardCharsets.UTF_8);
            assertThat(result.getStatus()).isEqualTo(HttpStatus.OK);
            assertThat(body).contains("\"total\":4", "\"db\":\"ANALYTICS\"", "\"role\":\"ANALYST\"")
                    .doesNotContain(SECRET_MARKER, "SNOWFLAKE_JWT", "privateKey", "private_key_pwd", "healthCheck");
        }
    }

    @Test
    void aVisitorWhoMayNotManageTheDatasourceGetsNotAuthorized() throws Exception {
        registerKeyPairPool();
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> result = CONTRACT.exchange(client, "info", Map.of(DATASOURCE_ID_PARAMETER, FOREIGN_ID), null);

            EndpointContract.assertBizError(result, BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY);
        }
    }

    /**
     * The unknown gid is compared with an existing gid of a datasource the visitor may not manage: the conversion resolves that one
     * to its object id (the gate is asked for it, so the test fails if the conversion stopped resolving existing gids), and both
     * are answered alike.
     */
    @Test
    void aGidThatNamesNoDatasourceGetsTheSameNotAuthorizedAsAnExistingUnauthorizedGid() {
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> unknown = CONTRACT.exchange(client, "info", Map.of(DATASOURCE_ID_PARAMETER, UNKNOWN_GID), null);
            Mockito.verify(permissionGate, Mockito.never()).checkResourcePermissionWithError(anyString(), eq(UNKNOWN_GID), any(ResourceAction.class));
            Mockito.verifyNoInteractions(permissionGate);

            EntityExchangeResult<byte[]> foreign = CONTRACT.exchange(client, "info", Map.of(DATASOURCE_ID_PARAMETER, FOREIGN_GID), null);
            Mockito.verify(permissionGate).checkResourcePermissionWithError(VISITOR_ID, FOREIGN_ID, MANAGE_DATASOURCES);

            EndpointContract.assertBizError(unknown, BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY);
            EndpointContract.assertBizError(foreign, BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY);
            assertThat(unknown.getStatus()).isEqualTo(foreign.getStatus());
            assertThat(new String(unknown.getResponseBodyContent(), StandardCharsets.UTF_8))
                    .isEqualTo(new String(foreign.getResponseBodyContent(), StandardCharsets.UTF_8));
        }
    }

    @Test
    void noIdOrABlankIdIsInvalidParameterAndNothingIsListed() {
        try (ContractTestClient client = client()) {
            for (Map<String, ?> query : new Map[] {Map.of(), Map.of(DATASOURCE_ID_PARAMETER, ""), Map.of(DATASOURCE_ID_PARAMETER, "  ")}) {
                EntityExchangeResult<byte[]> result = CONTRACT.exchange(client, "info", query, null);
                EndpointContract.assertBizError(result, BizError.INVALID_PARAMETER, BizError.INVALID_PARAMETER.name(), "id");
            }
        }
    }
}
