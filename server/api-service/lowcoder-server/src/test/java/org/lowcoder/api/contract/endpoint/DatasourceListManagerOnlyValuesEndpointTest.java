package org.lowcoder.api.contract.endpoint;

import static org.assertj.core.api.Assertions.assertThat;
import static org.lowcoder.domain.permission.model.ResourceAction.MANAGE_DATASOURCES;
import static org.lowcoder.domain.permission.model.ResourceAction.READ_APPLICATIONS;
import static org.lowcoder.domain.permission.model.ResourceAction.USE_DATASOURCES;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;

import java.lang.reflect.Constructor;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.application.ApplicationApiService;
import org.lowcoder.api.contract.support.ContractTestClient;
import org.lowcoder.api.contract.support.EndpointContract;
import org.lowcoder.api.datasource.DatasourceApiService;
import org.lowcoder.api.datasource.DatasourceApiServiceImpl;
import org.lowcoder.api.datasource.DatasourceController;
import org.lowcoder.api.home.SessionUserService;
import org.lowcoder.api.util.GidService;
import org.lowcoder.domain.application.model.Application;
import org.lowcoder.domain.application.repository.ApplicationRepository;
import org.lowcoder.domain.application.service.ApplicationService;
import org.lowcoder.domain.datasource.model.Datasource;
import org.lowcoder.domain.datasource.model.DatasourceStatus;
import org.lowcoder.domain.datasource.service.DatasourceService;
import org.lowcoder.domain.datasource.service.JsDatasourceHelper;
import org.lowcoder.domain.organization.model.MemberRole;
import org.lowcoder.domain.organization.model.OrgMember;
import org.lowcoder.domain.organization.repository.OrganizationRepository;
import org.lowcoder.domain.organization.service.OrgMemberService;
import org.lowcoder.domain.permission.model.ResourcePermission;
import org.lowcoder.domain.permission.model.ResourceRole;
import org.lowcoder.domain.permission.service.ResourcePermissionService;
import org.lowcoder.domain.plugin.client.dto.DatasourcePluginDefinition;
import org.lowcoder.domain.plugin.service.DatasourceMetaInfoService;
import org.lowcoder.domain.user.model.User;
import org.lowcoder.domain.user.service.UserService;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.lowcoder.sdk.constants.Authentication;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;
import org.lowcoder.sdk.models.JsDatasourceConnectionConfig;
import org.lowcoder.sdk.models.Property;
import org.lowcoder.sdk.plugin.graphql.GraphQLDatasourceConfig;
import org.lowcoder.sdk.plugin.mysql.MysqlDatasourceConfig;
import org.lowcoder.sdk.plugin.restapi.RestApiDatasourceConfig;
import org.lowcoder.sdk.util.JsonUtils;
import org.mockito.Mockito;
import org.springframework.http.HttpStatus;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.reactive.server.EntityExchangeResult;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import tools.jackson.databind.JsonNode;

/**
 * P4 of the datasource secrets plan (S2), over HTTP: what the list answers, {@code GET /jsDatasourcePlugins} and
 * {@code GET /{id}} give to a visitor who may only use a datasource, and to one who may manage it. The controller is the
 * production {@link DatasourceController}, the service the production {@link DatasourceApiServiceImpl} (so its permission
 * filter, the manage flag, the order of {@code processDynamicQueryConfig} and the replacement of the config), the id
 * conversion the production {@link GidService} over mocked repositories (as in {@code DatasourceEndpointsContractTest}); the
 * session, the permission map, the stores and the plugin helper are mocks.
 *
 * <p>Markers are per item and per member, {@code <item>-<kind>-<member>}: {@code V-REST-H} is the header of the VIEWER's REST
 * item, {@code O-REST-H} the OWNER's. The configs are the SDK's (REST, GraphQL, JS plugin, MySQL); the plugin modules' classes
 * are tested in their modules ({@code *ManagerOnlyValuesTest}), as they are not on this module's test class path.
 *
 * <p>Limits: there is no security filter chain, and the permission service is a mock (the permission map is what the service
 * reads; its rules are tested in {@code DatasourcePermissionHandlerTest} and {@code ResourcePermissionHandlerTest}).
 */
class DatasourceListManagerOnlyValuesEndpointTest {

    private static final String TAG = "[DatasourceListManagerOnlyValuesEndpointTest] ";
    private static final String VISITOR_ID = Authentication.ANONYMOUS_USER_ID;
    private static final String ORG_ID = "listManagerOnlyOrg";
    private static final String APP_ID = "listManagerOnlyApp";
    private static final String CREATOR_ID = "listManagerOnlyCreator";
    private static final String NOT_AUTHORIZED_KEY = "NOT_AUTHORIZED";
    private static final String REST_TYPE = "restApi";
    private static final String GRAPHQL_TYPE = "graphql";
    private static final String SQL_TYPE = "mysql";
    private static final String JS_TYPE = "jsPlugin";
    private static final String REST_URL = "https://api.example.org/v1";
    private static final String OPERATION_MARKER = "EX-OP";

    private static final String VIEWER_REST = "viewerRest";
    private static final String VIEWER_GRAPHQL = "viewerGraphql";
    private static final String VIEWER_JS = "viewerJs";
    private static final String VIEWER_SQL = "viewerSql";
    private static final String OWNER_REST = "ownerRest";
    private static final String OWNER_JS = "ownerJs";
    private static final String NULL_CONFIG = "nullConfig";

    private static final String DATA = "data";
    private static final String ID = "id";
    private static final String EDIT = "edit";
    private static final String DATASOURCE = "datasource";
    private static final String DATASOURCE_CONFIG = "datasourceConfig";
    private static final String PLUGIN_DEFINITION = "pluginDefinition";
    private static final String QUERY_CONFIG = "queryConfig";
    private static final String MEMBER_BODY = "body";
    private static final String MEMBER_HEADERS = "headers";
    private static final String MEMBER_URL = "url";

    private static final String LIST_BY_ORG = "/listByOrg";
    private static final String LIST_BY_APP = "/listByApp";
    private static final String JS_DATASOURCE_PLUGINS = "/jsDatasourcePlugins";
    private static final String ORG_ID_PARAMETER = "orgId";
    private static final String APP_ID_PARAMETER = "appId";

    private static final Map<String, ResourceRole> ROLES = Map.of(
            VIEWER_REST, ResourceRole.VIEWER, VIEWER_GRAPHQL, ResourceRole.VIEWER, VIEWER_JS, ResourceRole.VIEWER,
            VIEWER_SQL, ResourceRole.VIEWER, OWNER_REST, ResourceRole.OWNER, OWNER_JS, ResourceRole.OWNER,
            NULL_CONFIG, ResourceRole.VIEWER);

    private static final List<String> VIEWER_REST_MARKERS = List.of("V-REST-H", "V-REST-P", "V-REST-F", "V-REST-B");
    private static final List<String> VIEWER_GRAPHQL_MARKERS = List.of("V-GQL-H", "V-GQL-P", "V-GQL-F", "V-GQL-B");
    private static final List<String> VIEWER_JS_MARKERS = List.of("V-JS-JP", "V-JS-JH", "V-JS-JD", "V-JS-JE");
    private static final List<String> VIEWER_SQL_MARKERS = List.of("V-SQL-X");
    private static final List<String> OWNER_REST_MARKERS = List.of("O-REST-H", "O-REST-P", "O-REST-F", "O-REST-B");
    private static final List<String> OWNER_JS_MARKERS = List.of("O-JS-JP", "O-JS-JH", "O-JS-JD", "O-JS-JE");
    private static final List<String> ALL_VIEWER_MARKERS = Stream.of(VIEWER_REST_MARKERS, VIEWER_GRAPHQL_MARKERS,
            VIEWER_JS_MARKERS, VIEWER_SQL_MARKERS).flatMap(List::stream).toList();

    private ResourcePermissionService permissions;

    private static List<Property> properties(String marker) {
        return List.of(new Property("key-" + marker, "value-" + marker));
    }

    private static RestApiDatasourceConfig restConfig(String item) {
        return RestApiDatasourceConfig.builder().url(REST_URL)
                .params(properties(item + "-REST-P")).bodyFormData(properties(item + "-REST-F"))
                .headers(properties(item + "-REST-H")).body(item + "-REST-B").build();
    }

    private static GraphQLDatasourceConfig graphQlConfig(String item) {
        return GraphQLDatasourceConfig.builder().url(REST_URL)
                .params(properties(item + "-GQL-P")).bodyFormData(properties(item + "-GQL-F"))
                .headers(properties(item + "-GQL-H")).body(item + "-GQL-B").build();
    }

    private static JsDatasourceConnectionConfig pluginConfig(String item) {
        JsDatasourceConnectionConfig config = new JsDatasourceConnectionConfig();
        config.put("host", item + "-JS-JP");
        config.put(JsDatasourceConnectionConfig.HEADERS_KEY, List.of(Map.of("key", "Authorization", "value", item + "-JS-JH")));
        config.put("dynamicParamsConfig", Map.of("token", item + "-JS-JD"));
        config.put(JsDatasourceConnectionConfig.EXTRA_KEY, Map.of("spec", item + "-JS-JE"));
        return config;
    }

    private static Datasource datasource(String id, String type, DatasourceConnectionConfig config) {
        Datasource datasource = new Datasource();
        datasource.setId(id);
        datasource.setName("Name " + id);
        datasource.setType(type);
        datasource.setOrganizationId(ORG_ID);
        datasource.setDatasourceStatus(DatasourceStatus.NORMAL);
        datasource.setCreatedBy(CREATOR_ID);
        datasource.setCreatedAt(Instant.EPOCH);
        datasource.setDetailConfig(config);
        return datasource;
    }

    /** The stored datasources, new objects on every call as the repository converts them. */
    private static List<Datasource> stored() {
        return List.of(
                datasource(VIEWER_REST, REST_TYPE, restConfig("V")),
                datasource(VIEWER_GRAPHQL, GRAPHQL_TYPE, graphQlConfig("V")),
                datasource(VIEWER_JS, JS_TYPE, pluginConfig("V")),
                datasource(VIEWER_SQL, SQL_TYPE, MysqlDatasourceConfig.builder().database("app").host("db.example.org")
                        .enableTurnOffPreparedStatement(true).extParams(Map.of("option", "V-SQL-X")).build()),
                datasource(OWNER_REST, REST_TYPE, restConfig("O")),
                datasource(OWNER_JS, JS_TYPE, pluginConfig("O")),
                datasource(NULL_CONFIG, REST_TYPE, null));
    }

    private static GidService gidService() {
        GidService gidService = new GidService();
        ApplicationRepository applications = Mockito.mock(ApplicationRepository.class);
        Mockito.when(applications.findById(anyString())).thenReturn(Mono.empty());
        Mockito.when(applications.findBySlug(anyString())).thenReturn(Flux.empty());
        OrganizationRepository organizations = Mockito.mock(OrganizationRepository.class);
        Mockito.when(organizations.findBySlug(anyString())).thenReturn(Flux.empty());
        ReflectionTestUtils.setField(gidService, "applicationRepository", applications);
        ReflectionTestUtils.setField(gidService, "organizationRepository", organizations);
        return gidService;
    }

    /**
     * A client over the real controller, service and gid service. {@code processDynamicQueryConfig} gives every JS datasource a
     * plugin definition whose {@code queryConfig} holds {@link #OPERATION_MARKER}, as the plugin derives it from the full
     * config; the application {@link #APP_ID} belongs to {@link #ORG_ID}, whose members may read it.
     */
    private ContractTestClient client() {
        ContractTestClient.Builder builder = ContractTestClient.builder();
        SessionUserService session = builder.mock(SessionUserService.class);
        permissions = builder.mock(ResourcePermissionService.class);
        OrgMemberService orgMembers = builder.mock(OrgMemberService.class);
        DatasourceService datasourceService = Mockito.mock(DatasourceService.class, ApplicationEndpointsContractTest.EMPTY_MONO);
        builder.singleton("datasourceService", datasourceService);
        builder.singleton("gidService", gidService());

        Mockito.when(orgMembers.getOrgMember(ORG_ID, VISITOR_ID))
                .thenReturn(Mono.just(new OrgMember(ORG_ID, VISITOR_ID, MemberRole.MEMBER, "CURRENT", 0L)));
        Mockito.when(datasourceService.getByOrgId(ORG_ID)).thenAnswer(invocation -> Flux.fromIterable(stored()));
        Map<String, ResourcePermission> permissionMap = new HashMap<>();
        ROLES.forEach((id, role) -> permissionMap.put(id, ResourcePermission.builder().resourceRole(role).build()));
        Mockito.when(permissions.getMaxMatchingPermission(eq(VISITOR_ID), anyCollection(), eq(USE_DATASOURCES)))
                .thenReturn(Mono.just(permissionMap));
        Mockito.when(permissions.checkResourcePermissionWithError(anyString(), anyString(), any()))
                .thenReturn(Mono.error(new BizException(BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY)));
        Mockito.when(permissions.checkResourcePermissionWithError(VISITOR_ID, OWNER_REST, MANAGE_DATASOURCES)).thenReturn(Mono.empty());
        Mockito.when(datasourceService.getById(OWNER_REST)).thenAnswer(invocation -> Mono.just(stored().get(4)));
        Mockito.when(datasourceService.getById(VIEWER_REST)).thenAnswer(invocation -> Mono.just(stored().get(0)));

        UserService users = Mockito.mock(UserService.class);
        User creator = new User();
        creator.setId(CREATOR_ID);
        creator.setName("Una");
        Mockito.when(users.getByIds(anyCollection())).thenReturn(Mono.just(Map.of(CREATOR_ID, creator)));

        JsDatasourceHelper helper = Mockito.mock(JsDatasourceHelper.class);
        Mockito.when(helper.processDynamicQueryConfig(any())).thenAnswer(invocation -> {
            Datasource datasource = invocation.getArgument(0);
            if (JS_TYPE.equals(datasource.getType())) {
                DatasourcePluginDefinition definition = new DatasourcePluginDefinition();
                definition.put(QUERY_CONFIG, Map.of("operations", List.of(OPERATION_MARKER)));
                datasource.setPluginDefinition(definition);
            }
            return Mono.empty();
        });

        ApplicationService applications = Mockito.mock(ApplicationService.class);
        Mockito.when(applications.findById(APP_ID)).thenReturn(Mono.just(Application.builder().id(APP_ID).organizationId(ORG_ID).build()));
        ApplicationApiService applicationApi = Mockito.mock(ApplicationApiService.class);
        Mockito.when(applicationApi.checkPermissionWithReadableErrorMsg(APP_ID, READ_APPLICATIONS))
                .thenReturn(Mono.just(ResourcePermission.builder().resourceRole(ResourceRole.VIEWER).build()));
        DatasourceMetaInfoService metaInfo = Mockito.mock(DatasourceMetaInfoService.class);
        Mockito.when(metaInfo.isJsDatasourcePlugin(anyString())).thenAnswer(invocation -> JS_TYPE.equals(invocation.getArgument(0)));

        builder.singleton("datasourceApiService", serviceOf(Map.of(SessionUserService.class, session,
                ResourcePermissionService.class, permissions, OrgMemberService.class, orgMembers,
                DatasourceService.class, datasourceService, UserService.class, users, JsDatasourceHelper.class, helper,
                ApplicationService.class, applications, ApplicationApiService.class, applicationApi,
                DatasourceMetaInfoService.class, metaInfo)));
        return builder.controllerWithMockedDependencies(DatasourceController.class).build();
    }

    /** The production service: the collaborators given, a mock for each other one (the list paths do not use them). */
    private static DatasourceApiService serviceOf(Map<Class<?>, Object> collaborators) {
        Constructor<?> constructor = DatasourceApiServiceImpl.class.getDeclaredConstructors()[0];
        Class<?>[] types = constructor.getParameterTypes();
        Object[] arguments = new Object[types.length];
        for (int i = 0; i < types.length; i++) {
            arguments[i] = collaborators.getOrDefault(types[i], Mockito.mock(types[i]));
        }
        try {
            return (DatasourceApiService) constructor.newInstance(arguments);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    private static EntityExchangeResult<byte[]> get(ContractTestClient client, String path, Map<String, String> query) {
        EntityExchangeResult<byte[]> result = client.web().get().uri(builder -> {
            builder.path(path);
            query.forEach(builder::queryParam);
            return builder.build();
        }).exchange().expectBody().returnResult();
        System.out.println(TAG + "GET " + result.getUrl() + " -> " + result.getStatus().value() + " " + body(result));
        return result;
    }

    private static String body(EntityExchangeResult<byte[]> result) {
        return new String(result.getResponseBodyContent(), StandardCharsets.UTF_8);
    }

    /** The element of the answer's {@code data} whose datasource has {@code id}: the item itself or its {@code datasource} member. */
    private static JsonNode item(JsonNode data, String id) {
        for (JsonNode element : data) {
            if (id.equals(datasourceOf(element).get(ID).asString())) {
                return element;
            }
        }
        throw new AssertionError("no item " + id + " in " + data);
    }

    private static JsonNode datasourceOf(JsonNode element) {
        return element.has(DATASOURCE) ? element.get(DATASOURCE) : element;
    }

    private static void assertNoMarker(String item, String json, List<String> markers) {
        for (String marker : markers) {
            assertThat(json).as(item + " must not carry " + marker).doesNotContain(marker);
        }
    }

    private static void assertEveryMarker(String item, String json, List<String> markers) {
        for (String marker : markers) {
            assertThat(json).as(item + " must carry " + marker).contains(marker);
        }
    }

    static Stream<Arguments> listMounts() {
        return Stream.of(Url.DATASOURCE_URL, NewUrl.DATASOURCE_URL).flatMap(mount -> Stream.of(
                Arguments.of(mount + LIST_BY_ORG, ORG_ID_PARAMETER, ORG_ID),
                Arguments.of(mount + LIST_BY_APP, APP_ID_PARAMETER, APP_ID)));
    }

    /**
     * {@code listByOrg} and {@code listByApp} on both mounts. VIEWER items: none of their markers in the config, an empty
     * object for the JS plugin, the explicit JSON null of the REST {@code body}, and an explicit null for the item without a
     * config; the OWNER items: all their markers; every JS item, VIEWER included: the operation of the derived
     * {@code queryConfig}. The raw bytes carry no VIEWER marker anywhere. Catches the replacement removed (the VIEWER markers
     * appear) and the manage flag read as false (the OWNER markers disappear).
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("listMounts")
    void aListGivesAVisitorWhoMayOnlyUseNoManagerOnlyValues_andAManagerTheStoredOnes(String path, String parameter, String id) {
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> result = get(client, path, Map.of(parameter, id));

            assertThat(result.getStatus()).isEqualTo(HttpStatus.OK);
            String raw = body(result);
            assertNoMarker("the raw answer", raw, ALL_VIEWER_MARKERS);
            JsonNode data = JsonUtils.readTree(raw).get(DATA);
            assertThat(data).as("the data of the answer").hasSize(ROLES.size());

            for (String viewer : List.of(VIEWER_REST, VIEWER_GRAPHQL, VIEWER_JS, VIEWER_SQL, NULL_CONFIG)) {
                assertThat(item(data, viewer).get(EDIT).asBoolean()).as(viewer + " edit").isFalse();
            }
            for (String owner : List.of(OWNER_REST, OWNER_JS)) {
                assertThat(item(data, owner).get(EDIT).asBoolean()).as(owner + " edit").isTrue();
            }

            JsonNode viewerRest = datasourceOf(item(data, VIEWER_REST)).get(DATASOURCE_CONFIG);
            assertThat(viewerRest.has(MEMBER_BODY)).as("the body key stays").isTrue();
            assertThat(viewerRest.get(MEMBER_BODY).isNull()).as("the body is an explicit JSON null").isTrue();
            assertThat(viewerRest.get(MEMBER_HEADERS).isArray() && viewerRest.get(MEMBER_HEADERS).isEmpty()).as("headers are []").isTrue();
            assertThat(viewerRest.get(MEMBER_URL).asString()).as("the url is kept").isEqualTo(REST_URL);
            assertNoMarker(VIEWER_REST, viewerRest.toString(), VIEWER_REST_MARKERS);

            assertNoMarker(VIEWER_GRAPHQL, datasourceOf(item(data, VIEWER_GRAPHQL)).get(DATASOURCE_CONFIG).toString(), VIEWER_GRAPHQL_MARKERS);
            assertNoMarker(VIEWER_SQL, datasourceOf(item(data, VIEWER_SQL)).get(DATASOURCE_CONFIG).toString(), VIEWER_SQL_MARKERS);
            assertThat(datasourceOf(item(data, VIEWER_SQL)).get(DATASOURCE_CONFIG).get("enableTurnOffPreparedStatement").asBoolean())
                    .as("the SQL flag is kept").isTrue();

            JsonNode viewerJs = datasourceOf(item(data, VIEWER_JS));
            assertThat(viewerJs.get(DATASOURCE_CONFIG).toString()).as("the JS plugin config of a VIEWER").isEqualTo("{}");
            assertThat(viewerJs.get(PLUGIN_DEFINITION).get(QUERY_CONFIG).toString()).contains(OPERATION_MARKER);

            JsonNode nullConfig = datasourceOf(item(data, NULL_CONFIG));
            assertThat(nullConfig.has(DATASOURCE_CONFIG)).as("the key of the item without a config stays").isTrue();
            assertThat(nullConfig.get(DATASOURCE_CONFIG).isNull()).as("an explicit JSON null").isTrue();

            assertEveryMarker(OWNER_REST, datasourceOf(item(data, OWNER_REST)).get(DATASOURCE_CONFIG).toString(), OWNER_REST_MARKERS);
            JsonNode ownerJs = datasourceOf(item(data, OWNER_JS));
            assertEveryMarker(OWNER_JS, ownerJs.get(DATASOURCE_CONFIG).toString(), OWNER_JS_MARKERS);
            assertThat(ownerJs.get(PLUGIN_DEFINITION).get(QUERY_CONFIG).toString()).contains(OPERATION_MARKER);
        }
    }

    /**
     * {@code GET /jsDatasourcePlugins} for an application reader: the config is null (as before P4), the derived
     * {@code queryConfig} carries the operation of the spec, and no {@code extra} marker is anywhere in the answer.
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("jsMounts")
    void jsDatasourcePluginsGivesNoConfigAndTheDerivedQueryConfig(String mount) {
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> result = get(client, mount + JS_DATASOURCE_PLUGINS, Map.of(APP_ID_PARAMETER, APP_ID));

            assertThat(result.getStatus()).isEqualTo(HttpStatus.OK);
            String raw = body(result);
            assertNoMarker("the raw answer", raw, List.of("V-JS-JE", "O-JS-JE", "V-JS-JP", "O-JS-JP", "V-JS-JH", "O-JS-JH"));
            JsonNode data = JsonUtils.readTree(raw).get(DATA);
            assertThat(data).hasSize(2);
            for (String jsItem : List.of(VIEWER_JS, OWNER_JS)) {
                JsonNode element = datasourceOf(item(data, jsItem));
                assertThat(element.get(DATASOURCE_CONFIG).isNull()).as(jsItem + " config is null").isTrue();
                assertThat(element.get(PLUGIN_DEFINITION).get(QUERY_CONFIG).toString()).as(jsItem + " queryConfig").contains(OPERATION_MARKER);
            }
        }
    }

    static Stream<String> jsMounts() {
        return Stream.of(Url.DATASOURCE_URL, NewUrl.DATASOURCE_URL);
    }

    /**
     * {@code GET /{id}}: the manager gets every marker of the stored config; a VIEWER is NOT_AUTHORIZED, with no marker in the
     * answer.
     */
    @Test
    void getByIdGivesTheManagerEveryMarkerAndAViewerNotAuthorized() {
        try (ContractTestClient client = client()) {
            EntityExchangeResult<byte[]> manager = get(client, Url.DATASOURCE_URL + "/" + OWNER_REST, Map.of());
            assertThat(manager.getStatus()).isEqualTo(HttpStatus.OK);
            assertEveryMarker(OWNER_REST, JsonUtils.readTree(body(manager)).get(DATA).get(DATASOURCE_CONFIG).toString(), OWNER_REST_MARKERS);

            EntityExchangeResult<byte[]> viewer = get(client, Url.DATASOURCE_URL + "/" + VIEWER_REST, Map.of());
            assertNoMarker("the denied answer", body(viewer), VIEWER_REST_MARKERS);
            EndpointContract.assertBizError(viewer, BizError.NOT_AUTHORIZED, NOT_AUTHORIZED_KEY);
        }
    }
}
