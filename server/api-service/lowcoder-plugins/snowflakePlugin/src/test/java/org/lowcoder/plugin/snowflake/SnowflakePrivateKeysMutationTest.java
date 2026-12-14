package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PASSPHRASE;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PKCS1_LABEL;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PKCS8_LABEL;

import java.security.PrivateKey;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

/**
 * Damaged keys: every key form the parser accepts, with one byte of its DER replaced, or cut short, must be either parsed as a
 * key or refused with a {@link SnowflakePrivateKeyException}. Any other exception would escape as an internal error and, for the
 * JDK's own parsers, carry text of the input. The mutations are fixed (no randomness), so a failure names its form, position and
 * replacement and repeats.
 *
 * <p>Limits: the replacement values are a fixed handful aimed at the DER tag and length bytes; it is not a fuzzer, and the body
 * of the key is mutated only at a few positions.
 */
public class SnowflakePrivateKeysMutationTest {

    static final String TAG = "[SnowflakePrivateKeysMutationTest] ";
    static final String ENCRYPTED_LABEL = "ENCRYPTED PRIVATE KEY";
    static final String ENCRYPTED_PBES2 = "encrypted-pbes2-aes256.pem";
    static final String ENCRYPTED_PBES1 = "encrypted-pbes1-3des.pem";
    /** The DER positions mutated one by one: the structure of every form, header and algorithm, is inside them. */
    static final int HEADER_BYTES = 110;
    /** After the header, every this many bytes: the key body. */
    static final int BODY_STEP = 53;
    static final int[] REPLACEMENTS = {0x00, 0x01, 0x02, 0x04, 0x05, 0x06, 0x1F, 0x30, 0x7F, 0x80, 0x81, 0x82, 0x84, 0x85, 0xFF};
    static final Pattern PEM_BODY = Pattern.compile("-----BEGIN [A-Z ]+-----(.*?)-----END [A-Z ]+-----", Pattern.DOTALL);

    /** The DER of a fixture PEM. */
    private static byte[] fixtureDer(String name) {
        Matcher body = PEM_BODY.matcher(SnowflakeTestKeys.fixture(name));
        assertTrue(body.find(), name);
        return Base64.getMimeDecoder().decode(body.group(1));
    }

    /** The key forms, by name: the DER, and the label of its PEM. */
    private static Map<String, byte[]> seeds() {
        Map<String, byte[]> seeds = new LinkedHashMap<>();
        seeds.put(PKCS8_LABEL, SnowflakeTestKeys.pkcs8Der());
        seeds.put(PKCS1_LABEL, SnowflakeTestKeys.pkcs1Der());
        seeds.put(ENCRYPTED_LABEL + " PBES2", fixtureDer(ENCRYPTED_PBES2));
        seeds.put(ENCRYPTED_LABEL + " PBES1", fixtureDer(ENCRYPTED_PBES1));
        return seeds;
    }

    private static String labelOf(String seedName) {
        return seedName.startsWith(ENCRYPTED_LABEL) ? ENCRYPTED_LABEL : seedName;
    }

    /** Parses both as a PEM and as bare base64; anything but a key or a {@link SnowflakePrivateKeyException} fails. */
    private static int parseBothForms(String seedName, byte[] der, String what) {
        int parsed = 0;
        String[] texts = {SnowflakeTestKeys.pem(labelOf(seedName), der), Base64.getEncoder().encodeToString(der)};
        for (String text : texts) {
            try {
                PrivateKey key = SnowflakePrivateKeys.parse(text, PASSPHRASE);
                assertEquals("RSA", key.getAlgorithm(), seedName + " " + what);
                parsed++;
            } catch (SnowflakePrivateKeyException refused) {
                assertEquals(refused.getReason().getMessageKey(), refused.getMessage(), seedName + " " + what);
            } catch (Throwable other) {
                throw new AssertionError(seedName + " " + what + " escaped as " + other.getClass().getName(), other);
            }
        }
        return parsed;
    }

    @Test
    public void aDamagedByteIsAKeyOrARefusalAndNothingElse() {
        int attempts = 0;
        int parsed = 0;
        for (Map.Entry<String, byte[]> seed : seeds().entrySet()) {
            byte[] original = seed.getValue();
            for (int position = 0; position < original.length; position = position < HEADER_BYTES ? position + 1 : position + BODY_STEP) {
                for (int replacement : REPLACEMENTS) {
                    if ((original[position] & 0xFF) == replacement) {
                        continue;
                    }
                    byte[] damaged = original.clone();
                    damaged[position] = (byte) replacement;
                    parsed += parseBothForms(seed.getKey(), damaged, "byte " + position + " = " + replacement);
                    attempts += 2;
                }
            }
        }
        System.out.println(TAG + attempts + " damaged texts, " + parsed + " still parsed as a key");
        assertTrue(attempts > 0);
    }

    @Test
    public void aTruncatedKeyIsAKeyOrARefusalAndNothingElse() {
        int attempts = 0;
        for (Map.Entry<String, byte[]> seed : seeds().entrySet()) {
            byte[] original = seed.getValue();
            for (int length = 0; length < HEADER_BYTES + BODY_STEP; length++) {
                parseBothForms(seed.getKey(), Arrays.copyOf(original, length), "cut to " + length);
                attempts += 2;
            }
            for (int length = HEADER_BYTES; length < original.length; length += BODY_STEP) {
                parseBothForms(seed.getKey(), Arrays.copyOf(original, length), "cut to " + length);
                attempts += 2;
            }
        }
        System.out.println(TAG + attempts + " truncated texts");
        assertTrue(attempts > 0);
    }
}
