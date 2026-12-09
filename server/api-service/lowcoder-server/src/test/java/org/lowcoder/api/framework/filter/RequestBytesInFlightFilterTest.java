package org.lowcoder.api.framework.filter;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.lowcoder.api.framework.filter.RequestBytesBudget.Reservation;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.core.io.buffer.NettyDataBuffer;
import org.springframework.core.io.buffer.NettyDataBufferFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilterChain;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import io.netty.buffer.ByteBuf;
import io.netty.buffer.PooledByteBufAllocator;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;
import reactor.test.StepVerifier;

/** {@link RequestBytesInFlightFilter} against a chain whose Mono the test controls; max request size 2 MiB. */
class RequestBytesInFlightFilterTest {

    private static final long MIB = 1024L * 1024;
    private static final long MAX_REQUEST_BYTES = 2 * MIB;
    private static final long CAPACITY = 2 * MIB;
    private static final long HEAP_1_GIB = 1024 * MIB;
    private static final long HEAP_64_MIB = 64 * MIB;
    private static final String REQUEST_SIZE_20_MIB = "20m";
    private static final long REQUEST_20_MIB = 20 * MIB;
    private static final String EXECUTE = "/execute";
    private static final String EXECUTE_FROM_NODE = "/execute-from-node";
    private static final String ENCODED_EXECUTE = "/%65xecute";
    private static final String RETRY_AFTER_VALUE = "5";
    private static final Duration VERIFY_TIMEOUT = Duration.ofSeconds(10);

    private RequestBytesBudget budget;
    private RequestBytesInFlightFilter filter;
    private Reservation blocker;

    @BeforeEach
    void setUp() {
        budget = new RequestBytesBudget(CAPACITY);
        filter = new RequestBytesInFlightFilter(budget, MAX_REQUEST_BYTES);
    }

    // ------------------------------------------------------------------ budget(...)

    private static ListAppender<ILoggingEvent> captureWarnings() {
        Logger logger = (Logger) org.slf4j.LoggerFactory.getLogger(RequestBytesInFlightFilter.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        return appender;
    }

    private static void detach(ListAppender<ILoggingEvent> appender) {
        ((Logger) org.slf4j.LoggerFactory.getLogger(RequestBytesInFlightFilter.class)).detachAppender(appender);
    }

    private static long capacityOf(String setting, long maxRequestBytes, long heapBytes) {
        RequestBytesBudget result = RequestBytesInFlightFilter.budget(setting, maxRequestBytes, heapBytes);
        System.out.println("[RequestBytesInFlightFilterTest] budget('" + setting + "', request " + maxRequestBytes + ", heap " + heapBytes + ") -> "
                + (result == null ? "off" : result.capacity()));
        assertThat(result).as("a budget for '" + setting + "'").isNotNull();
        return result.capacity();
    }

    @Test
    void blankSettingIsAnEighthOfTheHeapAndNeverBelowTheRequestSize() {
        ListAppender<ILoggingEvent> warnings = captureWarnings();
        try {
            assertThat(capacityOf("", REQUEST_20_MIB, HEAP_1_GIB)).isEqualTo(HEAP_1_GIB / 8);
            assertThat(warnings.list).as("no warning when the heap share is the larger").isEmpty();

            assertThat(capacityOf("  ", REQUEST_20_MIB, HEAP_64_MIB)).isEqualTo(REQUEST_20_MIB);
            assertThat(warnings.list).hasSize(1);
            ILoggingEvent warning = warnings.list.get(0);
            System.out.println("[RequestBytesInFlightFilterTest] warning: " + warning.getFormattedMessage());
            assertThat(warning.getLevel()).isEqualTo(Level.WARN);
            assertThat(warning.getFormattedMessage()).contains(RequestBytesInFlightFilter.BYTES_IN_FLIGHT_SETTING);
        } finally {
            detach(warnings);
        }
    }

    @Test
    void aSizeSetsTheBudgetZeroTurnsItOffAndWhatIsNoSizeOrBelowTheRequestSizeIsRefused() {
        assertThat(capacityOf("64m", MAX_REQUEST_BYTES, HEAP_1_GIB)).isEqualTo(67_108_864L);
        assertThat(RequestBytesInFlightFilter.budget("0", MAX_REQUEST_BYTES, HEAP_1_GIB)).as("0 is off").isNull();
        assertThat(RequestBytesInFlightFilter.budget(" 0 ", MAX_REQUEST_BYTES, HEAP_1_GIB)).as("0 with blanks is off").isNull();

        assertThatThrownBy(() -> RequestBytesInFlightFilter.budget("1m", MAX_REQUEST_BYTES, HEAP_1_GIB))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(RequestBytesInFlightFilter.BYTES_IN_FLIGHT_SETTING)
                .hasMessageContaining(CommonConfig.MAX_REQUEST_SIZE_SETTING)
                .satisfies(error -> System.out.println("[RequestBytesInFlightFilterTest] 1m -> " + error.getMessage()));
        assertThatThrownBy(() -> RequestBytesInFlightFilter.budget("lots", MAX_REQUEST_BYTES, HEAP_1_GIB))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(RequestBytesInFlightFilter.BYTES_IN_FLIGHT_SETTING)
                .satisfies(error -> System.out.println("[RequestBytesInFlightFilterTest] lots -> " + error.getMessage()));
    }

    @Test
    void theSpringConstructorReadsBothSettings() {
        RequestBytesInFlightFilter built = new RequestBytesInFlightFilter("64m", REQUEST_SIZE_20_MIB);
        System.out.println("[RequestBytesInFlightFilterTest] constructor('64m', '20m') -> capacity " + built.budget().capacity());
        assertThat(built.budget().capacity()).isEqualTo(64 * MIB);
        assertThat(new RequestBytesInFlightFilter("0", REQUEST_SIZE_20_MIB).budget()).isNull();
    }

    // ------------------------------------------------------------------ request fixtures

    private DataBuffer buffer(int bytes) {
        return DefaultDataBufferFactory.sharedInstance.wrap(new byte[bytes]);
    }

    private static MockServerHttpRequest.BodyBuilder request(HttpMethod method, String path, long contentLength) {
        MockServerHttpRequest.BodyBuilder builder = MockServerHttpRequest.method(method, URI.create(path));
        if (contentLength >= 0) {
            builder.header(HttpHeaders.CONTENT_LENGTH, Long.toString(contentLength));
        }
        return builder;
    }

    private static MockServerWebExchange exchange(HttpMethod method, String path, long contentLength, Flux<? extends DataBuffer> body) {
        return MockServerWebExchange.from(request(method, path, contentLength).body(body));
    }

    /** A chain stand-in: counts calls, optionally reads the body it is given, and ends when the test says so. */
    private static final class ControlledChain implements WebFilterChain {
        final AtomicInteger invoked = new AtomicInteger();
        final AtomicInteger bytesRead = new AtomicInteger();
        final Sinks.Empty<Void> done = Sinks.empty();
        private final boolean readBody;

        ControlledChain(boolean readBody) {
            this.readBody = readBody;
        }

        @Override
        public Mono<Void> filter(ServerWebExchange exchange) {
            invoked.incrementAndGet();
            if (!readBody) {
                return done.asMono();
            }
            return exchange.getRequest().getBody()
                    .doOnNext(buffer -> {
                        bytesRead.addAndGet(buffer.readableByteCount());
                        DataBufferUtils.release(buffer);
                    })
                    .then(done.asMono());
        }
    }

    private void fillBudget() {
        blocker = budget.open();
        assertThat(blocker.take(CAPACITY)).isTrue();
    }

    private void print(String what) {
        System.out.println("[RequestBytesInFlightFilterTest] " + what + ": used " + budget.used() + " of " + budget.capacity());
    }

    // ------------------------------------------------------------------ refusal and pass-through

    static Stream<Arguments> refusedRequests() {
        List<Arguments> arguments = new ArrayList<>();
        for (String path : List.of(Url.QUERY_URL + EXECUTE, Url.QUERY_URL + EXECUTE_FROM_NODE, NewUrl.QUERY_URL + EXECUTE,
                NewUrl.QUERY_URL + EXECUTE_FROM_NODE, Url.QUERY_URL + ENCODED_EXECUTE)) {
            arguments.add(Arguments.of(path, 2 * MIB));
            arguments.add(Arguments.of(path, 3 * MIB));
        }
        return arguments.stream();
    }

    @ParameterizedTest(name = "{0} declared {1}")
    @MethodSource("refusedRequests")
    void aLargeQueryIsRefusedWithNoByteReadWhenTheBudgetIsFull(String path, long declared) {
        fillBudget();
        AtomicBoolean subscribed = new AtomicBoolean();
        ControlledChain chain = new ControlledChain(true);
        MockServerWebExchange exchange = exchange(HttpMethod.POST, path, declared,
                Flux.just(buffer(1024)).doOnSubscribe(subscription -> subscribed.set(true)));

        StepVerifier.create(filter.filter(exchange, chain)).expectErrorSatisfies(error -> {
            assertThat(error).isInstanceOf(BizException.class);
            BizException refusal = (BizException) error;
            assertThat(refusal.getError()).isEqualTo(BizError.TOO_MANY_LARGE_REQUESTS);
            assertThat(refusal.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo(RETRY_AFTER_VALUE);
        }).verify(VERIFY_TIMEOUT);

        print(path + " declared " + declared + " -> 503, chain called " + chain.invoked.get() + ", body subscribed " + subscribed.get());
        assertThat(chain.invoked).hasValue(0);
        assertThat(subscribed).isFalse();
        assertThat(budget.used()).as("only the blocker's bytes").isEqualTo(CAPACITY);
    }

    static Stream<Arguments> passedRequests() {
        return Stream.of(
                Arguments.of(HttpMethod.POST, "/api/v1/applications/x", 2 * MIB),
                Arguments.of(HttpMethod.GET, Url.QUERY_URL + EXECUTE, 2 * MIB),
                Arguments.of(HttpMethod.POST, Url.QUERY_URL + "/other", 2 * MIB),
                Arguments.of(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 512 * 1024L));
    }

    @ParameterizedTest(name = "{0} {1} declared {2}")
    @MethodSource("passedRequests")
    void whatIsNotALargeQueryPassesWhateverTheBudget(HttpMethod method, String path, long declared) throws Exception {
        fillBudget();
        ControlledChain chain = new ControlledChain(false);
        chain.done.tryEmitEmpty();

        StepVerifier.create(filter.filter(exchange(method, path, declared, Flux.empty()), chain)).expectComplete().verify(VERIFY_TIMEOUT);

        print(method + " " + path + " declared " + declared + " -> passed, chain called " + chain.invoked.get());
        assertThat(chain.invoked).hasValue(1);
        assertThat(budget.used()).isEqualTo(CAPACITY);
    }

    @Test
    void aFilterWithoutABudgetPassesEverything() {
        RequestBytesInFlightFilter off = new RequestBytesInFlightFilter((RequestBytesBudget) null, MAX_REQUEST_BYTES);
        ControlledChain chain = new ControlledChain(false);
        chain.done.tryEmitEmpty();

        StepVerifier.create(off.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 3 * MIB, Flux.empty()), chain)).expectComplete().verify(VERIFY_TIMEOUT);

        assertThat(chain.invoked).hasValue(1);
    }

    // ------------------------------------------------------------------ reservation sizes

    @Test
    void aDeclaredReservationNeverShrinksHoweverLittleIsRead() {
        ControlledChain chain = new ControlledChain(true);
        int read = (int) (1.5 * MIB);
        Flux<DataBuffer> body = Flux.just(buffer(read));
        AtomicLong usedWhenRead = new AtomicLong(-1);

        StepVerifier.create(filter.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 2 * MIB, body), chain))
                .then(() -> {
                    usedWhenRead.set(budget.used());
                    chain.done.tryEmitEmpty();
                }).expectComplete().verify(VERIFY_TIMEOUT);

        print("declared 2 MiB, " + chain.bytesRead + " bytes read");
        assertThat(chain.bytesRead).hasValue(read);
        assertThat(usedWhenRead).hasValue(2 * MIB);
    }

    @Test
    void aDeclaredBodyOverTheRequestSizeReservesTheRequestSizeOnly() {
        ControlledChain chain = new ControlledChain(false);
        AtomicLong usedWhileHeld = new AtomicLong(-1);

        StepVerifier.create(filter.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 3 * MIB, Flux.empty()), chain))
                .then(() -> {
                    usedWhileHeld.set(budget.used());
                    chain.done.tryEmitEmpty();
                }).expectComplete().verify(VERIFY_TIMEOUT);

        System.out.println("[RequestBytesInFlightFilterTest] declared 3 MiB: used while held " + usedWhileHeld);
        assertThat(usedWhileHeld).hasValue(MAX_REQUEST_BYTES);
    }

    @Test
    void aStreamedBodyIsChargedFromOneMiBOnAndNeverAboveTheRequestSize() {
        RequestBytesBudget wide = new RequestBytesBudget(8 * MIB);
        RequestBytesInFlightFilter wideFilter = new RequestBytesInFlightFilter(wide, MAX_REQUEST_BYTES);
        List<Long> usedAfterEach = new ArrayList<>();
        WebFilterChain chain = ignored -> ignored.getRequest().getBody().doOnNext(buffer -> {
            usedAfterEach.add(wide.used());
            DataBufferUtils.release(buffer);
        }).then();
        Flux<DataBuffer> body = Flux.just(buffer(512 * 1024), buffer(512 * 1024), buffer((int) MIB), buffer((int) MIB));

        StepVerifier.create(wideFilter.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, -1, body), chain)).expectComplete().verify(VERIFY_TIMEOUT);

        System.out.println("[RequestBytesInFlightFilterTest] streamed 0.5, 1, 2, 3 MiB seen -> used when each buffer arrived " + usedAfterEach);
        assertThat(usedAfterEach).containsExactly(0L, MIB, 2 * MIB, 2 * MIB);
    }

    // ------------------------------------------------------------------ release

    @Test
    void theReservationIsReturnedWhenTheChainCompletes() throws Exception {
        assertReleased(chain -> chain.done.tryEmitEmpty(), false);
    }

    @Test
    void theReservationIsReturnedWhenTheChainFails() throws Exception {
        assertReleased(chain -> chain.done.tryEmitError(new IllegalStateException("chain failed")), true);
    }

    @Test
    void theReservationIsReturnedWhenTheSubscriptionIsCancelled() throws Exception {
        ControlledChain chain = new ControlledChain(false);
        reactor.core.Disposable subscription = filter
                .filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 2 * MIB, Flux.empty()), chain).subscribe();
        print("held");
        assertThat(budget.used()).isEqualTo(2 * MIB);

        subscription.dispose();

        assertReleasedAndReusable();
    }

    private void assertReleased(java.util.function.Consumer<ControlledChain> end, boolean fails) throws Exception {
        ControlledChain chain = new ControlledChain(false);
        AtomicBoolean failed = new AtomicBoolean();
        filter.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, 2 * MIB, Flux.empty()), chain)
                .subscribe(unused -> { }, error -> failed.set(true));
        print("held");
        assertThat(budget.used()).isEqualTo(2 * MIB);

        end.accept(chain);

        assertThat(failed.get()).isEqualTo(fails);
        assertReleasedAndReusable();
    }

    private void assertReleasedAndReusable() throws Exception {
        long used = FilterTestSupport.awaitUsedZero(budget);
        print("after the end of the chain");
        assertThat(used).isZero();
        assertThat(budget.open().take(CAPACITY)).as("the whole capacity can be taken again").isTrue();
    }

    // ------------------------------------------------------------------ streamed refusal

    @Test
    void aStreamedBufferThatDoesNotFitIsReleasedAndTheBodyFailsWith503() {
        Reservation other = budget.open();
        assertThat(other.take((long) (1.5 * MIB))).isTrue();
        NettyDataBufferFactory pooled = new NettyDataBufferFactory(PooledByteBufAllocator.DEFAULT);
        NettyDataBuffer refused = pooled.allocateBuffer((int) MIB);
        refused.writePosition((int) MIB);
        ByteBuf nativeBuffer = refused.getNativeBuffer();
        assertThat(nativeBuffer.refCnt()).isEqualTo(1);
        ControlledChain chain = new ControlledChain(true);

        StepVerifier.create(filter.filter(exchange(HttpMethod.POST, Url.QUERY_URL + EXECUTE, -1, Flux.just(refused)), chain))
                .expectErrorSatisfies(error -> {
                    assertThat(error).isInstanceOf(BizException.class);
                    BizException refusal = (BizException) error;
                    assertThat(refusal.getError()).isEqualTo(BizError.TOO_MANY_LARGE_REQUESTS);
                    assertThat(refusal.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo(RETRY_AFTER_VALUE);
                }).verify(VERIFY_TIMEOUT);

        print("streamed 1 MiB with 0.5 MiB left, refused buffer refCnt " + nativeBuffer.refCnt());
        assertThat(nativeBuffer.refCnt()).isZero();
        assertThat(budget.used()).as("the reservation of the request is closed").isEqualTo((long) (1.5 * MIB));
    }
}
