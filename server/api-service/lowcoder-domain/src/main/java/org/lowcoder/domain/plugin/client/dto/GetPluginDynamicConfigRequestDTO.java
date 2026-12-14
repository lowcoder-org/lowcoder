package org.lowcoder.domain.plugin.client.dto;

import java.util.Map;

import lombok.Builder;
import lombok.Data;
import lombok.ToString;

@Data
@Builder
public class GetPluginDynamicConfigRequestDTO {

    private String dataSourceId;
    private String pluginName;
    private String path;
    /** Holds credentials: kept out of {@code toString()}, which Spring's DEBUG decoder log prints. */
    @ToString.Exclude
    private Map<String, Object> dataSourceConfig;
}
