package org.lowcoder.api.framework.configuration;

import tools.jackson.core.StreamReadConstraints;
import tools.jackson.core.json.JsonFactory;
import tools.jackson.databind.json.JsonMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.lowcoder.sdk.config.CommonConfig;
import org.lowcoder.api.framework.plugin.endpoint.ReloadableRouterFunctionMapping;
import org.lowcoder.api.query.view.LibraryQueryRequestFromJs;
import org.lowcoder.api.query.view.QueryExecutionRequest;
import org.lowcoder.sdk.util.JsonUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.i18n.LocaleContext;
import org.springframework.context.i18n.SimpleLocaleContext;
import org.springframework.http.codec.ServerCodecConfigurer;
import org.springframework.http.codec.json.JacksonJsonDecoder;
import org.springframework.http.codec.json.JacksonJsonEncoder;
import org.springframework.web.reactive.config.DelegatingWebFluxConfiguration;
import org.springframework.web.reactive.function.server.support.RouterFunctionMapping;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.i18n.LocaleContextResolver;

import java.util.List;
import java.util.Locale;

/**
 * The server's WebFlux configuration. Request bodies are buffered up to the request size and decoded with JsonUtils'
 * mapper; the query requests ({@link #QUERY_REQUEST_TYPES}) may also hold one string as long as that size.
 */
@Slf4j
@RequiredArgsConstructor
@Configuration
public class CustomWebFluxConfiguration extends DelegatingWebFluxConfiguration
{
	/** The request bodies that carry query parameters, and with them files uploaded as Base64 text. */
	public static final List<Class<?>> QUERY_REQUEST_TYPES = List.of(QueryExecutionRequest.class, LibraryQueryRequestFromJs.class);

	/** The property text that gives the request size; the codecs and the filters that bound request bodies read it. */
	public static final String MAX_REQUEST_SIZE_PROPERTY = "${spring.http.codecs.max-in-memory-size:${spring.codec.max-in-memory-size:${common.max-query-request-size:"
			+ CommonConfig.DEFAULT_MAX_QUERY_SIZE + "}}}";

	/**
	 * The most bytes of a request body, and so the longest string of a query request (never below JsonUtils' limit). The
	 * codec properties of Spring win when set; otherwise the request size setting.
	 */
	@Value(MAX_REQUEST_SIZE_PROPERTY)
	private String codecMaxInMemorySize = CommonConfig.DEFAULT_MAX_QUERY_SIZE;

	@Bean
	public JsonMapper objectMapper() {
		return JsonUtils.getObjectMapper();
	}

	@Override
	protected RouterFunctionMapping createRouterFunctionMapping() 
	{
		return new ReloadableRouterFunctionMapping();
	}


	@Override
	protected void configureHttpMessageCodecs(ServerCodecConfigurer configurer) {
		int maxRequestBytes = CommonConfig.bufferLimitBytes(CommonConfig.MAX_REQUEST_SIZE_SETTING, codecMaxInMemorySize);
		JsonMapper queryRequestMapper = queryRequestMapper(maxRequestBytes);
		JacksonJsonDecoder decoder = new JacksonJsonDecoder(objectMapper());
		QUERY_REQUEST_TYPES.forEach(type -> decoder.registerMappersForType(type,
				mappers -> decoder.getDecodableMimeTypes().forEach(mimeType -> mappers.put(mimeType, queryRequestMapper))));
		log.info("request bodies are decoded up to {} bytes; a string of a query request up to {} characters", maxRequestBytes,
				queryRequestMapper.tokenStreamFactory().streamReadConstraints().getMaxStringLength());
		configurer.defaultCodecs()
				.maxInMemorySize(maxRequestBytes);
		configurer.defaultCodecs()
				.jacksonJsonDecoder(decoder);
		configurer.defaultCodecs()
				.jacksonJsonEncoder(new JacksonJsonEncoder(objectMapper()));
	}

	/**
	 * JsonUtils' mapper whose strings may be as long as a request body may be, and never shorter than JsonUtils allows.
	 * Every other setting, the other read limits included, is JsonUtils'. Limit: it covers decoding only; JSON text the
	 * application parses later with JsonUtils keeps JsonUtils' string limit.
	 */
	private static JsonMapper queryRequestMapper(int maxRequestBytes) {
		JsonMapper source = JsonUtils.getObjectMapper();
		JsonFactory factory = (JsonFactory) source.tokenStreamFactory();
		StreamReadConstraints constraints = factory.streamReadConstraints();
		StreamReadConstraints longerStrings = constraints.rebuild()
				.maxStringLength(Math.max(constraints.getMaxStringLength(), maxRequestBytes))
				.build();
		return new StreamFactoryReplacingBuilder(source, factory.rebuild().streamReadConstraints(longerStrings).build()).build();
	}

	/** Jackson 3 has no public setter for a mapper's stream factory: a builder subclass sets it on a copy of the state. */
	private static final class StreamFactoryReplacingBuilder extends JsonMapper.Builder {
		private StreamFactoryReplacingBuilder(JsonMapper source, JsonFactory factory) {
			super(new StateImpl(source.rebuild()));
			_streamFactory = factory;
		}
	}

	@Bean
	@Override
	public LocaleContextResolver localeContextResolver() {
		return new LocaleContextResolver() {
			@Override
			public LocaleContext resolveLocaleContext(ServerWebExchange exchange) {
				String defaultLocaleStr = "en_US";
				List<String> language = exchange.getRequest().getQueryParams().getOrDefault("lang", List.of(defaultLocaleStr));
				String localeStr = language.get(0);
				String[] parts = localeStr.split("_");
				if(parts.length == 2) {
					Locale locale = Locale.of(parts[0], parts[1]);
					return new SimpleLocaleContext(locale);
				} else {
					String safeLocaleStr = StringUtils.defaultIfBlank(parts[0], defaultLocaleStr);
					Locale locale = Locale.of(safeLocaleStr);
					return new SimpleLocaleContext(locale);
				}
			}

			@Override
			public void setLocaleContext(ServerWebExchange exchange, LocaleContext localeContext) {
				throw new UnsupportedOperationException("Cannot change HTTP accept header - use a different locale context resolution strategy");
			}
		};
	}

}
