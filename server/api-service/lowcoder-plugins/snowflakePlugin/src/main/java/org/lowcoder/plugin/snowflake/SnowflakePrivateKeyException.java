package org.lowcoder.plugin.snowflake;

/**
 * A private key text that {@link SnowflakePrivateKeys#parse} refused. The {@link Reason} is the whole outcome: the message is
 * the reason's message key and holds neither the key text nor the cause of the failure, so the exception can be logged and
 * reported as it is.
 */
public class SnowflakePrivateKeyException extends Exception {

    /** The prefix of every message key of a reason; the bundles of the SDK hold the texts. */
    static final String MESSAGE_KEY_PREFIX = "SNOWFLAKE_PRIVATE_KEY_";

    /** Why a key was refused; each reason has exactly one message key, {@link #getMessageKey()}. */
    public enum Reason {
        /** No key text, or only whitespace. */
        EMPTY,
        /** More than {@link SnowflakePrivateKeys#MAX_KEY_LENGTH} characters. */
        TOO_LONG,
        /** No PEM header, and the text is not base64 either. */
        NOT_PEM,
        /** A traditional PEM with {@code Proc-Type} and {@code DEK-Info} headers (encrypted PKCS#1). */
        LEGACY_ENCRYPTED_PKCS1,
        /** An encrypted key and no passphrase. */
        PASSPHRASE_REQUIRED,
        /** The decrypted bytes of an encrypted key do not form a key. */
        WRONG_PASSPHRASE,
        /** The key's algorithm is not RSA. */
        NOT_RSA,
        /** A PEM label, or an encryption algorithm, or an iteration count that is not accepted. */
        UNSUPPORTED_FORMAT,
        /** Anything else that is not a private key. */
        MALFORMED;

        /** The key of the localised text of this reason, {@code SNOWFLAKE_PRIVATE_KEY_<REASON>}. */
        public String getMessageKey() {
            return MESSAGE_KEY_PREFIX + name();
        }
    }

    private final Reason reason;

    public SnowflakePrivateKeyException(Reason reason) {
        super(reason.getMessageKey());
        this.reason = reason;
    }

    public Reason getReason() {
        return reason;
    }

    public String getMessageKey() {
        return reason.getMessageKey();
    }
}
