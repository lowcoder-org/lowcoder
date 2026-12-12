package org.lowcoder.plugin.snowflake;

import java.lang.reflect.Constructor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Base64;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * The JWT the Snowflake JDBC driver (4.4.1) signs for a key-pair login, for tests. The driver's {@code SessionUtilKeyPair} is
 * package-private, so it is built by reflection with the key as its {@code PrivateKey} object: the route the plugin uses.
 */
final class DriverJwt {

    private static final String KEY_PAIR_CLASS = "net.snowflake.client.internal.core.SessionUtilKeyPair";
    private static final String ISSUE_METHOD = "issueJwtToken";
    private static final String ACCOUNT = "TESTACCOUNT";
    private static final String USER = "TESTUSER";
    private static final String JWT_SEPARATOR = "\\.";
    private static final int JWT_PARTS = 3;
    private static final int HEADER_PART = 0;
    private static final int SIGNATURE_PART = 2;
    private static final String ALG_FIELD = "alg";
    private static final String RS256 = "RS256";
    private static final ObjectMapper JSON = JsonMapper.builder().build();

    private DriverJwt() {
    }

    /** The token the driver's own key-pair class issues for {@code key}; a refusal of the key by the driver is thrown. */
    static String issue(PrivateKey key) throws ReflectiveOperationException {
        Class<?> keyPairClass = Class.forName(KEY_PAIR_CLASS);
        Constructor<?> constructor = keyPairClass.getDeclaredConstructor(PrivateKey.class, String.class, String.class, String.class,
                String.class, String.class);
        constructor.setAccessible(true);
        try {
            Object keyPair = constructor.newInstance(key, null, null, null, ACCOUNT, USER);
            Method issue = keyPairClass.getDeclaredMethod(ISSUE_METHOD);
            issue.setAccessible(true);
            return (String) issue.invoke(keyPair);
        } catch (InvocationTargetException e) {
            throw new IllegalStateException("the driver refused the key: " + e.getCause(), e.getCause());
        }
    }

    /** Whether {@code jwt} is a three-part token whose header declares {@code alg} RS256 and which that algorithm's signature of the private half of {@code publicKey} verifies. */
    static boolean verifies(String jwt, PublicKey publicKey) {
        String[] parts = jwt.split(JWT_SEPARATOR);
        if (parts.length != JWT_PARTS) {
            return false;
        }
        try {
            if (!declaresRs256(parts[HEADER_PART])) {
                return false;
            }
            Signature signature = Signature.getInstance(SnowflakeTestKeys.RS256_ALGORITHM);
            signature.initVerify(publicKey);
            signature.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
            return signature.verify(Base64.getUrlDecoder().decode(parts[SIGNATURE_PART]));
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            return false;
        }
    }

    /** Whether the decoded header is a JSON object whose top-level {@code alg} is the text RS256 (a nested or non-text one does not count). */
    static boolean declaresRs256(String encodedHeader) {
        try {
            JsonNode alg = JSON.readTree(new String(Base64.getUrlDecoder().decode(encodedHeader), StandardCharsets.UTF_8)).get(ALG_FIELD);
            return alg != null && alg.isString() && RS256.equals(alg.asString());
        } catch (JacksonException | IllegalArgumentException e) {
            return false;
        }
    }
}
