package org.lowcoder.sdk.contract;

import java.lang.ref.WeakReference;

/**
 * Answers "was this object garbage collected?" for tests that look for a retained request body. Every answer is backed
 * by a control: an object of the same size that nothing references. While the control is alive after the last attempt,
 * the garbage collector has not processed weak references and the probe throws instead of reporting a leak or a pass.
 *
 * <p>Limits: a request to {@link System#gc()} is a hint; this probe relies on HotSpot honouring it (the default
 * collectors do, unless {@code -XX:+DisableExplicitGC} is set, which makes the probe throw as inconclusive).
 */
public final class CollectionProbe {

    /** Collections requested before the answer is given up. */
    public static final int GC_ATTEMPTS = 10;
    /** Pause between two requested collections. */
    public static final long GC_INTERVAL_MILLIS = 200;

    private CollectionProbe() {
    }

    /** A weak reference to an array of {@code length} bytes that nothing else references. */
    public static WeakReference<byte[]> unreferencedControl(int length) {
        return new WeakReference<>(new byte[length]);
    }

    /**
     * Requests up to {@link #GC_ATTEMPTS} collections, {@link #GC_INTERVAL_MILLIS} apart, until {@code subject} is
     * cleared (a thread that just finished the request may still hold it for a moment, so the first collection that
     * clears the control is not taken as the answer).
     *
     * @return true when {@code subject} was collected; false when it is still reachable although {@code control} was
     *         collected after all attempts, i.e. the garbage collector did process weak references and the subject was retained
     * @throws AssertionError when neither was collected within the attempts (inconclusive)
     */
    public static boolean awaitCollected(WeakReference<?> subject, WeakReference<?> control) throws InterruptedException {
        for (int attempt = 1; attempt <= GC_ATTEMPTS; attempt++) {
            System.gc();
            if (subject.get() == null) {
                System.out.println("[CollectionProbe] subject collected after " + attempt + " attempt(s)");
                return true;
            }
            Thread.sleep(GC_INTERVAL_MILLIS);
        }
        if (control.get() == null) {
            System.out.println("[CollectionProbe] control collected, subject still reachable after " + GC_ATTEMPTS + " attempts");
            return false;
        }
        throw new AssertionError("inconclusive: weak references were not processed, the control survived " + GC_ATTEMPTS + " collections");
    }
}
