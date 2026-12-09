package org.lowcoder.domain.encryption;

import java.util.Arrays;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfig.Encrypt;
import org.lowcoder.sdk.config.CommonConfig.JsExecutor;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.encrypt.TextEncryptor;

import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class EncryptionServiceImplTest {

    private EncryptionServiceImpl encryptionService;
    private TextEncryptor nodeServerEncryptor;
    private String nodePassword = "nodePassword";
    private String nodeSalt = "nodeSalt";

    @BeforeEach
    void setUp() {
        // Mock CommonConfig and its nested classes
        Encrypt encrypt = mock(Encrypt.class);
        when(encrypt.getPassword()).thenReturn("testPassword");
        when(encrypt.getSalt()).thenReturn("testSalt");

        JsExecutor jsExecutor = mock(JsExecutor.class);
        when(jsExecutor.getPassword()).thenReturn(nodePassword);
        when(jsExecutor.getSalt()).thenReturn(nodeSalt);

        CommonConfig commonConfig = mock(CommonConfig.class);
        when(commonConfig.getEncrypt()).thenReturn(encrypt);
        when(commonConfig.getJsExecutor()).thenReturn(jsExecutor);

        encryptionService = new EncryptionServiceImpl(commonConfig);

        // For direct comparison in test
        String saltInHexForNodeServer = org.apache.commons.codec.binary.Hex.encodeHexString(nodeSalt.getBytes());
        nodeServerEncryptor = Encryptors.text(nodePassword, saltInHexForNodeServer);
    }

    @Test
    void testEncryptBytesForNodeServer_NullInput() {
        assertThrows(NullPointerException.class, () -> encryptionService.encryptBytesForNodeServer(null));
    }

    @Test
    void testEncryptBytesForNodeServer_EmptyInput() {
        byte[] empty = new byte[0];
        assertSame(empty, encryptionService.encryptBytesForNodeServer(empty));
    }

    @Test
    void testEncryptBytesForNodeServer_RoundTripsThroughTheTextEncryptor() {
        String plain = "node secret žluť 🐎";
        byte[] encrypted = encryptionService.encryptBytesForNodeServer(plain.getBytes(UTF_8));
        String hex = new String(encrypted, US_ASCII);
        System.out.println("[EncryptionServiceImplTest] " + plain.getBytes(UTF_8).length + " plaintext bytes -> " + encrypted.length + " hex bytes");
        assertEquals(plain, nodeServerEncryptor.decrypt(hex));
        assertEquals(hex.toLowerCase(java.util.Locale.ROOT), hex, "lower-case digits, as Spring writes them");
    }

    @Test
    void testEncryptBytesForNodeServer_SameInputProducesDifferentOutputs() {
        byte[] input = "repeat".getBytes(UTF_8);
        byte[] encrypted1 = encryptionService.encryptBytesForNodeServer(input);
        byte[] encrypted2 = encryptionService.encryptBytesForNodeServer(input);
        // the IV is random, so outputs differ
        assertFalse(Arrays.equals(encrypted1, encrypted2));
    }

    @Test
    void testEncryptBytesForNodeServer_WithoutTheNodeKeyIsAnIllegalState() {
        JsExecutor jsExecutor = mock(JsExecutor.class);
        when(jsExecutor.getPassword()).thenReturn("");
        when(jsExecutor.getSalt()).thenReturn("");
        CommonConfig commonConfig = mock(CommonConfig.class);
        Encrypt encrypt = mock(Encrypt.class);
        when(encrypt.getPassword()).thenReturn("testPassword");
        when(encrypt.getSalt()).thenReturn("testSalt");
        when(commonConfig.getEncrypt()).thenReturn(encrypt);
        when(commonConfig.getJsExecutor()).thenReturn(jsExecutor);
        EncryptionServiceImpl withoutNodeKey = new EncryptionServiceImpl(commonConfig);

        IllegalStateException failure = assertThrows(IllegalStateException.class,
                () -> withoutNodeKey.encryptBytesForNodeServer("x".getBytes(UTF_8)));
        System.out.println("[EncryptionServiceImplTest] no node key: " + failure.getMessage());
    }

    @Test
    void lowerCaseHexEqualsSpringHexForEveryByteValue() {
        byte[] all = new byte[256];
        for (int i = 0; i < all.length; i++) {
            all[i] = (byte) i;
        }
        String expected = new String(org.springframework.security.crypto.codec.Hex.encode(all));
        String actual = new String(EncryptionServiceImpl.lowerCaseHex(all), US_ASCII);
        System.out.println("[EncryptionServiceImplTest] hex of 256 byte values: " + actual.length() + " digits");
        assertEquals(expected, actual);
        assertEquals(0, EncryptionServiceImpl.lowerCaseHex(new byte[0]).length);
    }

    @Test
    void hexLengthRefusesWhatAnArrayCannotHold() {
        int fits = EncryptionServiceImpl.MAX_HEX_BYTES / 2;
        System.out.println("[EncryptionServiceImplTest] hexLength(" + fits + ")=" + EncryptionServiceImpl.hexLength(fits)
                + ", max=" + EncryptionServiceImpl.MAX_HEX_BYTES);
        assertEquals(EncryptionServiceImpl.MAX_HEX_BYTES - 1, EncryptionServiceImpl.hexLength(fits));
        assertEquals(0, EncryptionServiceImpl.hexLength(0));
        assertThrows(IllegalArgumentException.class, () -> EncryptionServiceImpl.hexLength(fits + 1L));
        assertThrows(IllegalArgumentException.class, () -> EncryptionServiceImpl.hexLength(Integer.MAX_VALUE));
    }

    @Test
    void encryptedLengthIsTheLengthOfTheHexThatEncryptionGives() {
        for (int plain : new int[] {1, 15, 16, 17, 31, 32, 1000}) {
            long bytes = encryptionService.encryptBytesForNodeServer(new byte[plain]).length / 2L;
            System.out.println("[EncryptionServiceImplTest] plain=" + plain + " encrypted bytes=" + bytes
                    + " encryptedLength=" + EncryptionServiceImpl.encryptedLength(plain));
            assertEquals(bytes, EncryptionServiceImpl.encryptedLength(plain));
        }
    }

    @Test
    void anOversizedPlaintextIsRefusedBeforeAnythingIsAllocated() {
        long tooLong = EncryptionServiceImpl.MAX_HEX_BYTES / 2L;
        assertThrows(IllegalArgumentException.class, () -> EncryptionServiceImpl.hexLength(EncryptionServiceImpl.encryptedLength(tooLong)));
    }
}
