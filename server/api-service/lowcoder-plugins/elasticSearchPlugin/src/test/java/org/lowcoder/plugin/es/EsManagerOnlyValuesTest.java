package org.lowcoder.plugin.es;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.nullValue;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.es.model.EsDatasourceConfig;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link EsDatasourceConfig#withoutManagerOnlyValues()}: the connection string, which can carry {@code user:password@}, is
 * null in the answer (the key stays); {@code username} and {@code usingSsl} are kept and the password is null.
 */
public class EsManagerOnlyValuesTest {

    private static final String TAG = "[EsManagerOnlyValuesTest] ";
    private static final String USER_INFO_MARKER = "V-ES-E";
    private static final String PASSWORD_MARKER = "V-ES-PW";
    private static final String MEMBER_CONNECTION_STRING = "connectionString";
    private static final String USERNAME = "elastic";

    @Test
    public void theConnectionStringWithUserInfoIsWithheldAndUsernameAndSslAreKept() {
        EsDatasourceConfig original = EsDatasourceConfig.builder()
                .connectionString("https://" + USERNAME + ":" + USER_INFO_MARKER + "@es.example:9200")
                .username(USERNAME)
                .password(PASSWORD_MARKER)
                .usingSsl(true)
                .build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> nullValue(tree, MEMBER_CONNECTION_STRING),
                USER_INFO_MARKER, PASSWORD_MARKER);

        EsDatasourceConfig stripped = (EsDatasourceConfig) result;
        System.out.println(TAG + "kept: username " + stripped.getUsername() + ", ssl " + stripped.getUsingSsl()
                + ", connection string " + stripped.getConnectionString());
        assertNull(stripped.getConnectionString());
        assertNull(stripped.getPassword());
        assertEquals(USERNAME, stripped.getUsername());
        assertTrue(stripped.getUsingSsl());
    }
}
