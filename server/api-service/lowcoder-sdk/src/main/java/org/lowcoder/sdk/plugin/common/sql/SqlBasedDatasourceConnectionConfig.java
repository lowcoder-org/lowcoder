package org.lowcoder.sdk.plugin.common.sql;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonView;
import lombok.Getter;
import lombok.experimental.SuperBuilder;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.sdk.config.JsonViews;
import org.lowcoder.sdk.exception.ServerException;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import static org.apache.commons.collections4.MapUtils.emptyIfNull;
import static org.apache.commons.lang3.ObjectUtils.firstNonNull;
import static org.lowcoder.sdk.exception.BizError.INVALID_DATASOURCE_CONFIG_TYPE;
import static org.lowcoder.sdk.util.ExceptionUtils.ofException;

@Slf4j
@Getter
@SuperBuilder
public abstract class SqlBasedDatasourceConnectionConfig implements DatasourceConnectionConfig {

    /** The ten SQL fields, in order: the public constructor a config class builds its merged and its reduced copy with (port boxed). */
    private static final Class<?>[] SQL_CONSTRUCTOR_PARAMETERS = {String.class, String.class, String.class, String.class, Long.class,
            boolean.class, String.class, boolean.class, boolean.class, Map.class};

    /** The message of the failure of encrypting the secrets of a config that has additional secrets; it names no secret. */
    private static final String SECRETS_ENCRYPT_FAILURE = "fail to encrypt datasource secrets";

    private final String database;
    private final String username;

    @JsonView(JsonViews.Internal.class)
    private String password;

    private final String host;
    private final Long port;
    private final boolean usingSsl;
    private final String serverTimezone;

    private final boolean isReadonly;

    private final boolean enableTurnOffPreparedStatement;

    private final Map<String, Object> extParams;

    /**
     * Set when the stored secrets of a config with {@linkplain #transformAdditionalSecrets additional secrets} could not be
     * decrypted. Not part of the stored or the returned JSON. See {@link #doDecrypt}.
     */
    @JsonIgnore
    private boolean secretsUndecryptable;

    @JsonCreator
    protected SqlBasedDatasourceConnectionConfig(String database, String username, String password, String host, Long port,
            boolean usingSsl, String serverTimezone, boolean isReadonly,
            boolean enableTurnOffPreparedStatement,
            Map<String, Object> extParams) {
        this.database = database;
        this.username = username;
        this.password = password;
        this.usingSsl = usingSsl;
        this.host = host;
        this.port = port;
        this.serverTimezone = serverTimezone;
        this.isReadonly = isReadonly;
        this.enableTurnOffPreparedStatement = enableTurnOffPreparedStatement;
        this.extParams = extParams;
    }

    protected abstract long defaultPort();

    public final String getDatabase() {
        return StringUtils.trimToEmpty(database);
    }

    public final long getPort() {
        return port == null ? defaultPort() : port;
    }

    public final String getPassword() {
        return password;
    }

    public final boolean isUsingSsl() {
        return usingSsl;
    }

    public final String getServerTimezone() {
        return serverTimezone;
    }

    public final String getHost() {
        return StringUtils.trimToEmpty(host);
    }

    public final String getUsername() {
        return StringUtils.trimToEmpty(username);
    }

    public final boolean isReadonly() {
        return isReadonly;
    }

    public final boolean isEnableTurnOffPreparedStatement() {
        return enableTurnOffPreparedStatement;
    }

    public Map<String, Object> getExtParams() {
        return emptyIfNull(extParams);
    }

    @Override
    public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig updatedDatasourceConnectionConfig) {
        SqlBasedDatasourceConnectionConfig updatedConfig = requireSqlBasedConfig(updatedDatasourceConnectionConfig);

        return createMergedConnectionConfig(
                updatedConfig.getDatabase(),
                updatedConfig.getUsername(),
                mergedPassword(updatedConfig),
                updatedConfig.getHost(),
                updatedConfig.getPort(),
                updatedConfig.isUsingSsl(),
                updatedConfig.getServerTimezone(),
                updatedConfig.isReadonly(),
                updatedConfig.isEnableTurnOffPreparedStatement(),
                updatedConfig.getExtParams()
        );
    }

    /**
     * Withheld: {@code extParams} (an empty map) and the password (null; it is a {@code JsonViews.Internal} member anyway).
     * Kept: every other field. Built through the public constructor, as {@link #mergeWithUpdatedConfig} builds the merged
     * config. The constructor is looked up by its ten parameter types ({@link #SQL_CONSTRUCTOR_PARAMETERS}, the port a boxed
     * {@code Long}), so a class with further public constructors is built through the right one. Limits: a config class without
     * that public constructor fails here with a runtime exception and overrides this method; so do the classes with secrets of
     * their own.
     */
    @Override
    public DatasourceConnectionConfig withoutManagerOnlyValues() {
        return createMergedConnectionConfig(getDatabase(), getUsername(), null, getHost(), getPort(), isUsingSsl(),
                getServerTimezone(), isReadonly(), isEnableTurnOffPreparedStatement(), Map.of());
    }

    /** The updated config as an SQL config; any other config is {@code INVALID_DATASOURCE_CONFIG_TYPE}. */
    protected static SqlBasedDatasourceConnectionConfig requireSqlBasedConfig(DatasourceConnectionConfig updatedDatasourceConnectionConfig) {
        if (!(updatedDatasourceConnectionConfig instanceof SqlBasedDatasourceConnectionConfig updatedConfig)) {
            throw ofException(INVALID_DATASOURCE_CONFIG_TYPE, "INVALID_DATASOURCE_CONFIG_TYPE",
                    updatedDatasourceConnectionConfig.getClass().getSimpleName());
        }
        return updatedConfig;
    }

    /**
     * The password of the merge of this stored config with {@code updatedConfig}: the updated one, or the stored one when no
     * new password is provided. A config whose secrets {@linkplain #isSecretsUndecryptable could not be decrypted} holds
     * ciphertext, which is never carried: only the updated password is used.
     */
    protected final String mergedPassword(SqlBasedDatasourceConnectionConfig updatedConfig) {
        return secretsUndecryptable ? updatedConfig.getPassword() : firstNonNull(updatedConfig.getPassword(), getPassword());
    }

    private DatasourceConnectionConfig createMergedConnectionConfig(String database, String username, String password, String host,
            long port, boolean usingSsl, String serverTimezone, boolean readonly, boolean enableTurnOffPreparedStatement,
            Map<String, Object> extParams) {
        try {
            Constructor<?> constructor = getClass().getConstructor(SQL_CONSTRUCTOR_PARAMETERS);
            return (DatasourceConnectionConfig) constructor.newInstance(database, username, password,
                    host, port, usingSsl, serverTimezone, readonly, enableTurnOffPreparedStatement, extParams);
        } catch (NoSuchMethodException | InstantiationException | IllegalAccessException | InvocationTargetException e) {
            throw new ServerException("fail to create SQL data source: {0}", e.getMessage());
        }
    }

    /**
     * Hook for a config that keeps secrets besides the password. It <b>computes</b> the {@code transform}ed value of each of
     * them (the encrypted or the decrypted form) without changing any field, and returns the action that stores the computed
     * values, so that {@link #doEncrypt} and {@link #doDecrypt} can assign everything at once or nothing at all. It returns
     * empty, as this default does, when the config holds no such secret at all: such a config keeps the behaviour of a config
     * with a password only.
     */
    protected Optional<Runnable> transformAdditionalSecrets(Function<String, String> transform) {
        return Optional.empty();
    }

    /** Whether the stored secrets of this config could not be decrypted ({@link #doDecrypt}); it then holds ciphertext. */
    @JsonIgnore
    public final boolean isSecretsUndecryptable() {
        return secretsUndecryptable;
    }

    /**
     * Encrypts the password and the {@linkplain #transformAdditionalSecrets additional secrets}.
     * <p>
     * A config with additional secrets is encrypted atomically: every value is computed before any field is assigned, and a
     * failure, or a config whose secrets could not be decrypted, throws a {@link ServerException} with no field changed, so
     * that the caller does not store it (the repository never reaches its save). The log names the failure's class only,
     * because the exception of an encryption may quote the value.
     * <p>
     * A config without additional secrets keeps its behaviour: a failure is logged and the config is returned with its
     * plaintext password. Limits: that plaintext password is then stored, as before; only configs with additional secrets are
     * protected from that.
     */
    @Override
    public final DatasourceConnectionConfig doEncrypt(Function<String, String> encryptFunc) {
        if (secretsUndecryptable) {
            log.error("refuse to encrypt datasource secrets that could not be decrypted");
            throw new ServerException(SECRETS_ENCRYPT_FAILURE);
        }
        Optional<Runnable> additionalSecrets;
        try {
            additionalSecrets = transformAdditionalSecrets(encryptFunc);
        } catch (RuntimeException e) {
            throw secretsEncryptFailure(e);
        }
        if (additionalSecrets.isEmpty()) {
            try {
                password = encryptFunc.apply(password);
                return this;
            } catch (Exception e) {
                log.error("fail to encrypt password: {}", e.getClass().getName());
                return this;
            }
        }
        String encryptedPassword;
        try {
            encryptedPassword = encryptFunc.apply(password);
        } catch (RuntimeException e) {
            throw secretsEncryptFailure(e);
        }
        password = encryptedPassword;
        additionalSecrets.get().run();
        return this;
    }

    private static ServerException secretsEncryptFailure(RuntimeException failure) {
        log.error("fail to encrypt datasource secrets: {}", failure.getClass().getName());
        return new ServerException(SECRETS_ENCRYPT_FAILURE);
    }

    /**
     * Decrypts the password and the {@linkplain #transformAdditionalSecrets additional secrets}.
     * <p>
     * A config with additional secrets is decrypted atomically: when any value cannot be decrypted no field is changed, the
     * config is returned with {@link #isSecretsUndecryptable} set, and the log names the failure's class only. Such a config
     * cannot be encrypted again ({@link #doEncrypt}) and carries none of its secrets into a merge ({@link #mergedPassword}).
     * <p>
     * A config without additional secrets keeps its behaviour: a failure is logged and the config is returned unchanged,
     * without the flag.
     */
    @Override
    public final DatasourceConnectionConfig doDecrypt(Function<String, String> decryptFunc) {
        Optional<Runnable> additionalSecrets;
        try {
            additionalSecrets = transformAdditionalSecrets(decryptFunc);
        } catch (RuntimeException e) {
            return markSecretsUndecryptable(e);
        }
        if (additionalSecrets.isEmpty()) {
            try {
                password = decryptFunc.apply(password);
                return this;
            } catch (Exception e) {
                log.error("fail to decrypt password: {}", e.getClass().getName());
                return this;
            }
        }
        String decryptedPassword;
        try {
            decryptedPassword = decryptFunc.apply(password);
        } catch (RuntimeException e) {
            return markSecretsUndecryptable(e);
        }
        password = decryptedPassword;
        additionalSecrets.get().run();
        return this;
    }

    private DatasourceConnectionConfig markSecretsUndecryptable(RuntimeException failure) {
        log.error("fail to decrypt datasource secrets: {}", failure.getClass().getName());
        secretsUndecryptable = true;
        return this;
    }

    /**
     * For a subclass's merge: marks this (merged) config as holding no readable secrets, because it replaces a config whose
     * secrets could not be decrypted and the update supplied no replacement for them. It then fails validation and cannot be
     * saved, instead of being saved without its secrets.
     */
    protected final void keepSecretsUndecryptable() {
        secretsUndecryptable = true;
    }
}
