import java.lang.management.ManagementFactory;

/**
 * Stand-in for lowcoder-api-service.jar in heap-test.sh: prints the heap ceiling the JVM ended up with and the
 * arguments it was started with, each line prefixed with HEAP_PROBE.
 */
public final class HeapProbe {
    private static final String PREFIX = "HEAP_PROBE";

    private HeapProbe() {
    }

    public static void main(String[] args) {
        System.out.println(PREFIX + " maxMemory=" + Runtime.getRuntime().maxMemory());
        for (String argument : ManagementFactory.getRuntimeMXBean().getInputArguments()) {
            System.out.println(PREFIX + " arg=" + argument);
        }
    }
}
