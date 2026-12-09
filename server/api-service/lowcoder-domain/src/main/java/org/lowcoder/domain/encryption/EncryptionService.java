package org.lowcoder.domain.encryption;

public interface EncryptionService {

    String encryptString(String plaintext);

    /**
     * Encrypts for node-service: the result is the US-ASCII hex of the IV followed by the AES-256-CBC ciphertext, the
     * text {@code Encryptors.text(password, hex(salt)).encrypt(s)} gives for the string {@code s} whose UTF-8 bytes are
     * {@code plaintext}. An empty array is returned as is (like the empty string before it).
     *
     * @throws NullPointerException     when {@code plaintext} is null
     * @throws IllegalStateException    when the node-service key is not configured
     * @throws IllegalArgumentException when the hex of the ciphertext would not fit in an array
     */
    byte[] encryptBytesForNodeServer(byte[] plaintext);

    String decryptString(String encryptedText);

    String encryptPassword(String plaintext);

    boolean matchPassword(String password1, String password2);

}
