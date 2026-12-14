package org.lowcoder.sdk.webclient;

import java.util.concurrent.atomic.AtomicReference;

import org.springframework.http.client.reactive.ClientHttpRequest;
import org.springframework.web.reactive.function.BodyInserter;
import org.springframework.web.reactive.function.client.ClientRequest;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.ExchangeFilterFunction;
import org.springframework.web.reactive.function.client.ExchangeFunction;
import reactor.core.publisher.Mono;

/**
 * Lets go of a request's body when its exchange ends (response received, error or cancel). reactor-netty keeps the
 * configuration of the request that created a connection pool, body included, for the life of the pool (see P1 §1.3);
 * with this filter that configuration only reaches an empty holder.
 * The holder is cleared before the response, the error or the cancel is passed on, so code that runs on that signal
 * (and a caller returning from block()) already sees it empty.
 * Limits: covers the WebClients built with it only; the body is still held until the response headers arrive, and a
 * reactor-netty retry of the same request (before a response) still sends it whole; a resubscription of the filtered
 * Mono (a retry operator) gets a fresh holder. Inserting the body after the
 * exchange ended fails with IllegalStateException instead of sending an empty body.
 */
public final class RequestBodyReleasingFilter implements ExchangeFilterFunction {
    public static final RequestBodyReleasingFilter INSTANCE = new RequestBodyReleasingFilter();
    static final String RELEASED_MESSAGE = "the request body was let go when its exchange ended";

    private RequestBodyReleasingFilter() {
    }

    @Override
    public Mono<ClientResponse> filter(ClientRequest request, ExchangeFunction next) {
        // per subscription: a retry of the returned Mono must find its own body, not one the first attempt let go
        return Mono.defer(() -> exchangeReleasing(request, next));
    }

    private static Mono<ClientResponse> exchangeReleasing(ClientRequest request, ExchangeFunction next) {
        AtomicReference<BodyInserter<?, ? super ClientHttpRequest>> body = new AtomicReference<>(request.body());
        ClientRequest releasable = ClientRequest.from(request).body((message, context) -> {
            BodyInserter<?, ? super ClientHttpRequest> inserter = body.get();
            return inserter == null ? Mono.error(new IllegalStateException(RELEASED_MESSAGE)) : inserter.insert(message, context);
        }).build();
        Runnable release = () -> body.set(null);
        // not doFinally: it runs after the terminal signal has gone downstream (FluxDoFinally.onComplete)
        return next.exchange(releasable)
                .doOnSuccess(response -> release.run())
                .doOnError(error -> release.run())
                .doOnCancel(release);
    }
}
