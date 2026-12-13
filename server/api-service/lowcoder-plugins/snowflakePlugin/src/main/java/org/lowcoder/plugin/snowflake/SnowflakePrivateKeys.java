package org.lowcoder.plugin.snowflake;

import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.EMPTY;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.LEGACY_ENCRYPTED_PKCS1;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.MALFORMED;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.NOT_PEM;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.NOT_RSA;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.PASSPHRASE_REQUIRED;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.TOO_LONG;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.UNSUPPORTED_FORMAT;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.WRONG_PASSPHRASE;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.NoSuchAlgorithmException;
import java.security.PrivateKey;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.spec.InvalidKeySpecException;
import java.security.spec.InvalidParameterSpecException;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Cipher;
import javax.crypto.EncryptedPrivateKeyInfo;
import javax.crypto.NoSuchPaddingException;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.PBEParameterSpec;

import org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason;

/**
 * Turns the private key text of a Snowflake datasource into the RSA {@link PrivateKey} the JDBC driver is given (its
 * {@code privateKey} property), with the JDK alone: the driver's own parsing of text is not used, so a key pasted into a
 * single-line input works, and so do PKCS#1 keys, which the JDK does not read by itself.
 * <p>
 * Accepted: a PEM of label {@code PRIVATE KEY} (PKCS#8), {@code RSA PRIVATE KEY} (PKCS#1, wrapped into PKCS#8) or
 * {@code ENCRYPTED PRIVATE KEY} (PKCS#8 decrypted with the passphrase); the same text without a header, as the base64 of the
 * DER (told apart by its structure) or as the base64 of a whole PEM. Line breaks may be lost (one line), given as the
 * literal characters {@code \n}, {@code \r} or {@code \r\n}, or be real CR or CRLF.
 * <p>
 * Every refusal is a {@link SnowflakePrivateKeyException} with one {@link Reason}; neither its message nor anything logged by
 * this class holds key text, passphrase or the cause of a failure.
 * <p>
 * Limits: RSA only; the encrypted PKCS#8 forms the JDK can decrypt (PBES2 with PBKDF2 and PBES1 as the JDK names them), with
 * at most {@link #MAX_PBE_ITERATIONS} iterations; encrypted PKCS#1 ({@code Proc-Type}/{@code DEK-Info}) is refused, not
 * converted. A passphrase given for an unencrypted key is ignored. Only the first PEM block is read, and nothing after it.
 * Not checked: that the key belongs to the public key registered for the Snowflake user. An unchecked exception of a JDK parser
 * is not translated into a refusal: every DER structure is checked before the JDK reads it, and {@code SnowflakePrivateKeysMutationTest}
 * found no damaged input that makes the JDK throw one, but that is a test of the inputs tried, not a proof.
 */
public final class SnowflakePrivateKeys {

    /** The longest key text accepted, in characters (an RSA 4096 key in PEM is about 3 400). Checked before any parsing. */
    static final int MAX_KEY_LENGTH = 16_384;
    /** The most PBE iterations accepted; OpenSSL's default is 2048. Read from the parameters before any key derivation. */
    static final int MAX_PBE_ITERATIONS = 1_000_000;

    private static final String RSA_ALGORITHM = "RSA";
    private static final String PEM_BEGIN = "-----BEGIN ";
    private static final String LABEL_PKCS8 = "PRIVATE KEY";
    private static final String LABEL_PKCS1 = "RSA PRIVATE KEY";
    private static final String LABEL_ENCRYPTED_PKCS8 = "ENCRYPTED PRIVATE KEY";
    private static final String LEGACY_ENCRYPTION_HEADER = "Proc-Type";
    private static final String LEGACY_ENCRYPTION_CIPHER_HEADER = "DEK-Info";
    private static final String LITERAL_CRLF = "\\r\\n";
    private static final String LITERAL_LF = "\\n";
    private static final String LITERAL_CR = "\\r";
    private static final String CRLF = "\r\n";
    private static final char CR = '\r';
    private static final char LF = '\n';
    /** A PEM block: header with its label, body, footer of the same label; the group numbers are {@link #LABEL_GROUP} and {@link #BODY_GROUP}. */
    private static final Pattern PEM_BLOCK = Pattern.compile("-----BEGIN ([A-Z0-9 ]+)-----(.*?)-----END \\1-----", Pattern.DOTALL);
    private static final int LABEL_GROUP = 1;
    private static final int BODY_GROUP = 2;
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");

    private static final int DER_TAG_INTEGER = 0x02;
    private static final int DER_TAG_OCTET_STRING = 0x04;
    private static final int DER_TAG_NULL = 0x05;
    private static final int DER_TAG_OBJECT_IDENTIFIER = 0x06;
    private static final int DER_TAG_SEQUENCE = 0x30;
    private static final int DER_TAG_NUMBER_MASK = 0x1F;
    private static final int DER_TAG_NUMBER_ESCAPE = 0x1F;
    private static final int DER_LONG_FORM_FLAG = 0x80;
    private static final int DER_LENGTH_COUNT_MASK = 0x7F;
    private static final int DER_MAX_LENGTH_BYTES = 4;
    private static final int BYTE_MASK = 0xFF;
    private static final int BITS_PER_BYTE = 8;
    private static final int DER_SHORT_FORM_MAX = 127;
    /** The value of the object identifier rsaEncryption, 1.2.840.113549.1.1.1. */
    private static final byte[] OID_RSA_ENCRYPTION = {0x2A, (byte) 0x86, 0x48, (byte) 0x86, (byte) 0xF7, 0x0D, 0x01, 0x01, 0x01};
    /** The PKCS#8 version 0 as an INTEGER. */
    private static final byte[] DER_INTEGER_ZERO = {DER_TAG_INTEGER, 0x01, 0x00};
    private static final byte[] DER_NULL = {DER_TAG_NULL, 0x00};

    private SnowflakePrivateKeys() {
    }

    /**
     * The RSA private key of {@code keyText}.
     *
     * @param keyText    the key as pasted into the datasource form, in any form listed in the class comment
     * @param passphrase the passphrase of an encrypted key; ignored for an unencrypted one, and null or empty means none
     * @throws SnowflakePrivateKeyException with the {@link Reason} the text is refused for
     */
    public static PrivateKey parse(String keyText, String passphrase) throws SnowflakePrivateKeyException {
        if (keyText == null) {
            throw new SnowflakePrivateKeyException(EMPTY);
        }
        if (keyText.length() > MAX_KEY_LENGTH) {
            throw new SnowflakePrivateKeyException(TOO_LONG);
        }
        if (keyText.isBlank()) {
            throw new SnowflakePrivateKeyException(EMPTY);
        }
        String text = normaliseLineBreaks(keyText).trim();
        return text.startsWith(PEM_BEGIN) ? fromPem(text, passphrase) : fromBare(text, passphrase);
    }

    /** Line breaks as written in the text (real CR, CRLF, or the literal characters backslash and n or r) become LF. */
    private static String normaliseLineBreaks(String text) {
        return text.replace(LITERAL_CRLF, String.valueOf(LF))
                .replace(LITERAL_LF, String.valueOf(LF))
                .replace(LITERAL_CR, String.valueOf(LF))
                .replace(CRLF, String.valueOf(LF))
                .replace(CR, LF);
    }

    private static PrivateKey fromPem(String pem, String passphrase) throws SnowflakePrivateKeyException {
        Matcher block = PEM_BLOCK.matcher(pem);
        if (!block.lookingAt()) {
            throw new SnowflakePrivateKeyException(MALFORMED);
        }
        String body = block.group(BODY_GROUP);
        if (body.contains(LEGACY_ENCRYPTION_HEADER) || body.contains(LEGACY_ENCRYPTION_CIPHER_HEADER)) {
            throw new SnowflakePrivateKeyException(LEGACY_ENCRYPTED_PKCS1);
        }
        String label = block.group(LABEL_GROUP);
        if (!LABEL_PKCS8.equals(label) && !LABEL_PKCS1.equals(label) && !LABEL_ENCRYPTED_PKCS8.equals(label)) {
            throw new SnowflakePrivateKeyException(UNSUPPORTED_FORMAT);
        }
        byte[] der = decodeBase64(body, MALFORMED);
        return switch (label) {
            case LABEL_PKCS8 -> fromPkcs8(der, MALFORMED);
            case LABEL_PKCS1 -> fromPkcs1(der);
            default -> fromEncryptedPkcs8(der, passphrase);
        };
    }

    /** A text without a PEM header: the base64 of a whole PEM, or of the DER of one of the three key structures. */
    private static PrivateKey fromBare(String text, String passphrase) throws SnowflakePrivateKeyException {
        byte[] decoded = decodeBase64(text, NOT_PEM);
        byte[] pemHeader = PEM_BEGIN.getBytes(StandardCharsets.US_ASCII);
        if (decoded.length >= pemHeader.length && Arrays.equals(Arrays.copyOf(decoded, pemHeader.length), pemHeader)) {
            // parsed once as PEM: a PEM inside the PEM is not unpacked again
            return fromPem(normaliseLineBreaks(new String(decoded, StandardCharsets.US_ASCII)).trim(), passphrase);
        }
        Der.Tlv top = Der.read(decoded, 0, decoded.length);
        if (top.tag() != DER_TAG_SEQUENCE || top.end() != decoded.length) {
            throw new SnowflakePrivateKeyException(MALFORMED);
        }
        Der.Tlv first = Der.read(decoded, top.valueStart(), top.end());
        if (first.tag() == DER_TAG_SEQUENCE) {
            return fromEncryptedPkcs8(decoded, passphrase);
        }
        if (first.tag() != DER_TAG_INTEGER || first.end() >= top.end()) {
            throw new SnowflakePrivateKeyException(MALFORMED);
        }
        return switch (Der.read(decoded, first.end(), top.end()).tag()) {
            case DER_TAG_SEQUENCE -> fromPkcs8(decoded, MALFORMED);
            case DER_TAG_INTEGER -> fromPkcs1(decoded);
            default -> throw new SnowflakePrivateKeyException(MALFORMED);
        };
    }

    private static byte[] decodeBase64(String text, Reason invalid) throws SnowflakePrivateKeyException {
        String compact = WHITESPACE.matcher(text).replaceAll("");
        if (compact.isEmpty()) {
            throw new SnowflakePrivateKeyException(invalid);
        }
        try {
            return Base64.getDecoder().decode(compact);
        } catch (IllegalArgumentException e) {
            throw new SnowflakePrivateKeyException(invalid);
        }
    }

    /**
     * A PKCS#8 {@code PrivateKeyInfo}. {@code unreadable} is the reason for bytes that do not form one: {@code MALFORMED} for
     * a key as given, {@code WRONG_PASSPHRASE} for the result of a decryption.
     */
    private static PrivateKey fromPkcs8(byte[] der, Reason unreadable) throws SnowflakePrivateKeyException {
        if (!isRsaAlgorithm(der, unreadable)) {
            throw new SnowflakePrivateKeyException(NOT_RSA);
        }
        try {
            PrivateKey key = KeyFactory.getInstance(RSA_ALGORITHM).generatePrivate(new PKCS8EncodedKeySpec(der));
            if (key instanceof RSAPrivateCrtKey) {
                return key;
            }
        } catch (GeneralSecurityException e) {
            // the reason below
        }
        throw new SnowflakePrivateKeyException(unreadable);
    }

    /**
     * Whether the algorithm of the PKCS#8 structure {@code SEQUENCE { INTEGER, SEQUENCE { OID, ... }, ... }} is rsaEncryption.
     *
     * @throws SnowflakePrivateKeyException with {@code unreadable} when the bytes do not have that structure
     */
    private static boolean isRsaAlgorithm(byte[] der, Reason unreadable) throws SnowflakePrivateKeyException {
        try {
            Der.Tlv top = Der.read(der, 0, der.length);
            Der.Tlv version = Der.read(der, top.valueStart(), top.end());
            Der.Tlv algorithm = Der.read(der, version.end(), top.end());
            Der.Tlv oid = Der.read(der, algorithm.valueStart(), algorithm.end());
            if (top.tag() != DER_TAG_SEQUENCE || top.end() != der.length || version.tag() != DER_TAG_INTEGER
                    || algorithm.tag() != DER_TAG_SEQUENCE || oid.tag() != DER_TAG_OBJECT_IDENTIFIER) {
                throw new SnowflakePrivateKeyException(unreadable);
            }
            return Arrays.equals(Arrays.copyOfRange(der, oid.valueStart(), oid.end()), OID_RSA_ENCRYPTION);
        } catch (SnowflakePrivateKeyException e) {
            throw new SnowflakePrivateKeyException(unreadable);
        }
    }

    /** PKCS#1 {@code RSAPrivateKey}: wrapped into the PKCS#8 structure with the rsaEncryption algorithm. */
    private static PrivateKey fromPkcs1(byte[] pkcs1) throws SnowflakePrivateKeyException {
        byte[] algorithm = Der.encode(DER_TAG_SEQUENCE, Der.encode(DER_TAG_OBJECT_IDENTIFIER, OID_RSA_ENCRYPTION), DER_NULL);
        byte[] pkcs8 = Der.encode(DER_TAG_SEQUENCE, DER_INTEGER_ZERO, algorithm, Der.encode(DER_TAG_OCTET_STRING, pkcs1));
        return fromPkcs8(pkcs8, MALFORMED);
    }

    /** PKCS#8 {@code EncryptedPrivateKeyInfo}: the algorithm and its work factor are checked before the passphrase is used. */
    private static PrivateKey fromEncryptedPkcs8(byte[] der, String passphrase) throws SnowflakePrivateKeyException {
        EncryptedPrivateKeyInfo info;
        try {
            info = new EncryptedPrivateKeyInfo(der);
        } catch (IOException e) {
            // the JDK refuses a well-formed structure only for an algorithm or parameters it does not know, such as scrypt
            throw new SnowflakePrivateKeyException(isWellFormedEncryptedInfo(der) ? UNSUPPORTED_FORMAT : MALFORMED);
        }
        String algorithmName = info.getAlgName();
        AlgorithmParameters parameters = info.getAlgParameters();
        if (parameters == null) {
            throw new SnowflakePrivateKeyException(UNSUPPORTED_FORMAT);
        }
        try {
            SecretKeyFactory keyFactory = SecretKeyFactory.getInstance(algorithmName);
            Cipher cipher = Cipher.getInstance(algorithmName);
            if (parameters.getParameterSpec(PBEParameterSpec.class).getIterationCount() > MAX_PBE_ITERATIONS) {
                throw new SnowflakePrivateKeyException(UNSUPPORTED_FORMAT);
            }
            if (passphrase == null || passphrase.isEmpty()) {
                throw new SnowflakePrivateKeyException(PASSPHRASE_REQUIRED);
            }
            return fromPkcs8(decrypt(info, keyFactory, cipher, parameters, passphrase), WRONG_PASSPHRASE);
        } catch (NoSuchAlgorithmException | NoSuchPaddingException | InvalidParameterSpecException e) {
            throw new SnowflakePrivateKeyException(UNSUPPORTED_FORMAT);
        }
    }

    private static byte[] decrypt(EncryptedPrivateKeyInfo info, SecretKeyFactory keyFactory, Cipher cipher, AlgorithmParameters parameters,
            String passphrase) throws SnowflakePrivateKeyException {
        PBEKeySpec passphraseSpec = new PBEKeySpec(passphrase.toCharArray());
        try {
            SecretKey key = keyFactory.generateSecret(passphraseSpec);
            cipher.init(Cipher.DECRYPT_MODE, key, parameters);
            return info.getKeySpec(cipher).getEncoded();
        } catch (InvalidKeySpecException e) {
            // the padding of the decrypted bytes is wrong: the passphrase is
            throw new SnowflakePrivateKeyException(WRONG_PASSPHRASE);
        } catch (GeneralSecurityException e) {
            throw new SnowflakePrivateKeyException(MALFORMED);
        } finally {
            passphraseSpec.clearPassword();
        }
    }

    /** Whether the bytes are {@code SEQUENCE { SEQUENCE { OID, ... }, OCTET STRING }}, the shape of an {@code EncryptedPrivateKeyInfo}. */
    private static boolean isWellFormedEncryptedInfo(byte[] der) {
        try {
            Der.Tlv top = Der.read(der, 0, der.length);
            Der.Tlv algorithm = Der.read(der, top.valueStart(), top.end());
            Der.Tlv oid = Der.read(der, algorithm.valueStart(), algorithm.end());
            Der.Tlv data = Der.read(der, algorithm.end(), top.end());
            return top.tag() == DER_TAG_SEQUENCE && top.end() == der.length && algorithm.tag() == DER_TAG_SEQUENCE
                    && oid.tag() == DER_TAG_OBJECT_IDENTIFIER && data.tag() == DER_TAG_OCTET_STRING && data.end() == top.end();
        } catch (SnowflakePrivateKeyException e) {
            return false;
        }
    }

    /** The few DER operations the parser needs: reading one tag-length-value triple, and writing one. */
    private static final class Der {

        /** A triple found at some offset: its tag, where its value starts and where it ends (the next triple starts there). */
        record Tlv(int tag, int valueStart, int end) {
        }

        private Der() {
        }

        /**
         * The triple at {@code offset}, which must end within {@code limit}. Tags of more than one byte, indefinite lengths and
         * lengths of more than four bytes are refused.
         */
        static Tlv read(byte[] bytes, int offset, int limit) throws SnowflakePrivateKeyException {
            int cursor = offset;
            if (cursor + 1 >= limit) {
                throw new SnowflakePrivateKeyException(MALFORMED);
            }
            int tag = bytes[cursor++] & BYTE_MASK;
            if ((tag & DER_TAG_NUMBER_MASK) == DER_TAG_NUMBER_ESCAPE) {
                throw new SnowflakePrivateKeyException(MALFORMED);
            }
            int first = bytes[cursor++] & BYTE_MASK;
            long length = first;
            if ((first & DER_LONG_FORM_FLAG) != 0) {
                int lengthBytes = first & DER_LENGTH_COUNT_MASK;
                if (lengthBytes == 0 || lengthBytes > DER_MAX_LENGTH_BYTES || cursor + lengthBytes > limit) {
                    throw new SnowflakePrivateKeyException(MALFORMED);
                }
                length = 0;
                for (int i = 0; i < lengthBytes; i++) {
                    length = (length << BITS_PER_BYTE) | (bytes[cursor++] & BYTE_MASK);
                }
            }
            if (length > limit - cursor) {
                throw new SnowflakePrivateKeyException(MALFORMED);
            }
            return new Tlv(tag, cursor, cursor + (int) length);
        }

        /** The triple of {@code tag} whose value is the given parts one after the other. */
        static byte[] encode(int tag, byte[]... valueParts) {
            ByteArrayOutputStream value = new ByteArrayOutputStream();
            for (byte[] part : valueParts) {
                value.writeBytes(part);
            }
            ByteArrayOutputStream triple = new ByteArrayOutputStream();
            triple.write(tag);
            int length = value.size();
            if (length <= DER_SHORT_FORM_MAX) {
                triple.write(length);
            } else {
                int lengthBytes = (Integer.SIZE - Integer.numberOfLeadingZeros(length) + BITS_PER_BYTE - 1) / BITS_PER_BYTE;
                triple.write(DER_LONG_FORM_FLAG | lengthBytes);
                for (int i = lengthBytes - 1; i >= 0; i--) {
                    triple.write(length >> (i * BITS_PER_BYTE));
                }
            }
            triple.writeBytes(value.toByteArray());
            return triple.toByteArray();
        }
    }
}
