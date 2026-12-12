package org.lowcoder.plugin.snowflake;

import static org.lowcoder.sdk.exception.BizError.INVALID_DATASOURCE_CONFIG_TYPE;
import static org.lowcoder.sdk.util.ExceptionUtils.ofException;

import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import org.apache.commons.lang3.StringUtils;
import org.lowcoder.sdk.config.JsonViews;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;
import org.lowcoder.sdk.plugin.common.sql.SqlBasedDatasourceConnectionConfig;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonView;

import lombok.Builder;
import lombok.Getter;
import lombok.ToString;
import lombok.extern.slf4j.Slf4j;

/**
 * The connection config of a Snowflake datasource: the SQL fields, and how it logs in.
 * <p>
 * {@code authType} is kept as it was sent, so that a merge can tell an omitted mode (null) from an explicit one; the JSON
 * property {@code authType} is the <em>effective</em> mode ({@link #getAuthType}), so a stored or returned config always
 * carries the mode. The private key and its passphrase are secrets: {@link JsonViews.Internal} (never returned to a client),
 * excluded from {@link #toString}, and encrypted at rest through {@link #transformAdditionalSecrets}.
 * <p>
 * Limits: the key text is stored as given; whether it parses is checked on save and test by {@link SnowflakeConnector}, not
 * here. The class keeps one public constructor, which Jackson binds and the SDK's reflection relies on.
 */
@ToString
@Slf4j
public class SnowflakeDatasourceConfig extends SqlBasedDatasourceConnectionConfig {

    /** The mode as sent; null when the request did not say. */
    private final SnowflakeAuthType authType;

    @Getter
    @JsonView(JsonViews.Internal.class)
    @ToString.Exclude
    private String privateKey;

    @Getter
    @JsonView(JsonViews.Internal.class)
    @ToString.Exclude
    private String privateKeyPassphrase;

    @Builder
    public SnowflakeDatasourceConfig(String database, String username, String password, String host,
            Long port, boolean usingSsl, String serverTimezone,
            boolean isReadonly, boolean enableTurnOffPreparedStatement, Map<String, Object> extParams,
            SnowflakeAuthType authType, String privateKey, String privateKeyPassphrase) {
        super(database, username, password, host, port, usingSsl, serverTimezone, isReadonly, enableTurnOffPreparedStatement, extParams);
        this.authType = authType;
        this.privateKey = privateKey;
        this.privateKeyPassphrase = privateKeyPassphrase;
    }

    @Override
    protected long defaultPort() {
        return -1;
    }

    /**
     * The effective login mode: the mode as sent, or else {@link SnowflakeAuthType#KEY_PAIR} when a key is stored, or else
     * {@link SnowflakeAuthType#PASSWORD}. This is the JSON property {@code authType}.
     */
    public SnowflakeAuthType getAuthType() {
        if (authType != null) {
            return authType;
        }
        return StringUtils.isBlank(privateKey) ? SnowflakeAuthType.PASSWORD : SnowflakeAuthType.KEY_PAIR;
    }

    /** The mode exactly as sent, null when omitted: what a merge reads to tell "not said" from an explicit {@code PASSWORD}. */
    @JsonIgnore
    SnowflakeAuthType getAuthTypeAsSent() {
        return authType;
    }

    /** Whether the datasource logs in with its private key. */
    public boolean usesKeyPair() {
        return getAuthType() == SnowflakeAuthType.KEY_PAIR;
    }

    /**
     * The merge of this stored config with an edit. The edit supplies every non-secret field. The secrets follow these rules:
     * <ul>
     *   <li>Mode: the one sent; when omitted, {@code KEY_PAIR} if the edit has a new non-blank key, else the stored mode.</li>
     *   <li>{@code PASSWORD}: the key and the passphrase are cleared.</li>
     *   <li>{@code KEY_PAIR}: a blank key keeps the stored key and its passphrase; a new key takes the passphrase of the edit
     *       (none if blank). The stored password is kept, but the connector does not send it.</li>
     *   <li>The password is the edit's, else the stored one.</li>
     *   <li>A stored config whose secrets {@linkplain #isSecretsUndecryptable could not be decrypted} carries no stored secret
     *       (password, key, passphrase): the merged config holds only what the edit sends, so ciphertext is never encrypted
     *       again. When it is still {@code KEY_PAIR} and the edit sends no new key, the merged config stays flagged, so
     *       validation reports the unreadable secrets instead of a missing key.</li>
     *   <li>A passphrase is kept character for character (spaces included); only an empty one means none.</li>
     * </ul>
     * Limits: a passphrase sent without a new key is ignored, as the stored key was encrypted with the stored passphrase.
     */
    @Override
    public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig updatedDatasourceConnectionConfig) {
        if (!(requireSqlBasedConfig(updatedDatasourceConnectionConfig) instanceof SnowflakeDatasourceConfig update)) {
            throw ofException(INVALID_DATASOURCE_CONFIG_TYPE, "INVALID_DATASOURCE_CONFIG_TYPE",
                    updatedDatasourceConnectionConfig.getClass().getSimpleName());
        }
        String newKey = blankToNull(update.privateKey);
        String storedKey = isSecretsUndecryptable() ? null : blankToNull(privateKey);
        String storedPassphrase = isSecretsUndecryptable() ? null : emptyToNull(privateKeyPassphrase);

        SnowflakeAuthType mode = update.authType;
        if (mode == null) {
            mode = newKey != null ? SnowflakeAuthType.KEY_PAIR : getAuthType();
        }
        String mergedKey = null;
        String mergedPassphrase = null;
        if (mode == SnowflakeAuthType.KEY_PAIR) {
            mergedKey = newKey != null ? newKey : storedKey;
            mergedPassphrase = newKey != null ? emptyToNull(update.privateKeyPassphrase) : storedPassphrase;
        }
        SnowflakeDatasourceConfig merged = SnowflakeDatasourceConfig.builder()
                .database(update.getDatabase())
                .username(update.getUsername())
                .password(mergedPassword(update))
                .host(update.getHost())
                .port(update.getPort())
                .usingSsl(update.isUsingSsl())
                .serverTimezone(update.getServerTimezone())
                .isReadonly(update.isReadonly())
                .enableTurnOffPreparedStatement(update.isEnableTurnOffPreparedStatement())
                .extParams(update.getExtParams())
                .authType(mode)
                .privateKey(mergedKey)
                .privateKeyPassphrase(mergedPassphrase)
                .build();
        if (isSecretsUndecryptable() && mode == SnowflakeAuthType.KEY_PAIR && newKey == null) {
            // no replacement key: the merged config must not look like one that has simply no key
            merged.keepSecretsUndecryptable();
        }
        return merged;
    }

    /**
     * Withheld: {@code extParams} (an empty map, so {@code schema}, {@code warehouse} and {@code role} too), the password,
     * the private key and its passphrase (null). Kept: every other field, and {@code authType} as the <em>effective</em>
     * mode ({@link #getAuthType}), so the answer still tells how the datasource logs in. Built by the builder: the SQL base's
     * reflection would not pass the three extra fields of this class.
     */
    @Override
    public DatasourceConnectionConfig withoutManagerOnlyValues() {
        return SnowflakeDatasourceConfig.builder()
                .database(getDatabase())
                .username(getUsername())
                .host(getHost())
                .port(getPort())
                .usingSsl(isUsingSsl())
                .serverTimezone(getServerTimezone())
                .isReadonly(isReadonly())
                .enableTurnOffPreparedStatement(isEnableTurnOffPreparedStatement())
                .extParams(Map.of())
                .authType(getAuthType())
                .build();
    }

    /**
     * The key and the passphrase are the additional secrets: both are transformed, or neither (see the SDK hook). A config with
     * neither, a password config, has none and keeps the behaviour of a password-only config.
     */
    @Override
    protected Optional<Runnable> transformAdditionalSecrets(Function<String, String> transform) {
        if (StringUtils.isEmpty(privateKey) && StringUtils.isEmpty(privateKeyPassphrase)) {
            return Optional.empty();
        }
        String transformedKey = transformIfPresent(transform, privateKey);
        String transformedPassphrase = transformIfPresent(transform, privateKeyPassphrase);
        return Optional.of(() -> {
            privateKey = transformedKey;
            privateKeyPassphrase = transformedPassphrase;
        });
    }

    private static String transformIfPresent(Function<String, String> transform, String secret) {
        return StringUtils.isEmpty(secret) ? secret : transform.apply(secret);
    }

    /** A key text that is blank is no key. */
    private static String blankToNull(String secret) {
        return StringUtils.isBlank(secret) ? null : secret;
    }

    /** A passphrase is kept exactly as given, spaces included; only an empty one is none. */
    private static String emptyToNull(String passphrase) {
        return StringUtils.isEmpty(passphrase) ? null : passphrase;
    }
}
