package org.lowcoder.plugins;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.lowcoder.plugins.SmtpPlugin.SmtpEngine;
import org.lowcoder.sdk.util.JsonUtils;

import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * An attachment's content may be longer than the longest string {@link JsonUtils}' mapper reads from JSON text: the
 * rendered attachments are read as a tree, never written out and parsed again.
 */
class SmtpAttachmentLengthTest {

    /** The next Base64 length (a multiple of 4) over the mapper's string limit. */
    private static final int LONG_CONTENT_LENGTH =
            JsonUtils.getObjectMapper().tokenStreamFactory().streamReadConstraints().getMaxStringLength() + 4;
    private static final String NAME = "big.bin";
    private static final String CONTENT_TYPE = "application/octet-stream";

    static Stream<Object[]> templates() {
        String content = "A".repeat(LONG_CONTENT_LENGTH);
        return Stream.of(
                new Object[] {"{{attachments}}",
                        Map.of("attachments", List.of(Map.of("name", NAME, "contentType", CONTENT_TYPE, "content", content)))},
                new Object[] {"[{\"name\":\"" + NAME + "\",\"contentType\":\"" + CONTENT_TYPE + "\",\"content\":\"{{file}}\"}]",
                        Map.of("file", content)});
    }

    @ParameterizedTest
    @MethodSource("templates")
    void aLongAttachmentIsKeptWhole(String template, Map<String, Object> params) {
        Map<String, Object> query = Map.of("from", "sender@example.com", "to", "to@example.com", "subject", "s", "attachments", template);

        var attachments = new SmtpEngine().buildQueryExecutionContext(null, query, params, null).getAttachments();

        assertEquals(1, attachments.size());
        System.out.println("[SmtpAttachmentLengthTest] template " + template + " -> content of "
                + attachments.get(0).content().length() + " characters");
        assertEquals(NAME, attachments.get(0).name());
        assertEquals(CONTENT_TYPE, attachments.get(0).contentType());
        assertEquals(LONG_CONTENT_LENGTH, attachments.get(0).content().length());
    }

    /** The mapper's limit itself is unchanged: the same content in JSON text is still refused. */
    @Test
    void theSameContentAsJsonTextIsStillOverTheMapperLimit() {
        String json = "[\"" + "A".repeat(LONG_CONTENT_LENGTH) + "\"]";

        assertNull(JsonUtils.fromJsonList(json, String.class));
    }
}
