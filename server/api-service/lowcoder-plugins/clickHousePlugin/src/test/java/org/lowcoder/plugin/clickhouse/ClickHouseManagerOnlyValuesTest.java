package org.lowcoder.plugin.clickhouse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.clickhouse.model.ClickHouseDatasourceConfig;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link ClickHouseDatasourceConfig#withoutManagerOnlyValues()}: {@code extParams} is empty and the password null, every
 * other field is kept. The class has only a protected constructor, so the SQL base's reflection (public constructors) cannot
 * build it: this test fails without the override.
 */
public class ClickHouseManagerOnlyValuesTest {

    private static final String TAG = "[ClickHouseManagerOnlyValuesTest] ";
    private static final String EXTRA_MARKER = "V-CH-X";
    private static final String PASSWORD_MARKER = "V-CH-PW";
    private static final String MEMBER_EXT_PARAMS = "extParams";

    @Test
    public void extraParametersAndPasswordAreWithheldAndTheDatabaseAndTheFlagsAreKept() {
        ClickHouseDatasourceConfig original = ClickHouseDatasourceConfig.builder()
                .database("analytics")
                .username("user")
                .password(PASSWORD_MARKER)
                .host("ch.example.org")
                .port(8124L)
                .usingSsl(true)
                .serverTimezone("UTC")
                .isReadonly(true)
                .enableTurnOffPreparedStatement(true)
                .extParams(Map.of("option", EXTRA_MARKER))
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS), EXTRA_MARKER, PASSWORD_MARKER);

        ClickHouseDatasourceConfig stripped = (ClickHouseDatasourceConfig) result;
        System.out.println(TAG + "kept: database " + stripped.getDatabase() + ", port " + stripped.getPort());
        assertEquals("analytics", stripped.getDatabase());
        assertEquals(8124L, stripped.getPort());
        assertTrue(stripped.isEnableTurnOffPreparedStatement());
        assertTrue(stripped.isReadonly());
        assertNull(stripped.getPassword());
        assertEquals(Map.of(), stripped.getExtParams());
    }
}
