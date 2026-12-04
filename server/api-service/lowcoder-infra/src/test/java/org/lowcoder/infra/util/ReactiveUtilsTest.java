package org.lowcoder.infra.util;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.util.function.Tuple2;
import reactor.util.function.Tuple3;
import reactor.util.function.Tuple4;
import reactor.util.function.Tuples;

/** {@link MonoUtils}, {@link TupleUtils} and {@link FluxHelper}. */
class ReactiveUtilsTest {

    @Test
    void emptyMonoIfEmptyListTurnsAnEmptyListIntoAnEmptyMonoAndKeepsOtherLists() {
        assertThat(MonoUtils.emptyMonoIfEmptyList(Mono.just(List.<String>of())).blockOptional()).isEmpty();
        assertThat(MonoUtils.emptyMonoIfEmptyList(Mono.just(List.of("a"))).block()).containsExactly("a");
        assertThat(MonoUtils.emptyMonoIfEmptyList(Mono.<List<String>>empty()).blockOptional()).isEmpty();
    }

    @Test
    void emptyIfNullWrapsAValueAndMapsNullToEmpty() {
        assertThat(MonoUtils.emptyIfNull("v").block()).isEqualTo("v");
        assertThat(MonoUtils.emptyIfNull(null).blockOptional()).isEmpty();
    }

    @Test
    void tupleMergeAddsTheLoneValueFirstOrLastForEveryArity() {
        Tuple2<String, String> t2 = Tuples.of("a", "b");
        Tuple3<String, String, String> t3 = Tuples.of("a", "b", "c");
        Tuple4<String, String, String, String> t4 = Tuples.of("a", "b", "c", "d");

        assertThat(TupleUtils.merge("u", t2).toArray()).containsExactly("u", "a", "b");
        assertThat(TupleUtils.merge(t2, "u").toArray()).containsExactly("a", "b", "u");
        assertThat(TupleUtils.merge("u", t3).toArray()).containsExactly("u", "a", "b", "c");
        assertThat(TupleUtils.merge(t3, "u").toArray()).containsExactly("a", "b", "c", "u");
        assertThat(TupleUtils.merge("u", t4).toArray()).containsExactly("u", "a", "b", "c", "d");
        assertThat(TupleUtils.merge(t4, "u").toArray()).containsExactly("a", "b", "c", "d", "u");
    }

    @Test
    void getAllPageByPageConcatenatesPagesUntilAnEmptyPageAndFetchesEachPageOnce() {
        List<Integer> fetchedPages = new ArrayList<>();
        FluxHelper.PageFetcher<String> fetcher = pageable -> {
            fetchedPages.add(pageable.getPageNumber());
            return switch (pageable.getPageNumber()) {
                case 0 -> Flux.just("a", "b");
                case 1 -> Flux.just("c");
                default -> Flux.empty();
            };
        };
        Pageable first = PageRequest.of(0, 2);

        List<String> all = FluxHelper.getAllPageByPage(fetcher, first).collectList().block();

        System.out.println("[ReactiveUtilsTest] items " + all + " pages fetched " + fetchedPages);
        assertThat(all).containsExactly("a", "b", "c");
        assertThat(fetchedPages).containsExactly(0, 1, 2);
    }

    @Test
    void getAllPageByPageOfAnEmptyFirstPageIsEmpty() {
        assertThat(FluxHelper.getAllPageByPage(p -> Flux.<String>empty(), PageRequest.of(0, 5)).collectList().block()).isEmpty();
    }

    /** The smallest list that stalled a bare cache (448 items completed), and a larger one. */
    private static final int FIRST_STALLING_LIST_SIZE = 449;
    private static final int LARGE_LIST_SIZE = 1000;
    private static final Duration LARGE_LIST_WAIT = Duration.ofSeconds(5);

    private static List<Integer> numbers(int count) {
        return IntStream.range(0, count).boxed().toList();
    }

    @Test
    void cacheCompletelyReadsTheSourceOnceForEverySubscriberAndKeepsItsOrder() {
        AtomicInteger subscriptions = new AtomicInteger();
        Flux<Integer> source = Flux.defer(() -> {
            subscriptions.incrementAndGet();
            return Flux.fromIterable(numbers(5));
        });
        Flux<Integer> cached = FluxHelper.cacheCompletely(source);

        List<Integer> first = cached.collectList().block();
        List<Integer> second = cached.collectList().block();

        System.out.println("[ReactiveUtilsTest] cacheCompletely items " + first + " " + second + " subscriptions " + subscriptions);
        assertThat(first).containsExactlyElementsOf(numbers(5));
        assertThat(second).containsExactlyElementsOf(numbers(5));
        assertThat(subscriptions.get()).isEqualTo(1);
    }

    @Test
    void cacheCompletelyPassesOnAnErrorOfTheSource() {
        Flux<Integer> source = Flux.concat(Flux.just(1, 2), Flux.error(new IllegalStateException("source failed")));

        assertThatThrownBy(() -> FluxHelper.cacheCompletely(source).collectList().block(LARGE_LIST_WAIT))
                .hasMessageContaining("source failed");
    }

    /**
     * Catches a cache that stops answering when an operator waits per item on a value collected from it: that stalled
     * a bare {@code cache()} at 449 items. Each of the two operators gets its own cached flux and its own collected
     * value, so a stall in one cannot be hidden by the other having completed first.
     */
    @ParameterizedTest(name = "filterWhen, {0} items")
    @ValueSource(ints = {FIRST_STALLING_LIST_SIZE, LARGE_LIST_SIZE})
    void cacheCompletelyDoesNotStallFilterWhenThatWaitsOnACollectOfItself(int count) {
        Flux<Integer> cached = FluxHelper.cacheCompletely(Flux.fromIterable(numbers(count)));
        Mono<Set<Integer>> collected = cached.collectList().<Set<Integer>>map(HashSet::new).cache();
        Flux<Integer> filtered = cached.filterWhen(item -> collected.map(set -> set.contains(item)));

        // a stall ends the wait with an IllegalStateException
        assertThat(filtered.collectList().block(LARGE_LIST_WAIT)).containsExactlyInAnyOrderElementsOf(numbers(count));
        System.out.println("[ReactiveUtilsTest] cacheCompletely with " + count + " items: filterWhen completed");
    }

    @ParameterizedTest(name = "flatMap(zip), {0} items")
    @ValueSource(ints = {FIRST_STALLING_LIST_SIZE, LARGE_LIST_SIZE})
    void cacheCompletelyDoesNotStallFlatMapThatZipsWithACollectOfItself(int count) {
        Flux<Integer> cached = FluxHelper.cacheCompletely(Flux.fromIterable(numbers(count)));
        Mono<Set<Integer>> collected = cached.collectList().<Set<Integer>>map(HashSet::new).cache();
        Flux<Integer> zipped = cached.flatMap(item -> Mono.zip(Mono.just(item), collected).map(tuple -> tuple.getT1()));

        assertThat(zipped.collectList().block(LARGE_LIST_WAIT)).containsExactlyInAnyOrderElementsOf(numbers(count));
        System.out.println("[ReactiveUtilsTest] cacheCompletely with " + count + " items: flatMap(zip) completed");
    }
}
