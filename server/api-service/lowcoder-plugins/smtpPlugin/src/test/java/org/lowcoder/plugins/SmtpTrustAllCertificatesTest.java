package org.lowcoder.plugins;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.lowcoder.plugins.SmtpPlugin.SmtpEngine;
import org.lowcoder.sdk.models.DatasourceTestResult;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The data source's {@code trustAllCertificates} option against a server that speaks TLS from the first byte ({@code SSL_TLS}), and
 * that presents a certificate the JDK does not trust: self-signed, expired, issued by an unknown authority, issued for another host.
 * For each one {@code testConnection} is run twice, with the option off (it must be refused: the control, the default of every data
 * source) and on (it must connect: the same server, so the refusal was the certificate and nothing else).
 *
 * <p>Limits: implicit TLS only; STARTTLS is covered through GreenMail in {@code SmtpEngineDeliveryTest} and through the smtp4dev
 * container in {@code SmtpStartTlsContainerTest}. The server answers the greeting, EHLO and QUIT and nothing more.
 */
public class SmtpTrustAllCertificatesTest {

    private static final String TAG = "[SmtpTrustAllCertificatesTest] ";
    private static final String LOOPBACK = "127.0.0.1";
    private static final Duration BLOCK_TIMEOUT = Duration.ofSeconds(30);
    private static final String TLS_MODE = "SSL_TLS";
    private static final String GREETING = "220 trust-all ESMTP";
    private static final String OK = "250 ok";
    private static final String BYE = "221 bye";
    private static final String QUIT = "QUIT";

    private final SmtpEngine engine = new SmtpEngine();

    @TempDir
    Path directory;

    @Test
    public void aSelfSignedCertificateIsAcceptedOnlyWithTheFlag() {
        refusedWithoutAndAcceptedWithTheFlag("self-signed", SmtpTestCertificates::selfSigned);
    }

    @Test
    public void anExpiredCertificateIsAcceptedOnlyWithTheFlag() {
        refusedWithoutAndAcceptedWithTheFlag("expired", SmtpTestCertificates::expired);
    }

    @Test
    public void aCertificateFromAnUnknownAuthorityIsAcceptedOnlyWithTheFlag() {
        refusedWithoutAndAcceptedWithTheFlag("unknown authority", SmtpTestCertificates::issuedByUnknownAuthority);
    }

    @Test
    public void aCertificateForAnotherHostIsAcceptedOnlyWithTheFlag() {
        refusedWithoutAndAcceptedWithTheFlag("another host", SmtpTestCertificates::forAnotherHost);
    }

    private void refusedWithoutAndAcceptedWithTheFlag(String label, Function<Path, SSLContext> certificate) {
        SSLContext server = certificate.apply(directory);

        DatasourceTestResult off = connect(label + ", option off", server, false);
        DatasourceTestResult absent = connect(label + ", option absent", server, null);
        DatasourceTestResult on = connect(label + ", option on", server, true);

        assertFalse(off.isSuccess(), label + ": the default refuses a certificate the JDK does not trust");
        assertFalse(absent.isSuccess(), label + ": a data source saved before the option existed refuses it too");
        assertTrue(on.isSuccess(), () -> label + ": with the option on the same server is reached: " + on.getInvalidMessage(Locale.ENGLISH));
    }

    /** {@code trustAll} null leaves the option out of the config, as every data source saved before it existed. */
    private DatasourceTestResult connect(String label, SSLContext serverContext, Boolean trustAll) {
        try (TlsGreetingServer server = TlsGreetingServer.start(serverContext)) {
            Map<String, Object> config = new HashMap<>();
            config.put("host", LOOPBACK);
            config.put("port", server.port());
            config.put("tlsMode", TLS_MODE);
            if (trustAll != null) {
                config.put("trustAllCertificates", trustAll);
            }
            DatasourceTestResult result = engine.testConnection(engine.resolveConfig(config)).block(BLOCK_TIMEOUT);
            System.out.println(TAG + label + ": success=" + result.isSuccess()
                    + (result.isSuccess() ? "" : " message=" + result.getInvalidMessage(Locale.ENGLISH)));
            return result;
        } catch (IOException e) {
            throw new java.io.UncheckedIOException("the test server failed", e);
        }
    }

    /** A one-connection SMTP server on the loopback that speaks TLS from the first byte with the certificate of its context. */
    private static final class TlsGreetingServer implements AutoCloseable {

        private final SSLServerSocket socket;
        private final Thread worker;

        private TlsGreetingServer(SSLServerSocket socket) {
            this.socket = socket;
            this.worker = new Thread(this::serveOne, "trust-all-tls-smtp");
            this.worker.setDaemon(true);
        }

        static TlsGreetingServer start(SSLContext context) throws IOException {
            SSLServerSocket socket = (SSLServerSocket) context.getServerSocketFactory().createServerSocket(0, 1, InetAddress.getByName(LOOPBACK));
            TlsGreetingServer server = new TlsGreetingServer(socket);
            server.worker.start();
            return server;
        }

        int port() {
            return socket.getLocalPort();
        }

        private void serveOne() {
            try (Socket client = socket.accept();
                 BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.US_ASCII));
                 Writer out = new OutputStreamWriter(client.getOutputStream(), StandardCharsets.US_ASCII)) {
                reply(out, GREETING);
                String line;
                while ((line = in.readLine()) != null) {
                    if (line.split(" ", 2)[0].toUpperCase(Locale.ROOT).equals(QUIT)) {
                        reply(out, BYE);
                        return;
                    }
                    reply(out, OK);
                }
            } catch (IOException e) {
                // the client refused the certificate and closed during the handshake, or the test closed the server: both end the worker
                System.out.println(TAG + "server ended: " + e);
            }
        }

        private static void reply(Writer out, String line) throws IOException {
            out.write(line + "\r\n");
            out.flush();
        }

        @Override
        public void close() throws IOException {
            socket.close();
        }
    }
}
