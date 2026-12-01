package org.lowcoder.plugin.restapi;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.restapi.model.RestApiQueryExecutionContext;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.plugin.restapi.RestApiDatasourceConfig;

/** The largest answer a REST API query takes follows the response size setting; the default is 20 MiB. */
class RestApiExecutorResponseLimitTest {

    private static final int MEBIBYTE = 1024 * 1024;
    private static final int DEFAULT_LIMIT = 20 * MEBIBYTE;
    private static final String PATH = "/big";

    private static QueryExecutionResult answerOf(String responseSize, int bytes) {
        CommonConfig config = new CommonConfig();
        config.setCookieName(RestApiCallSupport.SESSION_COOKIE);
        if (responseSize != null) {
            config.setMaxQueryResponseSize(responseSize);
        }
        RestApiExecutor executor = new RestApiExecutor(config);
        // text, so that the codec limit is met and not the limit on one string inside a JSON document
        Response big = new Response(200, Map.of("Content-Type", List.of("text/plain")), "x".repeat(bytes).getBytes());
        try (RecordingHttpServer server = RecordingHttpServer.start(Map.of(PATH, big))) {
            RestApiDatasourceConfig datasource = RestApiDatasourceConfig.builder().url(server.baseUrl()).build();
            RestApiQueryExecutionContext context = executor.doBuildQueryExecutionContext(datasource,
                    Map.of("httpMethod", "GET", "path", PATH), Map.of(), RestApiCallSupport.visitor(null, null));
            return executor.doExecuteQuery(null, context).block(Duration.ofSeconds(60));
        }
    }

    private static String outcome(String responseSize, int bytes) {
        try {
            QueryExecutionResult result = answerOf(responseSize, bytes);
            return result.isSuccess() ? "success" : result.getQueryCode() + " " + result.getData();
        } catch (RuntimeException e) {
            return e.getMessage() + " " + (e.getCause() == null ? "" : e.getCause().getMessage())
                    + (e instanceof org.lowcoder.sdk.exception.PluginException plugin ? java.util.Arrays.toString(plugin.getArgs()) : "");
        }
    }

    @Test
    void byDefaultTwentyMebibytesIsTheLimit() {
        assertThat(outcome(null, DEFAULT_LIMIT - MEBIBYTE)).isEqualTo("success");
        assertThat(outcome(null, DEFAULT_LIMIT + MEBIBYTE)).contains("Exceeded limit on max bytes to buffer : " + DEFAULT_LIMIT);
    }

    @Test
    void aLargerSettingRaisesTheLimit() {
        assertThat(outcome("30m", DEFAULT_LIMIT + MEBIBYTE)).isEqualTo("success");
        assertThat(outcome("30m", 31 * MEBIBYTE)).contains("Exceeded limit on max bytes to buffer : " + 30 * MEBIBYTE);
    }
}
