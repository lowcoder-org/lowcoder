package org.lowcoder.infra.util;

import java.util.function.Function;

import org.jetbrains.annotations.NotNull;
import org.springframework.data.domain.Pageable;
import org.springframework.web.bind.annotation.RequestParam;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

public class FluxHelper {

    public static <T> Flux<T> getAllPageByPage(PageFetcher<T> pageFetcher, Pageable first) {
        Flux<T> currentFluxPage = pageFetcher.fetch(first).cache();
        return currentFluxPage.hasElements()
                .flatMapMany(hasElement -> {
                    if (hasElement) {
                        return currentFluxPage.concatWith(getAllPageByPage(pageFetcher, first.next()));
                    }
                    return currentFluxPage;
                });
    }

    /**
     * The items of {@code source}, read once and replayed to every subscriber after the whole source was read.
     *
     * <p>A bare {@code source.cache()} stops answering at 449 items when an operator that waits per item
     * ({@code filterWhen}, {@code flatMap}) waits on a value collected from the same cache. Here every subscriber, the
     * first included, gets items only after the source completed, so such an operator cannot stall it.
     *
     * <p>Limits: the whole list is held in memory, as {@code cache()} already does; a source that never completes never
     * emits; an error after some items reaches the subscribers without those items; a cache that is created elsewhere and
     * passed in is not helped.
     */
    public static <T> Flux<T> cacheCompletely(Flux<T> source) {
        return source.cache()
                .collectList()
                .flatMapIterable(Function.identity());
    }

    public interface PageFetcher<T> {

        Flux<T> fetch(Pageable pageable);
    }
}
