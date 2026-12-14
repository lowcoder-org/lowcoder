package org.lowcoder.api.framework.filter;

import java.util.concurrent.atomic.AtomicLong;

/**
 * A number of bytes that request bodies in flight may hold at once. A {@link Reservation} takes bytes from the budget
 * and gives back everything it took, once, when it is closed.
 *
 * <p>Limit: the budget counts the bytes it is told about; it does not see the memory the bytes occupy.
 */
final class RequestBytesBudget {

    private final long capacity;
    private final AtomicLong used = new AtomicLong();

    RequestBytesBudget(long capacity) {
        if (capacity < 1) {
            throw new IllegalArgumentException("the capacity of a budget is at least 1 byte: " + capacity);
        }
        this.capacity = capacity;
    }

    long capacity() {
        return capacity;
    }

    long used() {
        return used.get();
    }

    Reservation open() {
        return new Reservation();
    }

    /** What one request took. {@code take} and {@code close} are synchronized, so a close racing a take gives back exactly what was taken. */
    final class Reservation {

        private long taken;
        private boolean closed;

        /** Takes {@code bytes} if they fit in what is left; false, and nothing taken, if they do not or the reservation is closed. */
        synchronized boolean take(long bytes) {
            if (closed || bytes < 0) {
                return false;
            }
            long current;
            do {
                current = used.get();
                if (bytes > capacity - current) {
                    return false;
                }
            } while (!used.compareAndSet(current, current + bytes));
            taken += bytes;
            return true;
        }

        /** Gives back what this reservation took; later calls do nothing. */
        synchronized void close() {
            if (closed) {
                return;
            }
            closed = true;
            used.addAndGet(-taken);
            taken = 0;
        }
    }
}
