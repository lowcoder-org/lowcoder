package org.lowcoder.domain.encryption;

import org.apache.commons.codec.binary.Hex;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.CommonConfig.Encrypt;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.encrypt.BytesEncryptor;
import org.springframework.security.crypto.encrypt.Encryptors;
import org.springframework.security.crypto.encrypt.TextEncryptor;
import org.springframework.stereotype.Service;

import java.util.Objects;

import static java.nio.charset.StandardCharsets.US_ASCII;

@Service
public class EncryptionServiceImpl implements EncryptionService {

    /** The digits of {@link #lowerCaseHex}, as Spring's {@code Hex} writes them. */
    private static final byte[] HEX_DIGITS = "0123456789abcdef".getBytes(US_ASCII);
    private static final int HEX_DIGITS_PER_BYTE = 2;
    private static final int AES_BLOCK_BYTES = 16;
    private static final int NIBBLE_BITS = 4;
    private static final int NIBBLE_MASK = 0xF;
    /** The largest array a JVM reliably allocates. */
    static final int MAX_HEX_BYTES = Integer.MAX_VALUE - 8;

    private final TextEncryptor textEncryptor;
    /** The cipher {@code Encryptors.text} wraps (same construction), or null when the node-service key is not configured. */
    private final BytesEncryptor bytesEncryptorForNodeServer;
    private final BCryptPasswordEncoder bCryptPasswordEncoder = new BCryptPasswordEncoder();

    @Autowired
    public EncryptionServiceImpl(
        CommonConfig commonConfig
    ) {
        Encrypt encrypt = commonConfig.getEncrypt();
        String saltInHex = Hex.encodeHexString(encrypt.getSalt().getBytes());
        this.textEncryptor = Encryptors.text(encrypt.getPassword(), saltInHex);
        if (!commonConfig.getJsExecutor().getSalt().isEmpty() && !commonConfig.getJsExecutor().getPassword().isEmpty()) {
            String saltInHexForNodeServer = Hex.encodeHexString(commonConfig.getJsExecutor().getSalt().getBytes());
            this.bytesEncryptorForNodeServer = Encryptors.standard(commonConfig.getJsExecutor().getPassword(), saltInHexForNodeServer);
        } else this.bytesEncryptorForNodeServer = null;
    }

    @Override
    public String encryptString(String plaintext) {
        if (StringUtils.isEmpty(plaintext)) {
            return plaintext;
        }
        return textEncryptor.encrypt(plaintext);
    }
    @Override
    public byte[] encryptBytesForNodeServer(byte[] plaintext) {
        Objects.requireNonNull(plaintext, "plaintext");
        if (plaintext.length == 0) {
            return plaintext;
        }
        if (bytesEncryptorForNodeServer == null) {
            throw new IllegalStateException("the node-service encryption key is not configured");
        }
        // refuse before Spring allocates the ciphertext and the array that joins it to the IV
        hexLength(encryptedLength(plaintext.length));
        return lowerCaseHex(bytesEncryptorForNodeServer.encrypt(plaintext));
    }

    /** The bytes of IV followed by AES-CBC ciphertext with PKCS#5 padding (one to sixteen padding bytes) for {@code plaintextBytes}. */
    static long encryptedLength(long plaintextBytes) {
        return AES_BLOCK_BYTES + (plaintextBytes / AES_BLOCK_BYTES + 1) * AES_BLOCK_BYTES;
    }

    /** The length of the hex of {@code bytes} bytes; computed in {@code long}, as twice an {@code int} can overflow. */
    static int hexLength(long bytes) {
        long length = bytes * HEX_DIGITS_PER_BYTE;
        if (length > MAX_HEX_BYTES) {
            throw new IllegalArgumentException("the hex of " + bytes + " bytes does not fit in an array (" + length + " > " + MAX_HEX_BYTES + ")");
        }
        return (int) length;
    }

    /** Lower-case hex digits of {@code bytes} as US-ASCII, in one array of exactly the needed size. */
    static byte[] lowerCaseHex(byte[] bytes) {
        byte[] hex = new byte[hexLength(bytes.length)];
        for (int i = 0; i < bytes.length; i++) {
            hex[i * HEX_DIGITS_PER_BYTE] = HEX_DIGITS[(bytes[i] >> NIBBLE_BITS) & NIBBLE_MASK];
            hex[i * HEX_DIGITS_PER_BYTE + 1] = HEX_DIGITS[bytes[i] & NIBBLE_MASK];
        }
        return hex;
    }

    @Override
    public String decryptString(String encryptedText) {
        if (StringUtils.isEmpty(encryptedText)) {
            return encryptedText;
        }
        return textEncryptor.decrypt(encryptedText);
    }

    @Override
    public String encryptPassword(String plaintext) {
        if (StringUtils.isEmpty(plaintext)) {
            return StringUtils.EMPTY;
        }
        return bCryptPasswordEncoder.encode(plaintext);
    }

    @Override
    public boolean matchPassword(String rawPassword, String encodedPassword) {
        return bCryptPasswordEncoder.matches(rawPassword, encodedPassword);
    }
}
