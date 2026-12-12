package org.lowcoder.api.framework.filter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilterChain;

import reactor.core.publisher.Mono;
import reactor.test.StepVerifier;

/**
 * {@link SetPasswordContentTypeFilter}: on a POST of the set-password route (both URL prefixes) a declared content type that is
 * not JSON is dropped, so that WebFlux does not answer 415 while it resolves the optional body of a legacy query-only request;
 * a JSON content type, no content type, a malformed one and every other route or method pass unchanged.
 */
class SetPasswordContentTypeFilterTest {

    private static final String TAG = "[SetPasswordContentTypeFilterTest] ";
    private static final String SET_PASSWORD_URI = NewUrl.USER_URL + "/password?password=x";
    private static final String LEGACY_SET_PASSWORD_URI = Url.USER_URL + "/password";
    private static final String OTHER_URI = NewUrl.USER_URL + "/other";
    private static final String MALFORMED_CONTENT_TYPE = "not a media type";

    private final SetPasswordContentTypeFilter filter = new SetPasswordContentTypeFilter();

    /** The content type header the chain's request carries after the filter, or null. */
    private String contentTypeAfterFilter(MockServerHttpRequest.BodyBuilder builder, String contentType) {
        MockServerHttpRequest request = (contentType == null ? builder : builder.header(HttpHeaders.CONTENT_TYPE, contentType)).build();
        AtomicReference<ServerWebExchange> seen = new AtomicReference<>();
        WebFilterChain chain = exchange -> {
            seen.set(exchange);
            return Mono.empty();
        };

        StepVerifier.create(filter.filter(MockServerWebExchange.from(request), chain)).verifyComplete();

        String after = seen.get().getRequest().getHeaders().getFirst(HttpHeaders.CONTENT_TYPE);
        System.out.println(TAG + request.getMethod() + " " + request.getURI() + " [" + contentType + "] -> [" + after + "]");
        return after;
    }

    static Stream<Arguments> droppedContentTypes() {
        return Stream.of(MediaType.APPLICATION_FORM_URLENCODED_VALUE, MediaType.TEXT_PLAIN_VALUE, MediaType.MULTIPART_FORM_DATA_VALUE,
                        MediaType.APPLICATION_XML_VALUE)
                .flatMap(type -> Stream.of(SET_PASSWORD_URI, LEGACY_SET_PASSWORD_URI).map(uri -> Arguments.of(uri, type)));
    }

    @ParameterizedTest(name = "{0} with {1}")
    @MethodSource("droppedContentTypes")
    void aNonJsonContentTypeIsDroppedOnTheSetPasswordRoute(String uri, String contentType) {
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.post(uri), contentType)).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {MediaType.APPLICATION_JSON_VALUE, "application/json;charset=UTF-8", "application/problem+json"})
    void aJsonContentTypeIsKept(String contentType) {
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.post(SET_PASSWORD_URI), contentType)).isEqualTo(contentType);
    }

    @Test
    void noContentTypeAndAMalformedOneAreLeftAlone() {
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.post(SET_PASSWORD_URI), null)).isNull();
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.post(SET_PASSWORD_URI), MALFORMED_CONTENT_TYPE)).isEqualTo(MALFORMED_CONTENT_TYPE);
    }

    @Test
    void otherRoutesAndMethodsKeepTheirContentType() {
        String form = MediaType.APPLICATION_FORM_URLENCODED_VALUE;
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.post(OTHER_URI), form)).isEqualTo(form);
        assertThat(contentTypeAfterFilter(MockServerHttpRequest.put(SET_PASSWORD_URI), form)).isEqualTo(form);
    }
}
