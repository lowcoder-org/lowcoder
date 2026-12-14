package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PASSPHRASE;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PKCS1_LABEL;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PKCS8_LABEL;

import java.nio.charset.StandardCharsets;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.interfaces.RSAPrivateCrtKey;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason;

/**
 * Unit SN-4 (plan P1): {@link SnowflakePrivateKeys#parse} for every input form the plan advertises, every {@link Reason}, the
 * bounds, and the 4.4.1 driver's own acceptance of the parsed key. Unencrypted keys are generated in memory; the encrypted
 * ones are the OpenSSL fixtures of {@code src/test/resources/keys}, all one key whose public half is {@code public.pem}.
 *
 * <p>Limits: the parser is exercised with RSA 2048 keys only; the stand-in login of the driver is in
 * {@link SnowflakeDriverStubTest}, this class only builds the driver's key pair object by reflection.
 */
public class SnowflakePrivateKeysTest {

    static final String TAG = "[SnowflakePrivateKeysTest] ";
    static final String ENCRYPTED_PBES2 = "encrypted-pbes2-aes256.pem";
    static final String ENCRYPTED_PBES1 = "encrypted-pbes1-3des.pem";
    static final String ENCRYPTED_HIGH_ITERATIONS = "encrypted-iter-5000000.pem";
    static final String ENCRYPTED_SCRYPT = "encrypted-scrypt.pem";
    static final String LEGACY_ENCRYPTED_PKCS1 = "legacy-encrypted-pkcs1.pem";
    static final String[] ENCRYPTED_FIXTURES = {ENCRYPTED_PBES2, ENCRYPTED_PBES1};
    static final String LITERAL_LF = "\\n";
    static final String LITERAL_CRLF = "\\r\\n";
    static final String WRONG_PASSPHRASE = "not-the-passphrase";
    static final int KEY_BODY_MARKER_LENGTH = 40;

    private static PrivateKey parse(String text, String passphrase) throws SnowflakePrivateKeyException {
        PrivateKey key = SnowflakePrivateKeys.parse(text, passphrase);
        System.out.println(TAG + "parsed " + key.getAlgorithm() + " " + key.getFormat() + " from " + text.length() + " characters");
        return key;
    }

    private static void assertGeneratedKey(PrivateKey parsed, String form) {
        assertInstanceOf(RSAPrivateCrtKey.class, parsed, form);
        assertArrayEquals(SnowflakeTestKeys.pkcs8Der(), parsed.getEncoded(), form + ": the key round-trips getEncoded()");
        assertTrue(SnowflakeTestKeys.signsFor(parsed, SnowflakeTestKeys.RSA_PAIR.getPublic()), form + ": RS256 signature verifies with the public key");
    }

    private static void assertFixtureKey(PrivateKey parsed, String form) throws SnowflakePrivateKeyException {
        assertInstanceOf(RSAPrivateCrtKey.class, parsed, form);
        PublicKey publicKey = SnowflakeTestKeys.fixturePublicKey();
        assertTrue(SnowflakeTestKeys.signsFor(parsed, publicKey), form + ": RS256 signature verifies with the fixture's public key");
        assertArrayEquals(parse(SnowflakeTestKeys.fixture(ENCRYPTED_PBES2), PASSPHRASE).getEncoded(), parsed.getEncoded(), form + ": same key as the PBES2 fixture");
    }

    private static Reason reasonOf(String text, String passphrase) {
        SnowflakePrivateKeyException failure = assertThrows(SnowflakePrivateKeyException.class, () -> SnowflakePrivateKeys.parse(text, passphrase));
        System.out.println(TAG + "refused: " + failure.getReason() + " (" + failure.getMessage() + ")");
        assertEquals(failure.getReason().getMessageKey(), failure.getMessage(), "the message is the reason's message key and nothing else");
        assertEquals(failure.getReason().getMessageKey(), failure.getMessageKey());
        assertNull(failure.getCause(), "no cause is kept: it may quote the key");
        return failure.getReason();
    }

    private static void assertRefused(Reason expected, String text, String passphrase) {
        assertEquals(expected, reasonOf(text, passphrase));
    }

    // ---- every advertised input form, unencrypted

    @Test
    public void pkcs8PemInEveryLineBreakForm() throws SnowflakePrivateKeyException {
        String pem = SnowflakeTestKeys.pkcs8Pem();
        Map<String, String> forms = new LinkedHashMap<>();
        forms.put("PEM with line breaks", pem);
        forms.put("PEM on one line (spaces for line breaks, as the form's single-line input loses them)", pem.replace("\n", " ").trim());
        forms.put("PEM with the whitespace of the body removed", "-----BEGIN PRIVATE KEY-----" + SnowflakeTestKeys.bareBase64Of(pem) + "-----END PRIVATE KEY-----");
        forms.put("PEM with literal \\n", pem.replace("\n", LITERAL_LF));
        forms.put("PEM with literal \\r\\n", pem.replace("\n", LITERAL_CRLF));
        forms.put("PEM with real CRLF", pem.replace("\n", "\r\n"));
        forms.put("PEM with real CR", pem.replace("\n", "\r"));
        forms.put("PEM with whitespace around", "  \n\t" + pem + "\n  ");
        for (Map.Entry<String, String> form : forms.entrySet()) {
            assertGeneratedKey(parse(form.getValue(), null), form.getKey());
        }
    }

    @Test
    public void pkcs1PemIsWrappedAndGivesTheSameKeyInEveryLineBreakForm() throws SnowflakePrivateKeyException {
        String pem = SnowflakeTestKeys.pkcs1Pem();
        assertGeneratedKey(parse(pem, null), "PKCS#1 PEM");
        assertGeneratedKey(parse(pem.replace("\n", " ").trim(), null), "PKCS#1 PEM on one line, as in the report's screenshot");
        assertGeneratedKey(parse(pem.replace("\n", LITERAL_LF), null), "PKCS#1 PEM with literal \\n");
        assertGeneratedKey(parse(pem.replace("\n", LITERAL_CRLF), null), "PKCS#1 PEM with literal \\r\\n");
        assertGeneratedKey(parse(pem.replace("\n", "\r\n"), null), "PKCS#1 PEM with real CRLF");
    }

    @Test
    public void literalCrLfIsOneLineBreakAndNotTwoOrAStrayCharacter() throws SnowflakePrivateKeyException {
        // a key text mixing the literal forms: replaced in the order \r\n, \n, \r, so no "r" or backslash is left in the body
        String pem = SnowflakeTestKeys.pkcs8Pem().replace("\n", LITERAL_CRLF).replaceFirst("\\\\r\\\\n", Matcher.quoteReplacement(LITERAL_LF));
        assertGeneratedKey(parse(pem, null), "mixed literal \\r\\n and \\n");
    }

    @Test
    public void bareBase64OfTheDerIsToldApartByItsStructure() throws SnowflakePrivateKeyException {
        assertGeneratedKey(parse(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs8Der()), null), "bare PKCS#8 DER (INTEGER, SEQUENCE)");
        assertGeneratedKey(parse(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs1Der()), null), "bare PKCS#1 DER (INTEGER, INTEGER)");
        assertGeneratedKey(parse(SnowflakeTestKeys.bareBase64Of(SnowflakeTestKeys.pkcs8Pem()), null), "the PEM body without header and footer");
        String wrapped = SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs8Der()).replaceAll("(.{64})", "$1\n");
        assertGeneratedKey(parse(wrapped, null), "bare base64 wrapped in lines");
    }

    @Test
    public void base64OfAWholePemIsParsedOnceAsPem() throws SnowflakePrivateKeyException {
        assertGeneratedKey(parse(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs8Pem().getBytes(StandardCharsets.US_ASCII)), null), "base64 of a PKCS#8 PEM");
        assertGeneratedKey(parse(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs1Pem().getBytes(StandardCharsets.US_ASCII)), null), "base64 of a PKCS#1 PEM");
        String twice = SnowflakeTestKeys.base64(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs8Pem().getBytes(StandardCharsets.US_ASCII)).getBytes(StandardCharsets.US_ASCII));
        assertRefused(Reason.MALFORMED, twice, null);
    }

    @Test
    public void aPassphraseGivenForAnUnencryptedKeyIsIgnored() throws SnowflakePrivateKeyException {
        assertGeneratedKey(parse(SnowflakeTestKeys.pkcs8Pem(), WRONG_PASSPHRASE), "PKCS#8 with a passphrase");
        assertGeneratedKey(parse(SnowflakeTestKeys.pkcs1Pem(), WRONG_PASSPHRASE), "PKCS#1 with a passphrase");
    }

    // ---- encrypted PKCS#8

    @Test
    public void encryptedPkcs8OfBothPbeFamiliesDecryptsToTheSameKey() throws SnowflakePrivateKeyException {
        for (String fixture : ENCRYPTED_FIXTURES) {
            assertFixtureKey(parse(SnowflakeTestKeys.fixture(fixture), PASSPHRASE), fixture);
        }
    }

    @Test
    public void encryptedPkcs8InEveryInputForm() throws SnowflakePrivateKeyException {
        for (String fixture : ENCRYPTED_FIXTURES) {
            String pem = SnowflakeTestKeys.fixture(fixture);
            assertFixtureKey(parse(pem.replace("\n", " ").trim(), PASSPHRASE), fixture + " on one line");
            assertFixtureKey(parse(pem.replace("\n", LITERAL_LF), PASSPHRASE), fixture + " with literal \\n");
            assertFixtureKey(parse(SnowflakeTestKeys.bareBase64Of(pem), PASSPHRASE), fixture + " as bare encrypted DER (SEQUENCE first)");
            assertFixtureKey(parse(SnowflakeTestKeys.base64(pem.getBytes(StandardCharsets.US_ASCII)), PASSPHRASE), fixture + " as base64 of the whole PEM");
        }
    }

    @Test
    public void anEncryptedKeyWithoutAPassphraseIsRefusedAsPassphraseRequired() {
        for (String fixture : ENCRYPTED_FIXTURES) {
            assertRefused(Reason.PASSPHRASE_REQUIRED, SnowflakeTestKeys.fixture(fixture), null);
            assertRefused(Reason.PASSPHRASE_REQUIRED, SnowflakeTestKeys.fixture(fixture), "");
            assertRefused(Reason.PASSPHRASE_REQUIRED, SnowflakeTestKeys.bareBase64Of(SnowflakeTestKeys.fixture(fixture)), null);
        }
    }

    @Test
    public void aWrongPassphraseIsRefusedAsWrongPassphrase() {
        for (String fixture : ENCRYPTED_FIXTURES) {
            assertRefused(Reason.WRONG_PASSPHRASE, SnowflakeTestKeys.fixture(fixture), WRONG_PASSPHRASE);
            assertRefused(Reason.WRONG_PASSPHRASE, SnowflakeTestKeys.fixture(fixture), PASSPHRASE + " ");
        }
    }

    // ---- every other reason

    @Test
    public void emptyAndBlankTextsAreEmpty() {
        assertRefused(Reason.EMPTY, null, null);
        assertRefused(Reason.EMPTY, "", null);
        assertRefused(Reason.EMPTY, "   ", null);
        assertRefused(Reason.EMPTY, "\n\t \r\n", PASSPHRASE);
    }

    @Test
    public void theLengthBoundIsInclusiveAndCheckedBeforeParsing() throws SnowflakePrivateKeyException {
        String pem = SnowflakeTestKeys.pkcs8Pem();
        assertEquals(16_384, SnowflakePrivateKeys.MAX_KEY_LENGTH);
        String atTheBound = pem + " ".repeat(SnowflakePrivateKeys.MAX_KEY_LENGTH - pem.length());
        assertEquals(SnowflakePrivateKeys.MAX_KEY_LENGTH, atTheBound.length());
        assertGeneratedKey(parse(atTheBound, null), "a valid key padded with whitespace to exactly 16 384 characters");

        String overTheBound = atTheBound + " ";
        assertEquals(SnowflakePrivateKeys.MAX_KEY_LENGTH + 1, overTheBound.length());
        assertRefused(Reason.TOO_LONG, overTheBound, null);
        assertRefused(Reason.TOO_LONG, "A".repeat(SnowflakePrivateKeys.MAX_KEY_LENGTH + 1), null);
        assertRefused(Reason.TOO_LONG, " ".repeat(SnowflakePrivateKeys.MAX_KEY_LENGTH + 1), null);
    }

    @Test
    public void textThatIsNeitherPemNorBase64IsNotPem() {
        assertRefused(Reason.NOT_PEM, "!!! this is not a key !!!", null);
        assertRefused(Reason.NOT_PEM, "ssh-rsa AAAAB3NzaC1yc2E= user@host", null);
        assertRefused(Reason.NOT_PEM, "{\"private_key\": \"x\"}", null);
    }

    @Test
    public void aLegacyEncryptedPkcs1PemIsRefusedWhateverThePassphrase() {
        String legacy = SnowflakeTestKeys.fixture(LEGACY_ENCRYPTED_PKCS1);
        assertTrue(legacy.contains("Proc-Type") && legacy.contains("DEK-Info"), "the fixture is a traditional encrypted PEM");
        assertRefused(Reason.LEGACY_ENCRYPTED_PKCS1, legacy, null);
        assertRefused(Reason.LEGACY_ENCRYPTED_PKCS1, legacy, PASSPHRASE);
        assertRefused(Reason.LEGACY_ENCRYPTED_PKCS1, legacy.replace("\n", " ").trim(), PASSPHRASE);
        assertRefused(Reason.LEGACY_ENCRYPTED_PKCS1, legacy.replace("\n", LITERAL_LF), PASSPHRASE);
    }

    @Test
    public void aKeyOfAnotherAlgorithmIsNotRsa() {
        String ecPem = SnowflakeTestKeys.pem(PKCS8_LABEL, SnowflakeTestKeys.EC_PAIR.getPrivate().getEncoded());
        assertRefused(Reason.NOT_RSA, ecPem, null);
        assertRefused(Reason.NOT_RSA, ecPem.replace("\n", " ").trim(), null);
        assertRefused(Reason.NOT_RSA, SnowflakeTestKeys.base64(SnowflakeTestKeys.EC_PAIR.getPrivate().getEncoded()), null);
    }

    @Test
    public void anUnknownPemLabelIsUnsupportedWhateverItsBody() {
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.pem("EC PRIVATE KEY", SnowflakeTestKeys.EC_PAIR.getPrivate().getEncoded()), null);
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.pem("OPENSSH PRIVATE KEY", new byte[] {1, 2, 3}), null);
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.pem("DSA PRIVATE KEY", new byte[] {1, 2, 3}), null);
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.pem("PUBLIC KEY", SnowflakeTestKeys.RSA_PAIR.getPublic().getEncoded()), null);
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.pem("CERTIFICATE", new byte[] {1, 2, 3}), null);
    }

    @Test
    public void scryptIsUnsupportedWithOrWithoutThePassphrase() {
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.fixture(ENCRYPTED_SCRYPT), PASSPHRASE);
        assertRefused(Reason.UNSUPPORTED_FORMAT, SnowflakeTestKeys.fixture(ENCRYPTED_SCRYPT), null);
    }

    /**
     * The fixture asks for 5 000 000 iterations of the key derivation (the cap is 1 000 000). It is refused from its parameters:
     * with a wrong passphrase the derivation would end in WRONG_PASSPHRASE, and with none in PASSPHRASE_REQUIRED, after seconds.
     */
    @Test
    public void tooManyPbeIterationsAreRefusedBeforeAnyKeyDerivation() {
        assertEquals(1_000_000, SnowflakePrivateKeys.MAX_PBE_ITERATIONS);
        String fixture = SnowflakeTestKeys.fixture(ENCRYPTED_HIGH_ITERATIONS);
        long start = System.nanoTime();
        assertRefused(Reason.UNSUPPORTED_FORMAT, fixture, PASSPHRASE);
        assertRefused(Reason.UNSUPPORTED_FORMAT, fixture, WRONG_PASSPHRASE);
        assertRefused(Reason.UNSUPPORTED_FORMAT, fixture, null);
        System.out.println(TAG + "three refusals of the 5 000 000-iteration key took " + (System.nanoTime() - start) / 1_000_000 + " ms");
    }

    @Test
    public void bytesThatAreNotAKeyAreMalformed() {
        byte[] pkcs8 = SnowflakeTestKeys.pkcs8Der();
        byte[] truncated = Arrays.copyOf(pkcs8, pkcs8.length / 2);
        byte[] trailing = Arrays.copyOf(pkcs8, pkcs8.length + 1);
        byte[] encrypted = Base64.getDecoder().decode(SnowflakeTestKeys.bareBase64Of(SnowflakeTestKeys.fixture(ENCRYPTED_PBES2)));
        byte[] notDer = "hello world, this is not a private key".getBytes(StandardCharsets.US_ASCII);
        byte[] integerThenOctets = {0x30, 0x06, 0x02, 0x01, 0x00, 0x04, 0x01, 0x00};
        byte[] longFormLie = {0x30, (byte) 0x84, 0x7F, (byte) 0xFF, (byte) 0xFF, (byte) 0xFF, 0x02, 0x01, 0x00};
        byte[] indefinite = {0x30, (byte) 0x80, 0x02, 0x01, 0x00, 0x00, 0x00};
        byte[] emptySequence = {0x30, 0x00};
        byte[] hugeTag = {0x1F, 0x05, 0x00, 0x00};

        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(truncated), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem(PKCS8_LABEL, truncated), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem(PKCS1_LABEL, truncated), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(trailing), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(Arrays.copyOf(encrypted, encrypted.length / 2)), PASSPHRASE);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem("ENCRYPTED PRIVATE KEY", Arrays.copyOf(encrypted, encrypted.length / 2)), PASSPHRASE);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(notDer), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(integerThenOctets), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(longFormLie), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(indefinite), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(emptySequence), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.base64(hugeTag), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem(PKCS8_LABEL, notDer), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem(PKCS1_LABEL, SnowflakeTestKeys.pkcs8Der()), null);
        assertRefused(Reason.MALFORMED, SnowflakeTestKeys.pem(PKCS8_LABEL, SnowflakeTestKeys.pkcs1Der()), null);
    }

    @Test
    public void aBrokenPemEnvelopeIsMalformed() {
        String body = SnowflakeTestKeys.bareBase64Of(SnowflakeTestKeys.pkcs8Pem());
        assertRefused(Reason.MALFORMED, "-----BEGIN PRIVATE KEY-----\n" + body, null);
        assertRefused(Reason.MALFORMED, "-----BEGIN PRIVATE KEY-----\n" + body + "\n-----END RSA PRIVATE KEY-----", null);
        assertRefused(Reason.MALFORMED, "-----BEGIN PRIVATE KEY-----\n!!!not base64!!!\n-----END PRIVATE KEY-----", null);
        assertRefused(Reason.MALFORMED, "-----BEGIN PRIVATE KEY-----\n\n-----END PRIVATE KEY-----", null);
        assertRefused(Reason.MALFORMED, "-----BEGIN PRIVATE KEY-----" + body + "-----END PRIVATE KEY", null);
    }

    @Test
    public void everyRefusalMessageHoldsNoPartOfTheInput() {
        String secretBody = SnowflakeTestKeys.bareBase64Of(SnowflakeTestKeys.pkcs8Pem());
        String marker = secretBody.substring(KEY_BODY_MARKER_LENGTH, 2 * KEY_BODY_MARKER_LENGTH);
        String[][] inputs = {
                {"-----BEGIN PRIVATE KEY-----\n" + secretBody, null},
                {"-----BEGIN PRIVATE KEY-----\n" + secretBody + "\n-----END PRIVATE KEY", null},
                {"-----BEGIN EC PRIVATE KEY-----\n" + secretBody + "\n-----END EC PRIVATE KEY-----", null},
                {secretBody.substring(0, secretBody.length() / 2), null},
                {secretBody.replace("A", "!"), null},
                {SnowflakeTestKeys.pem(PKCS8_LABEL, SnowflakeTestKeys.EC_PAIR.getPrivate().getEncoded()), null},
                {SnowflakeTestKeys.fixture(ENCRYPTED_PBES2), WRONG_PASSPHRASE},
                {SnowflakeTestKeys.fixture(ENCRYPTED_PBES2), null},
                {SnowflakeTestKeys.fixture(LEGACY_ENCRYPTED_PKCS1), null},
                {SnowflakeTestKeys.fixture(ENCRYPTED_SCRYPT), PASSPHRASE},
        };
        for (String[] input : inputs) {
            SnowflakePrivateKeyException failure = assertThrows(SnowflakePrivateKeyException.class, () -> SnowflakePrivateKeys.parse(input[0], input[1]));
            assertFalse(failure.getMessage().contains(marker), "the message quotes the key body: " + failure.getMessage());
            assertFalse(failure.getMessage().contains(PASSPHRASE) || failure.getMessage().contains(WRONG_PASSPHRASE), "the message quotes a passphrase");
            assertEquals(failure.getReason().getMessageKey(), failure.getMessage());
        }
    }

    // ---- the driver

    /**
     * The committed reproduction of plan 2.4 for the pinned driver (snowflake-jdbc 4.4.1): the driver's own {@code
     * SessionUtilKeyPair}, built by reflection (the class is package-private) with the parsed key as its {@code PrivateKey}
     * object, accepts it and issues a JWT whose RS256 signature verifies with the key's public half.
     */
    @Test
    public void theDriversOwnKeyPairAcceptsEveryParsedKeyAndSignsAJwtThatVerifies() throws Exception {
        Map<String, PrivateKey> parsed = new LinkedHashMap<>();
        parsed.put("PKCS#8 PEM on one line", parse(SnowflakeTestKeys.pkcs8Pem().replace("\n", " ").trim(), null));
        parsed.put("PKCS#1 PEM with literal \\n", parse(SnowflakeTestKeys.pkcs1Pem().replace("\n", LITERAL_LF), null));
        parsed.put("bare PKCS#1 DER", parse(SnowflakeTestKeys.base64(SnowflakeTestKeys.pkcs1Der()), null));
        for (Map.Entry<String, PrivateKey> entry : parsed.entrySet()) {
            String jwt = DriverJwt.issue(entry.getValue());
            System.out.println(TAG + "driver JWT for " + entry.getKey() + ": " + jwt.length() + " characters");
            assertTrue(DriverJwt.verifies(jwt, SnowflakeTestKeys.RSA_PAIR.getPublic()), entry.getKey() + ": the driver's JWT verifies");
        }
        for (String fixture : ENCRYPTED_FIXTURES) {
            String jwt = DriverJwt.issue(parse(SnowflakeTestKeys.fixture(fixture), PASSPHRASE));
            assertTrue(DriverJwt.verifies(jwt, SnowflakeTestKeys.fixturePublicKey()), fixture + ": the driver's JWT verifies with the fixture's public key");
        }
    }
}
