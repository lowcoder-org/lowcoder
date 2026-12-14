package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.lowcoder.plugin.snowflake.SnowflakeAuthType.KEY_PAIR;
import static org.lowcoder.plugin.snowflake.SnowflakeAuthType.PASSWORD;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.assertWithheld;
import static org.lowcoder.sdk.contract.ManagerOnlyValuesAssertions.emptyMap;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

/**
 * {@link SnowflakeDatasourceConfig#withoutManagerOnlyValues()}: {@code extParams} (so {@code schema}, {@code warehouse} and
 * {@code role}) is empty, and the password, the private key and its passphrase are null; the effective {@code authType}, the
 * account, database and user stay. The SQL base's reflection would not pass the key fields, so the override builds the config.
 */
public class SnowflakeManagerOnlyValuesTest {

    private static final String TAG = "[SnowflakeManagerOnlyValuesTest] ";
    private static final String EXTRA_MARKER = "V-SNOW-X";
    private static final String PASSWORD_MARKER = "V-SNOW-PW";
    private static final String KEY_MARKER = "V-SNOW-K";
    private static final String PASSPHRASE_MARKER = "V-SNOW-KP";
    private static final String MEMBER_EXT_PARAMS = "extParams";

    private static SnowflakeDatasourceConfig.SnowflakeDatasourceConfigBuilder base() {
        return SnowflakeDatasourceConfig.builder()
                .host("account.example")
                .database("db")
                .username("user")
                .password(PASSWORD_MARKER)
                .extParams(Map.of("schema", EXTRA_MARKER, "warehouse", EXTRA_MARKER, "role", EXTRA_MARKER));
    }

    @Test
    public void aKeyPairConfigWithholdsTheKeyThePassphraseThePasswordAndTheExtraParametersAndKeepsTheMode() {
        SnowflakeDatasourceConfig original = base().authType(KEY_PAIR).privateKey(KEY_MARKER).privateKeyPassphrase(PASSPHRASE_MARKER).build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS),
                EXTRA_MARKER, PASSWORD_MARKER, KEY_MARKER, PASSPHRASE_MARKER);

        SnowflakeDatasourceConfig stripped = (SnowflakeDatasourceConfig) result;
        System.out.println(TAG + "kept: mode " + stripped.getAuthType() + ", host " + stripped.getHost() + ", key " + stripped.getPrivateKey());
        assertEquals(KEY_PAIR, stripped.getAuthType());
        assertNull(stripped.getPrivateKey());
        assertNull(stripped.getPrivateKeyPassphrase());
        assertNull(stripped.getPassword());
        assertEquals("account.example", stripped.getHost());
        assertEquals("db", stripped.getDatabase());
    }

    @Test
    public void anOmittedModeWithAStoredKeyStaysKeyPairInTheAnswer() {
        SnowflakeDatasourceConfig original = base().privateKey(KEY_MARKER).build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS),
                EXTRA_MARKER, PASSWORD_MARKER, KEY_MARKER);

        assertEquals(KEY_PAIR, ((SnowflakeDatasourceConfig) result).getAuthType());
        assertEquals(KEY_PAIR, original.getAuthType(), "the original is not changed");
    }

    @Test
    public void aPasswordConfigWithholdsThePasswordAndTheExtraParametersAndKeepsTheMode() {
        SnowflakeDatasourceConfig original = base().authType(PASSWORD).build();

        DatasourceConnectionConfig result = assertWithheld(original, tree -> emptyMap(tree, MEMBER_EXT_PARAMS), EXTRA_MARKER, PASSWORD_MARKER);

        assertEquals(PASSWORD, ((SnowflakeDatasourceConfig) result).getAuthType());
    }
}
