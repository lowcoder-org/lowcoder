package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.plugin.snowflake.SnowflakeAuthType.KEY_PAIR;
import static org.lowcoder.plugin.snowflake.SnowflakeAuthType.PASSWORD;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.JsonViews;
import org.lowcoder.sdk.exception.BizException;
import org.lowcoder.sdk.exception.ServerException;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;
import org.lowcoder.sdk.plugin.mysql.MysqlDatasourceConfig;
import org.lowcoder.sdk.util.JsonUtils;

import tools.jackson.databind.JsonNode;

/**
 * Unit SN-5 (plan P3): the merge rules, the encryption hooks, the effective mode and the JSON views of
 * {@link SnowflakeDatasourceConfig}, with a marker function standing in for the cipher.
 *
 * <p>Limits: encryption is a stand-in that marks the text; the real cipher and the repository are covered by the SDK and
 * domain tests of the hook.
 */
public class SnowflakeDatasourceConfigTest {

    static final String TAG = "[SnowflakeDatasourceConfigTest] ";
    static final String STORED_KEY = "stored-key-text";
    static final String STORED_PASSPHRASE = "stored-passphrase";
    static final String STORED_PASSWORD = "stored-password";
    static final String NEW_KEY = "new-key-text";
    static final String NEW_PASSPHRASE = "new-passphrase";
    static final String NEW_PASSWORD = "new-password";
    static final String MARK = "enc:";

    private static SnowflakeDatasourceConfig.SnowflakeDatasourceConfigBuilder base() {
        return SnowflakeDatasourceConfig.builder().host("acc").database("db").username("user");
    }

    private static SnowflakeDatasourceConfig storedKeyPair() {
        return base().authType(KEY_PAIR).password(STORED_PASSWORD).privateKey(STORED_KEY).privateKeyPassphrase(STORED_PASSPHRASE).build();
    }

    private static SnowflakeDatasourceConfig merged(SnowflakeDatasourceConfig stored, SnowflakeDatasourceConfig update) {
        SnowflakeDatasourceConfig result = (SnowflakeDatasourceConfig) stored.mergeWithUpdatedConfig(update);
        System.out.println(TAG + "merged: mode " + result.getAuthType() + ", key " + result.getPrivateKey() + ", passphrase "
                + result.getPrivateKeyPassphrase() + ", password " + result.getPassword());
        return result;
    }

    // ---- merge

    @Test
    public void anOrdinaryEditWithAuthTypeAndKeyBothOmittedKeepsTheStoredKeyPassphraseAndMode() {
        SnowflakeDatasourceConfig result = merged(storedKeyPair(), base().database("db2").host("acc2").build());

        assertEquals(KEY_PAIR, result.getAuthType());
        assertEquals(STORED_KEY, result.getPrivateKey());
        assertEquals(STORED_PASSPHRASE, result.getPrivateKeyPassphrase());
        assertEquals(STORED_PASSWORD, result.getPassword(), "the stored password is kept");
        assertEquals("db2", result.getDatabase());
        assertEquals("acc2", result.getHost());
        assertEquals(-1, result.getPort(), "the default port, as the SDK merge does");
    }

    @Test
    public void anExplicitSwitchToPasswordClearsTheKeyAndThePassphrase() {
        SnowflakeDatasourceConfig result = merged(storedKeyPair(), base().authType(PASSWORD).password(NEW_PASSWORD).build());

        assertEquals(PASSWORD, result.getAuthType());
        assertNull(result.getPrivateKey());
        assertNull(result.getPrivateKeyPassphrase());
        assertEquals(NEW_PASSWORD, result.getPassword());
        assertEquals(PASSWORD, merged(storedKeyPair(), base().authType(PASSWORD).privateKey(NEW_KEY).build()).getAuthType(), "even when a key is sent");
        assertNull(merged(storedKeyPair(), base().authType(PASSWORD).privateKey(NEW_KEY).build()).getPrivateKey());
    }

    @Test
    public void anExplicitKeyPairKeepsTheStoredKeyAndPasswordButTakesANewKeyWithItsOwnPassphrase() {
        SnowflakeDatasourceConfig kept = merged(storedKeyPair(), base().authType(KEY_PAIR).privateKey("  ").build());
        assertEquals(STORED_KEY, kept.getPrivateKey(), "a blank key keeps the stored one");
        assertEquals(STORED_PASSPHRASE, kept.getPrivateKeyPassphrase());
        assertEquals(STORED_PASSWORD, kept.getPassword());

        SnowflakeDatasourceConfig replaced = merged(storedKeyPair(), base().authType(KEY_PAIR).privateKey(NEW_KEY).privateKeyPassphrase(NEW_PASSPHRASE).build());
        assertEquals(NEW_KEY, replaced.getPrivateKey());
        assertEquals(NEW_PASSPHRASE, replaced.getPrivateKeyPassphrase());

        SnowflakeDatasourceConfig noPassphrase = merged(storedKeyPair(), base().authType(KEY_PAIR).privateKey(NEW_KEY).privateKeyPassphrase("").build());
        assertEquals(NEW_KEY, noPassphrase.getPrivateKey());
        assertNull(noPassphrase.getPrivateKeyPassphrase(), "the new key takes the update's passphrase, none here, not the stored one");

        SnowflakeDatasourceConfig passphraseOnly = merged(storedKeyPair(), base().privateKeyPassphrase(NEW_PASSPHRASE).build());
        assertEquals(STORED_PASSPHRASE, passphraseOnly.getPrivateKeyPassphrase(), "a passphrase without a key does not replace the stored one");
    }

    @Test
    public void aNewKeyWithTheModeOmittedImpliesKeyPairEvenOverAPasswordConfig() {
        SnowflakeDatasourceConfig storedPassword = base().authType(PASSWORD).password(STORED_PASSWORD).build();

        SnowflakeDatasourceConfig result = merged(storedPassword, base().privateKey(NEW_KEY).privateKeyPassphrase(NEW_PASSPHRASE).build());

        assertEquals(KEY_PAIR, result.getAuthType());
        assertEquals(NEW_KEY, result.getPrivateKey());
        assertEquals(STORED_PASSWORD, result.getPassword());
    }

    @Test
    public void anOmittedModeKeepsAStoredPasswordConfigAndItsPassword() {
        SnowflakeDatasourceConfig result = merged(base().password(STORED_PASSWORD).build(), base().build());

        assertEquals(PASSWORD, result.getAuthType());
        assertEquals(STORED_PASSWORD, result.getPassword());
        assertNull(result.getPrivateKey());
        assertEquals(NEW_PASSWORD, merged(base().password(STORED_PASSWORD).build(), base().password(NEW_PASSWORD).build()).getPassword());
    }

    @Test
    public void aStoredConfigWhoseSecretsCouldNotBeDecryptedCarriesNoStoredSecretIntoTheMerge() {
        SnowflakeDatasourceConfig flagged = storedKeyPair();
        flagged.doDecrypt(value -> {
            throw new IllegalStateException("bad ciphertext");
        });
        assertTrue(flagged.isSecretsUndecryptable());

        SnowflakeDatasourceConfig nothingSent = merged(flagged, base().build());
        assertNull(nothingSent.getPrivateKey());
        assertNull(nothingSent.getPrivateKeyPassphrase());
        assertNull(nothingSent.getPassword());
        assertTrue(nothingSent.isSecretsUndecryptable(), "an untouched edit keeps reporting the unreadable secrets, not a missing key");
        assertEquals(KEY_PAIR, nothingSent.getAuthType());
        assertEquals(Set.of("SNOWFLAKE_SECRETS_UNREADABLE"), new SnowflakeConnector().validateConfig(nothingSent), "save and test report it, not SNOWFLAKE_PRIVATE_KEY_EMPTY");
        assertTrue(merged(flagged, base().authType(KEY_PAIR).privateKey(" ").build()).isSecretsUndecryptable(), "a blank key is no replacement");
        assertFalse(merged(flagged, base().authType(PASSWORD).password(NEW_PASSWORD).build()).isSecretsUndecryptable(), "a switch to password recovers");

        SnowflakeDatasourceConfig newKey = merged(flagged, base().privateKey(NEW_KEY).build());
        assertFalse(newKey.isSecretsUndecryptable(), "a new key recovers");
        assertEquals(NEW_KEY, newKey.getPrivateKey());
        assertNull(newKey.getPrivateKeyPassphrase());
        assertNull(newKey.getPassword());
    }

    @Test
    public void aMergeWithAForeignConfigIsRefused() {
        BizException refused = assertThrows(BizException.class, () -> storedKeyPair().mergeWithUpdatedConfig(
                new MysqlDatasourceConfig("db", "u", "p", "h", 1L, false, null, false, false, Map.of())));
        assertEquals("INVALID_DATASOURCE_CONFIG_TYPE", refused.getMessageKey());
        assertThrows(BizException.class, () -> storedKeyPair().mergeWithUpdatedConfig(new DatasourceConnectionConfig() {
            @Override
            public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig) {
                return this;
            }
        }));
    }

    @Test
    public void aPassphraseIsKeptCharacterForCharacterSoOneMadeOfSpacesSurvivesAnUntouchedEdit() {
        String spaces = "   ";
        SnowflakeDatasourceConfig storedWithSpaces = base().authType(KEY_PAIR).privateKey(STORED_KEY).privateKeyPassphrase(spaces).build();

        assertEquals(spaces, merged(storedWithSpaces, base().build()).getPrivateKeyPassphrase(), "an untouched edit keeps the stored passphrase");
        assertEquals(" pass phrase ", merged(storedKeyPair(), base().authType(KEY_PAIR).privateKey(NEW_KEY).privateKeyPassphrase(" pass phrase ").build()).getPrivateKeyPassphrase(),
                "a new key's passphrase is not trimmed");
        assertEquals(spaces, merged(storedKeyPair(), base().privateKey(NEW_KEY).privateKeyPassphrase(spaces).build()).getPrivateKeyPassphrase());
        assertNull(merged(storedKeyPair(), base().privateKey(NEW_KEY).privateKeyPassphrase("").build()).getPrivateKeyPassphrase(), "only an empty one means none");
    }

    // ---- encryption hooks and recovery after a failed decryption

    /** Null-safe like the real encryption service, which returns an empty value as it is. */
    private static final Function<String, String> ENCRYPT = value -> value == null ? null : MARK + value;
    private static final Function<String, String> DECRYPT = value -> {
        if (value == null) {
            return null;
        }
        if (!value.startsWith(MARK)) {
            throw new IllegalStateException("not encrypted: " + value);
        }
        return value.substring(MARK.length());
    };

    @Test
    public void passwordKeyAndPassphraseAreEncryptedAndDecryptedAtomically() {
        SnowflakeDatasourceConfig config = storedKeyPair();

        config.doEncrypt(ENCRYPT);
        assertEquals(MARK + STORED_PASSWORD, config.getPassword());
        assertEquals(MARK + STORED_KEY, config.getPrivateKey());
        assertEquals(MARK + STORED_PASSPHRASE, config.getPrivateKeyPassphrase());

        config.doDecrypt(DECRYPT);
        assertEquals(STORED_PASSWORD, config.getPassword());
        assertEquals(STORED_KEY, config.getPrivateKey());
        assertEquals(STORED_PASSPHRASE, config.getPrivateKeyPassphrase());
        assertFalse(config.isSecretsUndecryptable());
    }

    @Test
    public void aPassphraseWithoutAKeyIsEncryptedAndAKeyWithoutAPassphraseStaysWithoutOne() {
        SnowflakeDatasourceConfig passphraseOnly = base().authType(KEY_PAIR).privateKeyPassphrase(STORED_PASSPHRASE).build();
        passphraseOnly.doEncrypt(ENCRYPT);
        assertNull(passphraseOnly.getPrivateKey());
        assertEquals(MARK + STORED_PASSPHRASE, passphraseOnly.getPrivateKeyPassphrase());

        SnowflakeDatasourceConfig keyOnly = base().authType(KEY_PAIR).privateKey(STORED_KEY).build();
        keyOnly.doEncrypt(ENCRYPT);
        assertEquals(MARK + STORED_KEY, keyOnly.getPrivateKey());
        assertNull(keyOnly.getPrivateKeyPassphrase(), "an absent passphrase is not made one by the hook");
    }

    @Test
    public void aFailureOfAnyOfTheThreeSecretsChangesNothingAndEncryptionThrows() {
        for (String failing : new String[] {STORED_PASSWORD, STORED_KEY, STORED_PASSPHRASE}) {
            SnowflakeDatasourceConfig config = storedKeyPair();
            assertThrows(ServerException.class, () -> config.doEncrypt(value -> {
                if (value.equals(failing)) {
                    throw new IllegalStateException("cipher down for " + value);
                }
                return MARK + value;
            }), failing);
            assertEquals(STORED_PASSWORD, config.getPassword(), "password unchanged after the failure of " + failing);
            assertEquals(STORED_KEY, config.getPrivateKey());
            assertEquals(STORED_PASSPHRASE, config.getPrivateKeyPassphrase());
        }
    }

    @Test
    public void aPasswordConfigWithoutAKeyHasNoAdditionalSecrets() {
        SnowflakeDatasourceConfig config = base().password("pw").build();

        config.doDecrypt(value -> {
            throw new IllegalStateException("bad");
        });

        assertFalse(config.isSecretsUndecryptable(), "behaves as a password-only config");
        assertEquals("pw", config.getPassword());
    }

    @Test
    public void afterAFailedDecryptionAnEditWithANewKeyIsSavedWithSecretsThatDecryptToThePlaintextAndTheOldCiphertextIsNowhere() {
        String oldKeyCipher = MARK + "old-key";
        String oldPassphraseCipher = MARK + "old-passphrase";
        String oldPasswordCipher = MARK + "old-password";
        SnowflakeDatasourceConfig stored = base().authType(KEY_PAIR).password(oldPasswordCipher).privateKey(oldKeyCipher).privateKeyPassphrase(oldPassphraseCipher).build();
        stored.doDecrypt(value -> {
            throw new IllegalStateException("the cipher key changed");
        });
        assertTrue(stored.isSecretsUndecryptable());

        // 1: an edit that supplies a new key
        SnowflakeDatasourceConfig afterKeyEdit = (SnowflakeDatasourceConfig) stored.mergeWithUpdatedConfig(base().privateKey(NEW_KEY).privateKeyPassphrase(NEW_PASSPHRASE).build());
        afterKeyEdit.doEncrypt(ENCRYPT);
        String savedJson = JsonUtils.toJson(afterKeyEdit);
        System.out.println(TAG + "saved after a new key: " + savedJson);
        assertEquals(MARK + NEW_KEY, afterKeyEdit.getPrivateKey());
        assertEquals(MARK + NEW_PASSPHRASE, afterKeyEdit.getPrivateKeyPassphrase());
        assertNull(afterKeyEdit.getPassword());
        for (String old : new String[] {oldKeyCipher, oldPassphraseCipher, oldPasswordCipher}) {
            assertFalse(savedJson.contains(old), "the old ciphertext " + old + " is not saved");
        }
        afterKeyEdit.doDecrypt(DECRYPT);
        assertEquals(NEW_KEY, afterKeyEdit.getPrivateKey());
        assertEquals(NEW_PASSPHRASE, afterKeyEdit.getPrivateKeyPassphrase());

        // 2: an explicit switch to PASSWORD with a new password
        SnowflakeDatasourceConfig afterPasswordEdit = (SnowflakeDatasourceConfig) stored.mergeWithUpdatedConfig(base().authType(PASSWORD).password(NEW_PASSWORD).build());
        afterPasswordEdit.doEncrypt(ENCRYPT);
        String passwordJson = JsonUtils.toJson(afterPasswordEdit);
        assertEquals(MARK + NEW_PASSWORD, afterPasswordEdit.getPassword());
        assertNull(afterPasswordEdit.getPrivateKey());
        for (String old : new String[] {oldKeyCipher, oldPassphraseCipher, oldPasswordCipher}) {
            assertFalse(passwordJson.contains(old), "the old ciphertext " + old + " is not saved");
        }
        afterPasswordEdit.doDecrypt(DECRYPT);
        assertEquals(NEW_PASSWORD, afterPasswordEdit.getPassword());

        // the flagged config itself is never encrypted again
        assertThrows(ServerException.class, () -> stored.doEncrypt(ENCRYPT));
    }

    // ---- toString, mode, views

    @Test
    public void toStringHoldsNoSecret() {
        String text = storedKeyPair().toString();

        System.out.println(TAG + "toString " + text);
        assertFalse(text.contains(STORED_KEY) || text.contains(STORED_PASSPHRASE) || text.contains(STORED_PASSWORD), text);
        assertTrue(text.contains("authType=KEY_PAIR"), "the mode is there: " + text);
    }

    @Test
    public void theEffectiveModeIsStoredReturnedAndSurvivesAnUntouchedEditWhenAuthTypeWasOmitted() {
        // create: the request has a key and no authType
        SnowflakeDatasourceConfig created = (SnowflakeDatasourceConfig) JsonUtils.fromJson(
                "{\"host\":\"acc\",\"database\":\"db\",\"username\":\"user\",\"privateKey\":\"" + STORED_KEY + "\"}", SnowflakeDatasourceConfig.class);
        assertNotNull(created);
        assertEquals(KEY_PAIR, created.getAuthType());
        // stored: the mode is written although it was never sent
        String stored = JsonUtils.toJson(created);
        assertTrue(stored.contains("\"authType\":\"KEY_PAIR\""), stored);
        // public read: the mode, no secret
        JsonNode publicJson = JsonUtils.getObjectMapper().readTree(JsonUtils.toJsonSafely(created, JsonViews.Public.class));
        assertEquals("KEY_PAIR", publicJson.get("authType").asString());
        // untouched edit: the form sends the mode it got back and no key
        SnowflakeDatasourceConfig edit = JsonUtils.fromJson("{\"host\":\"acc\",\"database\":\"db2\",\"username\":\"user\",\"authType\":\"KEY_PAIR\"}", SnowflakeDatasourceConfig.class);
        SnowflakeDatasourceConfig result = (SnowflakeDatasourceConfig) JsonUtils.fromJson(stored, SnowflakeDatasourceConfig.class).mergeWithUpdatedConfig(edit);
        assertEquals(KEY_PAIR, result.getAuthType());
        assertEquals(STORED_KEY, result.getPrivateKey());
        // and an edit that omits the mode as well
        SnowflakeDatasourceConfig omitted = JsonUtils.fromJson("{\"host\":\"acc\",\"database\":\"db3\",\"username\":\"user\"}", SnowflakeDatasourceConfig.class);
        assertEquals(STORED_KEY, ((SnowflakeDatasourceConfig) created.mergeWithUpdatedConfig(omitted)).getPrivateKey());
        assertNull(omitted.getAuthTypeAsSent(), "the raw value stays null");
        assertEquals(PASSWORD, omitted.getAuthType());
    }

    @Test
    public void thePublicJsonIsParsedNonEmptyCarriesTheModeAndLacksBothSecrets() {
        SnowflakeDatasourceConfig config = storedKeyPair();

        String json = JsonUtils.toJsonSafely(config, JsonViews.Public.class);
        System.out.println(TAG + "public json " + json);
        assertFalse(json.isEmpty(), "toJsonSafely answers an empty text on failure");
        JsonNode node = JsonUtils.getObjectMapper().readTree(json);
        assertEquals("KEY_PAIR", node.get("authType").asString());
        Set<String> names = new HashSet<>(node.propertyNames());
        assertFalse(names.contains("privateKey") || names.contains("privateKeyPassphrase") || names.contains("password"), names.toString());
        assertFalse(names.contains("secretsUndecryptable"));
        assertFalse(json.contains(STORED_KEY) || json.contains(STORED_PASSPHRASE) || json.contains(STORED_PASSWORD));

        String internal = JsonUtils.toJsonSafely(config, JsonViews.Internal.class);
        assertTrue(internal.contains(STORED_KEY) && internal.contains(STORED_PASSPHRASE), "the internal view holds them: " + internal);
    }

    @Test
    public void anUnknownAuthTypeFailsToBind() {
        assertNull(JsonUtils.fromJson("{\"host\":\"acc\",\"authType\":\"OAUTH\"}", SnowflakeDatasourceConfig.class));
    }
}
