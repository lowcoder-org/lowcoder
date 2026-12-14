package org.lowcoder.plugins;

import static org.apache.commons.lang3.StringUtils.isBlank;

import java.util.Arrays;
import java.util.Optional;

import jakarta.annotation.Nullable;

/** How an SMTP data source uses TLS. The names are the values of its {@code tlsMode} config field. */
public enum SmtpTlsMode {

    /** A plain connection, upgraded with STARTTLS when the server offers it. */
    STARTTLS,
    /** As {@link #STARTTLS}, but a server that does not offer it is refused. */
    STARTTLS_REQUIRED,
    /** TLS from the first byte (implicit TLS, usually port 465). */
    SSL_TLS;

    /** The mode of a data source that names none. */
    public static final SmtpTlsMode DEFAULT = STARTTLS;

    /** The mode of a config value: {@link #DEFAULT} for none or a blank one, empty for a value that names no mode. */
    public static Optional<SmtpTlsMode> fromConfigValue(@Nullable String value) {
        if (isBlank(value)) {
            return Optional.of(DEFAULT);
        }
        return Arrays.stream(values()).filter(mode -> mode.name().equals(value)).findFirst();
    }
}
