package org.lowcoder.plugin.snowflake;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import org.junit.jupiter.api.Test;

/** The test helper {@link DriverJwt} reads the header's top-level {@code alg} as JSON, not as text. */
public class SnowflakeDriverJwtTest {

    private static String header(String json) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(json.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    public void onlyATopLevelTextAlgOfRs256IsAccepted() {
        assertTrue(DriverJwt.declaresRs256(header("{\"alg\":\"RS256\"}")));
        assertTrue(DriverJwt.declaresRs256(header("{\"typ\":\"JWT\", \"alg\" : \"RS256\"}")));
        assertFalse(DriverJwt.declaresRs256(header("{\"alg\":\"HS256\"}")));
        assertFalse(DriverJwt.declaresRs256(header("{\"alg\":\"none\",\"x\":{\"alg\":\"RS256\"}}")), "a nested alg does not count");
        assertFalse(DriverJwt.declaresRs256(header("{\"x\":\"\\\"alg\\\":\\\"RS256\\\"\"}")), "text that merely contains it does not count");
        assertFalse(DriverJwt.declaresRs256(header("{\"alg\":[\"RS256\"]}")));
        assertFalse(DriverJwt.declaresRs256(header("{}")));
        assertFalse(DriverJwt.declaresRs256(header("not json")));
        assertFalse(DriverJwt.declaresRs256("!!!"));
    }
}
