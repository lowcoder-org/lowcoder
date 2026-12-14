package org.lowcoder.api.framework.filter;

import static org.lowcoder.api.framework.filter.FilterOrder.SET_PASSWORD_CONTENT_TYPE;

import java.util.Set;

import jakarta.annotation.Nonnull;
import org.lowcoder.api.usermanagement.UserEndpoints;
import org.lowcoder.infra.constant.NewUrl;
import org.lowcoder.infra.constant.Url;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.InvalidMediaTypeException;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;

import reactor.core.publisher.Mono;

/**
 * Keeps the legacy {@code setPassword} request, the password as a query parameter with an empty body, working whatever
 * {@code Content-Type} the client declares. The route's body is optional ({@code @RequestBody(required = false)}), but WebFlux
 * refuses a declared content type that no reader accepts (for example {@code application/x-www-form-urlencoded}) with 415 while it
 * resolves the body, before the controller falls back to the query parameter. Before the body variant existed the route read no body at all,
 * so for a request of this route whose declared content type is not JSON this filter drops the {@code Content-Type} header: the
 * body is then not read, as before. Limits: only a POST of the set-password route is changed, and only its header (the body is not
 * touched); a JSON content type is left alone, so a JSON body is read as usual; a malformed content type is left to the
 * framework's own answer.
 */
@Component
public class SetPasswordContentTypeFilter implements WebFilter, Ordered {

    /** The set-password route under both URL prefixes. */
    private static final Set<String> SET_PASSWORD_PATHS = Set.of(Url.USER_URL + UserEndpoints.SET_PASSWORD_PATH,
            NewUrl.USER_URL + UserEndpoints.SET_PASSWORD_PATH);
    private static final String JSON_SUFFIX = "json";

    /** Whether {@code request} is a call of the set-password route. */
    public static boolean isSetPassword(ServerHttpRequest request) {
        return HttpMethod.POST.equals(request.getMethod()) && SET_PASSWORD_PATHS.contains(request.getURI().getPath());
    }

    @Nonnull
    @Override
    public Mono<Void> filter(@Nonnull ServerWebExchange exchange, @Nonnull WebFilterChain chain) {
        if (!isSetPassword(exchange.getRequest()) || isJsonOrAbsent(exchange.getRequest())) {
            return chain.filter(exchange);
        }
        return chain.filter(exchange.mutate().request(request -> request.headers(headers -> headers.remove(HttpHeaders.CONTENT_TYPE))).build());
    }

    private static boolean isJsonOrAbsent(ServerHttpRequest request) {
        MediaType contentType;
        try {
            contentType = request.getHeaders().getContentType();
        } catch (InvalidMediaTypeException e) {
            return true;
        }
        return contentType == null || MediaType.APPLICATION_JSON.isCompatibleWith(contentType) || JSON_SUFFIX.equals(contentType.getSubtypeSuffix());
    }

    @Override
    public int getOrder() {
        return SET_PASSWORD_CONTENT_TYPE.getOrder();
    }
}
