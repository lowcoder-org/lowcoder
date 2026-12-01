package org.lowcoder.plugin.graphql;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.plugin.graphql.GraphQLDatasourceConfig;

/** The largest answer a GraphQL query takes follows the response size setting; the default is 20 MiB. */
class GraphQLExecutorResponseLimitTest {

    private static final int MEBIBYTE = 1024 * 1024;
    private static final int DEFAULT_LIMIT = 20 * MEBIBYTE;
    private static final String PATH = "/big";

    /** A JSON answer of about {@code mebibytes} MiB in strings of 1 MiB, each far below the limit on one string. */
    private static String answerOfSize(int mebibytes) {
        String chunk = "x".repeat(MEBIBYTE);
        return IntStream.range(0, mebibytes).mapToObj(i -> "\"f" + i + "\":\"" + chunk + "\"")
                .collect(Collectors.joining(",", "{\"data\":{", "}}"));
    }

    private static String outcome(String responseSize, int mebibytes) {
        CommonConfig config = new CommonConfig();
        config.setCookieName(GraphQLCallSupport.SESSION_COOKIE);
        if (responseSize != null) {
            config.setMaxQueryResponseSize(responseSize);
        }
        GraphQLExecutor executor = new GraphQLExecutor(config);
        try (RecordingHttpServer server = RecordingHttpServer.start(Map.of(PATH, GraphQLCallSupport.json(200, answerOfSize(mebibytes))))) {
            GraphQLDatasourceConfig datasource = GraphQLDatasourceConfig.builder().url(server.baseUrl() + PATH).build();
            QueryExecutionResult result = executor.executeQuery(null, executor.buildQueryExecutionContext(datasource,
                    GraphQLCallSupport.query(), Map.of(), GraphQLCallSupport.visitor(null, null))).block(Duration.ofSeconds(60));
            return result.isSuccess() ? "success" : result.getQueryCode() + " " + java.util.Arrays.toString(result.getLocaleMessage().args());
        }
    }

    @Test
    void byDefaultTwentyMebibytesIsTheLimit() {
        assertThat(outcome(null, 19)).isEqualTo("success");
        assertThat(outcome(null, 21)).contains("Exceeded limit on max bytes to buffer : " + DEFAULT_LIMIT);
    }

    @Test
    void aLargerSettingRaisesTheLimit() {
        assertThat(outcome("30m", 21)).isEqualTo("success");
        assertThat(outcome("30m", 31)).contains("Exceeded limit on max bytes to buffer : " + 30 * MEBIBYTE);
    }
}
