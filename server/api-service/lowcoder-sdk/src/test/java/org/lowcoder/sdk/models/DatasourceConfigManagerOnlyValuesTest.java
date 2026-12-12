package org.lowcoder.sdk.models;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyList;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.nullValue;

import java.util.List;
import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.plugin.graphql.GraphQLDatasourceConfig;
import org.lowcoder.sdk.plugin.mysql.MysqlDatasourceConfig;
import org.lowcoder.sdk.plugin.restapi.RestApiDatasourceConfig;

/**
 * {@link DatasourceConnectionConfig#withoutManagerOnlyValues()} of the SDK's own configs: REST, GraphQL, the JS plugin
 * config and, for the SQL base's reflection, MySQL. Each result's {@code Public} JSON carries none of the markers
 * (format {@code <item>-<member>}), equals the original's with exactly the withheld members replaced, and leaves the
 * original unchanged (see {@code ManagerOnlyValuesAssertions}). The plugin modules' configs are tested in their modules.
 */
class DatasourceConfigManagerOnlyValuesTest {

    private static final String TAG = "[DatasourceConfigManagerOnlyValuesTest] ";
    private static final String URL = "https://api.example.org/v1";
    private static final String MEMBER_PARAMS = "params";
    private static final String MEMBER_BODY = "body";
    private static final String MEMBER_FORM_DATA = "bodyFormData";
    private static final String MEMBER_HEADERS = "headers";
    private static final String MEMBER_EXT_PARAMS = "extParams";
    private static final String REST_HEADER = "V-REST-H";
    private static final String REST_PARAM = "V-REST-P";
    private static final String REST_FORM = "V-REST-F";
    private static final String REST_BODY = "V-REST-B";
    private static final String GRAPHQL_HEADER = "V-GQL-H";
    private static final String GRAPHQL_PARAM = "V-GQL-P";
    private static final String GRAPHQL_FORM = "V-GQL-F";
    private static final String GRAPHQL_BODY = "V-GQL-B";
    private static final String JS_PARAM = "V-JS-JP";
    private static final String JS_HEADER = "V-JS-JH";
    private static final String JS_DYNAMIC = "V-JS-JD";
    private static final String JS_EXTRA = "V-JS-JE";
    private static final String SQL_EXTRA = "V-SQL-X";
    private static final String SQL_PASSWORD = "V-SQL-PW";
    private static final String JS_TYPE = "jsPlugin";

    private static List<Property> properties(String marker) {
        return List.of(new Property("key-" + marker, "value-" + marker));
    }

    @Test
    void restApiWithholdsParamsBodyFormDataAndHeadersAndKeepsTheRest() {
        RestApiDatasourceConfig original = RestApiDatasourceConfig.builder()
                .url(URL)
                .params(properties(REST_PARAM))
                .bodyFormData(properties(REST_FORM))
                .headers(properties(REST_HEADER))
                .body(REST_BODY)
                .forwardCookies(Set.of("session-cookie"))
                .forwardAllCookies(true)
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> {
            emptyList(tree, MEMBER_PARAMS);
            emptyList(tree, MEMBER_FORM_DATA);
            emptyList(tree, MEMBER_HEADERS);
            nullValue(tree, MEMBER_BODY);
        }, REST_HEADER, REST_PARAM, REST_FORM, REST_BODY);

        RestApiDatasourceConfig stripped = (RestApiDatasourceConfig) result;
        System.out.println(TAG + "REST kept: url " + stripped.getUrl() + ", cookies " + stripped.getForwardCookies());
        assertEquals(URL, stripped.getUrl());
        assertEquals(Set.of("session-cookie"), stripped.getForwardCookies());
    }

    @Test
    void graphQlWithholdsParamsBodyFormDataAndHeadersAndKeepsTheRest() {
        GraphQLDatasourceConfig original = GraphQLDatasourceConfig.builder()
                .url(URL)
                .params(properties(GRAPHQL_PARAM))
                .bodyFormData(properties(GRAPHQL_FORM))
                .headers(properties(GRAPHQL_HEADER))
                .body(GRAPHQL_BODY)
                .forwardCookies(Set.of("session-cookie"))
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> {
            emptyList(tree, MEMBER_PARAMS);
            emptyList(tree, MEMBER_FORM_DATA);
            emptyList(tree, MEMBER_HEADERS);
            nullValue(tree, MEMBER_BODY);
        }, GRAPHQL_HEADER, GRAPHQL_PARAM, GRAPHQL_FORM, GRAPHQL_BODY);

        assertEquals(URL, ((GraphQLDatasourceConfig) result).getUrl());
    }

    @Test
    void jsPluginConfigWithholdsEveryEntryAndKeepsTheTransientDefinitionAndType() {
        JsDatasourceConnectionConfig original = new JsDatasourceConnectionConfig();
        Map<String, Object> definition = Map.of("id", JS_TYPE);
        original.setDefinition(definition);
        original.setType(JS_TYPE);
        original.put("host", JS_PARAM);
        original.put(JsDatasourceConnectionConfig.HEADERS_KEY, List.of(Map.of("key", "Authorization", "value", JS_HEADER)));
        original.put("dynamicParamsConfig", Map.of("token", JS_DYNAMIC));
        original.put(JsDatasourceConnectionConfig.EXTRA_KEY, Map.of("spec", JS_EXTRA));

        DatasourceConnectionConfig result = assertWithheld(original, tree -> tree.removeAll(), JS_PARAM, JS_HEADER, JS_DYNAMIC, JS_EXTRA);

        JsDatasourceConnectionConfig stripped = (JsDatasourceConnectionConfig) result;
        assertEquals(0, stripped.size(), "the result is an empty map");
        assertEquals(JS_TYPE, stripped.getType());
        assertSame(definition, stripped.getDefinition());
    }

    @Test
    void jsPluginConfigWithoutDefinitionGivesAnEmptyMap() {
        JsDatasourceConnectionConfig original = new JsDatasourceConnectionConfig();
        original.put("host", JS_PARAM);

        DatasourceConnectionConfig result = assertWithheld(original, tree -> tree.removeAll(), JS_PARAM);

        assertEquals(0, ((JsDatasourceConnectionConfig) result).size());
    }

    @Test
    void sqlBaseReflectionWithholdsExtParamsAndKeepsEveryOtherField() {
        MysqlDatasourceConfig original = MysqlDatasourceConfig.builder()
                .database("db")
                .username("user")
                .password(SQL_PASSWORD)
                .host("db.example.org")
                .port(3307L)
                .usingSsl(true)
                .serverTimezone("UTC")
                .isReadonly(true)
                .enableTurnOffPreparedStatement(true)
                .extParams(Map.of("option", SQL_EXTRA))
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS), SQL_EXTRA, SQL_PASSWORD);

        MysqlDatasourceConfig stripped = (MysqlDatasourceConfig) result;
        System.out.println(TAG + "MySQL kept: database " + stripped.getDatabase() + ", password " + stripped.getPassword());
        assertEquals("db", stripped.getDatabase());
        assertEquals(3307L, stripped.getPort());
        assertNull(stripped.getPassword());
        assertEquals(Map.of(), stripped.getExtParams());
    }

    @Test
    void aConfigClassWithoutAnOverrideReturnsItself() {
        DatasourceConnectionConfig config = new DatasourceConnectionConfig() {
            @Override
            public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig) {
                return detailConfig;
            }
        };

        assertSame(config, config.withoutManagerOnlyValues());
    }
}
