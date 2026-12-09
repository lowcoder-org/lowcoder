package org.lowcoder.sdk.config;

import lombok.Data;
import lombok.Getter;
import lombok.Setter;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.collections4.CollectionUtils;
import org.apache.commons.collections4.ListUtils;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.sdk.constants.WorkspaceMode;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.http.HttpMethod;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Slf4j
@Getter
@Setter
@Component
@ConfigurationProperties(prefix = "common")
public class CommonConfig {

    private Domain domain = new Domain();
    private Workspace workspace = new Workspace();
    private Encrypt encrypt = new Encrypt();
    private boolean cloud;
    private Security security = new Security();
    private String version;
    private String apiVersion;
    private boolean blockHoundEnable;
    private String cookieName;
    private int maxQueryTimeout = 300;
    /** The environment variables behind the two size settings, named in errors about them. */
    public static final String MAX_REQUEST_SIZE_SETTING = "LOWCODER_MAX_REQUEST_SIZE";
    public static final String MAX_QUERY_RESPONSE_SIZE_SETTING = "LOWCODER_MAX_QUERY_RESPONSE_SIZE";
    public static final String DEFAULT_MAX_QUERY_SIZE = "20MB";
    /** A size: a number, decimals included, with an optional unit; every form node-service accepts. */
    private static final Pattern BUFFER_SIZE_PATTERN =
            Pattern.compile("^\\s*(?<number>\\d+(\\.\\d+)?)\\s*((?<unit>[kKmMgGtTpP])\\s*)?([bB]\\s*)?$");
    /** The units in rising order, each 1024 of the one before; no unit is bytes. */
    private static final String SIZE_UNITS = "KMGTP";
    private static final BigDecimal UNIT_STEP = BigDecimal.valueOf(1024);

    private String maxQueryRequestSize = DEFAULT_MAX_QUERY_SIZE;
    private String maxQueryResponseSize = DEFAULT_MAX_QUERY_SIZE;
    private Query query = new Query();
    private Cookie cookie = new Cookie();
    private JsExecutor jsExecutor = new JsExecutor();
    private Set<String> disallowedHosts = new HashSet<>();
    private List<String> pluginDirs = new ArrayList<>();
    private SuperAdmin superAdmin = new SuperAdmin();
    private Marketplace marketplace = new Marketplace();
    private String lowcoderPublicUrl;
    private String notificationsEmailSender;

    public boolean isSelfHost() {
        return !isCloud();
    }

    public boolean isEnterpriseMode() {
        return workspace.getMode() == WorkspaceMode.ENTERPRISE;
    }

    private static final Pattern HUMAN_DATA_SIZE_PATTERN = Pattern.compile("^([ \t]*)(?<number>\\d+(\\.\\d+)?)([ \t]*)(?<unit>[kKmMgGtT]{1})?([bB \t]*)$");
    public static String normalizeDataUnits(String dataWithUnits)
    {
    	String normalized = dataWithUnits;
    	Matcher m = HUMAN_DATA_SIZE_PATTERN.matcher(dataWithUnits);
    	if (m.matches())
    	{
    		normalized = m.group("number");
    		if (StringUtils.isNotBlank(m.group("unit")))
    		{
    			normalized += m.group("unit").toUpperCase() + "B";
    		}
    	}
    	return normalized;
    }
    
    /**
     * D-54: the public URL without its trailing run of slashes, so that {@code url + "/path"} has exactly one slash before
     * the path whether the configured URL ends in none, one or several. Only the trailing run is removed; a doubled slash
     * elsewhere is kept. {@code null} stays {@code null}.
     */
    public static String withoutTrailingSlashes(String url) {
        return StringUtils.stripEnd(url, "/");
    }

    public void setMaxQueryRequestSize(String size)
    {
        this.maxQueryRequestSize = checkedSize(MAX_REQUEST_SIZE_SETTING, size);
    }
    
    public void setMaxQueryResponseSize(String size)
    {
        this.maxQueryResponseSize = checkedSize(MAX_QUERY_RESPONSE_SIZE_SETTING, size);
    }

    /** The size as it is stored; refuses, so that the server does not start, a text that is no size. */
    private static String checkedSize(String settingName, String size) {
        if (StringUtils.isBlank(size)) {
            return DEFAULT_MAX_QUERY_SIZE;
        }
        bufferLimitBytes(settingName, size);
        return normalizeDataUnits(size);
    }
    
    /**
     * A size setting in bytes, for a codec buffer: units are binary, a blank text is the default, and a size over what a
     * buffer can hold is cut to {@link Integer#MAX_VALUE}.
     *
     * @throws IllegalArgumentException naming the setting, for a text that is no positive size
     */
    public static int bufferLimitBytes(String settingName, String size) {
        BigDecimal bytes = sizeInBytes(settingName, StringUtils.defaultIfBlank(size, DEFAULT_MAX_QUERY_SIZE));
        if (bytes.compareTo(BigDecimal.valueOf(Integer.MAX_VALUE)) > 0) {
            log.warn("{} '{}' is more than a buffer can hold; using {} bytes", settingName, size, Integer.MAX_VALUE);
            return Integer.MAX_VALUE;
        }
        return bytes.intValue();
    }

    /**
     * A size setting in bytes, as a long: units are binary and there is no default.
     *
     * @throws IllegalArgumentException naming the setting, for a blank text, a text that is no positive size, or a size
     *         over {@link Long#MAX_VALUE}
     */
    public static long sizeBytes(String settingName, String size) {
        BigDecimal bytes = sizeInBytes(settingName, size);
        if (bytes.compareTo(BigDecimal.valueOf(Long.MAX_VALUE)) > 0) {
            throw new IllegalArgumentException(settingName + " is more than " + Long.MAX_VALUE + " bytes: '" + size + "'.");
        }
        return bytes.longValue();
    }

    private static BigDecimal sizeInBytes(String settingName, String size) {
        Matcher matcher = BUFFER_SIZE_PATTERN.matcher(StringUtils.defaultString(size));
        BigDecimal bytes = BigDecimal.ZERO;
        if (matcher.matches()) {
            String unit = matcher.group("unit");
            int power = unit == null ? 0 : SIZE_UNITS.indexOf(unit.toUpperCase(Locale.ROOT)) + 1;
            bytes = new BigDecimal(matcher.group("number")).multiply(UNIT_STEP.pow(power));
        }
        if (bytes.compareTo(BigDecimal.ONE) < 0) {
            throw new IllegalArgumentException(settingName + " is not a positive size: '" + size
                    + "'. Write bytes, or a number with k, m or g, for example 20m.");
        }
        return bytes;
    }

    public int maxQueryRequestBufferBytes() {
        return bufferLimitBytes(MAX_REQUEST_SIZE_SETTING, maxQueryRequestSize);
    }

    public int maxQueryResponseBufferBytes() {
        return bufferLimitBytes(MAX_QUERY_RESPONSE_SIZE_SETTING, maxQueryResponseSize);
    }

    @Data
    public static class Domain {
        private String defaultValue;
    }

    @Data
    public static class Encrypt {
        private String password = "abcd";
        private String salt = "abcd";
    }

    @Setter
    public static class Security {
        private List<String> corsAllowedDomains;
        // support of docker env file.
        private String corsAllowedDomainString;

        private List<ApiEndpoint> forbiddenEndpoints;
        
        /**
         * The allowed CORS origin patterns: the configured list, then the comma-separated string (LOWCODER_CORS_DOMAINS).
         * Each entry of the string is trimmed and empty entries are dropped (BF-142: in "https://a.com, https://b.com" the
         * second entry kept its blank and never matched). Limit: the list entries are passed on as configured.
         */
        public List<String> getAllCorsAllowedDomains() {
            List<String> all = new ArrayList<>();
            if (CollectionUtils.isNotEmpty(corsAllowedDomains)) {
                all.addAll(corsAllowedDomains);
            }
            if (StringUtils.isNotBlank(corsAllowedDomainString)) {
                List<String> domains = Arrays.stream(corsAllowedDomainString.split(","))
                        .map(String::trim)
                        .filter(StringUtils::isNotEmpty)
                        .toList();
                all.addAll(domains);
            }
            return all;
        }
        
        public List<ApiEndpoint> getForbiddenEndpoints()
        {
        	return ListUtils.emptyIfNull(forbiddenEndpoints);
        }
    }

    @Data
    public static class ApiEndpoint {
    	private HttpMethod method;
    	private String uri;
    }
    
    @Data
    public static class Workspace {

        private WorkspaceMode mode = WorkspaceMode.SAAS;
        private String enterpriseOrgId;
    }

    @Data
    public static class Cookie {
        //Set cookie max age to 1 day
        private long maxAgeInHours = 24;

        public long getMaxAgeInSeconds() {
            return Duration.ofHours(maxAgeInHours).toSeconds();
        }
    }

    @Data
    public static class JsExecutor {
        private String host;
        private String password;
        private String salt;
        private boolean isEncrypted;
    }

    @Data
    public static class Marketplace {

        private boolean privateMode = Boolean.TRUE;
    }


    @Getter
    @Setter
    public static class Query {
        private long readStructureTimeout = 15000;
        private long appSnapshotKeepDuration = 30;
    }

    @Data
    public static class SuperAdmin {
        private String userName;
        private String password;
    }
}
