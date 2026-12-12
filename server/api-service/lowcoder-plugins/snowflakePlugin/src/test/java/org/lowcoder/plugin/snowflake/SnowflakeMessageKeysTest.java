package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.ResourceBundle;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.snowflake.SnowflakePrivateKeyException.Reason;
import org.lowcoder.sdk.util.LocaleUtils;

/**
 * Every message key the Snowflake validation can return has a text in the English and the Chinese bundle of the SDK, and the
 * reasons of the parser map to exactly one key each.
 *
 * <p>Limits: the texts are checked to exist and to be formatted without arguments, not for their wording.
 */
public class SnowflakeMessageKeysTest {

    private static final ResourceBundle.Control NO_FALLBACK = ResourceBundle.Control.getNoFallbackControl(ResourceBundle.Control.FORMAT_PROPERTIES);

    private static List<String> allKeys() {
        List<String> keys = new ArrayList<>(List.of(SnowflakeConnector.USERNAME_EMPTY, SnowflakeConnector.PRIVATE_KEY_CONFLICT,
                SnowflakeConnector.PRIVATE_KEY_UNKNOWN_PARAMETER, SnowflakeConnector.SECRETS_UNREADABLE));
        for (Reason reason : Reason.values()) {
            keys.add(reason.getMessageKey());
        }
        return keys;
    }

    @Test
    public void everyKeyHasATextInTheEnglishAndTheChineseBundle() {
        for (Locale locale : List.of(Locale.ENGLISH, Locale.CHINESE)) {
            ResourceBundle bundle = ResourceBundle.getBundle("locale", locale, NO_FALLBACK);
            for (String key : allKeys()) {
                assertTrue(bundle.containsKey(key), key + " is missing in " + locale);
                String text = LocaleUtils.getMessage(locale, key);
                System.out.println("[SnowflakeMessageKeysTest] " + locale + " " + key + " = " + text);
                assertFalse(text.isBlank());
                assertNotEquals(bundle.getString("INTERNAL_SERVER_ERROR"), text, key + " answers the busy text");
            }
        }
    }

    @Test
    public void everyReasonHasItsOwnKeyOfTheDocumentedForm() {
        List<String> keys = new ArrayList<>();
        for (Reason reason : Reason.values()) {
            assertEquals("SNOWFLAKE_PRIVATE_KEY_" + reason.name(), reason.getMessageKey());
            keys.add(reason.getMessageKey());
        }
        assertEquals(keys.size(), keys.stream().distinct().count(), "no two reasons share a key");
        assertEquals(9, Reason.values().length);
        assertEquals(List.of("SNOWFLAKE_USERNAME_EMPTY", "SNOWFLAKE_PRIVATE_KEY_CONFLICT", "SNOWFLAKE_PRIVATE_KEY_UNKNOWN_PARAMETER", "SNOWFLAKE_SECRETS_UNREADABLE"),
                allKeys().subList(0, 4), "the keys the client relies on");
    }
}
