package org.lowcoder.plugins;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.InputStream;
import java.security.KeyStore;
import java.security.cert.CertPathBuilderException;
import java.security.cert.CertificateException;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLHandshakeException;
import javax.net.ssl.TrustManagerFactory;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugins.SmtpPlugin.SmtpEngine;
import org.lowcoder.sdk.models.QueryExecutionResult;

import com.icegreen.greenmail.util.GreenMail;

import jakarta.mail.MessagingException;
import jakarta.mail.Session;
import jakarta.mail.Transport;
import jakarta.mail.internet.MimeMessage;

/**
 * The {@code SSL_TLS} mode against an in-process SMTP server that speaks TLS from the first byte. The session properties and
 * the send are the plugin's; only the trust in GreenMail's self-signed certificate is the test's.
 */
public class SmtpImplicitTlsTest {

    private static final String KEYSTORE_RESOURCE = "/greenmail.p12";
    private static final String KEYSTORE_TYPE = "PKCS12";
    private static final String KEYSTORE_PASSWORD = "changeit";
    private static final String KEYSTORE_ALIAS = "greenmail";
    private static final String TLS_PROTOCOL = "TLSv1.2";
    private static final String SOCKET_FACTORY_PROPERTY = "mail.smtp.ssl.socketFactory";
    private static final String CONNECTION_TIMEOUT_PROPERTY = "mail.smtp.connectiontimeout";
    private static final String READ_TIMEOUT_PROPERTY = "mail.smtp.timeout";
    /** Long enough for a loopback server, short enough that waiting for a greeting that never comes ends. */
    private static final String TIMEOUT_MILLIS = "3000";
    private static final Duration BLOCK_TIMEOUT = Duration.ofSeconds(20);
    private static final String SUBJECT = "implicit tls";
    private static final String TRUST_ALL_SUBJECT = "implicit tls, trust all";
    private static final String RECIPIENT = "to@example.com";

    private static GreenMail server;
    private final SmtpEngine engine = new SmtpEngine();

    @BeforeAll
    static void start() {
        server = SmtpGreenMailSupport.startImplicitTls();
    }

    @AfterAll
    static void stop() {
        server.stop();
    }

    /** Each test counts the mails it sent itself. */
    @BeforeEach
    void emptyTheMailboxes() throws Exception {
        server.purgeEmailFromAllMailboxes();
    }

    private SmtpDatasourceConfig config(String tlsMode) {
        Map<String, Object> config = new HashMap<>();
        config.put("host", SmtpGreenMailSupport.LOOPBACK);
        config.put("port", server.getSmtps().getPort());
        if (tlsMode != null) {
            config.put("tlsMode", tlsMode);
        }
        return engine.resolveConfig(config);
    }

    private Properties properties(String tlsMode) {
        Properties properties = SmtpEngine.sessionProperties(config(tlsMode));
        properties.put(CONNECTION_TIMEOUT_PROPERTY, TIMEOUT_MILLIS);
        properties.put(READ_TIMEOUT_PROPERTY, TIMEOUT_MILLIS);
        return properties;
    }

    private static SSLContext trustingGreenMail() throws Exception {
        KeyStore greenMail = KeyStore.getInstance(KEYSTORE_TYPE);
        try (InputStream stream = GreenMail.class.getResourceAsStream(KEYSTORE_RESOURCE)) {
            greenMail.load(stream, KEYSTORE_PASSWORD.toCharArray());
        }
        KeyStore trusted = KeyStore.getInstance(KEYSTORE_TYPE);
        trusted.load(null, null);
        trusted.setCertificateEntry(KEYSTORE_ALIAS, greenMail.getCertificate(KEYSTORE_ALIAS));
        TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(trusted);
        SSLContext context = SSLContext.getInstance(TLS_PROTOCOL);
        context.init(null, trust.getTrustManagers(), null);
        return context;
    }

    /** Connects without sending, so that the thrown exception keeps its causes. */
    private MessagingException connectionFailure(String tlsMode) {
        Session session = Session.getInstance(properties(tlsMode));
        MessagingException failure = assertThrows(MessagingException.class, () -> {
            Transport transport = session.getTransport("smtp");
            try {
                transport.connect(SmtpGreenMailSupport.LOOPBACK, server.getSmtps().getPort(), null, null);
            } finally {
                transport.close();
            }
        });
        System.out.println("[SmtpImplicitTlsTest] " + tlsMode + " refused: " + chainOf(failure));
        return failure;
    }

    /** Every cause and chained exception of {@code failure}, itself included. */
    private static List<Throwable> chainOf(Throwable failure) {
        List<Throwable> chain = new ArrayList<>();
        Deque<Throwable> pending = new ArrayDeque<>(List.of(failure));
        while (!pending.isEmpty()) {
            Throwable next = pending.pop();
            if (chain.contains(next)) {
                continue;
            }
            chain.add(next);
            if (next.getCause() != null) {
                pending.push(next.getCause());
            }
            if (next instanceof MessagingException messaging && messaging.getNextException() != null) {
                pending.push(messaging.getNextException());
            }
        }
        return chain;
    }

    @Test
    public void aMailIsDeliveredOverImplicitTls() throws Exception {
        Properties properties = properties("SSL_TLS");
        properties.put(SOCKET_FACTORY_PROPERTY, trustingGreenMail().getSocketFactory());
        var context = engine.buildQueryExecutionContext(config("SSL_TLS"),
                new HashMap<>(Map.of("from", "from@example.com", "to", RECIPIENT, "subject", SUBJECT, "content", "body")),
                Map.of(), null);

        QueryExecutionResult result = engine.executeQuery(Session.getInstance(properties), context).block(BLOCK_TIMEOUT);

        System.out.println("[SmtpImplicitTlsTest] sent: " + result.getQueryCode() + " " + result.getMessageKey());
        assertTrue(result.isSuccess());
        MimeMessage[] received = server.getReceivedMessages();
        assertEquals(1, received.length);
        assertEquals(SUBJECT, received[0].getSubject());
    }

    /**
     * The same server and certificate as {@link #aCertificateTheJvmDoesNotTrustIsRefused}, with the data source's option on and the
     * engine's own session (no test trust is added): {@code createConnection} and {@code executeQuery} only.
     */
    @Test
    public void withTheFlagTheEngineDeliversOverImplicitTlsWithoutATestTrust() throws Exception {
        Map<String, Object> values = new HashMap<>();
        values.put("host", SmtpGreenMailSupport.LOOPBACK);
        values.put("port", server.getSmtps().getPort());
        values.put("tlsMode", "SSL_TLS");
        values.put("trustAllCertificates", true);
        SmtpDatasourceConfig datasource = engine.resolveConfig(values);
        Session session = engine.createConnection(datasource).block(BLOCK_TIMEOUT);
        var context = engine.buildQueryExecutionContext(datasource,
                new HashMap<>(Map.of("from", "from@example.com", "to", RECIPIENT, "subject", TRUST_ALL_SUBJECT, "content", "body")),
                Map.of(), null);

        QueryExecutionResult result = engine.executeQuery(session, context).block(BLOCK_TIMEOUT);

        System.out.println("[SmtpImplicitTlsTest] sent with the option on: " + result.getQueryCode() + " " + result.getMessageKey());
        assertTrue(result.isSuccess());
        MimeMessage[] received = server.getReceivedMessages();
        assertEquals(1, received.length);
        assertEquals(TRUST_ALL_SUBJECT, received[0].getSubject());
    }

    @Test
    public void aCertificateTheJvmDoesNotTrustIsRefused() {
        List<Throwable> chain = chainOf(connectionFailure("SSL_TLS"));

        assertTrue(chain.stream().anyMatch(SSLHandshakeException.class::isInstance), "a failed handshake: " + chain);
        assertTrue(chain.stream().anyMatch(cause -> cause instanceof CertPathBuilderException || cause instanceof CertificateException),
                "because of the certificate: " + chain);
    }

    @Test
    public void theDefaultModeWaitsForAGreetingAndNeverSpeaksTls() {
        List<Throwable> chain = chainOf(connectionFailure(null));

        assertFalse(chain.stream().anyMatch(SSLException.class::isInstance), "no TLS was attempted: " + chain);
    }
}
