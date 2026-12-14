package org.lowcoder.api.framework.filter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.apache.commons.lang3.StringUtils;
import org.junit.jupiter.api.Test;
import org.lowcoder.api.contract.support.ContractHarness;
import org.lowcoder.api.contract.support.ContractTestClient;
import org.lowcoder.api.query.ApplicationQueryApiService;
import org.lowcoder.api.query.LibraryQueryApiService;
import org.lowcoder.api.query.QueryController;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.mockito.Mockito;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.Ordered;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.reactive.server.EntityExchangeResult;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.reactive.CorsWebFilter;
import org.springframework.web.cors.reactive.UrlBasedCorsConfigurationSource;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;

/**
 * {@link RequestBytesInFlightFilter} in front of the production {@link QueryController} and codecs, with the query
 * services mocked: a held 2 MiB query fills the budget, and the answers of the next ones are read from the Spring test client (status, headers and body of the response, not the socket).
 * Limit: the security chain is absent; the CORS case stands in for it at its order.
 */
class RequestBytesInFlightContractTest {

    private static final long MIB = 1024L * 1024;
    private static final long MAX_REQUEST_BYTES = 2 * MIB;
    private static final long LARGE_QUERY_BYTES = 2 * MIB;
    private static final long SMALL_QUERY_BYTES = 512L * 1024;
    private static final String REQUEST_SIZE_PROPERTY = "common.max-query-request-size";
    private static final String REQUEST_SIZE = "2m";
    private static final String IN_FLIGHT_PROPERTY = "common.max-request-bytes-in-flight";
    private static final String IN_FLIGHT_SETTING = "64m";
    private static final long IN_FLIGHT_BYTES = 64 * MIB;
    /** Absolute, as a browser's request is: CORS handling refuses a request whose URI has no host as malformed. */
    private static final String EXECUTE_URL = "http://localhost" + NewUrl.QUERY_URL + "/execute";
    private static final String RETRY_AFTER_VALUE = "5";
    private static final String ORIGIN = "https://app.example";
    /** The security chain's order, where it applies CORS (WEB_FILTER_CHAIN_FILTER_ORDER - 100). */
    private static final int SECURITY_CHAIN_ORDER = -100;
    private static final int CHUNK_BYTES = 64 * 1024;
    private static final long HELD_WAIT_SECONDS = 10;
    private static final int BODY_PREVIEW_CHARS = 120;
    private static final String QUERY_PREFIX = "{\"applicationId\":\"app\",\"queryId\":\"query\",\"params\":[{\"key\":\"file\",\"value\":\"";
    private static final String QUERY_SUFFIX = "\"}]}";
    private static final String CLOUD_REQUEST_SIZE = "1m";
    private static final String CLOUD_RESPONSE_SIZE = "20MB";
    private static final long CLOUD_DECLARED_BYTES = (long) (1.5 * MIB);

    private final RequestBytesBudget budget = new RequestBytesBudget(MAX_REQUEST_BYTES);
    private final RequestBytesInFlightFilter filter = new RequestBytesInFlightFilter(budget, MAX_REQUEST_BYTES);

    /** A query body of exactly {@code bytes} bytes. */
    private static byte[] query(long bytes) {
        byte[] prefix = QUERY_PREFIX.getBytes(StandardCharsets.US_ASCII);
        byte[] suffix = QUERY_SUFFIX.getBytes(StandardCharsets.US_ASCII);
        byte[] body = new byte[(int) bytes];
        Arrays.fill(body, (byte) 'A');
        System.arraycopy(prefix, 0, body, 0, prefix.length);
        System.arraycopy(suffix, 0, body, body.length - suffix.length, suffix.length);
        return body;
    }

    private static Flux<DataBuffer> chunks(byte[] body) {
        return Flux.range(0, (body.length + CHUNK_BYTES - 1) / CHUNK_BYTES)
                .map(i -> Arrays.copyOfRange(body, i * CHUNK_BYTES, Math.min(body.length, (i + 1) * CHUNK_BYTES)))
                .map(DefaultDataBufferFactory.sharedInstance::wrap);
    }

    private EntityExchangeResult<byte[]> send(ContractTestClient client, long bytes, boolean declared, String origin) {
        byte[] body = query(bytes);
        var request = client.web().post().uri(EXECUTE_URL).contentType(MediaType.APPLICATION_JSON);
        if (origin != null) {
            request.header(HttpHeaders.ORIGIN, origin);
        }
        if (declared) {
            request.header(HttpHeaders.CONTENT_LENGTH, Long.toString(bytes));
        }
        EntityExchangeResult<byte[]> result = request.body(chunks(body), DataBuffer.class).exchange().expectBody().returnResult();
        System.out.println("[RequestBytesInFlightContractTest] " + bytes + " bytes, " + (declared ? "Content-Length" : "streamed") + " -> "
                + result.getStatus().value() + ", Retry-After " + result.getResponseHeaders().getFirst(HttpHeaders.RETRY_AFTER)
                + ", used " + budget.used() + ", body " + StringUtils.truncate(text(result), BODY_PREVIEW_CHARS));
        return result;
    }

    private static String text(EntityExchangeResult<byte[]> result) {
        byte[] body = result.getResponseBody();
        return body == null ? "" : new String(body, StandardCharsets.UTF_8);
    }

    private static void assertBusy(EntityExchangeResult<byte[]> result) {
        assertThat(result.getStatus().value()).as(text(result)).isEqualTo(BizError.TOO_MANY_LARGE_REQUESTS.getHttpErrorCode());
        assertThat(text(result)).contains("\"code\":" + BizError.TOO_MANY_LARGE_REQUESTS.getBizErrorCode());
        assertThat(result.getResponseHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo(RETRY_AFTER_VALUE);
    }

    private ContractTestClient.Builder builder(WebFilter first) {
        ContractTestClient.Builder builder = ContractTestClient.builder().property(REQUEST_SIZE_PROPERTY, REQUEST_SIZE);
        if (first != null) {
            builder.webFilter(first);
        }
        return builder;
    }

    /** The first call of the mocked service is held until the test completes {@code held}; later calls answer at once. */
    private static Sinks.One<QueryExecutionResult> holdFirstCall(ApplicationQueryApiService queries, CountDownLatch firstCall, AtomicInteger calls) {
        Sinks.One<QueryExecutionResult> held = Sinks.one();
        Mockito.when(queries.executeApplicationQuery(any(), any())).thenAnswer(invocation -> {
            if (calls.incrementAndGet() == 1) {
                firstCall.countDown();
                return held.asMono();
            }
            return Mono.just(QueryExecutionResult.success(Map.of()));
        });
        return held;
    }

    /** Waits until the held query reached the service; if it ended first, fails with how it ended. */
    private static void awaitHeld(CountDownLatch firstCall, Future<EntityExchangeResult<byte[]>> heldQuery) throws Exception {
        boolean reached = firstCall.await(HELD_WAIT_SECONDS, TimeUnit.SECONDS);
        assertThat(reached).as("the held query reached the service; it ended with " + (heldQuery.isDone() ? text(heldQuery.get()) : "nothing")).isTrue();
    }

    @Test
    void aFullBudgetAnswers503WithRetryAfterAndFreesUpWhenTheHeldQueryEnds() throws Exception {
        ContractTestClient.Builder builder = builder(filter);
        ApplicationQueryApiService queries = builder.mock(ApplicationQueryApiService.class);
        builder.mock(LibraryQueryApiService.class);
        CountDownLatch firstCall = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        Sinks.One<QueryExecutionResult> held = holdFirstCall(queries, firstCall, calls);
        ExecutorService sender = Executors.newSingleThreadExecutor();
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            Future<EntityExchangeResult<byte[]>> heldQuery = sender.submit(() -> send(client, LARGE_QUERY_BYTES, true, null));
            awaitHeld(firstCall, heldQuery);
            assertThat(budget.used()).as("the held query fills the budget").isEqualTo(MAX_REQUEST_BYTES);

            assertBusy(send(client, LARGE_QUERY_BYTES, true, null));
            assertBusy(send(client, LARGE_QUERY_BYTES, false, null));
            assertThat(send(client, SMALL_QUERY_BYTES, true, null).getStatus()).isEqualTo(HttpStatus.OK);
            assertThat(send(client, SMALL_QUERY_BYTES, false, null).getStatus()).isEqualTo(HttpStatus.OK);
            assertThat(calls).as("the held one and the two small ones").hasValue(3);

            held.tryEmitValue(QueryExecutionResult.success(Map.of()));
            assertThat(heldQuery.get(HELD_WAIT_SECONDS, TimeUnit.SECONDS).getStatus()).isEqualTo(HttpStatus.OK);
            assertThat(FilterTestSupport.awaitUsedZero(budget)).as("used after the held query ended").isZero();

            assertThat(send(client, LARGE_QUERY_BYTES, true, null).getStatus()).isEqualTo(HttpStatus.OK);
            assertThat(FilterTestSupport.awaitUsedZero(budget)).isZero();
            assertThat(send(client, MAX_REQUEST_BYTES + 1, true, null).getStatus().value()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE.value());
            assertThat(send(client, MAX_REQUEST_BYTES + 1, false, null).getStatus().value()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE.value());
            assertThat(FilterTestSupport.awaitUsedZero(budget)).isZero();
        } finally {
            held.tryEmitEmpty();
            sender.shutdownNow();
        }
    }

    @Test
    void theRefusalCarriesTheCorsHeadersOfTheSecurityChainBeforeIt() throws Exception {
        CorsConfiguration cors = new CorsConfiguration();
        cors.addAllowedOrigin(ORIGIN);
        cors.addAllowedMethod("*");
        cors.addAllowedHeader("*");
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", cors);
        CorsWebFilter corsFilter = new CorsWebFilter(source);
        WebFilter securityChain = new OrderedFilter(corsFilter, SECURITY_CHAIN_ORDER);

        ContractTestClient.Builder builder = builder(filter).webFilter(securityChain);
        ApplicationQueryApiService queries = builder.mock(ApplicationQueryApiService.class);
        builder.mock(LibraryQueryApiService.class);
        CountDownLatch firstCall = new CountDownLatch(1);
        Sinks.One<QueryExecutionResult> held = holdFirstCall(queries, firstCall, new AtomicInteger());
        ExecutorService sender = Executors.newSingleThreadExecutor();
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            Future<EntityExchangeResult<byte[]>> heldQuery = sender.submit(() -> send(client, LARGE_QUERY_BYTES, true, ORIGIN));
            awaitHeld(firstCall, heldQuery);

            for (boolean declared : List.of(true, false)) {
                EntityExchangeResult<byte[]> refused = send(client, LARGE_QUERY_BYTES, declared, ORIGIN);
                assertBusy(refused);
                assertThat(refused.getResponseHeaders().getFirst(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN)).isEqualTo(ORIGIN);
            }
            held.tryEmitValue(QueryExecutionResult.success(Map.of()));
            heldQuery.get(HELD_WAIT_SECONDS, TimeUnit.SECONDS);
        } finally {
            held.tryEmitEmpty();
            sender.shutdownNow();
        }
    }

    @Test
    void theCloudFiltersAnswerIsKeptAndTheReservationIsReturned() throws Exception {
        ContractTestClient.Builder builder = builder(filter).queryBodySizeFilter(CLOUD_REQUEST_SIZE, CLOUD_RESPONSE_SIZE);
        builder.mock(ApplicationQueryApiService.class);
        builder.mock(LibraryQueryApiService.class);
        try (ContractTestClient client = builder.controllerWithMockedDependencies(QueryController.class).build()) {
            EntityExchangeResult<byte[]> result = send(client, CLOUD_DECLARED_BYTES, true, null);

            assertThat(result.getStatus().value()).as(text(result)).isEqualTo(BizError.EXCEED_QUERY_REQUEST_SIZE.getHttpErrorCode());
            assertThat(text(result)).contains("\"code\":" + BizError.EXCEED_QUERY_REQUEST_SIZE.getBizErrorCode());
            assertThat(FilterTestSupport.awaitUsedZero(budget)).isZero();
        }
    }

    @Test
    void theSpringBuiltFilterTakesItsBudgetFromTheProperty() {
        AnnotationConfigApplicationContext context = ContractHarness.codecContext();
        try (context) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("in-flight", Map.of(IN_FLIGHT_PROPERTY, IN_FLIGHT_SETTING)));
            context.register(RequestBytesInFlightFilter.class);
            context.refresh();

            long capacity = context.getBean(RequestBytesInFlightFilter.class).budget().capacity();
            System.out.println("[RequestBytesInFlightContractTest] " + IN_FLIGHT_PROPERTY + "=" + IN_FLIGHT_SETTING + " -> capacity " + capacity);
            assertThat(capacity).isEqualTo(IN_FLIGHT_BYTES);
        }
    }

    /** Runs {@code delegate} at {@code order}, as the security chain runs where it is. */
    private record OrderedFilter(WebFilter delegate, int order) implements WebFilter, Ordered {
        @Override
        public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
            return delegate.filter(exchange, chain);
        }

        @Override
        public int getOrder() {
            return order;
        }
    }
}
