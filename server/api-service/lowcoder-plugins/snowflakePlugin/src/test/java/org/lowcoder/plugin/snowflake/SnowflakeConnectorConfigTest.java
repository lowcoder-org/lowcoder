package org.lowcoder.plugin.snowflake;

import com.zaxxer.hikari.HikariConfig;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason;
import org.lowcoder.sdk.exception.PluginCommonError;
import org.lowcoder.sdk.exception.PluginException;

import java.security.PrivateKey;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.TreeSet;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.plugin.snowflake.SnowflakeAuthType.KEY_PAIR;

/**
 * Unit SN-2 (task L5-7): what {@link SnowflakeConnector#setUpConfigs} puts on the Hikari config: the JDBC URL of the account
 * and the {@code db}, {@code user} and {@code password} data-source properties, without a server.
 *
 * <p>Key-pair mode (plan P3): the properties {@code setUpConfigs} sets in each mode, and every message key {@code validateConfig}
 * can return, which {@code setUpConfigs} repeats as a {@code PluginException} because a stored config can bypass save.
 *
 * <p>Limits: the URL is compared as text; the Snowflake driver is not asked to parse it (there is no Snowflake account in the
 * tests; the login itself is in {@code SnowflakeDriverStubTest}). The data source form that produces the config is in the
 * client, not here.
 */
public class SnowflakeConnectorConfigTest {

    static final String ACCOUNT = "xy-12345";
    static final String SUFFIX = ".snowflakecomputing.com";
    static final String DATABASE = "analytics";
    static final String USER = "loader";
    static final String PASSWORD = "secret";
    static final String DRIVER = "net.snowflake.client.jdbc.SnowflakeDriver";
    static final String URL_PREFIX = "jdbc:snowflake://";
    static final String PASSWORD_PROPERTY = "password";

    private final SnowflakeConnector connector = new SnowflakeConnector();

    private HikariConfig configured(String host, String database, String username, String password) {
        SnowflakeDatasourceConfig datasource = SnowflakeDatasourceConfig.builder().host(host).database(database).username(username).password(password).build();
        HikariConfig config = new HikariConfig();
        connector.setUpConfigs(datasource, config);
        System.out.println("[SnowflakeConnectorConfigTest] url " + config.getJdbcUrl() + ", properties " + describe(config.getDataSourceProperties()));
        return config;
    }

    private static String describe(Properties properties) {
        return new java.util.TreeMap<>(properties).toString();
    }

    @Test
    public void urlIsTheAccountHostAndPropertiesCarryDatabaseUserAndPassword() {
        HikariConfig config = configured(ACCOUNT, DATABASE, USER, PASSWORD);
        assertEquals(URL_PREFIX + ACCOUNT + SUFFIX + "/", config.getJdbcUrl());
        Properties properties = config.getDataSourceProperties();
        assertEquals(DATABASE, properties.get("db"));
        assertEquals(USER, properties.get("user"));
        assertEquals(PASSWORD, properties.get("password"));
        assertEquals(3, properties.size(), "only db, user and password are set");
        assertEquals(DRIVER, connector.getJdbcDriver());
    }

    @Test
    public void hostDatabaseAndUserAreTrimmedByTheConfigAndThePasswordIsNot() {
        HikariConfig config = configured("  " + ACCOUNT + "  ", "  " + DATABASE + " ", " " + USER + " ", " " + PASSWORD + " ");
        assertEquals(URL_PREFIX + ACCOUNT + SUFFIX + "/", config.getJdbcUrl());
        assertEquals(DATABASE, config.getDataSourceProperties().get("db"));
        assertEquals(USER, config.getDataSourceProperties().get("user"));
        assertEquals(" " + PASSWORD + " ", config.getDataSourceProperties().get("password"));
    }

    @Test
    public void blankUserIsSetAsAnEmptyStringInPasswordMode() {
        HikariConfig config = configured(ACCOUNT, DATABASE, null, PASSWORD);
        assertEquals("", config.getDataSourceProperties().get("user"));
    }

    /** Connection creation repeats the inherited host and database checks of save and test: a stored config can bypass save. */
    @Test
    public void connectionCreationRefusesABlankDatabaseAndAnInvalidHostLikeSaveDoes() {
        assertRefusedWith(SnowflakeDatasourceConfig.builder().host(ACCOUNT).username(USER).password(PASSWORD).build(), "DATABASE_NAME_EMPTY");
        assertRefusedWith(SnowflakeDatasourceConfig.builder().host("xy/12345").database(DATABASE).username(USER).password(PASSWORD).build(), "HOST_WITH_COLON");
        assertRefusedWith(SnowflakeDatasourceConfig.builder().host("xy:443").database(DATABASE).username(USER).password(PASSWORD).build(), "HOST_WITH_COLON");
        assertRefusedWith(SnowflakeDatasourceConfig.builder().database(DATABASE).username(USER).password(PASSWORD).build(), "HOST_EMPTY_PLZ_CHECK");
        assertRefusedWith(keyPairConfig().database(" ").build(), "DATABASE_NAME_EMPTY");
        assertRefusedWith(keyPairConfig().host("a/b").build(), "HOST_WITH_COLON");
    }

    /**
     * Shows what the account host is used for: it is put in front of the suffix as given. An account identifier that already
     * ends in the suffix (the form's help text shows the full host name) gets it twice, and a value with a slash gives a URL
     * with a path inside the host part. Asserted as today's text; reported to the coordinator, no defect claimed here.
     */
    @Test
    public void hostIsUsedAsGivenSoASuffixOrASlashEndsUpInTheUrl() {
        assertEquals(URL_PREFIX + ACCOUNT + SUFFIX + SUFFIX + "/", configured(ACCOUNT + SUFFIX, DATABASE, USER, PASSWORD).getJdbcUrl(), "the suffix is added twice");
        // a slash or no host used to give a URL with a path or an empty account; connection creation now refuses both (see below)
    }

    /**
     * BF-112 (fixed; was pinned as the plan section 9 row "Snowflake connector NPE on a null password
     * (addDataSourceProperty)"): a data source saved without a password (the form's password field is not required,
     * pages/datasource/form.tsx in the client) sets no {@code password} property; it was put into the Hikari config's
     * {@code Properties}, which rejects null values, and setting up the pool failed with a bare NullPointerException. An
     * empty password is still set as given.
     */
    @Test
    public void aNullPasswordSetsNoPasswordPropertyBF112() {
        Properties properties = configured(ACCOUNT, DATABASE, USER, null).getDataSourceProperties();

        assertFalse(properties.containsKey(PASSWORD_PROPERTY), "no password property");
        assertEquals(DATABASE, properties.get("db"));
        assertEquals(USER, properties.get("user"));
        assertEquals(2, properties.size(), "only db and user are set");
        assertEquals("", configured(ACCOUNT, DATABASE, USER, "").getDataSourceProperties().get(PASSWORD_PROPERTY), "an empty password is set");
    }

    // ---- key-pair mode

    static final String PRIVATE_KEY_PROPERTY = "privateKey";
    static final String AUTHENTICATOR_PROPERTY = "authenticator";
    static final String JWT_AUTHENTICATOR = "SNOWFLAKE_JWT";
    static final String TAG = "[SnowflakeConnectorConfigTest] ";
    static final String PASSWORD_VALUE = "kept-but-not-sent";

    private static SnowflakeDatasourceConfig.SnowflakeDatasourceConfigBuilder keyPairConfig() {
        return SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER).authType(KEY_PAIR)
                .privateKey(SnowflakeTestKeys.pkcs8Pem());
    }

    private HikariConfig configured(SnowflakeDatasourceConfig datasource) {
        HikariConfig config = new HikariConfig();
        connector.setUpConfigs(datasource, config);
        System.out.println(TAG + "url " + config.getJdbcUrl() + ", property names " + new TreeSet<>(config.getDataSourceProperties().stringPropertyNames()));
        return config;
    }

    private static Map<String, Object> extParams(String... keysAndValues) {
        Map<String, Object> params = new LinkedHashMap<>();
        for (int i = 0; i < keysAndValues.length; i += 2) {
            params.put(keysAndValues[i], keysAndValues[i + 1]);
        }
        return params;
    }

    private Set<String> validate(SnowflakeDatasourceConfig config) {
        Set<String> keys = connector.validateConfig(config);
        System.out.println(TAG + "validation keys " + new TreeSet<>(keys));
        return keys;
    }

    @Test
    public void keyPairSetsTheParsedKeyObjectAndTheJwtAuthenticatorAndNeverAPassword() {
        // the password of the stored config is kept by a merge but must not be sent
        HikariConfig config = configured(keyPairConfig().password(PASSWORD_VALUE).build());

        Properties properties = config.getDataSourceProperties();
        assertEquals(4, properties.size(), "only db, user, privateKey and authenticator are set");
        assertEquals(DATABASE, properties.get("db"));
        assertEquals(USER, properties.get("user"));
        assertEquals(JWT_AUTHENTICATOR, properties.get(AUTHENTICATOR_PROPERTY));
        assertFalse(properties.containsKey(PASSWORD_PROPERTY), "no password in key-pair mode");
        PrivateKey key = assertInstanceOf(PrivateKey.class, properties.get(PRIVATE_KEY_PROPERTY), "the key is the object, not text");
        assertTrue(SnowflakeTestKeys.signsFor(key, SnowflakeTestKeys.RSA_PAIR.getPublic()), "the key is the one that was pasted");
        assertEquals(URL_PREFIX + ACCOUNT + SUFFIX + "/", config.getJdbcUrl());
    }

    @Test
    public void anEncryptedKeyIsDecryptedHereAndThePassphraseNeverReachesTheDriver() {
        HikariConfig config = configured(keyPairConfig().privateKey(SnowflakeTestKeys.fixture("encrypted-pbes2-aes256.pem"))
                .privateKeyPassphrase(SnowflakeTestKeys.PASSPHRASE).build());

        Properties properties = config.getDataSourceProperties();
        assertEquals(4, properties.size());
        assertTrue(SnowflakeTestKeys.signsFor((PrivateKey) properties.get(PRIVATE_KEY_PROPERTY), SnowflakeTestKeys.fixturePublicKey()));
        properties.values().forEach(value -> assertFalse(String.valueOf(value).contains(SnowflakeTestKeys.PASSPHRASE), "no property holds the passphrase"));
    }

    @Test
    public void passwordModeIgnoresAKeyThatIsStillInTheConfig() {
        HikariConfig config = configured(keyPairConfig().authType(SnowflakeAuthType.PASSWORD).password(PASSWORD_VALUE).build());

        Properties properties = config.getDataSourceProperties();
        assertEquals(3, properties.size(), "only db, user and password");
        assertEquals(PASSWORD_VALUE, properties.get(PASSWORD_PROPERTY));
        assertFalse(properties.containsKey(PRIVATE_KEY_PROPERTY));
        assertFalse(properties.containsKey(AUTHENTICATOR_PROPERTY));
    }

    @Test
    public void aConfigWithoutAuthTypeAndWithAKeyIsKeyPairAndOneWithoutIsPassword() {
        SnowflakeDatasourceConfig stored = SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER)
                .privateKey(SnowflakeTestKeys.pkcs8Pem()).password(PASSWORD_VALUE).build();

        assertEquals(KEY_PAIR, stored.getAuthType());
        assertTrue(configured(stored).getDataSourceProperties().containsKey(PRIVATE_KEY_PROPERTY));
        assertEquals(SnowflakeAuthType.PASSWORD, SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER).password(PASSWORD).build().getAuthType());
    }

    private void assertRefusedWith(SnowflakeDatasourceConfig datasource, String messageKey) {
        PluginException failure = assertThrows(PluginException.class, () -> connector.setUpConfigs(datasource, new HikariConfig()));
        System.out.println(TAG + "setUpConfigs refused: " + failure.getMessageKey() + " / " + failure.getMessage());
        assertEquals(PluginCommonError.DATASOURCE_ARGUMENT_ERROR, failure.getError());
        assertEquals(messageKey, failure.getMessageKey());
        assertFalse(failure.getMessage().contains(SnowflakeTestKeys.PASSPHRASE), "no secret in the message");
    }

    @Test
    public void connectionCreationRepeatsTheValidationAsAPluginException() {
        assertRefusedWith(keyPairConfig().privateKey("-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----").build(), Reason.MALFORMED.getMessageKey());
        assertRefusedWith(keyPairConfig().privateKey(" ").build(), Reason.EMPTY.getMessageKey());
        assertRefusedWith(keyPairConfig().username(" ").build(), SnowflakeConnector.USERNAME_EMPTY);
        assertRefusedWith(keyPairConfig().extParams(extParams("password", "x")).build(), SnowflakeConnector.PRIVATE_KEY_CONFLICT);
        assertRefusedWith(keyPairConfig().extParams(extParams("private_key", "-----BEGIN")).build(), SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER);
        assertRefusedWith(SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER).extParams(extParams("private_key", "x")).build(),
                SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER);
    }

    // ---- validateConfig

    @Test
    public void aValidKeyPairConfigAndAValidPasswordConfigHaveNoViolation() {
        assertEquals(Set.of(), validate(keyPairConfig().build()));
        assertEquals(Set.of(), validate(keyPairConfig().privateKey(SnowflakeTestKeys.pkcs1Pem().replace("\n", " ")).build()), "a PKCS#1 key pasted on one line");
        assertEquals(Set.of(), validate(keyPairConfig().privateKey(SnowflakeTestKeys.fixture("encrypted-pbes1-3des.pem"))
                .privateKeyPassphrase(SnowflakeTestKeys.PASSPHRASE).build()));
        assertEquals(Set.of(), validate(SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER).password(PASSWORD).build()));
        assertEquals(Set.of(), validate(keyPairConfig().extParams(extParams("authenticator", "snowflake_jwt", "role", "ANALYST")).build()),
                "the JWT authenticator in any case is not a conflict");
        assertEquals(Set.of(), validate(keyPairConfig().extParams(extParams("AUTHENTICATOR", "SNOWFLAKE_JWT")).build()));
    }

    @Test
    public void everyParserReasonIsAValidationKeyOfItsOwn() {
        String encrypted = SnowflakeTestKeys.fixture("encrypted-pbes2-aes256.pem");
        Map<Reason, SnowflakeDatasourceConfig> configs = new LinkedHashMap<>();
        configs.put(Reason.EMPTY, keyPairConfig().privateKey(null).build());
        configs.put(Reason.TOO_LONG, keyPairConfig().privateKey("A".repeat(SnowflakePrivateKeys.MAX_KEY_LENGTH + 1)).build());
        configs.put(Reason.NOT_PEM, keyPairConfig().privateKey("!!! not a key !!!").build());
        configs.put(Reason.LEGACY_ENCRYPTED_PKCS1, keyPairConfig().privateKey(SnowflakeTestKeys.fixture("legacy-encrypted-pkcs1.pem")).build());
        configs.put(Reason.PASSPHRASE_REQUIRED, keyPairConfig().privateKey(encrypted).build());
        configs.put(Reason.WRONG_PASSPHRASE, keyPairConfig().privateKey(encrypted).privateKeyPassphrase("wrong").build());
        configs.put(Reason.NOT_RSA, keyPairConfig().privateKey(SnowflakeTestKeys.pem("PRIVATE KEY", SnowflakeTestKeys.EC_PAIR.getPrivate().getEncoded())).build());
        configs.put(Reason.UNSUPPORTED_FORMAT, keyPairConfig().privateKey(SnowflakeTestKeys.fixture("encrypted-scrypt.pem")).privateKeyPassphrase(SnowflakeTestKeys.PASSPHRASE).build());
        configs.put(Reason.MALFORMED, keyPairConfig().privateKey("-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----").build());
        assertEquals(Set.of(Reason.values()), configs.keySet(), "every reason is covered");
        configs.forEach((reason, config) -> assertEquals(Set.of("SNOWFLAKE_PRIVATE_KEY_" + reason.name()), validate(config), reason.toString()));
    }

    @Test
    public void aKeyPairNeedsAUsername() {
        assertEquals(Set.of(SnowflakeConnector.USERNAME_EMPTY), validate(keyPairConfig().username(null).build()));
        assertEquals(Set.of(SnowflakeConnector.USERNAME_EMPTY), validate(keyPairConfig().username("   ").build()));
        assertEquals(Set.of(), validate(SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).build()), "a password config keeps today's rule (no username check)");
    }

    @Test
    public void unreadableSecretsAreReportedBeforeEveryOtherErrorAtSaveAndAtConnection() {
        SnowflakeDatasourceConfig stored = keyPairConfig().database(" ").host("a/b").username(null).privateKey("ciphertext")
                .extParams(extParams("password", "x")).build();
        stored.doDecrypt(value -> {
            throw new IllegalStateException("bad ciphertext");
        });

        assertEquals(Set.of(SnowflakeConnector.SECRETS_UNREADABLE), validate(stored), "not DATABASE_NAME_EMPTY, HOST_WITH_COLON, username or conflict");
        assertRefusedWith(stored, SnowflakeConnector.SECRETS_UNREADABLE);
    }

    @Test
    public void keyPairViolationsAreReportedTogetherWithTheInheritedOnes() {
        SnowflakeDatasourceConfig config = SnowflakeDatasourceConfig.builder().host("a/b").database(" ").authType(KEY_PAIR).privateKey("").extParams(extParams("password", "x")).build();

        assertEquals(Set.of("HOST_WITH_COLON", "DATABASE_NAME_EMPTY", SnowflakeConnector.USERNAME_EMPTY, SnowflakeConnector.PRIVATE_KEY_CONFLICT,
                Reason.EMPTY.getMessageKey()), validate(config));
    }

    @Test
    public void everyConflictingExtraParameterIsRefusedInAnyCaseAndOnlyInKeyPairMode() {
        for (String name : List.of("password", "privateKey", "private_key_file", "private_key_base64", "private_key_pwd", "private_key_file_pwd")) {
            for (String variant : List.of(name, name.toUpperCase(), name.toLowerCase())) {
                assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_CONFLICT), validate(keyPairConfig().extParams(extParams(variant, "x")).build()), variant);
            }
            assertEquals(Set.of(), validate(SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER).password(PASSWORD)
                    .extParams(extParams(name, "x")).build()), name + " stays allowed in password mode");
        }
        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_CONFLICT), validate(keyPairConfig().extParams(extParams("authenticator", "externalbrowser")).build()));
        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_CONFLICT), validate(keyPairConfig().extParams(extParams("Authenticator", "oauth")).build()));
    }

    @Test
    public void thePythonKeyNameIsOnlyEverTheUnknownParameterInEveryModeAndWithEveryAuthenticator() {
        Map<String, Object> pythonKey = extParams("authenticator", "snowflake_jwt", "private_key", "-----BEGIN RSA PRIVATE KEY----- MIIEow");
        Map<String, Object> pythonKeyAndOthers = extParams("PRIVATE_KEY", "x", "password", "x", "authenticator", "oauth", "private_key_base64", "x");

        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(keyPairConfig().extParams(pythonKey).build()));
        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(keyPairConfig().extParams(pythonKeyAndOthers).build()), "not also the conflict");
        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(keyPairConfig().extParams(pythonKey).privateKey("garbage").username(null).build()),
                "nothing else of the authentication is reported");
        assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(SnowflakeDatasourceConfig.builder().host(ACCOUNT).database(DATABASE).username(USER)
                .password(PASSWORD).extParams(pythonKey).build()), "password mode too");
    }

    /** The plan rejects these names, not their values: a blank or null value is refused the same way. */
    @Test
    public void thePythonKeyNameIsRefusedByNameWhateverItsValueAndBeforeTheInheritedChecks() {
        SnowflakeDatasourceConfig.SnowflakeDatasourceConfigBuilder brokenHostAndDatabase = SnowflakeDatasourceConfig.builder().host("a/b").database(" ").username(USER);
        for (String value : new String[] {"", "  ", null, "x"}) {
            Map<String, Object> params = new LinkedHashMap<>();
            params.put("Private_Key", value);
            assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(brokenHostAndDatabase.extParams(params).build()),
                    "value '" + value + "': only the unknown parameter, no HOST_WITH_COLON or DATABASE_NAME_EMPTY");
            assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER), validate(keyPairConfig().extParams(params).build()));
            assertRefusedWith(brokenHostAndDatabase.extParams(params).build(), SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER);
        }
    }

    @Test
    public void conflictingNamesAreRefusedByNameEvenWithABlankOrNullValue() {
        for (String name : List.of("password", "privateKey", "private_key_file", "private_key_base64", "private_key_pwd", "private_key_file_pwd", "authenticator")) {
            for (String value : new String[] {"", "  ", null}) {
                Map<String, Object> params = new LinkedHashMap<>();
                params.put(name, value);
                assertEquals(Set.of(SnowflakeConnector.PRIVATE_KEY_CONFLICT), validate(keyPairConfig().extParams(params).build()), name + " = '" + value + "'");
            }
        }
    }

    @Test
    public void secretsThatCouldNotBeDecryptedAreUnreadableAndNothingElseIsReported() {
        SnowflakeDatasourceConfig stored = keyPairConfig().privateKey("ciphertext-of-the-key").build();
        stored.doDecrypt(value -> {
            throw new IllegalStateException("bad ciphertext");
        });
        assertTrue(stored.isSecretsUndecryptable());

        assertEquals(Set.of(SnowflakeConnector.SECRETS_UNREADABLE), validate(stored), "the ciphertext is not parsed as a key");
        assertRefusedWith(stored, SnowflakeConnector.SECRETS_UNREADABLE);
    }

    @Test
    public void aRefusedConfigLeavesThePoolConfigUntouched() {
        HikariConfig config = new HikariConfig();
        assertThrows(PluginException.class, () -> connector.setUpConfigs(keyPairConfig().privateKey("x").build(), config));
        assertNull(config.getJdbcUrl(), "nothing was configured");
        assertEquals(0, config.getDataSourceProperties().size());
    }
}
