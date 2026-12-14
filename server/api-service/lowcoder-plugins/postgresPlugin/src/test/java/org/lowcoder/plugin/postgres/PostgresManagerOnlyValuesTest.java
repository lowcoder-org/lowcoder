package org.lowcoder.plugin.postgres;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.postgres.model.PostgresDatasourceConfig;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link PostgresDatasourceConfig#withoutManagerOnlyValues()}, the SQL base's reflection (the class has a public constructor
 * of the ten SQL fields): {@code extParams} is empty and the password null, every other field is kept.
 */
public class PostgresManagerOnlyValuesTest {

    private static final String TAG = "[PostgresManagerOnlyValuesTest] ";
    private static final String EXTRA_MARKER = "V-PG-X";
    private static final String PASSWORD_MARKER = "V-PG-PW";
    private static final String MEMBER_EXT_PARAMS = "extParams";

    @Test
    public void extraParametersAndPasswordAreWithheldAndEveryOtherFieldIsKept() {
        PostgresDatasourceConfig original = PostgresDatasourceConfig.builder()
                .database("app")
                .username("user")
                .password(PASSWORD_MARKER)
                .host("pg.example.org")
                .port(5433L)
                .usingSsl(true)
                .serverTimezone("UTC")
                .isReadonly(true)
                .enableTurnOffPreparedStatement(true)
                .extParams(Map.of("option", EXTRA_MARKER))
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS), EXTRA_MARKER, PASSWORD_MARKER);

        PostgresDatasourceConfig stripped = (PostgresDatasourceConfig) result;
        System.out.println(TAG + "kept: database " + stripped.getDatabase() + ", port " + stripped.getPort());
        assertEquals("app", stripped.getDatabase());
        assertEquals(5433L, stripped.getPort());
        assertNull(stripped.getPassword());
    }
}
