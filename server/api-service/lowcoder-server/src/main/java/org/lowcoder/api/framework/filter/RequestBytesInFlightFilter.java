package org.lowcoder.api.framework.filter;

import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

import org.apache.commons.lang3.StringUtils;
import org.lowcoder.api.framework.configuration.CustomWebFluxConfiguration;
import org.lowcoder.api.framework.filter.RequestBytesBudget.Reservation;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.Ordered;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.http.server.reactive.ServerHttpRequestDecorator;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

import jakarta.annotation.Nonnull;
import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * Bounds the bytes of large query bodies that are in flight at once. A query body is decoded by joining it up to the
 * request size, which takes about four times its size of heap and once its size of direct memory (the research of
 * {@code plans/json-string-limit}); nothing else bounds how many of them run together. Only a {@code POST} to
 * {@code /execute} or {@code /execute-from-node} under {@link Url#QUERY_URL} or {@link NewUrl#QUERY_URL} is counted:
 *
 * <ul>
 *   <li>a body declared at {@link #LARGE_BODY_BYTES} or more reserves {@code min(length, request size)} before its first
 *       byte is read, and is answered 503 at once when that does not fit;</li>
 *   <li>the body of every counted request is watched: from {@link #LARGE_BODY_BYTES} bytes on, a buffer takes what lifts
 *       the reservation to {@code min(bytes seen, request size)}, and a buffer that does not fit fails the body with the
 *       503. A reservation never shrinks, and none exceeds the request size;</li>
 *   <li>the reservation is returned when the chain's {@code Mono} ends or is cancelled.</li>
 * </ul>
 *
 * <p>The budget is {@code max(request size, heap / }{@value #HEAP_BYTES_PER_BODY_BYTE}{@code )} unless
 * {@value #BYTES_IN_FLIGHT_SETTING} gives a size (not below the request size) or {@value #OFF} (no limit).
 *
 * <p>Limits: the budget counts body bytes, not the memory they occupy, and exists once per JVM. Every other path, and
 * every body under {@link #LARGE_BODY_BYTES}, is not counted. A slow client keeps its reservation for as long as its
 * connection lives. The error meter tags the refusal with the literal request path, as it does every other error.
 */
@Slf4j
@Component
public class RequestBytesInFlightFilter implements WebFilter, Ordered {

    public static final String BYTES_IN_FLIGHT_SETTING = "LOWCODER_MAX_REQUEST_BYTES_IN_FLIGHT";
    static final long LARGE_BODY_BYTES = 1024L * 1024;
    private static final long HEAP_BYTES_PER_BODY_BYTE = 8;
    private static final String OFF = "0";
    private static final long RETRY_AFTER_SECONDS = 5;
    private static final String EXECUTE_PATH = "/execute";
    private static final String EXECUTE_FROM_NODE_PATH = "/execute-from-node";
    /** Matched against the decoded path within the application, as Spring routes it: {@code /%65xecute} is {@code /execute}. */
    private static final List<PathPattern> QUERY_PATHS = List.of(
            Url.QUERY_URL + EXECUTE_PATH, Url.QUERY_URL + EXECUTE_FROM_NODE_PATH,
            NewUrl.QUERY_URL + EXECUTE_PATH, NewUrl.QUERY_URL + EXECUTE_FROM_NODE_PATH).stream()
            .map(PathPatternParser.defaultInstance::parse).toList();

    /** Null when the limit is off. */
    private final RequestBytesBudget budget;
    private final long maxRequestBytes;

    @Autowired
    public RequestBytesInFlightFilter(@Value("${common.max-request-bytes-in-flight:}") String setting,
            @Value(CustomWebFluxConfiguration.MAX_REQUEST_SIZE_PROPERTY) String maxRequestSize) {
        this(budget(setting, requestBytes(maxRequestSize), Runtime.getRuntime().maxMemory()), requestBytes(maxRequestSize));
    }

    RequestBytesInFlightFilter(RequestBytesBudget budget, long maxRequestBytes) {
        this.budget = budget;
        this.maxRequestBytes = maxRequestBytes;
        log.info("request bytes in flight: {}; counted from {} bytes of a query body; heap {} bytes, request size {} bytes",
                budget == null ? "no limit" : "at most " + budget.capacity() + " bytes", LARGE_BODY_BYTES,
                Runtime.getRuntime().maxMemory(), maxRequestBytes);
    }

    private static long requestBytes(String maxRequestSize) {
        return CommonConfig.bufferLimitBytes(CommonConfig.MAX_REQUEST_SIZE_SETTING, maxRequestSize);
    }

    /**
     * The budget the setting asks for; null when it is {@value #OFF}.
     *
     * @throws IllegalArgumentException naming the setting, for a text that is no size or is below the request size
     */
    static RequestBytesBudget budget(String setting, long maxRequestBytes, long maxHeapBytes) {
        if (StringUtils.isBlank(setting)) {
            long heapShare = maxHeapBytes / HEAP_BYTES_PER_BODY_BYTE;
            if (heapShare < maxRequestBytes) {
                log.warn("an eighth of the heap, {} bytes, is below the request size of {} bytes; the budget of request bytes in flight is the "
                        + "request size. Raise the heap, or set {} to a size.", heapShare, maxRequestBytes, BYTES_IN_FLIGHT_SETTING);
            }
            return new RequestBytesBudget(Math.max(heapShare, maxRequestBytes));
        }
        if (OFF.equals(setting.trim())) {
            return null;
        }
        long bytes = CommonConfig.sizeBytes(BYTES_IN_FLIGHT_SETTING, setting);
        if (bytes < maxRequestBytes) {
            throw new IllegalArgumentException(BYTES_IN_FLIGHT_SETTING + " '" + setting + "' is " + bytes + " bytes, below the request size of "
                    + maxRequestBytes + " bytes (" + CommonConfig.MAX_REQUEST_SIZE_SETTING + "); one request of that size could never be served. "
                    + "Raise it, or write " + OFF + " for no limit.");
        }
        return new RequestBytesBudget(bytes);
    }

    RequestBytesBudget budget() {
        return budget;
    }

    @Nonnull
    @Override
    public Mono<Void> filter(@Nonnull ServerWebExchange exchange, @Nonnull WebFilterChain chain) {
        ServerHttpRequest request = exchange.getRequest();
        if (budget == null || !HttpMethod.POST.equals(request.getMethod()) || !isQueryExecution(request)) {
            return chain.filter(exchange);
        }
        return Mono.defer(() -> {
            Reservation reservation = budget.open();
            long declared = request.getHeaders().getContentLength();
            AtomicLong charged = new AtomicLong();
            if (declared >= LARGE_BODY_BYTES) {
                long reserved = Math.min(declared, maxRequestBytes);
                if (!reservation.take(reserved)) {
                    reservation.close();
                    return Mono.error(refusal(request, declared));
                }
                charged.set(reserved);
            }
            ServerWebExchange counted = exchange.mutate().request(new CountingRequest(request, reservation, charged)).build();
            return Mono.defer(() -> chain.filter(counted)).doOnTerminate(reservation::close).doOnCancel(reservation::close);
        });
    }

    private static boolean isQueryExecution(ServerHttpRequest request) {
        return QUERY_PATHS.stream().anyMatch(pattern -> pattern.matches(request.getPath().pathWithinApplication()));
    }

    private BizException refusal(ServerHttpRequest request, long bytes) {
        log.info("{} refused, {} bytes: {} of {} request bytes are in flight", request.getPath(), bytes, budget.used(), budget.capacity());
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.RETRY_AFTER, Long.toString(RETRY_AFTER_SECONDS));
        return new BizException(BizError.TOO_MANY_LARGE_REQUESTS, "TOO_MANY_LARGE_REQUESTS", headers);
    }

    @Override
    public int getOrder() {
        return FilterOrder.REQUEST_BYTES_IN_FLIGHT.getOrder();
    }

    /** Watches the body: lifts the reservation as the bytes seen reach {@link #LARGE_BODY_BYTES} and beyond. */
    private final class CountingRequest extends ServerHttpRequestDecorator {

        private final Reservation reservation;
        private final AtomicLong charged;
        private final AtomicLong seen = new AtomicLong();

        CountingRequest(ServerHttpRequest delegate, Reservation reservation, AtomicLong charged) {
            super(delegate);
            this.reservation = reservation;
            this.charged = charged;
        }

        @Nonnull
        @Override
        public Flux<DataBuffer> getBody() {
            return super.getBody().handle((buffer, sink) -> {
                long total = seen.addAndGet(buffer.readableByteCount());
                if (total >= LARGE_BODY_BYTES && !chargeUpTo(Math.min(total, maxRequestBytes))) {
                    DataBufferUtils.release(buffer);
                    sink.error(refusal(getDelegate(), total));
                    return;
                }
                sink.next(buffer);
            });
        }

        private boolean chargeUpTo(long target) {
            long missing = target - charged.get();
            if (missing <= 0) {
                return true;
            }
            if (!reservation.take(missing)) {
                return false;
            }
            charged.set(target);
            return true;
        }
    }
}
