package org.lowcoder.plugin.snowflake;

import static org.lowcoder.sdk.exception.PluginCommonError.DATASOURCE_ARGUMENT_ERROR;

import java.security.PrivateKey;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

import org.apache.commons.lang3.StringUtils;
import org.lowcoder.plugin.sql.SqlBasedConnector;
import org.lowcoder.sdk.exception.PluginException;
import org.pf4j.Extension;

import com.zaxxer.hikari.HikariConfig;

/**
 * The Snowflake connector: a Hikari pool over the Snowflake JDBC driver, logging in with a password or, for
 * {@link SnowflakeAuthType#KEY_PAIR}, with a private key.
 * <p>
 * Key-pair login hands the driver the parsed key as its {@code privateKey} property (a {@link PrivateKey} object) and sets
 * {@code authenticator=SNOWFLAKE_JWT}; the password and the passphrase never reach the driver in that mode. The key text is
 * parsed by {@link SnowflakePrivateKeys}. {@link #validateConfig} (on save and test) and {@link #setUpConfigs} (on connection
 * creation, because a stored config can bypass save) apply the same checks ({@link #checkConfig}), the inherited host and database ones included.
 * <p>
 * Limits: the checks do not contact Snowflake, so a key that parses but is not registered for the user fails at login, with
 * the driver's own message. The extra parameters named in the checks are refused by name, whatever their value.
 */
@Extension
public class SnowflakeConnector extends SqlBasedConnector<SnowflakeDatasourceConfig> {

    private static final String JDBC_DRIVER = "net.snowflake.client.jdbc.SnowflakeDriver";
    private static final String DB_PROPERTY = "db";
    private static final String USER_PROPERTY = "user";
    private static final String PASSWORD_PROPERTY = "password";
    /** The driver's property for the private key as a {@link PrivateKey} object. */
    static final String PRIVATE_KEY_PROPERTY = "privateKey";
    static final String AUTHENTICATOR_PROPERTY = "authenticator";
    static final String JWT_AUTHENTICATOR = "SNOWFLAKE_JWT";
    /** The name of the Snowflake connector for Python for the key, which the JDBC driver does not know. */
    static final String PYTHON_PRIVATE_KEY_PARAMETER = "private_key";
    /** Extra parameters that give the driver a password or another key in key-pair mode, compared ignoring case. */
    static final Set<String> KEY_PAIR_CONFLICTING_PARAMETERS = caseInsensitiveSet(PASSWORD_PROPERTY, PRIVATE_KEY_PROPERTY,
            "private_key_file", "private_key_base64", "private_key_pwd", "private_key_file_pwd");

    static final String USERNAME_EMPTY = "SNOWFLAKE_USERNAME_EMPTY";
    static final String PRIVATE_KEY_CONFLICT = "SNOWFLAKE_PRIVATE_KEY_CONFLICT";
    static final String PRIVATE_KEY_UNKNOWN_PARAMETER = "SNOWFLAKE_PRIVATE_KEY_UNKNOWN_PARAMETER";
    static final String SECRETS_UNREADABLE = "SNOWFLAKE_SECRETS_UNREADABLE";

    public SnowflakeConnector() {
        super(50);
    }

    private static Set<String> caseInsensitiveSet(String... names) {
        Set<String> set = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        set.addAll(Set.of(names));
        return Collections.unmodifiableSet(set);
    }

    @Override
    protected String getJdbcDriver() {
        return JDBC_DRIVER;
    }

    @Override
    protected void setUpConfigs(SnowflakeDatasourceConfig datasourceConfig, HikariConfig config) {
        String host = datasourceConfig.getHost();
        String database = datasourceConfig.getDatabase();

        Set<String> violations = new LinkedHashSet<>();
        PrivateKey privateKey = checkConfig(datasourceConfig, violations);
        if (!violations.isEmpty()) {
            // sorted, so that the key reported does not depend on the order of a hash set
            throw new PluginException(DATASOURCE_ARGUMENT_ERROR, violations.stream().sorted().findFirst().orElseThrow());
        }

        String url = "jdbc:snowflake://" + host + ".snowflakecomputing.com/";
        config.setJdbcUrl(url);
        config.addDataSourceProperty(DB_PROPERTY, database);
        config.addDataSourceProperty(USER_PROPERTY, datasourceConfig.getUsername());
        if (privateKey != null) {
            config.addDataSourceProperty(PRIVATE_KEY_PROPERTY, privateKey);
            config.addDataSourceProperty(AUTHENTICATOR_PROPERTY, JWT_AUTHENTICATOR);
            return;
        }
        // BF-112: the form's password is optional and the data-source properties reject null; an empty password is still set
        if (datasourceConfig.getPassword() != null) {
            config.addDataSourceProperty(PASSWORD_PROPERTY, datasourceConfig.getPassword());
        }
    }

    @Override
    public Set<String> validateConfig(SnowflakeDatasourceConfig connectionConfig) {
        Set<String> violations = new LinkedHashSet<>();
        checkConfig(connectionConfig, violations);
        return violations;
    }

    /**
     * Every check of a config, which {@link #validateConfig} reports and {@link #setUpConfigs} enforces; each violation is the
     * message key of its text, added to {@code violations}.
     * <ul>
     *   <li>An extra parameter named {@code private_key} (the Python connector's name), whatever its value, gives only
     *       {@value #PRIVATE_KEY_UNKNOWN_PARAMETER}, in any mode and before every other check, the inherited ones included.</li>
     *   <li>Secrets that could not be decrypted give only {@value #SECRETS_UNREADABLE}, before every other check: the config
     *       is not the one the user wrote, so its other fields are not judged.</li>
     *   <li>The inherited host and database checks.</li>
     *   <li>Key pair: a username; a key that parses ({@link SnowflakePrivateKeyException.Reason#getMessageKey}); extra
     *       parameters named like a password, another key, or an authenticator other than the JWT one give
     *       {@value #PRIVATE_KEY_CONFLICT}, whatever their values.</li>
     * </ul>
     *
     * @return the parsed key of a config that uses key pair and has no violation, otherwise null
     */
    private PrivateKey checkConfig(SnowflakeDatasourceConfig config, Set<String> violations) {
        Map<String, Object> extParams = config.getExtParams();
        if (hasParameter(extParams, PYTHON_PRIVATE_KEY_PARAMETER)) {
            violations.add(PRIVATE_KEY_UNKNOWN_PARAMETER);
            return null;
        }
        if (config.isSecretsUndecryptable()) {
            violations.add(SECRETS_UNREADABLE);
            return null;
        }
        violations.addAll(super.validateConfig(config));
        if (!config.usesKeyPair()) {
            return null;
        }
        if (StringUtils.isBlank(config.getUsername())) {
            violations.add(USERNAME_EMPTY);
        }
        if (conflictsWithKeyPair(extParams)) {
            violations.add(PRIVATE_KEY_CONFLICT);
        }
        try {
            PrivateKey privateKey = SnowflakePrivateKeys.parse(config.getPrivateKey(), config.getPrivateKeyPassphrase());
            return violations.isEmpty() ? privateKey : null;
        } catch (SnowflakePrivateKeyException e) {
            violations.add(e.getMessageKey());
            return null;
        }
    }

    /** Whether an extra parameter of that name, ignoring case, is present, with any value, a blank or null one included. */
    private static boolean hasParameter(Map<String, Object> extParams, String name) {
        return extParams.keySet().stream().anyMatch(key -> name.equalsIgnoreCase(key));
    }

    private static boolean conflictsWithKeyPair(Map<String, Object> extParams) {
        return extParams.entrySet().stream()
                .filter(entry -> StringUtils.isNotBlank(entry.getKey()))
                .anyMatch(entry -> KEY_PAIR_CONFLICTING_PARAMETERS.contains(entry.getKey())
                        || (AUTHENTICATOR_PROPERTY.equalsIgnoreCase(entry.getKey()) && !JWT_AUTHENTICATOR.equalsIgnoreCase(String.valueOf(entry.getValue()))));
    }
}
