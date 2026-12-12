package org.lowcoder.plugin.mssql;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.mssql.model.MssqlDatasourceConfig;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link MssqlDatasourceConfig#withoutManagerOnlyValues()}, the SQL base's reflection (the class has a public constructor of
 * the ten SQL fields): {@code extParams} is empty and the password null, every other field is kept.
 */
public class MssqlManagerOnlyValuesTest {

    private static final String TAG = "[MssqlManagerOnlyValuesTest] ";
    private static final String EXTRA_MARKER = "V-MS-X";
    private static final String PASSWORD_MARKER = "V-MS-PW";
    private static final String MEMBER_EXT_PARAMS = "extParams";

    @Test
    public void extraParametersAndPasswordAreWithheldAndEveryOtherFieldIsKept() {
        MssqlDatasourceConfig original = MssqlDatasourceConfig.builder()
                .database("app")
                .username("user")
                .password(PASSWORD_MARKER)
                .host("ms.example.org")
                .port(1434L)
                .usingSsl(true)
                .serverTimezone("UTC")
                .isReadonly(true)
                .enableTurnOffPreparedStatement(true)
                .extParams(Map.of("option", EXTRA_MARKER))
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS), EXTRA_MARKER, PASSWORD_MARKER);

        MssqlDatasourceConfig stripped = (MssqlDatasourceConfig) result;
        System.out.println(TAG + "kept: database " + stripped.getDatabase() + ", port " + stripped.getPort());
        assertEquals("app", stripped.getDatabase());
        assertEquals(1434L, stripped.getPort());
        assertNull(stripped.getPassword());
    }
}
