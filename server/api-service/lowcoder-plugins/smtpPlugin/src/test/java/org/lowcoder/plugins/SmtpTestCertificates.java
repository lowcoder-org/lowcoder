package org.lowcoder.plugins;

import org.lowcoder.sdk.contract.SelfSignedCertificate;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * Server certificates for the TLS tests of the SMTP plugin, each made with the JDK's {@code keytool} in a directory of the test and
 * returned as the {@link SSLContext} of a server that presents it. Every certificate names {@code CN=localhost} with the subject
 * alternative names {@code 127.0.0.1} and {@code localhost}, except {@link #forAnotherHost}. None of them is trusted by the JDK: the
 * engine accepts one only when the data source trusts every certificate.
 */
final class SmtpTestCertificates {

    private static final String STORE_PASSWORD = "changeit";
    private static final String STORE_TYPE = "PKCS12";
    private static final String KEY_ALGORITHM = "RSA";
    private static final String KEY_SIZE = "2048";
    private static final String VALIDITY_DAYS = "1";
    private static final String LOCALHOST_NAME = "CN=localhost";
    private static final String LOCALHOST_NAMES = "san=ip:127.0.0.1,dns:localhost";
    private static final String OTHER_HOST_NAME = "CN=other.example";
    private static final String OTHER_HOST_NAMES = "san=dns:other.example";
    private static final String CA_NAME = "CN=smtp-test-authority";
    private static final String CERTIFICATE_AUTHORITY_EXTENSION = "bc:c";
    /** keytool's relative start date: the certificate starts ten days ago and, valid for one day, ended nine days ago. */
    private static final String TEN_DAYS_AGO = "-10d";
    private static final String TLS = "TLS";
    private static final long KEYTOOL_TIMEOUT_SECONDS = 60;

    private SmtpTestCertificates() {
    }

    /** A self-signed certificate that is valid now (the sdk's test helper: {@code CN=localhost}, names {@code 127.0.0.1} and {@code localhost}). */
    static SSLContext selfSigned(Path directory) {
        return SelfSignedCertificate.generate(directory, "self-signed").serverContext();
    }

    /** A self-signed certificate whose validity ended nine days ago. */
    static SSLContext expired(Path directory) {
        keyPair(directory, "expired", "expired.p12", LOCALHOST_NAME, LOCALHOST_NAMES, TEN_DAYS_AGO);
        return serverContext(directory.resolve("expired.p12"));
    }

    /** A certificate for localhost that a certificate authority issued, which no trust store of the JDK holds (a chain of two). */
    static SSLContext issuedByUnknownAuthority(Path directory) {
        Path authority = directory.resolve("authority.p12");
        Path leaf = directory.resolve("leaf.p12");
        Path request = directory.resolve("leaf.csr");
        Path signed = directory.resolve("leaf.pem");
        Path authorityCertificate = directory.resolve("authority.pem");
        keytool("-genkeypair", "-alias", "authority", "-keyalg", KEY_ALGORITHM, "-keysize", KEY_SIZE, "-dname", CA_NAME,
                "-ext", CERTIFICATE_AUTHORITY_EXTENSION, "-validity", VALIDITY_DAYS, "-storetype", STORE_TYPE,
                "-keystore", authority.toString(), "-storepass", STORE_PASSWORD, "-keypass", STORE_PASSWORD);
        keytool("-genkeypair", "-alias", "leaf", "-keyalg", KEY_ALGORITHM, "-keysize", KEY_SIZE, "-dname", LOCALHOST_NAME,
                "-ext", LOCALHOST_NAMES, "-validity", VALIDITY_DAYS, "-storetype", STORE_TYPE,
                "-keystore", leaf.toString(), "-storepass", STORE_PASSWORD, "-keypass", STORE_PASSWORD);
        keytool("-certreq", "-alias", "leaf", "-file", request.toString(), "-keystore", leaf.toString(), "-storepass", STORE_PASSWORD);
        keytool("-gencert", "-alias", "authority", "-infile", request.toString(), "-outfile", signed.toString(), "-rfc",
                "-ext", LOCALHOST_NAMES, "-validity", VALIDITY_DAYS, "-keystore", authority.toString(), "-storepass", STORE_PASSWORD);
        keytool("-exportcert", "-alias", "authority", "-file", authorityCertificate.toString(), "-rfc",
                "-keystore", authority.toString(), "-storepass", STORE_PASSWORD);
        keytool("-importcert", "-alias", "authority", "-file", authorityCertificate.toString(), "-noprompt",
                "-keystore", leaf.toString(), "-storepass", STORE_PASSWORD);
        keytool("-importcert", "-alias", "leaf", "-file", signed.toString(), "-keystore", leaf.toString(), "-storepass", STORE_PASSWORD);
        return serverContext(leaf);
    }

    /** A self-signed certificate that names another host, {@code other.example}, not the one the client connects to. */
    static SSLContext forAnotherHost(Path directory) {
        keyPair(directory, "other-host", "other-host.p12", OTHER_HOST_NAME, OTHER_HOST_NAMES, null);
        return serverContext(directory.resolve("other-host.p12"));
    }

    private static void keyPair(Path directory, String alias, String file, String name, String names, String startDate) {
        List<String> arguments = new ArrayList<>(List.of("-genkeypair", "-alias", alias, "-keyalg", KEY_ALGORITHM, "-keysize", KEY_SIZE,
                "-dname", name, "-ext", names, "-validity", VALIDITY_DAYS, "-storetype", STORE_TYPE,
                "-keystore", directory.resolve(file).toString(), "-storepass", STORE_PASSWORD, "-keypass", STORE_PASSWORD));
        if (startDate != null) {
            arguments.addAll(List.of("-startdate", startDate));
        }
        keytool(arguments.toArray(String[]::new));
    }

    private static SSLContext serverContext(Path keyStore) {
        try {
            KeyStore keys = KeyStore.getInstance(STORE_TYPE);
            try (InputStream in = Files.newInputStream(keyStore)) {
                keys.load(in, STORE_PASSWORD.toCharArray());
            }
            KeyManagerFactory keyManagers = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            keyManagers.init(keys, STORE_PASSWORD.toCharArray());
            SSLContext context = SSLContext.getInstance(TLS);
            context.init(keyManagers.getKeyManagers(), null, null);
            return context;
        } catch (IOException e) {
            throw new UncheckedIOException("cannot read the key store " + keyStore, e);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("cannot build the SSL context of " + keyStore, e);
        }
    }

    private static void keytool(String... arguments) {
        List<String> command = new ArrayList<>();
        command.add(Path.of(System.getProperty("java.home"), "bin", "keytool").toString());
        command.addAll(List.of(arguments));
        Path log = null;
        try {
            // the output goes to a file, so the deadline below is the only wait: a keytool that stalls cannot hang the test on its output
            log = Files.createTempFile("smtp-test-keytool", ".log");
            Process process = new ProcessBuilder(command).redirectErrorStream(true).redirectOutput(log.toFile()).start();
            if (!process.waitFor(KEYTOOL_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                throw new IllegalStateException(String.join(" ", command) + " did not finish in " + KEYTOOL_TIMEOUT_SECONDS + " seconds");
            }
            if (process.exitValue() != 0) {
                throw new IllegalStateException(String.join(" ", command) + " failed:\n" + Files.readString(log, StandardCharsets.UTF_8));
            }
        } catch (IOException e) {
            throw new UncheckedIOException("cannot run keytool", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted while running keytool", e);
        } finally {
            if (log != null) {
                try {
                    Files.deleteIfExists(log);
                } catch (IOException e) {
                    // a left-over temporary log is harmless
                }
            }
        }
    }
}
