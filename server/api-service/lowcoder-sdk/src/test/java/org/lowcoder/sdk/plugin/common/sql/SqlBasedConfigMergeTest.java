package org.lowcoder.sdk.plugin.common.sql;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.read.ListAppender;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.exception.ServerException;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;
import org.lowcoder.sdk.plugin.mysql.MysqlDatasourceConfig;
import org.slf4j.LoggerFactory;

/**
 * Merge and encryption of {@link SqlBasedDatasourceConnectionConfig}, exercised through its concrete
 * {@link MysqlDatasourceConfig} (a password only) and through {@link TwoSecretsConfig}, a config with two additional secrets
 * (P2 of the Snowflake key-pair plan: atomic encryption and decryption, and the undecryptable-secrets flag).
 */
class SqlBasedConfigMergeTest {

    private static final String STORED_PASSWORD = "stored-secret";
    private static final String NEW_PASSWORD = "new-secret";
    private static final long MYSQL_DEFAULT_PORT = 3306L;
    private static final long UPDATED_PORT = 3307L;
    private static final String ENCRYPT_FAILURE = "encrypt backend down";
    private static final String DECRYPT_FAILURE = "bad ciphertext";

    private Logger logger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void captureLog() {
        logger = (Logger) LoggerFactory.getLogger(SqlBasedDatasourceConnectionConfig.class);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void releaseLog() {
        logger.detachAppender(appender);
    }

    private static MysqlDatasourceConfig stored(String password) {
        return new MysqlDatasourceConfig("db1", "user1", password, "host1", 3306L, false, "tz1", false, false, Map.of("stored", "1"));
    }

    private static MysqlDatasourceConfig update(String password, Long port) {
        return new MysqlDatasourceConfig("db2", "user2", password, "host2", port, true, "UTC", true, true, Map.of("updated", "2"));
    }

    /** Fails like a cipher whose exception message quotes the value it was given. */
    private static Function<String, String> quotingFailure(String message) {
        return s -> {
            throw new IllegalStateException(message + " " + s);
        };
    }

    @Test
    void mergeKeepsOldPasswordWhenUpdateHasNoneAndTakesAllOtherFieldsFromUpdate() {
        DatasourceConnectionConfig merged = stored(STORED_PASSWORD).mergeWithUpdatedConfig(update(null, UPDATED_PORT));

        MysqlDatasourceConfig config = (MysqlDatasourceConfig) merged;
        assertThat(config.getPassword()).as("password not resent: stored one kept").isEqualTo(STORED_PASSWORD);
        assertThat(config.getDatabase()).isEqualTo("db2");
        assertThat(config.getUsername()).isEqualTo("user2");
        assertThat(config.getHost()).isEqualTo("host2");
        assertThat(config.getPort()).isEqualTo(UPDATED_PORT);
        assertThat(config.isUsingSsl()).isTrue();
        assertThat(config.getServerTimezone()).isEqualTo("UTC");
        assertThat(config.isReadonly()).isTrue();
        assertThat(config.isEnableTurnOffPreparedStatement()).isTrue();
        assertThat(config.getExtParams()).isEqualTo(Map.of("updated", "2"));
        System.out.println("[SqlBasedConfigMergeTest] merged: host=" + config.getHost() + " port=" + config.getPort() + " db=" + config.getDatabase());
    }

    @Test
    void mergeReplacesPasswordWhenUpdateSendsOne() {
        MysqlDatasourceConfig merged = (MysqlDatasourceConfig) stored(STORED_PASSWORD).mergeWithUpdatedConfig(update(NEW_PASSWORD, UPDATED_PORT));

        assertThat(merged.getPassword()).isEqualTo(NEW_PASSWORD);
        System.out.println("[SqlBasedConfigMergeTest] new password wins over the stored one");
    }

    @Test
    void mergeReturnsNewInstanceOfSameRuntimeClassAndPinsDefaultPortWhenUpdateHasNone() {
        MysqlDatasourceConfig storedConfig = stored(STORED_PASSWORD);
        DatasourceConnectionConfig merged = storedConfig.mergeWithUpdatedConfig(update(null, null));

        assertThat(merged).isInstanceOf(MysqlDatasourceConfig.class).isNotSameAs(storedConfig);
        assertThat(((MysqlDatasourceConfig) merged).getPort())
                .as("merge passes getPort(), so a null port in the update becomes the default port")
                .isEqualTo(MYSQL_DEFAULT_PORT);
        System.out.println("[SqlBasedConfigMergeTest] merged class " + merged.getClass().getSimpleName() + ", port " + ((MysqlDatasourceConfig) merged).getPort());
    }

    @Test
    void mergeRejectsNonSqlConfig() {
        DatasourceConnectionConfig other = new DatasourceConnectionConfig() {
            @Override
            public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig) {
                return this;
            }
        };

        assertThatThrownBy(() -> stored(STORED_PASSWORD).mergeWithUpdatedConfig(other))
                .isInstanceOfSatisfying(BizException.class,
                        e -> assertThat(e.getError()).isEqualTo(BizError.INVALID_DATASOURCE_CONFIG_TYPE));
        System.out.println("[SqlBasedConfigMergeTest] non-SQL update rejected");
    }

    @Test
    void encryptAndDecryptApplyFunctionToPassword() {
        MysqlDatasourceConfig config = stored("pw");

        assertThat(config.doEncrypt(s -> s + "|enc")).isSameAs(config);
        assertThat(config.getPassword()).isEqualTo("pw|enc");
        assertThat(config.doDecrypt(s -> s.substring(0, s.length() - "|enc".length()))).isSameAs(config);
        assertThat(config.getPassword()).isEqualTo("pw");
        System.out.println("[SqlBasedConfigMergeTest] password encrypt/decrypt roundtrip");
    }

    private static Function<String, String> failing(String message) {
        return s -> {
            throw new IllegalStateException(message);
        };
    }

    @Test
    void encryptFailureReturnsConfigUnchangedAndDoesNotPropagate() {
        MysqlDatasourceConfig config = stored("pw");

        DatasourceConnectionConfig result = config.doEncrypt(failing(ENCRYPT_FAILURE));

        assertThat(result).isSameAs(config);
        assertThat(config.getPassword()).isEqualTo("pw");
        System.out.println("[SqlBasedConfigMergeTest] encrypt failure swallowed, config unchanged");
    }

    @Test
    void decryptFailureReturnsConfigUnchangedAndDoesNotPropagate() {
        MysqlDatasourceConfig config = stored("pw");

        DatasourceConnectionConfig result = config.doDecrypt(failing(DECRYPT_FAILURE));

        assertThat(result).isSameAs(config);
        assertThat(config.getPassword()).isEqualTo("pw");
        System.out.println("[SqlBasedConfigMergeTest] decrypt failure swallowed, config unchanged");
    }

    /**
     * BF-026 a (plan section 9 row "password logged when encryption fails"): the error log of a failed encryption names the
     * failure's class, but neither the password nor the exception, whose message may quote its input.
     */
    @Test
    void encryptFailureLogsWithoutThePasswordBF026() {
        stored("super-secret-pw").doEncrypt(quotingFailure(ENCRYPT_FAILURE));

        assertErrorLogWithoutPassword("super-secret-pw", "fail to encrypt password", ENCRYPT_FAILURE);
    }

    /** Same for the decrypt branch, which was given the stored (encrypted) value. */
    @Test
    void decryptFailureLogsWithoutThePasswordValueBF026() {
        stored("cipher-or-secret-value").doDecrypt(quotingFailure(DECRYPT_FAILURE));

        assertErrorLogWithoutPassword("cipher-or-secret-value", "fail to decrypt password", DECRYPT_FAILURE);
    }

    private void assertErrorLogWithoutPassword(String password, String expectedLine, String failureMessage) {
        assertThat(appender.list).hasSize(1);
        ILoggingEvent event = appender.list.get(0);
        System.out.println("[SqlBasedConfigMergeTest] error log: " + event.getFormattedMessage() + " / throwable=" + event.getThrowableProxy());
        assertThat(event.getLevel()).isEqualTo(Level.ERROR);
        assertThat(event.getFormattedMessage()).isEqualTo(expectedLine + ": " + IllegalStateException.class.getName()).doesNotContain(password);
        assertThat(event.getThrowableProxy()).as("no exception, whose message quotes the password, is logged").isNull();
        assertThat(ThrowableProxyUtil.asString(event.getThrowableProxy())).doesNotContain(password).doesNotContain(failureMessage);
    }

    // ---- additional secrets (P2): atomic encrypt/decrypt, the undecryptable flag, the log

    private static final String SECRET_A = "secret-a-value";
    private static final String SECRET_B = "secret-b-value";
    private static final String ENCRYPTED_MARK = "enc:";
    /** An exception message that quotes the value, as the exception of a real cipher may. */
    private static final String QUOTING_FAILURE_PREFIX = "cannot process ";
    private static final String ENCRYPT_ERROR_LINE = "fail to encrypt datasource secrets";
    private static final String DECRYPT_ERROR_LINE = "fail to decrypt datasource secrets";

    /** A config with two additional secrets besides the password; the hook computes both before it assigns either. */
    public static class TwoSecretsConfig extends SqlBasedDatasourceConnectionConfig {

        private String secretA;
        private String secretB;

        public TwoSecretsConfig(String database, String username, String password, String host, Long port, boolean usingSsl,
                String serverTimezone, boolean isReadonly, boolean enableTurnOffPreparedStatement, Map<String, Object> extParams) {
            super(database, username, password, host, port, usingSsl, serverTimezone, isReadonly, enableTurnOffPreparedStatement, extParams);
        }

        TwoSecretsConfig withSecrets(String a, String b) {
            this.secretA = a;
            this.secretB = b;
            return this;
        }

        @Override
        protected long defaultPort() {
            return 1L;
        }

        @Override
        protected Optional<Runnable> transformAdditionalSecrets(Function<String, String> transform) {
            if (secretA == null && secretB == null) {
                return Optional.empty();
            }
            String transformedA = secretA == null ? null : transform.apply(secretA);
            String transformedB = secretB == null ? null : transform.apply(secretB);
            return Optional.of(() -> {
                secretA = transformedA;
                secretB = transformedB;
            });
        }

        String secretA() {
            return secretA;
        }

        String secretB() {
            return secretB;
        }
    }

    /** A config with a further public constructor declared before the ten-argument one: the merge and the reduced copy use the latter. */
    public static class OverloadedConfig extends SqlBasedDatasourceConnectionConfig {

        public OverloadedConfig(String database) {
            super(database, null, null, null, null, false, null, false, false, null);
        }

        public OverloadedConfig(String database, String username, String password, String host, Long port, boolean usingSsl,
                String serverTimezone, boolean isReadonly, boolean enableTurnOffPreparedStatement, Map<String, Object> extParams) {
            super(database, username, password, host, port, usingSsl, serverTimezone, isReadonly, enableTurnOffPreparedStatement, extParams);
        }

        @Override
        protected long defaultPort() {
            return 1L;
        }
    }

    /** Catches the merged and the reduced copy of a config with an additional public constructor losing the whole config. */
    @Test
    void aConfigWithAnotherPublicConstructorIsMergedAndReducedThroughTheTenArgumentOne() {
        OverloadedConfig stored = new OverloadedConfig("db1", "user1", STORED_PASSWORD, "host1", 3306L, true, "tz1", true, true, Map.of("stored", "1"));
        OverloadedConfig updated = new OverloadedConfig("db2", "user2", null, "host2", UPDATED_PORT, true, "UTC", true, true, Map.of("updated", "2"));

        OverloadedConfig merged = (OverloadedConfig) stored.mergeWithUpdatedConfig(updated);
        OverloadedConfig reduced = (OverloadedConfig) stored.withoutManagerOnlyValues();

        assertThat(merged.getDatabase()).isEqualTo("db2");
        assertThat(merged.getPort()).isEqualTo(UPDATED_PORT);
        assertThat(merged.getPassword()).as("stored password kept").isEqualTo(STORED_PASSWORD);
        assertThat(merged.getExtParams()).containsEntry("updated", "2");
        assertThat(reduced.getDatabase()).isEqualTo("db1");
        assertThat(reduced.getHost()).isEqualTo("host1");
        assertThat(reduced.getPort()).isEqualTo(3306L);
        assertThat(reduced.getPassword()).isNull();
        assertThat(reduced.getExtParams()).isEmpty();
    }

    private static TwoSecretsConfig twoSecrets(String password) {
        return new TwoSecretsConfig("db1", "user1", password, "host1", 1L, false, "tz1", false, false, Map.of()).withSecrets(SECRET_A, SECRET_B);
    }

    /** A function that fails for exactly one value, with a message that quotes it, and records the values it was given. */
    private static Function<String, String> failingFor(String value, List<String> seen) {
        return s -> {
            seen.add(s);
            if (value.equals(s)) {
                throw new IllegalStateException(QUOTING_FAILURE_PREFIX + s);
            }
            return ENCRYPTED_MARK + s;
        };
    }

    private static void assertFields(TwoSecretsConfig config, String password, String a, String b) {
        assertThat(config.getPassword()).as("password").isEqualTo(password);
        assertThat(config.secretA()).as("secret a").isEqualTo(a);
        assertThat(config.secretB()).as("secret b").isEqualTo(b);
    }

    @Test
    void additionalSecretsAreEncryptedAndDecryptedTogetherWithThePassword() {
        TwoSecretsConfig config = twoSecrets("pw");

        assertThat(config.doEncrypt(s -> ENCRYPTED_MARK + s)).isSameAs(config);
        assertFields(config, ENCRYPTED_MARK + "pw", ENCRYPTED_MARK + SECRET_A, ENCRYPTED_MARK + SECRET_B);
        assertThat(config.doDecrypt(s -> s.substring(ENCRYPTED_MARK.length()))).isSameAs(config);
        assertFields(config, "pw", SECRET_A, SECRET_B);
        assertThat(config.isSecretsUndecryptable()).isFalse();
        System.out.println("[SqlBasedConfigMergeTest] password and two additional secrets roundtrip");
    }

    @Test
    void encryptFailureOfAnyValueLeavesEveryFieldUnchangedAndPropagates() {
        for (String failing : List.of("pw", SECRET_A, SECRET_B)) {
            TwoSecretsConfig config = twoSecrets("pw");
            List<String> seen = new ArrayList<>();

            assertThatThrownBy(() -> config.doEncrypt(failingFor(failing, seen)))
                    .as("encrypt failure of " + failing)
                    .isInstanceOf(ServerException.class)
                    .hasMessage(ENCRYPT_ERROR_LINE)
                    .satisfies(e -> assertThat(e.getMessage() + e.getCause()).doesNotContain(failing));

            assertFields(config, "pw", SECRET_A, SECRET_B);
            assertThat(seen).as("the function was reached for " + failing).contains(failing);
            System.out.println("[SqlBasedConfigMergeTest] encrypt failure of " + failing + ": nothing assigned, ServerException thrown");
        }
    }

    @Test
    void decryptFailureOfAnyValueLeavesEveryFieldUnchangedSetsTheFlagAndDoesNotPropagate() {
        for (String failing : List.of("pw", SECRET_A, SECRET_B)) {
            TwoSecretsConfig config = twoSecrets("pw");

            DatasourceConnectionConfig result = config.doDecrypt(failingFor(failing, new ArrayList<>()));

            assertThat(result).as("decrypt failure of " + failing).isSameAs(config);
            assertFields(config, "pw", SECRET_A, SECRET_B);
            assertThat(config.isSecretsUndecryptable()).isTrue();
        }
    }

    @Test
    void aFlaggedConfigCannotBeEncryptedAgainSoCiphertextIsNeverEncryptedTwice() {
        TwoSecretsConfig config = twoSecrets("pw");
        config.doDecrypt(failingFor(SECRET_B, new ArrayList<>()));
        List<String> seen = new ArrayList<>();

        assertThatThrownBy(() -> config.doEncrypt(failingFor("never", seen))).isInstanceOf(ServerException.class).hasMessage(ENCRYPT_ERROR_LINE);

        assertThat(seen).as("the encryption function was not called on the ciphertext").isEmpty();
        assertFields(config, "pw", SECRET_A, SECRET_B);
    }

    @Test
    void additionalSecretsFailuresAreLoggedWithTheExceptionClassOnlyNeverTheSecret() {
        twoSecrets("pw").doDecrypt(failingFor(SECRET_A, new ArrayList<>()));
        assertThatThrownBy(() -> twoSecrets("pw").doEncrypt(failingFor(SECRET_B, new ArrayList<>()))).isInstanceOf(ServerException.class);

        assertThat(appender.list).hasSize(2);
        ILoggingEvent decryptEvent = appender.list.get(0);
        ILoggingEvent encryptEvent = appender.list.get(1);
        for (ILoggingEvent event : appender.list) {
            System.out.println("[SqlBasedConfigMergeTest] error log: " + event.getFormattedMessage());
            assertThat(event.getLevel()).isEqualTo(Level.ERROR);
            assertThat(event.getThrowableProxy()).as("no exception, whose message quotes the secret, is logged").isNull();
            assertThat(event.getFormattedMessage()).doesNotContain(SECRET_A, SECRET_B, "pw ");
        }
        assertThat(decryptEvent.getFormattedMessage()).isEqualTo(DECRYPT_ERROR_LINE + ": " + IllegalStateException.class.getName());
        assertThat(encryptEvent.getFormattedMessage()).isEqualTo(ENCRYPT_ERROR_LINE + ": " + IllegalStateException.class.getName());
    }

    @Test
    void aConfigWithoutAdditionalSecretsKeepsTheLegacyBehaviourEvenWhenTheHookIsOverridden() {
        TwoSecretsConfig config = new TwoSecretsConfig("db1", "user1", "pw", "host1", 1L, false, "tz1", false, false, Map.of());

        assertThat(config.doEncrypt(failing(ENCRYPT_FAILURE))).isSameAs(config);
        assertThat(config.doDecrypt(failing(DECRYPT_FAILURE))).isSameAs(config);

        assertThat(config.getPassword()).isEqualTo("pw");
        assertThat(config.isSecretsUndecryptable()).as("no flag without additional secrets").isFalse();
        assertThat(appender.list).hasSize(2);
        assertThat(appender.list.get(1).getFormattedMessage()).isEqualTo("fail to decrypt password: " + IllegalStateException.class.getName());
    }

    @Test
    void aPasswordOnlyConfigNeverGetsTheFlag() {
        MysqlDatasourceConfig config = stored("pw");

        config.doDecrypt(failing(DECRYPT_FAILURE));

        assertThat(config.isSecretsUndecryptable()).isFalse();
        assertThat(config.getPassword()).isEqualTo("pw");
    }

    @Test
    void mergeOfAFlaggedConfigCarriesNoStoredPassword() {
        TwoSecretsConfig flagged = twoSecrets("stored-ciphertext");
        flagged.doDecrypt(failingFor(SECRET_A, new ArrayList<>()));
        assertThat(flagged.isSecretsUndecryptable()).isTrue();
        TwoSecretsConfig update = new TwoSecretsConfig("db2", "user2", null, "host2", 1L, true, "UTC", true, true, Map.of());
        TwoSecretsConfig updateWithPassword = new TwoSecretsConfig("db2", "user2", NEW_PASSWORD, "host2", 1L, true, "UTC", true, true, Map.of());

        assertThat(((TwoSecretsConfig) flagged.mergeWithUpdatedConfig(update)).getPassword())
                .as("the ciphertext of the flagged config is not kept when no password is sent").isNull();
        assertThat(((TwoSecretsConfig) flagged.mergeWithUpdatedConfig(updateWithPassword)).getPassword()).isEqualTo(NEW_PASSWORD);
        assertThat(((TwoSecretsConfig) twoSecrets("stored-pw").mergeWithUpdatedConfig(update)).getPassword())
                .as("an unflagged config keeps its password as before").isEqualTo("stored-pw");
    }

    @Test
    void theFlagIsNotWrittenToJson() {
        TwoSecretsConfig config = twoSecrets("pw");
        config.doDecrypt(failingFor(SECRET_A, new ArrayList<>()));

        String json = org.lowcoder.sdk.util.JsonUtils.toJson(config);

        System.out.println("[SqlBasedConfigMergeTest] json " + json);
        assertThat(json).doesNotContain("ecretsUndecryptable");
    }
}
