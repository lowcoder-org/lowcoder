package org.lowcoder.domain.application.model;

import java.util.regex.Pattern;

import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;

/**
 * The order of one editor save: the id of the editor session (one page load) and the number of the save within it. The server
 * writes a save only if it holds no save of the same session with a higher number.
 *
 * <p>{@link #parse} reads the two request parameters. Both absent is an unmarked request ({@code null}): it is never ordered.
 * Otherwise both must be present and valid, or the request is refused with {@code EDITING_DSL_SAVE_MARKER_INVALID}: the
 * session a UUID in canonical form (36 characters in groups of 8-4-4-4-12 hex digits, either case, which also bounds its
 * length), the sequence decimal digits without sign or leading zero, from 1 to {@value #MAX_SEQUENCE} (the largest integer a
 * JavaScript number counts exactly). A repeated parameter reaches the controller as one comma-joined value and an empty one as
 * an empty string; both are refused.
 *
 * <p>Limit: a client that sends neither parameter is never ordered, and the check is only as strong as the session id the
 * client chose: the server cannot tell two clients that send the same session apart.
 */
public record EditingDslSaveMarker(String session, long sequence) {

    public static final long MAX_SEQUENCE = 9_007_199_254_740_991L;

    private static final String INVALID_MESSAGE_KEY = "EDITING_DSL_SAVE_MARKER_INVALID";
    private static final Pattern SESSION_FORMAT =
            Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    private static final Pattern SEQUENCE_FORMAT = Pattern.compile("[1-9][0-9]{0,15}");

    public static EditingDslSaveMarker parse(String session, String sequence) {
        if (session == null && sequence == null) {
            return null;
        }
        if (session == null || sequence == null
                || !SESSION_FORMAT.matcher(session).matches() || !SEQUENCE_FORMAT.matcher(sequence).matches()) {
            throw invalid();
        }
        long number = Long.parseLong(sequence);
        if (number > MAX_SEQUENCE) {
            throw invalid();
        }
        return new EditingDslSaveMarker(session, number);
    }

    private static BizException invalid() {
        return new BizException(BizError.EDITING_DSL_SAVE_MARKER_INVALID, INVALID_MESSAGE_KEY);
    }
}
