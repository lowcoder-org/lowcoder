package org.lowcoder.api.contract;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.lowcoder.api.contract.support.ContractHarness;
import org.lowcoder.api.contract.support.ContractTestClient;
import org.lowcoder.api.framework.exception.ApiPerfHelper;
import org.lowcoder.api.query.ApplicationQueryApiService;
import org.lowcoder.api.query.LibraryQueryApiService;
import org.lowcoder.api.query.QueryController;
import org.lowcoder.api.query.view.LibraryQueryRequestFromJs;
import org.lowcoder.api.query.view.QueryExecutionRequest;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.contract.ClientCodecs;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.util.JsonUtils;
import org.mockito.ArgumentCaptor;
import org.mockito.Mockito;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.ResolvableType;
import org.springframework.core.codec.DecodingException;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerCodecConfigurer;
import org.springframework.http.codec.json.JacksonJsonDecoder;
import org.springframework.http.server.RequestPath;
import org.springframework.test.web.reactive.server.EntityExchangeResult;
import org.springframework.util.MimeType;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import tools.jackson.core.exc.StreamConstraintsException;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;

/**
 * A query request carries an uploaded file as one Base64 string of a parameter. Such a string may be as long as the
 * request body may be ({@code LOWCODER_MAX_REQUEST_SIZE}), through the production codecs and {@link QueryController};
 * every other JSON body keeps the string limit of {@link JsonUtils}' mapper.
 *
 * <p>Bodies are streamed in many data buffers, so the decoder joins them under its {@code maxInMemorySize}. Limits: the
 * query services are mocks, so what a data source does with the string is not covered here.
 */
class QueryRequestStringLimitTest {

    private static final int MAPPER_STRING_LIMIT =
            JsonUtils.getObjectMapper().tokenStreamFactory().streamReadConstraints().getMaxStringLength();
    private static final int OVER_THE_MAPPER_LIMIT = MAPPER_STRING_LIMIT + 1;
    private static final String REQUEST_SIZE_PROPERTY = "common.max-query-request-size";
    private static final String RAISED_REQUEST_SIZE = "30m";
    private static final int RAISED_REQUEST_BYTES =
            CommonConfig.bufferLimitBytes(CommonConfig.MAX_REQUEST_SIZE_SETTING, RAISED_REQUEST_SIZE);
    /** Over both the mapper's string limit and the default request size. */
    private static final int OVER_THE_DEFAULT_BODY = ServerCodecGuardTest.SERVER_MAX_IN_MEMORY_SIZE + 1;
    private static final String LOWERED_REQUEST_SIZE = "5m";
    private static final String FORWARDED_FOR = "X-Forwarded-For";
    private static final String LOCAL_CLIENT = "127.0.0.1";
    private static final String EXECUTE = "/execute";
    private static final String EXECUTE_FROM_NODE = "/execute-from-node";
    private static final int CHUNK_BYTES = 64 * 1024;
    private static final char FILL = 'A';
    /** The place of the long string in a body template. */
    private static final String LONG = "@LONG@";
    private static final String APPLICATION_QUERY =
            "{\"applicationId\":\"app\",\"queryId\":\"query\",\"params\":[{\"key\":\"file\",\"value\":\"" + LONG + "\"}]}";
    private static final String LIBRARY_QUERY =
            "{\"libraryQueryId\":\"library\",\"libraryQueryRecordId\":\"latest\",\"params\":[{\"key\":\"file\",\"value\":{\"name\":\"a.bin\",\"data\":\""
                    + LONG + "\"}}]}";
    private static final String NODE_QUERY =
            "{\"libraryQueryName\":\"library\",\"libraryQueryRecordId\":\"latest\",\"params\":[{\"key\":\"file\",\"value\":\"" + LONG + "\"}]}";
    private static final String OTHER_BODY = "{\"" + PayloadBoundsTest.DSL_KEY + "\":[\"" + LONG + "\"]}";
    /** The bytes of an application query body besides its long string. */
    private static final int APPLICATION_QUERY_FRAMING = APPLICATION_QUERY.length() - LONG.length();

    @ParameterizedTest
    @ValueSource(strings = {Url.QUERY_URL, NewUrl.QUERY_URL})
    void applicationQueryTakesAStringOverTheMapperLimit(String mount) {
        assertApplicationQueryReceives(mount, OVER_THE_MAPPER_LIMIT, null);
    }

    @ParameterizedTest
    @ValueSource(strings = {Url.QUERY_URL, NewUrl.QUERY_URL})
    void applicationQueryTakesAStringOverTheDefaultRequestSizeOnceTheSizeIsRaised(String mount) {
        assertApplicationQueryReceives(mount, OVER_THE_DEFAULT_BODY, RAISED_REQUEST_SIZE);
    }

    @ParameterizedTest
    @ValueSource(strings = {Url.QUERY_URL, NewUrl.QUERY_URL})
    void libraryQueryTakesAStringInsideAMapParameter(String mount) {
        ContractTestClient.Builder builder = ContractTestClient.builder();
        LibraryQueryApiService queries = builder.mock(LibraryQueryApiService.class);
        Mockito.when(queries.executeLibraryQuery(any(), any())).thenReturn(Mono.just(QueryExecutionResult.success(Map.of())));
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            assertStatus(post(client, mount + EXECUTE, LIBRARY_QUERY, OVER_THE_MAPPER_LIMIT, false), HttpStatus.OK);
            ArgumentCaptor<QueryExecutionRequest> request = ArgumentCaptor.forClass(QueryExecutionRequest.class);
            Mockito.verify(queries).executeLibraryQuery(any(), request.capture());
            Map<?, ?> file = (Map<?, ?>) request.getValue().paramMap().get("file");
            assertThat((String) file.get("data")).hasSize(OVER_THE_MAPPER_LIMIT);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {Url.QUERY_URL, NewUrl.QUERY_URL})
    void queryFromNodeTakesAStringOverTheMapperLimit(String mount) {
        assertQueryFromNodeReceives(mount, OVER_THE_MAPPER_LIMIT, null);
    }

    @Test
    void queryFromNodeTakesAStringOverTheDefaultRequestSizeOnceTheSizeIsRaised() {
        assertQueryFromNodeReceives(NewUrl.QUERY_URL, OVER_THE_DEFAULT_BODY, RAISED_REQUEST_SIZE);
    }

    @Test
    void anotherJsonBodyKeepsTheMapperLimit() {
        assertOtherBodyRefused(OVER_THE_MAPPER_LIMIT, null);
    }

    @Test
    void anotherJsonBodyKeepsTheMapperLimitWhenTheRequestSizeIsRaised() {
        assertOtherBodyRefused(OVER_THE_DEFAULT_BODY, RAISED_REQUEST_SIZE);
    }

    @Test
    void queryBodyOfExactlyTheRaisedRequestSizeIsDecoded() {
        assertApplicationQueryReceives(NewUrl.QUERY_URL, RAISED_REQUEST_BYTES - APPLICATION_QUERY_FRAMING, RAISED_REQUEST_SIZE);
    }

    @Test
    void queryBodyOverTheDefaultRequestSizeIsRefused() {
        assertQueryTooLarge(ServerCodecGuardTest.SERVER_MAX_IN_MEMORY_SIZE, null);
    }

    @Test
    void queryBodyOverTheRaisedRequestSizeIsRefused() {
        assertQueryTooLarge(RAISED_REQUEST_BYTES, RAISED_REQUEST_SIZE);
    }

    @Test
    void decoderLimitsOfARaisedRequestSize() {
        try (AnnotationConfigApplicationContext context = codecContext(RAISED_REQUEST_SIZE)) {
            JacksonJsonDecoder decoder = decoder(context);
            int length = RAISED_REQUEST_BYTES - APPLICATION_QUERY_FRAMING;
            QueryExecutionRequest request = (QueryExecutionRequest) decode(decoder, QueryExecutionRequest.class, APPLICATION_QUERY, length);
            assertThat((String) request.paramMap().get("file")).hasSize(length);
            assertThatThrownBy(() -> decode(decoder, Map.class, APPLICATION_QUERY, length))
                    .isInstanceOf(DecodingException.class).hasCauseInstanceOf(StreamConstraintsException.class);
        }
    }

    /** A request size below the mapper's string limit does not lower the limit of a query request's strings. */
    @Test
    void aLoweredRequestSizeDoesNotLowerTheStringLimit() {
        try (AnnotationConfigApplicationContext context = codecContext(LOWERED_REQUEST_SIZE)) {
            JacksonJsonDecoder decoder = decoder(context);
            for (Class<?> type : List.of(QueryExecutionRequest.class, LibraryQueryRequestFromJs.class)) {
                Map<MimeType, JsonMapper> mappers = decoder.getMappersForType(type);
                assertThat(mappers).as("mappers of " + type.getSimpleName()).isNotNull().isNotEmpty();
                mappers.values().forEach(mapper -> assertThat(mapper.tokenStreamFactory().streamReadConstraints().getMaxStringLength())
                        .isEqualTo(MAPPER_STRING_LIMIT));
            }
        }
    }

    private static void assertApplicationQueryReceives(String mount, int length, String requestSize) {
        ContractTestClient.Builder builder = builder(requestSize);
        ApplicationQueryApiService queries = builder.mock(ApplicationQueryApiService.class);
        Mockito.when(queries.executeApplicationQuery(any(), any())).thenReturn(Mono.just(QueryExecutionResult.success(Map.of())));
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            assertStatus(post(client, mount + EXECUTE, APPLICATION_QUERY, length, false), HttpStatus.OK);
            ArgumentCaptor<QueryExecutionRequest> request = ArgumentCaptor.forClass(QueryExecutionRequest.class);
            Mockito.verify(queries).executeApplicationQuery(any(), request.capture());
            assertThat((String) request.getValue().paramMap().get("file")).hasSize(length);
        }
    }

    private static void assertQueryFromNodeReceives(String mount, int length, String requestSize) {
        ContractTestClient.Builder builder = builder(requestSize);
        LibraryQueryApiService queries = builder.mock(LibraryQueryApiService.class);
        Mockito.when(queries.executeLibraryQueryFromJs(any(), any())).thenReturn(Mono.just(QueryExecutionResult.success(Map.of())));
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            assertStatus(post(client, mount + EXECUTE_FROM_NODE, NODE_QUERY, length, true), HttpStatus.OK);
            ArgumentCaptor<LibraryQueryRequestFromJs> request = ArgumentCaptor.forClass(LibraryQueryRequestFromJs.class);
            Mockito.verify(queries).executeLibraryQueryFromJs(any(), request.capture());
            assertThat((String) request.getValue().paramMap().get("file")).hasSize(length);
        }
    }

    private static void assertOtherBodyRefused(int length, String requestSize) {
        try (ContractTestClient client = builder(requestSize).controller(PayloadBoundsTest.BoundsController.class).build()) {
            assertStatus(post(client, PayloadBoundsTest.DSL_PATH, OTHER_BODY, length, false),
                    HttpStatus.valueOf(BizError.INVALID_PARAMETER.getHttpErrorCode()));
            Mockito.verify(client.bean(ApiPerfHelper.class)).perf(Mockito.eq(BizError.INVALID_PARAMETER),
                    Mockito.argThat((RequestPath path) -> path.value().equals(PayloadBoundsTest.DSL_PATH)));
        }
    }

    /** A body of {@code limit + 1} bytes. */
    private static void assertQueryTooLarge(int limit, String requestSize) {
        ContractTestClient.Builder builder = builder(requestSize);
        ApplicationQueryApiService queries = builder.mock(ApplicationQueryApiService.class);
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            assertStatus(post(client, NewUrl.QUERY_URL + EXECUTE, APPLICATION_QUERY, limit + 1 - APPLICATION_QUERY_FRAMING, false),
                    HttpStatus.PAYLOAD_TOO_LARGE);
            Mockito.verifyNoInteractions(queries);
        }
    }

    private static ContractTestClient.Builder builder(String requestSize) {
        ContractTestClient.Builder builder = ContractTestClient.builder();
        return requestSize == null ? builder : builder.property(REQUEST_SIZE_PROPERTY, requestSize);
    }

    private static EntityExchangeResult<byte[]> post(ContractTestClient client, String path, String template, int length, boolean local) {
        var request = client.web().post().uri(path).contentType(MediaType.APPLICATION_JSON);
        if (local) {
            request.header(FORWARDED_FOR, LOCAL_CLIENT);
        }
        EntityExchangeResult<byte[]> result = request.body(stream(template, length), DataBuffer.class).exchange().expectBody().returnResult();
        System.out.println("[QueryRequestStringLimitTest] " + path + ", string of " + length + " characters -> " + result.getStatus().value());
        return result;
    }

    private static void assertStatus(EntityExchangeResult<byte[]> result, HttpStatus status) {
        assertThat(result.getStatus().value()).as(new String(result.getResponseBody(), StandardCharsets.UTF_8)).isEqualTo(status.value());
    }

    /** {@code template} with {@link #LONG} replaced by {@code length} characters, in buffers of at most {@link #CHUNK_BYTES}. */
    private static Flux<DataBuffer> stream(String template, int length) {
        int at = template.indexOf(LONG);
        byte[] chunk = new byte[CHUNK_BYTES];
        Arrays.fill(chunk, (byte) FILL);
        Flux<byte[]> filling = Flux.range(0, (length + CHUNK_BYTES - 1) / CHUNK_BYTES)
                .map(i -> (i + 1) * CHUNK_BYTES <= length ? chunk : Arrays.copyOf(chunk, length - i * CHUNK_BYTES));
        return Flux.concat(Flux.just(template.substring(0, at).getBytes(StandardCharsets.US_ASCII)), filling,
                        Flux.just(template.substring(at + LONG.length()).getBytes(StandardCharsets.US_ASCII)))
                .map(DefaultDataBufferFactory.sharedInstance::wrap);
    }

    private static AnnotationConfigApplicationContext codecContext(String requestSize) {
        AnnotationConfigApplicationContext context = ContractHarness.codecContext();
        context.getEnvironment().getPropertySources()
                .addFirst(new MapPropertySource("request-size", Map.of(REQUEST_SIZE_PROPERTY, requestSize)));
        context.refresh();
        return context;
    }

    private static JacksonJsonDecoder decoder(AnnotationConfigApplicationContext context) {
        return ClientCodecs.decoder(context.getBean(ServerCodecConfigurer.class).getReaders());
    }

    private static Object decode(JacksonJsonDecoder decoder, Class<?> type, String template, int length) {
        String body = template.replace(LONG, String.valueOf(FILL).repeat(length));
        return decoder.decode(DefaultDataBufferFactory.sharedInstance.wrap(body.getBytes(StandardCharsets.US_ASCII)),
                ResolvableType.forClass(type), MediaType.APPLICATION_JSON, Map.of());
    }
}
