package org.lowcoder.plugin.snowflake;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;

/**
 * Keys of the Snowflake tests. The unencrypted RSA and EC keys are generated when the class is loaded and exist only in
 * memory (no unencrypted private key is committed); the encrypted fixtures and their public key are the test-only files of
 * {@code src/test/resources/keys} (see the README there).
 */
final class SnowflakeTestKeys {

    /** The passphrase of every encrypted fixture. */
    static final String PASSPHRASE = "fixture-passphrase";
    static final String RS256_ALGORITHM = "SHA256withRSA";
    static final String KEYS_RESOURCE_DIRECTORY = "/keys/";
    static final String PUBLIC_FIXTURE = "public.pem";
    static final String LINE_BREAK = "\n";
    static final String PKCS8_LABEL = "PRIVATE KEY";
    static final String PKCS1_LABEL = "RSA PRIVATE KEY";
    private static final int RSA_KEY_BITS = 2048;
    private static final String EC_CURVE = "secp256r1";
    private static final int PEM_LINE_LENGTH = 64;
    private static final int DER_LONG_FORM_FLAG = 0x80;
    private static final int DER_LENGTH_COUNT_MASK = 0x7F;
    private static final int BYTE_MASK = 0xFF;

    /** The generated RSA key pair of the tests. */
    static final KeyPair RSA_PAIR = generate("RSA", RSA_KEY_BITS);
    /** A generated EC key, which the parser refuses as {@code NOT_RSA}. */
    static final KeyPair EC_PAIR = generateEc();

    private SnowflakeTestKeys() {
    }

    private static KeyPair generate(String algorithm, int bits) {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance(algorithm);
            generator.initialize(bits);
            return generator.generateKeyPair();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static KeyPair generateEc() {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
            generator.initialize(new ECGenParameterSpec(EC_CURVE));
            return generator.generateKeyPair();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The PEM of {@code der} under {@code label}, with 64-character lines and a final line break. */
    static String pem(String label, byte[] der) {
        return "-----BEGIN " + label + "-----" + LINE_BREAK
                + Base64.getMimeEncoder(PEM_LINE_LENGTH, LINE_BREAK.getBytes(StandardCharsets.US_ASCII)).encodeToString(der)
                + LINE_BREAK + "-----END " + label + "-----" + LINE_BREAK;
    }

    static byte[] pkcs8Der() {
        return RSA_PAIR.getPrivate().getEncoded();
    }

    /** The PKCS#1 {@code RSAPrivateKey} inside the PKCS#8 encoding of the generated key. */
    static byte[] pkcs1Der() {
        byte[] pkcs8 = pkcs8Der();
        int offset = valueStart(pkcs8, 0);                 // inside the outer SEQUENCE
        offset = valueStart(pkcs8, offset) + length(pkcs8, offset);  // after the version INTEGER
        offset = valueStart(pkcs8, offset) + length(pkcs8, offset);  // after the algorithm SEQUENCE
        int start = valueStart(pkcs8, offset);             // inside the OCTET STRING
        return Arrays.copyOfRange(pkcs8, start, start + length(pkcs8, offset));
    }

    private static int valueStart(byte[] der, int offset) {
        int first = der[offset + 1] & BYTE_MASK;
        return offset + 2 + ((first & DER_LONG_FORM_FLAG) != 0 ? first & DER_LENGTH_COUNT_MASK : 0);
    }

    private static int length(byte[] der, int offset) {
        int first = der[offset + 1] & BYTE_MASK;
        if ((first & DER_LONG_FORM_FLAG) == 0) {
            return first;
        }
        int length = 0;
        for (int i = 0; i < (first & DER_LENGTH_COUNT_MASK); i++) {
            length = (length << 8) | (der[offset + 2 + i] & BYTE_MASK);
        }
        return length;
    }

    static String pkcs8Pem() {
        return pem(PKCS8_LABEL, pkcs8Der());
    }

    static String pkcs1Pem() {
        return pem(PKCS1_LABEL, pkcs1Der());
    }

    static String base64(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }

    /** The text of a file of {@code src/test/resources/keys}. */
    static String fixture(String name) {
        try (InputStream stream = SnowflakeTestKeys.class.getResourceAsStream(KEYS_RESOURCE_DIRECTORY + name)) {
            if (stream == null) {
                throw new IllegalStateException("no fixture " + name);
            }
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The public key of the encrypted fixtures. */
    static PublicKey fixturePublicKey() {
        try {
            String body = fixture(PUBLIC_FIXTURE).replaceAll("-----[A-Z ]+-----", "").replaceAll("\\s", "");
            return KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(body)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The base64 of the DER inside a PEM fixture: the key as written without a header. */
    static String bareBase64Of(String pem) {
        return pem.replaceAll("-----[A-Z ]+-----", "").replaceAll("\\s", "");
    }

    /** Whether a RS256 signature made with {@code signer} verifies with {@code verifier}: they are the two halves of one key pair. */
    static boolean signsFor(PrivateKey signer, PublicKey verifier) {
        try {
            byte[] message = "snowflake-key-pair".getBytes(StandardCharsets.UTF_8);
            Signature signature = Signature.getInstance(RS256_ALGORITHM);
            signature.initSign(signer);
            signature.update(message);
            byte[] signed = signature.sign();
            Signature check = Signature.getInstance(RS256_ALGORITHM);
            check.initVerify(verifier);
            check.update(message);
            return check.verify(signed);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
