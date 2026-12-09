package org.lowcoder.api.framework.filter;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;
import org.lowcoder.api.framework.filter.RequestBytesBudget.Reservation;

/** {@link RequestBytesBudget}: a capacity that reservations take bytes from and give back once. */
class RequestBytesBudgetTest {

    private static final long CAPACITY = 1000;
    private static final int THREADS = 32;
    private static final int OPERATIONS_PER_THREAD = 10_000;
    private static final long TIMEOUT_SECONDS = 60;

    private static void print(String what, RequestBytesBudget budget) {
        System.out.println("[RequestBytesBudgetTest] " + what + ": used " + budget.used() + " of " + budget.capacity());
    }

    @Test
    void takeWithinCapacitySucceedsAndBeyondIsRefusedWithoutChange() {
        RequestBytesBudget budget = new RequestBytesBudget(CAPACITY);
        Reservation reservation = budget.open();

        assertThat(reservation.take(600)).isTrue();
        print("took 600", budget);
        assertThat(reservation.take(401)).as("one byte more than is left").isFalse();
        print("refused 401", budget);
        assertThat(budget.used()).isEqualTo(600);
        assertThat(reservation.take(400)).as("exactly what is left").isTrue();
        print("took 400", budget);
        assertThat(budget.used()).isEqualTo(CAPACITY);
        assertThat(reservation.take(1)).isFalse();
    }

    @Test
    void takeNearLongMaxValueIsRefusedWithoutOverflow() {
        RequestBytesBudget budget = new RequestBytesBudget(CAPACITY);
        Reservation reservation = budget.open();
        assertThat(reservation.take(900)).isTrue();

        assertThat(reservation.take(Long.MAX_VALUE)).isFalse();
        assertThat(reservation.take(Long.MAX_VALUE - 899)).as("would overflow used + bytes").isFalse();
        print("refused near Long.MAX_VALUE", budget);
        assertThat(budget.used()).isEqualTo(900);
    }

    @Test
    void closeGivesBackEverythingTheReservationTookAndOnlyThat() {
        RequestBytesBudget budget = new RequestBytesBudget(CAPACITY);
        Reservation first = budget.open();
        Reservation second = budget.open();
        assertThat(first.take(300)).isTrue();
        assertThat(first.take(200)).isTrue();
        assertThat(second.take(100)).isTrue();
        print("two reservations", budget);

        first.close();
        print("first closed", budget);
        assertThat(budget.used()).isEqualTo(100);
        second.close();
        print("second closed", budget);
        assertThat(budget.used()).isZero();
    }

    @Test
    void aSecondCloseAndATakeAfterCloseDoNothing() {
        RequestBytesBudget budget = new RequestBytesBudget(CAPACITY);
        Reservation other = budget.open();
        assertThat(other.take(100)).isTrue();
        Reservation reservation = budget.open();
        assertThat(reservation.take(300)).isTrue();

        reservation.close();
        reservation.close();
        print("closed twice", budget);
        assertThat(budget.used()).as("the other reservation keeps its bytes").isEqualTo(100);
        assertThat(reservation.take(10)).as("a take after close").isFalse();
        print("take after close", budget);
        assertThat(budget.used()).isEqualTo(100);
    }

    @Test
    void manyThreadsNeverExceedTheCapacityAndEndAtZero() throws Exception {
        RequestBytesBudget budget = new RequestBytesBudget(CAPACITY);
        AtomicLong highest = new AtomicLong();
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        try {
            List<Future<?>> futures = new ArrayList<>();
            for (int thread = 0; thread < THREADS; thread++) {
                futures.add(pool.submit(() -> {
                    ThreadLocalRandom random = ThreadLocalRandom.current();
                    Reservation reservation = budget.open();
                    for (int i = 0; i < OPERATIONS_PER_THREAD; i++) {
                        if (random.nextInt(4) == 0) {
                            reservation.close();
                            reservation = budget.open();
                        } else {
                            reservation.take(1L + random.nextInt((int) CAPACITY / 4));
                        }
                        long used = budget.used();
                        highest.accumulateAndGet(used, Math::max);
                        assertThat(used).isBetween(0L, CAPACITY);
                    }
                    reservation.close();
                }));
            }
            for (Future<?> future : futures) {
                future.get(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }
        System.out.println("[RequestBytesBudgetTest] " + THREADS + " threads x " + OPERATIONS_PER_THREAD + ": highest used " + highest.get()
                + " of " + CAPACITY + ", final used " + budget.used());
        assertThat(highest.get()).isLessThanOrEqualTo(CAPACITY);
        assertThat(budget.used()).isZero();
    }
}
