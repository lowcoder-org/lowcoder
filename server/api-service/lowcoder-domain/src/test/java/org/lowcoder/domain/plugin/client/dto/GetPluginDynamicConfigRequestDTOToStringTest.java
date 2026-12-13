package org.lowcoder.domain.plugin.client.dto;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;

import org.junit.jupiter.api.Test;

/** Spring's DEBUG decoder log prints the decoded request with {@code toString()}: the datasource config holds credentials. */
class GetPluginDynamicConfigRequestDTOToStringTest {

    private static final String SECRET = "DTO-MARK-s3cr3t";
    private static final String DATASOURCE_ID = "ds-1";
    private static final String PLUGIN_NAME = "restApi";

    @Test
    void toStringKeepsTheConfigOut() {
        GetPluginDynamicConfigRequestDTO dto = GetPluginDynamicConfigRequestDTO.builder()
                .dataSourceId(DATASOURCE_ID).pluginName(PLUGIN_NAME).path("/p")
                .dataSourceConfig(Map.of("password", SECRET)).build();
        String text = dto.toString();
        System.out.println("[GetPluginDynamicConfigRequestDTOToStringTest] " + text);
        assertThat(text).doesNotContain(SECRET).doesNotContain("password");
        assertThat(text).contains(DATASOURCE_ID).contains(PLUGIN_NAME);
        assertThat(dto.getDataSourceConfig()).containsEntry("password", SECRET);
    }
}
