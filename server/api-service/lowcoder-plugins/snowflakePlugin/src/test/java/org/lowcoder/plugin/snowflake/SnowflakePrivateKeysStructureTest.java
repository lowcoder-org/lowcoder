package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.LEGACY_ENCRYPTED_PKCS1;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.MALFORMED;
import static org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason.UNSUPPORTED_FORMAT;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PASSPHRASE;
import static org.lowcoder.plugin.snowflake.SnowflakeTestKeys.PKCS8_LABEL;

import java.io.ByteArrayOutputStream;
import java.math.BigInteger;
import java.security.AlgorithmParameters;
import java.security.AlgorithmParametersSpi;
import java.security.Provider;
import java.security.Security;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.spec.AlgorithmParameterSpec;
import java.security.spec.InvalidParameterSpecException;
import java.util.Base64;

import javax.crypto.spec.PBEParameterSpec;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason;

/**
 * Unit SN-4 (plan P1), the structures the parser refuses one by one: hand-built DER that has the outline of a key and fails at
 * one named step, so each refusal of {@link SnowflakePrivateKeys} is reached by the input that is meant to reach it.
 *
 * <p>Limits: the structures are built here with a minimal DER writer, not by a cryptographic library, so each one is only as
 * close to a real key as its comment says.
 */
public class SnowflakePrivateKeysStructureTest {

    static final String TAG = "[SnowflakePrivateKeysStructureTest] ";
    static final String ENCRYPTED_LABEL = "ENCRYPTED PRIVATE KEY";
    static final int TAG_INTEGER = 0x02;
    static final int TAG_OCTET_STRING = 0x04;
    static final int TAG_NULL = 0x05;
    static final int TAG_OID = 0x06;
    static final int TAG_SEQUENCE = 0x30;
    static final int SHORT_FORM_MAX = 127;
    static final int BYTE_MASK = 0xFF;
    /** rsaEncryption, 1.2.840.113549.1.1.1. */
    static final byte[] OID_RSA = {0x2A, (byte) 0x86, 0x48, (byte) 0x86, (byte) 0xF7, 0x0D, 0x01, 0x01, 0x01};
    /** id-aes256-CBC, 2.16.840.1.101.3.4.1.42: an algorithm that is no password-based encryption. */
    static final byte[] OID_AES256_CBC = {0x60, (byte) 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01, 0x2A};
    static final int AES_BLOCK_BYTES = 16;

    /** One DER element: the tag, the length (short or long form) and the concatenated parts. */
    private static byte[] der(int tag, byte[]... parts) {
        ByteArrayOutputStream value = new ByteArrayOutputStream();
        for (byte[] part : parts) {
            value.writeBytes(part);
        }
        byte[] content = value.toByteArray();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(tag);
        if (content.length <= SHORT_FORM_MAX) {
            out.write(content.length);
        } else {
            byte[] length = BigInteger.valueOf(content.length).toByteArray();
            int start = length[0] == 0 ? 1 : 0;
            out.write(0x80 | (length.length - start));
            out.write(length, start, length.length - start);
        }
        out.writeBytes(content);
        return out.toByteArray();
    }

    private static byte[] integer(BigInteger value) {
        return der(TAG_INTEGER, value.toByteArray());
    }

    private static byte[] oid(byte[] value) {
        return der(TAG_OID, value);
    }

    private static byte[] pkcs8Around(byte[] privateKeyOctets) {
        return der(TAG_SEQUENCE, integer(BigInteger.ZERO), der(TAG_SEQUENCE, oid(OID_RSA), der(TAG_NULL)), der(TAG_OCTET_STRING, privateKeyOctets));
    }

    private static String bare(byte[] der) {
        return Base64.getEncoder().encodeToString(der);
    }

    private static Reason refusedAs(String text) {
        SnowflakePrivateKeyException failure = assertThrows(SnowflakePrivateKeyException.class, () -> SnowflakePrivateKeys.parse(text, PASSPHRASE));
        System.out.println(TAG + "refused " + failure.getReason());
        return failure.getReason();
    }

    @Test
    public void aLegacyEncryptionHeaderOfTheCipherLineAloneIsStillLegacyEncrypted() {
        String pem = "-----BEGIN RSA PRIVATE KEY-----\nDEK-Info: AES-128-CBC,0123456789ABCDEF0123456789ABCDEF\n\nAAAA\n-----END RSA PRIVATE KEY-----\n";
        assertEquals(LEGACY_ENCRYPTED_PKCS1, refusedAs(pem));
    }

    @Test
    public void aSequenceWithOnlyAVersionIsMalformed() {
        // SEQUENCE { INTEGER 0 }: a first element and nothing after it
        assertEquals(MALFORMED, refusedAs(bare(der(TAG_SEQUENCE, integer(BigInteger.ZERO)))));
    }

    @Test
    public void aPrivateKeyWithoutTheCrtParametersIsMalformed() {
        // PKCS#1 RSAPrivateKey whose five CRT members are zero: the JDK reads it as a key that is not an RSAPrivateCrtKey
        RSAPrivateCrtKey generated = (RSAPrivateCrtKey) SnowflakeTestKeys.RSA_PAIR.getPrivate();
        byte[] zero = integer(BigInteger.ZERO);
        byte[] pkcs1 = der(TAG_SEQUENCE, zero, integer(generated.getModulus()), integer(generated.getPublicExponent()),
                integer(generated.getPrivateExponent()), zero, zero, zero, zero, zero);
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(PKCS8_LABEL, pkcs8Around(pkcs1))));
    }

    @Test
    public void aPrivateKeyBodyThatIsNotAnRsaKeyIsMalformed() {
        // the PKCS#8 outline with rsaEncryption, around the octets of SEQUENCE { INTEGER 0 }, which the JDK refuses as a key
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(PKCS8_LABEL, pkcs8Around(der(TAG_SEQUENCE, integer(BigInteger.ZERO))))));
    }

    @Test
    public void anEncryptionAlgorithmThatIsNotPasswordBasedIsUnsupported() {
        // EncryptedPrivateKeyInfo { AlgorithmIdentifier { id-aes256-CBC, OCTET STRING iv }, OCTET STRING data }
        byte[] algorithm = der(TAG_SEQUENCE, oid(OID_AES256_CBC), der(TAG_OCTET_STRING, new byte[AES_BLOCK_BYTES]));
        byte[] info = der(TAG_SEQUENCE, algorithm, der(TAG_OCTET_STRING, new byte[AES_BLOCK_BYTES]));
        assertEquals(UNSUPPORTED_FORMAT, refusedAs(SnowflakeTestKeys.pem(ENCRYPTED_LABEL, info)));
    }

    @Test
    public void anEncryptedStructureWhoseAlgorithmIsNotASequenceIsMalformed() {
        // SEQUENCE { OCTET STRING { OID }, OCTET STRING }: the outline of an EncryptedPrivateKeyInfo with the wrong tag for the algorithm
        byte[] info = der(TAG_SEQUENCE, der(TAG_OCTET_STRING, oid(OID_RSA)), der(TAG_OCTET_STRING, new byte[1]));
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(ENCRYPTED_LABEL, info)));
    }

    @Test
    public void anEncryptedStructureWithBytesAfterItIsMalformed() {
        byte[] algorithm = der(TAG_SEQUENCE, oid(OID_AES256_CBC), der(TAG_OCTET_STRING, new byte[AES_BLOCK_BYTES]));
        byte[] info = der(TAG_SEQUENCE, algorithm, der(TAG_OCTET_STRING, new byte[AES_BLOCK_BYTES]));
        byte[] withTrailingByte = new byte[info.length + 1];
        System.arraycopy(info, 0, withTrailingByte, 0, info.length);
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(ENCRYPTED_LABEL, withTrailingByte)));
    }

    @Test
    public void anEncryptedStructureWithAnAlgorithmThatIsNotAnObjectIdentifierIsMalformed() {
        byte[] algorithm = der(TAG_SEQUENCE, der(TAG_OCTET_STRING, new byte[1]), der(TAG_NULL));
        byte[] info = der(TAG_SEQUENCE, algorithm, der(TAG_OCTET_STRING, new byte[1]));
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(ENCRYPTED_LABEL, info)));
    }

    @Test
    public void anEncryptedStructureWhoseDataIsNotAnOctetStringIsMalformed() {
        byte[] algorithm = der(TAG_SEQUENCE, oid(OID_AES256_CBC), der(TAG_NULL));
        byte[] info = der(TAG_SEQUENCE, algorithm, der(TAG_INTEGER, new byte[1]));
        assertEquals(MALFORMED, refusedAs(SnowflakeTestKeys.pem(ENCRYPTED_LABEL, info)));
    }

    // ---- an algorithm the JDK can describe but has no key factory or cipher for

    static final String UNIMPLEMENTED_ALGORITHM = "SCRATCH-PBE-NO-CIPHER";
    static final String UNIMPLEMENTED_ALGORITHM_OID = "1.2.3.4.5";
    static final byte[] UNIMPLEMENTED_ALGORITHM_OID_VALUE = {0x2A, 0x03, 0x04, 0x05};
    static final String PROVIDER_NAME = "SnowflakeStructureTestProvider";
    static final int SALT_BYTES = 8;
    static final int ITERATIONS = 1000;

    /** The parameters of the made-up algorithm: they answer a {@link PBEParameterSpec}, as the parameters of a real PBE do. */
    public static final class UnimplementedParameters extends AlgorithmParametersSpi {
        @Override
        protected void engineInit(AlgorithmParameterSpec spec) {
            // nothing to keep
        }

        @Override
        protected void engineInit(byte[] encoded) {
            // nothing to keep
        }

        @Override
        protected void engineInit(byte[] encoded, String format) {
            // nothing to keep
        }

        @Override
        protected <T extends AlgorithmParameterSpec> T engineGetParameterSpec(Class<T> specClass) throws InvalidParameterSpecException {
            if (specClass == PBEParameterSpec.class) {
                return specClass.cast(new PBEParameterSpec(new byte[SALT_BYTES], ITERATIONS));
            }
            throw new InvalidParameterSpecException(specClass.getName());
        }

        @Override
        protected byte[] engineGetEncoded() {
            return new byte[0];
        }

        @Override
        protected byte[] engineGetEncoded(String format) {
            return new byte[0];
        }

        @Override
        protected String engineToString() {
            return UNIMPLEMENTED_ALGORITHM;
        }
    }

    /** Names {@code UNIMPLEMENTED_ALGORITHM_OID} and gives it parameters, and nothing else: no key factory, no cipher. */
    static final class ParametersOnlyProvider extends Provider {
        ParametersOnlyProvider() {
            super(PROVIDER_NAME, "1", "parameters of an algorithm without a cipher");
            put("AlgorithmParameters." + UNIMPLEMENTED_ALGORITHM, UnimplementedParameters.class.getName());
            put("Alg.Alias.AlgorithmParameters.OID." + UNIMPLEMENTED_ALGORITHM_OID, UNIMPLEMENTED_ALGORITHM);
            put("Alg.Alias.AlgorithmParameters." + UNIMPLEMENTED_ALGORITHM_OID, UNIMPLEMENTED_ALGORITHM);
        }
    }

    @Test
    public void anAlgorithmWithParametersButNoKeyFactoryIsUnsupported() throws Exception {
        // EncryptedPrivateKeyInfo { AlgorithmIdentifier { 1.2.3.4.5, SEQUENCE { OCTET STRING salt, INTEGER 10 } }, OCTET STRING data }
        byte[] parameters = der(TAG_SEQUENCE, der(TAG_OCTET_STRING, new byte[SALT_BYTES]), integer(BigInteger.TEN));
        byte[] info = der(TAG_SEQUENCE, der(TAG_SEQUENCE, oid(UNIMPLEMENTED_ALGORITHM_OID_VALUE), parameters), der(TAG_OCTET_STRING, new byte[AES_BLOCK_BYTES]));
        String text = SnowflakeTestKeys.pem(ENCRYPTED_LABEL, info);
        Security.addProvider(new ParametersOnlyProvider());
        try {
            assertNotNull(AlgorithmParameters.getInstance(UNIMPLEMENTED_ALGORITHM), "the made-up algorithm has parameters");
            assertEquals(UNSUPPORTED_FORMAT, refusedAs(text));
        } finally {
            Security.removeProvider(PROVIDER_NAME);
        }
    }
}
