package org.lowcoder.plugins;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonView;
import jakarta.annotation.Nullable;
import lombok.Builder;
import lombok.Getter;
import org.lowcoder.sdk.config.JsonViews;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;

import java.util.function.Function;

import static org.apache.commons.lang3.ObjectUtils.firstNonNull;
import static org.apache.commons.lang3.StringUtils.isNotBlank;
import static org.lowcoder.sdk.exception.BizError.INVALID_DATASOURCE_CONFIG_TYPE;
import static org.lowcoder.sdk.util.ExceptionUtils.ofException;

@Getter
@Builder
public class SmtpDatasourceConfig implements DatasourceConnectionConfig {

    private final String host;
    private final int port;

    @Nullable
    private final String username;
    @Nullable
    @JsonView(JsonViews.Internal.class)
    private String password;
    /** A {@link SmtpTlsMode} name, or nothing. A string, so an unknown value reaches {@code validateConfig}. */
    @Nullable
    private final String tlsMode;
    /**
     * When true, the server's certificate is not verified at all: any certificate is accepted (self-signed, expired, issued by an
     * unknown authority, issued for another host), in every {@link SmtpTlsMode}. Whoever can intercept the connection then reads the
     * login and the mails. Null and absent (every data source saved before the option existed) mean off, as does false.
     */
    @Nullable
    private final Boolean trustAllCertificates;

    /** Whether the server's certificate is accepted whatever it is: only an explicit true turns it on. */
    public boolean trustsAllCertificates() {
        return Boolean.TRUE.equals(trustAllCertificates);
    }

    /** The mode to connect with; a value that names no mode, which validation refuses, counts as the default. */
    @JsonIgnore
    public SmtpTlsMode getTlsModeOrDefault() {
        return SmtpTlsMode.fromConfigValue(tlsMode).orElse(SmtpTlsMode.DEFAULT);
    }

    @Override
    public DatasourceConnectionConfig mergeWithUpdatedConfig(DatasourceConnectionConfig detailConfig) {
        // BF-124: a config of another type was cast unchecked (ClassCastException); refused as the other plugins do
        if (!(detailConfig instanceof SmtpDatasourceConfig updateConfig)) {
            throw ofException(INVALID_DATASOURCE_CONFIG_TYPE, "INVALID_DATASOURCE_CONFIG_TYPE", detailConfig.getClass().getSimpleName());
        }
        return SmtpDatasourceConfig.builder()
                .host(updateConfig.getHost())
                .port(updateConfig.getPort())
                .username(updateConfig.getUsername())
                .password(firstNonNull(updateConfig.getPassword(), this.getPassword()))
                .tlsMode(updateConfig.getTlsMode())
                // an update without the option keeps the stored one (an API caller or an old browser bundle does not send it); false turns it off
                .trustAllCertificates(firstNonNull(updateConfig.getTrustAllCertificates(), this.getTrustAllCertificates()))
                .build();
    }

    @Override
    public DatasourceConnectionConfig doEncrypt(Function<String, String> encryptFunc) {
        if (isNotBlank(this.password)) {
            this.password = encryptFunc.apply(this.password);
        }
        return this;
    }

    @Override
    public DatasourceConnectionConfig doDecrypt(Function<String, String> decryptFunc) {
        if (isNotBlank(this.password)) {
            this.password = decryptFunc.apply(this.password);
        }
        return this;
    }
}
