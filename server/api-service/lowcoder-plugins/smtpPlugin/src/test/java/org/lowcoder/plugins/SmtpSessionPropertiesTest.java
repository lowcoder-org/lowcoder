package org.lowcoder.plugins;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Properties;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugins.SmtpPlugin.SmtpEngine;

/** The JavaMail session properties of each {@link SmtpTlsMode}. */
public class SmtpSessionPropertiesTest {

    private static final String HOST = "smtp.example.org";
    private static final int PORT = 465;

    private static final String TRUST_PROPERTY = "mail.smtp.ssl.trust";

    private static Map<Object, Object> properties(String tlsMode) {
        return properties(tlsMode, null);
    }

    /** {@code trustAll} null leaves the option out of the config altogether. */
    private static Map<Object, Object> properties(String tlsMode, Boolean trustAll) {
        Map<String, Object> config = new HashMap<>();
        config.put("host", HOST);
        config.put("port", PORT);
        config.put("username", "u");
        if (tlsMode != null) {
            config.put("tlsMode", tlsMode);
        }
        if (trustAll != null) {
            config.put("trustAllCertificates", trustAll);
        }
        Properties properties = SmtpEngine.sessionProperties(new SmtpEngine().resolveConfig(config));
        System.out.println("[SmtpSessionPropertiesTest] " + tlsMode + " trustAll=" + trustAll + " -> " + properties);
        return new HashMap<>(properties);
    }

    /** What a data source had before there was a mode. */
    private static Map<Object, Object> expected(Map<Object, Object> tls) {
        Map<Object, Object> expected = new LinkedHashMap<>();
        expected.put("mail.transport.protocol", "smtp");
        expected.put("mail.smtp.host", HOST);
        expected.put("mail.smtp.port", PORT);
        expected.put("mail.smtp.auth", true);
        expected.put("mail.smtp.username", "u");
        expected.put("mail.smtp.ssl.protocols", "TLSv1.2");
        expected.put("mail.smtp.ssl.checkserveridentity", false);
        expected.putAll(tls);
        return expected;
    }

    @Test
    public void noBlankAndStarttlsModeAreTheSameOpportunisticStarttls() {
        Map<Object, Object> today = expected(Map.of("mail.smtp.starttls.enable", "true"));
        assertEquals(today, properties(null));
        assertEquals(today, properties(" "));
        assertEquals(today, properties("STARTTLS"));
    }

    @Test
    public void requiredStarttlsRefusesAServerWithoutIt() {
        assertEquals(expected(Map.of("mail.smtp.starttls.enable", "true", "mail.smtp.starttls.required", "true")),
                properties("STARTTLS_REQUIRED"));
    }

    @Test
    public void implicitTlsSpeaksTlsFirstAndNoStarttls() {
        assertEquals(expected(Map.of("mail.smtp.ssl.enable", "true", "mail.smtp.starttls.enable", "false")), properties("SSL_TLS"));
    }

    /** With the option on, each mode has exactly the properties it had, plus JavaMail's trust-every-host setting and nothing else. */
    @Test
    public void theFlagAddsOnlySslTrustStarInEveryMode() {
        for (String mode : new String[] {null, "STARTTLS", "STARTTLS_REQUIRED", "SSL_TLS"}) {
            Map<Object, Object> expected = new HashMap<>(properties(mode));
            expected.put(TRUST_PROPERTY, "*");
            assertEquals(expected, properties(mode, true), "mode " + mode);
        }
    }

    /** False and an absent option leave the properties exactly as they were: no trust setting, so the JDK's default trust decides. */
    @Test
    public void aFalseOrAbsentFlagAddsNothing() {
        for (String mode : new String[] {null, "STARTTLS", "STARTTLS_REQUIRED", "SSL_TLS"}) {
            assertEquals(properties(mode), properties(mode, false), "mode " + mode + " with the option false");
            assertFalse(properties(mode, false).containsKey(TRUST_PROPERTY), "mode " + mode + ": no trust setting");
        }
    }
}
