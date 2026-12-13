package org.lowcoder.domain.plugin.client;

import org.springframework.core.codec.Hints;
import org.springframework.http.ReactiveHttpOutputMessage;
import org.springframework.http.codec.HttpMessageWriter;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.web.reactive.function.BodyInserter;
import org.springframework.web.reactive.function.BodyInserters;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Request bodies that carry credentials (datasource configs, registry credentials) are sent through here. */
public final class PayloadLogging {

    private PayloadLogging() {
    }

    /**
     * {@code BodyInserters.fromValue(body)} with Spring's logging of the encoded value suppressed: the JSON encoder formats the
     * whole value it is handed (the datasource config, with its credentials) into a DEBUG line, on a successful send too. The
     * value is still encoded by the same codec, in the same way and on the same thread. Limit: only the encoder's own value line is
     * suppressed; the {@code ExchangeFunctions} DEBUG lines (method, address, status) are not.
     */
    public static BodyInserter<Object, ReactiveHttpOutputMessage> withoutPayloadLogging(Object body) {
        BodyInserter<Object, ReactiveHttpOutputMessage> inserter = BodyInserters.fromValue(body);
        return (outputMessage, context) -> inserter.insert(outputMessage, new BodyInserter.Context() {
            @Override
            public List<HttpMessageWriter<?>> messageWriters() {
                return context.messageWriters();
            }

            @Override
            public Optional<ServerHttpRequest> serverRequest() {
                return context.serverRequest();
            }

            @Override
            public Map<String, Object> hints() {
                Map<String, Object> hints = new HashMap<>(context.hints());
                hints.put(Hints.SUPPRESS_LOGGING_HINT, Boolean.TRUE);
                return hints;
            }
        });
    }
}
