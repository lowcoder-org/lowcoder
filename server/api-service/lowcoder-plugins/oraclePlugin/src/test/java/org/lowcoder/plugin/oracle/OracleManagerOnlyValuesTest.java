package org.lowcoder.plugin.oracle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.oracle.model.OracleDatasourceConfig;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link OracleDatasourceConfig#withoutManagerOnlyValues()}: the configured {@code jdbcUrl}, which can carry
 * {@code user/password@}, is withheld, so the answer shows the URL computed from host, port and sid or service name;
 * {@code extParams} is empty; {@code sid}, {@code serviceName}, host, port and the flags are kept. The base SQL reflection
 * cannot build this class (its creator is private), so this test also shows that the override does.
 */
public class OracleManagerOnlyValuesTest {

    private static final String TAG = "[OracleManagerOnlyValuesTest] ";
    private static final String URL_MARKER = "V-ORA-O";
    private static final String EXTRA_MARKER = "V-ORA-X";
    private static final String PASSWORD_MARKER = "V-ORA-PW";
    private static final String HOST = "oracle.example.org";
    private static final long PORT = 1522L;
    private static final String SERVICE_NAME = "ORCLPDB";
    private static final String SID = "ORCL";
    private static final String MEMBER_JDBC_URL = "jdbcUrl";
    private static final String MEMBER_EXT_PARAMS = "extParams";

    private static OracleDatasourceConfig.OracleDatasourceConfigBuilder<?, ?> configured() {
        return OracleDatasourceConfig.builder()
                .username("user")
                .password(PASSWORD_MARKER)
                .host(HOST)
                .port(PORT)
                .jdbcUrl("jdbc:oracle:thin:user/" + URL_MARKER + "@//configured.example.org:1521/CFG")
                .enableTurnOffPreparedStatement(true)
                .isReadonly(true)
                .extParams(Map.of("option", EXTRA_MARKER));
    }

    @Test
    public void aConfiguredUrlIsWithheldAndTheServiceNameUrlIsComputed() {
        OracleDatasourceConfig original = configured().serviceName(SERVICE_NAME).build();
        String computed = "jdbc:oracle:thin:@//" + HOST + ":" + PORT + "/" + SERVICE_NAME;

        DatasourceConnectionConfig result = assertWithheld(original, tree -> {
            tree.put(MEMBER_JDBC_URL, computed);
            emptyMap(tree, MEMBER_EXT_PARAMS);
        }, URL_MARKER, EXTRA_MARKER, PASSWORD_MARKER);

        OracleDatasourceConfig stripped = (OracleDatasourceConfig) result;
        System.out.println(TAG + "kept: service " + stripped.getServiceName() + ", url " + stripped.getJdbcUrl());
        assertFalse(stripped.hasJdbcUrl(), "no configured URL is left");
        assertEquals(computed, stripped.getJdbcUrl());
        assertEquals(SERVICE_NAME, stripped.getServiceName());
        assertEquals(HOST, stripped.getHost());
        assertEquals(PORT, stripped.getPort());
        assertTrue(stripped.isReadonly());
        assertTrue(stripped.isEnableTurnOffPreparedStatement());
        assertNull(stripped.getPassword());
    }

    @Test
    public void aSidGivesTheSidUrl() {
        OracleDatasourceConfig original = configured().sid(SID).build();
        String computed = "jdbc:oracle:thin:@" + HOST + ":" + PORT + ":" + SID;

        DatasourceConnectionConfig result = assertWithheld(original, tree -> {
            tree.put(MEMBER_JDBC_URL, computed);
            emptyMap(tree, MEMBER_EXT_PARAMS);
        }, URL_MARKER, EXTRA_MARKER, PASSWORD_MARKER);

        assertEquals(SID, ((OracleDatasourceConfig) result).getSid());
        assertEquals(computed, ((OracleDatasourceConfig) result).getJdbcUrl());
    }
}
