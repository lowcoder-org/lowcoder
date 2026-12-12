package org.lowcoder.sdk.models;

import lombok.Getter;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections4.MapUtils;
import org.apache.commons.lang3.ObjectUtils;
import org.lowcoder.sdk.plugin.restapi.auth.RestApiAuthType;
import org.springframework.data.annotation.Transient;

import java.util.*;
import java.util.function.Function;

import static org.apache.commons.lang3.ObjectUtils.firstNonNull;
import static org.lowcoder.sdk.exception.BizError.INVALID_DATASOURCE_CONFIG_TYPE;
import static org.lowcoder.sdk.util.ExceptionUtils.ofException;

@Slf4j
@Getter
@Setter
public class JsDatasourceConnectionConfig extends HashMap<String, Object> implements DatasourceConnectionConfig {

    /** The key of the plugin-specific {@code extra} config, which is also put into plugin dynamic config requests. */
    public static final String EXTRA_KEY = "extra";
    /** The key of the stored auth config, a map with the auth {@code type} and, for OAuth inherited from login, the {@code authId}. */
    public static final String AUTH_CONFIG_KEY = "authConfig";
    private static final String AUTH_TYPE_KEY = "type";
    private static final String AUTH_ID_KEY = "authId";
    /** The headers the plugin form sends for every plugin, as a list of key-value entries. */
    public static final String HEADERS_KEY = "headers";
    public static final String FORWARD_COOKIES_KEY = "forwardCookies";
    public static final String FORWARD_ALL_COOKIES_KEY = "forwardAllCookies";
    public static final String SSL_CERT_VERIFICATION_TYPE_KEY = "sslCertVerificationType";
    public static final String SELF_SIGNED_CERT_KEY = "selfSignedCert";
    /**
     * The settings the plugin form adds to every plugin's own params (headers and the "Advanced settings" section), which
     * an update keeps as sent (NEW-18, GitHub #2053). Limits: the cookie settings are applied when a query runs
     * ({@link #isForwardAllCookies}, {@link #getForwardCookies}); the headers are added to a plugin's requests by
     * node-service ({@code common/outbound.ts}), where the plugin's transport allows it; the SSL settings are not yet
     * applied by api-service or node-service (T156d), and the form reads the SSL setting back from an {@code sslConfig}
     * entry, so it does not show the stored flat keys.
     */
    private static final List<String> FORM_SETTING_KEYS = List.of(HEADERS_KEY, FORWARD_COOKIES_KEY, FORWARD_ALL_COOKIES_KEY,
            SSL_CERT_VERIFICATION_TYPE_KEY, SELF_SIGNED_CERT_KEY);

    @Transient
    private Object definition;
    @Transient
    private String type;

    public Object getExtra() {
        return this.get(EXTRA_KEY);
    }

    @SuppressWarnings({"unchecked"})
    private Set<String> getAllStaticPasswordTypeKeys() {
        Set<String> passwordTypeKeys = new HashSet<>();
        for (Object param : getParamsFromPluginDefinition()) {
            if (param instanceof Map map && "password".equals(map.get("type"))) {
                passwordTypeKeys.add(MapUtils.getString(map, "key"));
            }
        }
        return passwordTypeKeys;
    }

    @SuppressWarnings({"unchecked"})
    private Set<String> getAllStaticKeys() {
        Set<String> keys = new HashSet<>();
        for (Object param : getParamsFromPluginDefinition()) {
            if (param instanceof Map map) {
                keys.add(MapUtils.getString(map, "key"));
            }
        }
        return keys;
    }

    @SuppressWarnings("unchecked")
    private Set<String> getAllDynamicKeys() {
        Set<String> allKeys = new HashSet<>();
        if (this.get("dynamicParamsDef") instanceof List<?> extraParamsDefinitions) {
            for (Object extraParamsDefinition : extraParamsDefinitions) {
                if (extraParamsDefinition instanceof Map map) {
                    allKeys.add(MapUtils.getString(map, "key"));
                }
            }
        }
        return allKeys;
    }

    @SuppressWarnings("unchecked")
    private Set<String> getAllDynamicPasswordTypeKeys() {
        Set<String> allKeys = new HashSet<>();
        if (this.get("dynamicParamsDef") instanceof List<?> extraParamsDefinitions) {
            for (Object extraParamsDefinition : extraParamsDefinitions) {
                if (extraParamsDefinition instanceof Map map && "password".equals(map.get("type"))) {
                    allKeys.add(MapUtils.getString(map, "key"));
                }
            }
        }
        return allKeys;
    }

    @SuppressWarnings("unchecked")
    private Object getDynamicParamsValue(String key) {
        return Optional.ofNullable(MapUtils.getMap(this, "dynamicParamsConfig"))
                .map(map -> MapUtils.getObject((Map<String, Object>) map, key))
                .orElse(null);
    }

    @SuppressWarnings({"unchecked", "rawtypes"})
    private List<?> getParamsFromPluginDefinition() {
        if (definition == null) {
            log.error("definition is null: {}", type);
            return Collections.emptyList();
        }
        Map<Object, Object> dataSourceConfig = MapUtils.getMap((Map) definition, "dataSourceConfig", new HashMap<>());
        Object paramObject = dataSourceConfig.get("params");
        if (paramObject instanceof List<?> params) {
            return params;
        }
        return Collections.emptyList();
    }

    public void removePasswords() {
        for (String passwordKey : getAllStaticPasswordTypeKeys()) {
            this.remove(passwordKey);
        }
        for (String passwordKey : getAllDynamicPasswordTypeKeys()) {
            if (this.get("dynamicParamsConfig") instanceof Map<?, ?> map) {
                map.remove(passwordKey);
            }
        }
    }

    @Override
    public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig) {
        if (!(detailConfig instanceof JsDatasourceConnectionConfig jsDatasourceConnectionConfig)) {
            throw ofException(INVALID_DATASOURCE_CONFIG_TYPE, "INVALID_DATASOURCE_CONFIG_TYPE", detailConfig.getClass().getSimpleName());
        }
        if (!Objects.equals(this.type, jsDatasourceConnectionConfig.type)) {
            throw ofException(INVALID_DATASOURCE_CONFIG_TYPE, "INVALID_DATASOURCE_CONFIG_TYPE", jsDatasourceConnectionConfig.type);
        }
        JsDatasourceConnectionConfig newJsDatasourceConnectionConfig = new JsDatasourceConnectionConfig();

        //static params
        Set<String> allKeys = getAllStaticKeys();
        Set<String> passwordTypeKeys = getAllStaticPasswordTypeKeys();
        for (String key : allKeys) {
            if (passwordTypeKeys.contains(key)) {
                // use old value if password type.
                newJsDatasourceConnectionConfig.put(key, firstNonNull(jsDatasourceConnectionConfig.get(key), this.get(key)));
                continue;
            }
            newJsDatasourceConnectionConfig.put(key, jsDatasourceConnectionConfig.get(key));
        }

        //dynamic params
        Set<String> allDynamicKeys = getAllDynamicKeys();
        Set<String> allDynamicPasswordTypeKeys = getAllDynamicPasswordTypeKeys();
        Map<String, Object> newDynamicParamsConfig = new HashMap<>();
        for (String key : allDynamicKeys) {
            if (allDynamicPasswordTypeKeys.contains(key)) {
                newDynamicParamsConfig.put(key,
                        firstNonNull(jsDatasourceConnectionConfig.getDynamicParamsValue(key), this.getDynamicParamsValue(key)));
                continue;
            }
            newDynamicParamsConfig.put(key, jsDatasourceConnectionConfig.getDynamicParamsValue(key));
        }
        newJsDatasourceConnectionConfig.put("dynamicParamsConfig", newDynamicParamsConfig);

        //dynamic params definition
        newJsDatasourceConnectionConfig.put("dynamicParamsDef", jsDatasourceConnectionConfig.get("dynamicParamsDef"));

        // NEW-18: the form's own settings are taken from the update, as create stores them, and one the update leaves out is
        // cleared; a key the plugin definition declares too (gitlab's headers) keeps the static param handling above
        for (String key : FORM_SETTING_KEYS) {
            if (jsDatasourceConnectionConfig.containsKey(key)) {
                newJsDatasourceConnectionConfig.putIfAbsent(key, jsDatasourceConnectionConfig.get(key));
            }
        }

        // For the "extra" field of dynamic data source plugin config, keep it.
        if (this.containsKey(EXTRA_KEY) || jsDatasourceConnectionConfig.containsKey(EXTRA_KEY)) {
            newJsDatasourceConnectionConfig.putIfAbsent(EXTRA_KEY, ObjectUtils.firstNonNull(jsDatasourceConnectionConfig.getExtra(), this.getExtra()));
        }

        // for oauth handling
        if(this.containsKey(AUTH_CONFIG_KEY)) {
            if(jsDatasourceConnectionConfig.containsKey(AUTH_CONFIG_KEY)) {
                newJsDatasourceConnectionConfig.put(AUTH_CONFIG_KEY, jsDatasourceConnectionConfig.get(AUTH_CONFIG_KEY));
            } else {
                // do nothing, save empty ( this will clear db )
            }
        } else {
            if(jsDatasourceConnectionConfig.containsKey(AUTH_CONFIG_KEY)) {
                newJsDatasourceConnectionConfig.put(AUTH_CONFIG_KEY, jsDatasourceConnectionConfig.get(AUTH_CONFIG_KEY));
            }
        }

        return newJsDatasourceConnectionConfig;
    }

    /**
     * Withheld: every entry (the plugin's params, the headers, {@code extra}, the dynamic params), so the result is an empty
     * map. Kept: nothing but the transient plugin {@code definition} and {@code type}, which are not part of the map and are
     * shared with this config; the result does not depend on the definition, which may be missing.
     */
    @Override
    public DatasourceConnectionConfig withoutManagerOnlyValues() {
        JsDatasourceConnectionConfig withheld = new JsDatasourceConnectionConfig();
        withheld.setDefinition(definition);
        withheld.setType(type);
        return withheld;
    }

    /**
     * encrypt all password type values
     */
    @Override
    public DatasourceConnectionConfig doEncrypt(Function<String, String> encryptFunc) {
        return doEncryptOrDecrypt(encryptFunc);
    }

    /**
     * decrypt all password type values
     */
    @Override
    public DatasourceConnectionConfig doDecrypt(Function<String, String> decryptFunc) {
        return doEncryptOrDecrypt(decryptFunc);
    }

    @SuppressWarnings("unchecked")
    private DatasourceConnectionConfig doEncryptOrDecrypt(Function<String, String> encryptOrDecryptFunc) {
        // encrypt or decrypt static password values
        Set<String> passwordTypeKeys = getAllStaticPasswordTypeKeys();
        for (Entry<String, Object> entry : this.entrySet()) {
            if (passwordTypeKeys.contains(entry.getKey()) && entry.getValue() instanceof String) {
                this.put(entry.getKey(), encryptOrDecryptFunc.apply((String) entry.getValue()));
            }
        }

        // encrypt or decrypt dynamic password values
        Set<String> allDynamicPasswordTypeKeys = getAllDynamicPasswordTypeKeys();
        Map<String, Object> dynamicParamsConfig = (Map<String, Object>) MapUtils.getMap(this, "dynamicParamsConfig", new HashMap<>());
        for (Entry<String, Object> entry : dynamicParamsConfig.entrySet()) {
            if (allDynamicPasswordTypeKeys.contains(entry.getKey()) && entry.getValue() instanceof String) {
                dynamicParamsConfig.put(entry.getKey(), encryptOrDecryptFunc.apply((String) entry.getValue()));
            }
        }

        return this;
    }

    /**
     * Whether the stored auth config is OAuth inherited from login. BF-091: an auth config without a type, or one that is
     * not a map (both only written outside the form), is not; reading its type used to throw.
     */
    public boolean isOauth2InheritFromLogin() {
        Map<String, Object> authConfig = getAuthConfig();
        return authConfig != null
                && RestApiAuthType.OAUTH2_INHERIT_FROM_LOGIN.name().equals(MapUtils.getString(authConfig, AUTH_TYPE_KEY));
    }

    public String getAuthId() {
        if (isOauth2InheritFromLogin()) {
            return MapUtils.getString(getAuthConfig(), AUTH_ID_KEY);
        }
        return null;
    }

    /**
     * Whether the datasource forwards every request cookie but the session cookie: true for {@code Boolean.TRUE} (the form's
     * checkbox) or the text "true" in any case, else false (no setting included).
     */
    public boolean isForwardAllCookies() {
        Object value = this.get(FORWARD_ALL_COOKIES_KEY);
        return Boolean.TRUE.equals(value) || (value instanceof String text && "true".equalsIgnoreCase(text));
    }

    /**
     * The cookie names the datasource forwards (the form's tags select): for a collection value its text elements, trimmed,
     * blank ones dropped, in order; anything else gives an empty set.
     */
    public Set<String> getForwardCookies() {
        Set<String> names = new LinkedHashSet<>();
        if (this.get(FORWARD_COOKIES_KEY) instanceof Collection<?> values) {
            for (Object value : values) {
                if (value instanceof String text && !text.isBlank()) {
                    names.add(text.trim());
                }
            }
        }
        return Collections.unmodifiableSet(names);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> getAuthConfig() {
        return this.get(AUTH_CONFIG_KEY) instanceof Map<?, ?> authConfig ? (Map<String, Object>) authConfig : null;
    }
}
