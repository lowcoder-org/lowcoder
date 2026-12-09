package org.lowcoder.sdk.webclient;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.ref.WeakReference;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.lowcoder.sdk.contract.CollectionProbe;
import org.lowcoder.sdk.contract.RecordingHttpServer;
import org.lowcoder.sdk.contract.RecordingHttpServer.Request;
import org.lowcoder.sdk.contract.RecordingHttpServer.Response;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.mock.http.client.reactive.MockClientHttpRequest;
import org.springframework.web.reactive.function.BodyInserters;
import org.springframework.web.reactive.function.client.ClientRequest;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.ExchangeFunction;
import org.springframework.web.reactive.function.client.ExchangeStrategies;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.Disposable;
import reactor.core.publisher.Mono;
import reactor.netty.http.client.HttpClient;
import reactor.netty.resources.ConnectionProvider;

/**
 * {@link RequestBodyReleasingFilter}: a pool created by a request no longer keeps that request's body (P1 §1.3), the body
 * is sent whole, and once the exchange ended the request cannot insert it again.
 *
 * <p>Limits: the retention tests use one request per client with its own pool, which is the case that matters in
 * production (the first request to an address); they do not cover a pool that already existed.
 */
class RequestBodyReleasingFilterTest {

    private static final String PATH = "/echo";
    private static final int OK = 200;
    private static final int BODY_BYTES = 1024 * 1024;
    private static final java.time.Duration TIMEOUT = java.time.Duration.ofSeconds(20);
    private static final String POOL_NAME_PREFIX = "request-body-releasing-filter-test-";
    private static final URI STAND_IN_URI = URI.create("http://stand-in.invalid/echo");
    private static final byte[] SMALL_BODY = "small body of the stand-in tests".getBytes(StandardCharsets.UTF_8);

    private RecordingHttpServer server;
    private ConnectionProvider pool;

    @BeforeEach
    void setUp() {
        server = RecordingHttpServer.start(Map.of(PATH, new Response(OK, Map.of(), new byte[0])));
        pool = ConnectionProvider.create(POOL_NAME_PREFIX + System.nanoTime());
    }

    @AfterEach
    void tearDown() {
        pool.dispose();
        server.close();
    }

    private WebClient client(boolean filtered) {
        WebClient.Builder builder = WebClient.builder().clientConnector(new ReactorClientHttpConnector(HttpClient.create(pool)));
        if (filtered) {
            builder.filter(RequestBodyReleasingFilter.INSTANCE);
        }
        return builder.build();
    }

    /** Posts a body of {@link #BODY_BYTES} bytes and answers a weak reference to it; no strong reference stays in this frame. */
    private WeakReference<byte[]> postFirstBody(WebClient client) {
        byte[] body = new byte[BODY_BYTES];
        WeakReference<byte[]> reference = new WeakReference<>(body);
        client.post().uri(server.baseUrl() + PATH).bodyValue(body).retrieve().toBodilessEntity().block(TIMEOUT);
        return reference;
    }

    private boolean firstBodyCollected(boolean filtered) throws InterruptedException {
        WeakReference<byte[]> body = postFirstBody(client(filtered));
        WeakReference<byte[]> control = CollectionProbe.unreferencedControl(BODY_BYTES);
        boolean collected = CollectionProbe.awaitCollected(body, control);
        System.out.println("[RequestBodyReleasingFilterTest] filtered=" + filtered + " first body of a new pool collected=" + collected);
        return collected;
    }

    @Test
    void aFilteredClientLetsGoOfTheFirstBodyOfANewPool() throws InterruptedException {
        assertThat(firstBodyCollected(true)).as("the first body of a new pool is collected").isTrue();
    }

    /** A canary for P1 §1.3: when this fails, reactor-netty no longer keeps the body and the filter can be reviewed. */
    @Test
    void anUnfilteredClientKeepsTheFirstBodyOfANewPool() throws InterruptedException {
        assertThat(firstBodyCollected(false)).as("without the filter the pool keeps the first body").isFalse();
    }

    @Test
    void theBodyIsSentWhole() {
        byte[] body = new byte[BODY_BYTES];
        for (int i = 0; i < body.length; i++) {
            body[i] = (byte) (i * 31);
        }
        client(true).post().uri(server.baseUrl() + PATH).bodyValue(body).retrieve().toBodilessEntity().block(TIMEOUT);

        Request received = server.requests().get(0);
        System.out.println("[RequestBodyReleasingFilterTest] sent " + body.length + " bytes, received " + received.body().length
                + " bytes, Content-Length " + received.header(HttpHeaders.CONTENT_LENGTH));
        assertThat(received.body()).isEqualTo(body);
        assertThat(received.header(HttpHeaders.CONTENT_LENGTH)).containsExactly(String.valueOf(body.length));
    }

    /** What a stand-in exchange function saw: the request it was given, and what writing it twice produced. */
    private record Seen(AtomicReference<ClientRequest> request, List<String> writes) {
    }

    private static ClientRequest request() {
        return ClientRequest.create(HttpMethod.POST, STAND_IN_URI).body(BodyInserters.fromValue(SMALL_BODY)).build();
    }

    /** Writes {@code request} into a fresh mock message and answers the text written, or the error of the write. */
    private static Object write(ClientRequest request) {
        MockClientHttpRequest message = new MockClientHttpRequest(HttpMethod.POST, STAND_IN_URI);
        AtomicReference<Throwable> failure = new AtomicReference<>();
        request.writeTo(message, ExchangeStrategies.withDefaults()).onErrorResume(error -> {
            failure.set(error);
            return Mono.empty();
        }).block(TIMEOUT);
        return failure.get() != null ? failure.get() : message.getBodyAsString().block(TIMEOUT);
    }

    @Test
    void insertingDuringTheExchangeSendsTheSameBody_andAfterItFails() {
        Seen seen = new Seen(new AtomicReference<>(), new ArrayList<>());
        ExchangeFunction standIn = request -> {
            seen.request().set(request);
            seen.writes().add(String.valueOf(write(request)));
            seen.writes().add(String.valueOf(write(request)));
            return Mono.just(ClientResponse.create(org.springframework.http.HttpStatus.OK).build());
        };
        List<Object> inDoOnNext = new ArrayList<>();

        RequestBodyReleasingFilter.INSTANCE.filter(request(), standIn)
                .doOnNext(response -> inDoOnNext.add(write(seen.request().get())))
                .block(TIMEOUT);
        Object afterBlock = write(seen.request().get());

        System.out.println("[RequestBodyReleasingFilterTest] writes during the exchange " + seen.writes()
                + ", in doOnNext after the filter " + inDoOnNext + ", after block() " + afterBlock);
        String expected = new String(SMALL_BODY, StandardCharsets.UTF_8);
        assertThat(seen.writes()).containsExactly(expected, expected);
        assertThat(inDoOnNext).hasSize(1);
        assertReleased(inDoOnNext.get(0));
        assertReleased(afterBlock);
    }

    @Test
    void aRetryOfTheFilteredMonoSendsTheBodyAgain() {
        List<String> attempts = new ArrayList<>();
        ExchangeFunction failsOnce = request -> {
            attempts.add(String.valueOf(write(request)));
            return attempts.size() == 1
                    ? Mono.error(new IllegalStateException("first attempt fails"))
                    : Mono.just(ClientResponse.create(org.springframework.http.HttpStatus.OK).build());
        };

        RequestBodyReleasingFilter.INSTANCE.filter(request(), failsOnce).retry(1).block(TIMEOUT);

        System.out.println("[RequestBodyReleasingFilterTest] bodies of the attempts " + attempts);
        String expected = new String(SMALL_BODY, StandardCharsets.UTF_8);
        assertThat(attempts).containsExactly(expected, expected);
    }

    @Test
    void anErrorOrACancelLetsGoOfTheBody() {
        AtomicReference<ClientRequest> errored = new AtomicReference<>();
        RuntimeException failure = new IllegalStateException("stand-in failure");
        ExchangeFunction failing = request -> {
            errored.set(request);
            return Mono.error(failure);
        };
        List<Throwable> errors = new ArrayList<>();
        RequestBodyReleasingFilter.INSTANCE.filter(request(), failing).onErrorResume(error -> {
            errors.add(error);
            return Mono.empty();
        }).block(TIMEOUT);
        assertThat(errors).containsExactly(failure);

        AtomicReference<ClientRequest> cancelled = new AtomicReference<>();
        ExchangeFunction never = request -> {
            cancelled.set(request);
            return Mono.never();
        };
        Disposable subscription = RequestBodyReleasingFilter.INSTANCE.filter(request(), never).subscribe();
        assertThat(cancelled.get()).as("the stand-in was reached").isNotNull();
        assertThat(write(cancelled.get())).as("before the cancel the body is inserted").isEqualTo(new String(SMALL_BODY, StandardCharsets.UTF_8));
        subscription.dispose();

        Object afterError = write(errored.get());
        Object afterCancel = write(cancelled.get());
        System.out.println("[RequestBodyReleasingFilterTest] after an error: " + afterError + "; after a cancel: " + afterCancel);
        assertReleased(afterError);
        assertReleased(afterCancel);
    }

    private static void assertReleased(Object writeOutcome) {
        assertThat(writeOutcome).isInstanceOf(IllegalStateException.class)
                .extracting(outcome -> ((Throwable) outcome).getMessage()).isEqualTo(RequestBodyReleasingFilter.RELEASED_MESSAGE);
    }
}
