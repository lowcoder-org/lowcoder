package org.lowcoder.plugin.es;

import java.io.Closeable;
import java.io.IOException;

import jakarta.validation.constraints.NotNull;

import org.elasticsearch.client.Request;
import org.elasticsearch.client.Response;
import org.elasticsearch.client.ResponseException;
import org.elasticsearch.client.ResponseListener;
import org.elasticsearch.client.RestClient;

import com.google.common.base.Preconditions;

import lombok.extern.slf4j.Slf4j;
import reactor.core.publisher.Mono;

/**
 * adapt restClient's callback to reactor mono
 */
@Slf4j
public record ReactorRestClientAdaptor(@NotNull RestClient restClient) implements Closeable {

    // An ES exception message names the host, the request URI (with the stored path prefix) and the response body:
    // the log carries only the exception class and, when there is a response, its status code.
    private static final String REQUEST_ERROR_LOG = "request es error. error={} status={}";
    private static final String NO_STATUS = "none";

    public ReactorRestClientAdaptor(@NotNull RestClient restClient) {
        Preconditions.checkArgument(restClient != null);
        this.restClient = restClient;
    }

    public Mono<Response> request(Request request) {
        return Mono.create(sink -> restClient.performRequestAsync(request, new ResponseListener() {
            @Override
            public void onSuccess(Response response) {
                sink.success(response);
            }

            @Override
            public void onFailure(Exception exception) {
                log.error(REQUEST_ERROR_LOG, exception.getClass().getName(), statusOf(exception));
                sink.error(exception);
            }
        }));
    }

    private static String statusOf(Exception exception) {
        if (exception instanceof ResponseException responseException) {
            return String.valueOf(responseException.getResponse().getStatusLine().getStatusCode());
        }
        return NO_STATUS;
    }

    @Override
    public void close() throws IOException {
        this.restClient.close();
    }
}
