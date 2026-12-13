package org.lowcoder.api.usermanagement;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.api.usermanagement.OrganizationEndpoints.UpdateOrgCommonSettingsRequest;

/** Spring's DEBUG decoder log prints the decoded request with {@code toString()}: an {@code npmRegistries} value holds credentials. */
class UpdateOrgCommonSettingsRequestToStringTest {

    private static final String SECRET = "REQ-MARK-s3cr3t";
    private static final String KEY = "npmRegistries";

    @Test
    void toStringNamesTheKeyButNotTheValue() {
        UpdateOrgCommonSettingsRequest request = new UpdateOrgCommonSettingsRequest(KEY,
                List.of(Map.of("registry", Map.of("auth", Map.of("credentials", SECRET)))));
        String text = request.toString();
        System.out.println("[UpdateOrgCommonSettingsRequestToStringTest] " + text);
        assertThat(text).contains(KEY).doesNotContain(SECRET).doesNotContain("credentials");
        assertThat(request.value().toString()).contains(SECRET);
    }

    @Test
    void toStringHandlesANullValue() {
        assertThat(new UpdateOrgCommonSettingsRequest(KEY, null).toString()).contains(KEY);
    }
}
