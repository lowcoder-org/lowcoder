package org.lowcoder.api.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.lowcoder.api.contract.support.ContractHarness;
import org.lowcoder.api.framework.filter.QueryExecuteHttpBodySizeFilter;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.sdk.config.dynamic.ConfigCenterForTest;
import org.lowcoder.sdk.exception.BizError;
import org.lowcoder.sdk.exception.BizException;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.core.ResolvableType;
import org.springframework.core.codec.Decoder;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.MutablePropertySources;
import org.springframework.core.env.PropertySourcesPropertyResolver;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferLimitException;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.http.MediaType;
import org.springframework.http.codec.DecoderHttpMessageReader;
import org.springframework.http.codec.ServerCodecConfigurer;
import org.springframework.http.codec.json.JacksonJsonDecoder;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * The two size settings: how the shipped {@code application.yaml} resolves them, and that the server's body decoder
 * follows the request size.
 */
class RequestSizeSettingsTest {

    private static final int MEBIBYTE = 1024 * 1024;
    private static final String REQUEST_SETTING = "LOWCODER_MAX_REQUEST_SIZE";
    private static final String RESPONSE_SETTING = "LOWCODER_MAX_QUERY_RESPONSE_SIZE";
    private static final String REQUEST_PROPERTY = "common.max-query-request-size";
    private static final String CODEC_PROPERTY = "spring.http.codecs.max-in-memory-size";

    @ParameterizedTest(name = "request={0} response={1}")
    @CsvSource(nullValues = "-", value = {"-,-,20m,20m", "100m,-,100m,20m", "-,50m,20m,50m"})
    void theShippedYamlResolvesEachSettingOnItsOwn(String request, String response, String requestSize, String responseSize)
            throws IOException {
        Map<String, Object> environment = new LinkedHashMap<>();
        if (request != null) {
            environment.put(REQUEST_SETTING, request);
        }
        if (response != null) {
            environment.put(RESPONSE_SETTING, response);
        }
        MutablePropertySources sources = new MutablePropertySources();
        sources.addLast(new MapPropertySource("environment", environment));
        new YamlPropertySourceLoader().load("application", new ClassPathResource("application.yaml")).forEach(sources::addLast);
        PropertySourcesPropertyResolver resolver = new PropertySourcesPropertyResolver(sources);

        assertThat(resolver.getProperty(REQUEST_PROPERTY)).isEqualTo(requestSize);
        assertThat(resolver.getProperty("common.max-query-response-size")).isEqualTo(responseSize);
        assertThat(resolver.getProperty(CODEC_PROPERTY)).as("no fixed codec limit is shipped").isNull();
    }

    private static JacksonJsonDecoder jsonDecoder(Map<String, Object> properties) {
        try (AnnotationConfigApplicationContext context = ContractHarness.codecContext()) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("test", properties));
            context.refresh();
            for (var reader : context.getBean(ServerCodecConfigurer.class).getReaders()) {
                if (reader instanceof DecoderHttpMessageReader<?> decoding) {
                    Decoder<?> decoder = decoding.getDecoder();
                    if (decoder instanceof JacksonJsonDecoder json) {
                        return json;
                    }
                }
            }
            throw new AssertionError("no JSON decoder");
        }
    }

    private static int decoderLimit(Map<String, Object> properties) {
        return jsonDecoder(properties).getMaxInMemorySize();
    }

    /** A JSON array of `mebibytes` strings of about 1 MiB each: one string alone would hit the JSON string limit. */
    private static Mono<DataBuffer> jsonBodyOfSize(int mebibytes) {
        String element = "\"" + "x".repeat(MEBIBYTE - 3) + "\"";
        String body = "[" + String.join(",", Collections.nCopies(mebibytes, element)) + "]";
        return Mono.fromSupplier(() -> DefaultDataBufferFactory.sharedInstance.wrap(body.getBytes(StandardCharsets.UTF_8)));
    }

    private static Mono<Object> decode(JacksonJsonDecoder decoder, int mebibytes) {
        return decoder.decodeToMono(jsonBodyOfSize(mebibytes).flux().transform(RequestSizeSettingsTest::inChunks),
                ResolvableType.forClass(List.class), MediaType.APPLICATION_JSON, Map.of());
    }

    private static Flux<DataBuffer> inChunks(Flux<DataBuffer> whole) {
        return whole.concatMap(buffer -> DataBufferUtils.readInputStream(() -> buffer.asInputStream(true),
                DefaultDataBufferFactory.sharedInstance, MEBIBYTE));
    }

    @Test
    void aBodyUnderTheRequestSizeIsDecodedAndOneOverItIsRefused() {
        JacksonJsonDecoder decoder = jsonDecoder(Map.of(REQUEST_PROPERTY, "30m"));

        assertThat((List<?>) decode(decoder, 25).block()).hasSize(25);
        assertThatThrownBy(() -> decode(decoder, 31).block()).isInstanceOf(DataBufferLimitException.class);
    }

    private static Mono<Void> filterQueryBody(String maxRequestSize, int bodyBytes) {
        CommonConfig config = new CommonConfig();
        config.setMaxQueryRequestSize(maxRequestSize);
        QueryExecuteHttpBodySizeFilter filter = new QueryExecuteHttpBodySizeFilter(new ConfigCenterForTest(), config);
        filter.init();
        MockServerWebExchange exchange = MockServerWebExchange.from(
                MockServerHttpRequest.post(NewUrl.QUERY_URL + "/execute").body("x".repeat(bodyBytes)));
        return filter.filter(exchange, filtered -> DataBufferUtils.join(filtered.getRequest().getBody())
                .doOnNext(DataBufferUtils::release)
                .then());
    }

    @ParameterizedTest(name = "{0} admits {1} bytes")
    @CsvSource({"1.5k,1536", "2k,2048", "100b,100"})
    void theCloudFilterReadsEverySizeTheSettingAccepts(String size, int limit) {
        filterQueryBody(size, limit).block();
        assertThatThrownBy(() -> filterQueryBody(size, limit + 1).block())
                .isInstanceOfSatisfying(BizException.class,
                        e -> assertThat(e.getError()).isEqualTo(BizError.EXCEED_QUERY_REQUEST_SIZE));
    }

    @Test
    void theCloudFilterAcceptsAPetabyteSize() {
        filterQueryBody("1p", 10).block();
    }

    @Test
    void theDecoderFollowsTheRequestSizeUnlessTheCodecPropertyIsSet() {
        assertThat(decoderLimit(Map.of())).isEqualTo(20 * MEBIBYTE);
        assertThat(decoderLimit(Map.of(REQUEST_PROPERTY, "30m"))).isEqualTo(30 * MEBIBYTE);
        assertThat(decoderLimit(Map.of(REQUEST_PROPERTY, "30m", CODEC_PROPERTY, "40MB"))).isEqualTo(40 * MEBIBYTE);
    }

    @Test
    void anUnreadableRequestSizeStopsTheStartAndNamesTheSetting() {
        assertThatThrownBy(() -> decoderLimit(Map.of(REQUEST_PROPERTY, "abc")))
                .rootCause().isInstanceOf(IllegalArgumentException.class).hasMessageContaining(REQUEST_SETTING);
    }
}
