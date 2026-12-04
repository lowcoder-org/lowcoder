package org.lowcoder.domain.application.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;

/** The rule that decides whether a save carries a valid, complete order marker (a request with neither parameter is unmarked). */
class EditingDslSaveMarkerTest {

    private static final String SESSION = "0b6c1f3e-9d2a-4c57-8e41-7a5d3f9b2c10";
    private static final String LARGEST_SEQUENCE = "9007199254740991";
    private static final int HTTP_BAD_REQUEST = 400;
    private static final int INVALID_MARKER_CODE = 5311;

    private static BizException refused(String session, String sequence) {
        BizException error = assertThrows(BizException.class, () -> EditingDslSaveMarker.parse(session, sequence));
        System.out.println("[EditingDslSaveMarkerTest] parse(" + session + ", " + sequence + ") -> " + error.getError()
                + " HTTP " + error.getHttpStatus() + " code " + error.getBizErrorCode());
        assertThat(error.getError()).isEqualTo(BizError.EDITING_DSL_SAVE_MARKER_INVALID);
        assertThat(error.getHttpStatus()).isEqualTo(HTTP_BAD_REQUEST);
        assertThat(error.getBizErrorCode()).isEqualTo(INVALID_MARKER_CODE);
        return error;
    }

    @Test
    void neitherParameterIsAnUnmarkedRequest() {
        assertThat(EditingDslSaveMarker.parse(null, null)).isNull();
    }

    @Test
    void aLowerCaseAndAnUpperCaseSessionWithTheSmallestAndTheLargestSequenceAreValid() {
        EditingDslSaveMarker lower = EditingDslSaveMarker.parse(SESSION, "1");
        EditingDslSaveMarker upper = EditingDslSaveMarker.parse(SESSION.toUpperCase(), LARGEST_SEQUENCE);
        System.out.println("[EditingDslSaveMarkerTest] valid: " + lower + " and " + upper);
        assertThat(lower).isEqualTo(new EditingDslSaveMarker(SESSION, 1L));
        assertThat(upper).isEqualTo(new EditingDslSaveMarker(SESSION.toUpperCase(), 9_007_199_254_740_991L));
        assertThat(EditingDslSaveMarker.parse(UUID.randomUUID().toString(), "42").sequence()).isEqualTo(42L);
    }

    @Test
    void oneParameterAloneIsRefused() {
        refused(SESSION, null);
        refused(null, "1");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "  ", "not-a-uuid", SESSION + "0", SESSION + "," + SESSION, " " + SESSION,
            "0b6c1f3e-9d2a-4c57-8e41-7a5d3f9b2c1g"})
    void aSessionThatIsNotACanonicalUuidIsRefused(String session) {
        refused(session, "1");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "0", "-1", "+1", "01", "1.5", "1e3", "abc", "9007199254740992", "99999999999999999999", " 1", "1 "})
    void aSequenceThatIsNotAPositiveDecimalIntegerWithinTheExactRangeIsRefused(String sequence) {
        refused(SESSION, sequence);
    }
}
