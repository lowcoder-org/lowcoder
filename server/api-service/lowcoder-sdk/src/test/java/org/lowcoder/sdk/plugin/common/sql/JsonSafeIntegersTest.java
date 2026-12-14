package org.lowcoder.sdk.plugin.common.sql;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.lowcoder.sdk.plugin.common.sql.JsonSafeIntegers.MAX_SAFE_INTEGER;
import static org.lowcoder.sdk.plugin.common.sql.JsonSafeIntegers.MIN_SAFE_INTEGER;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.node.JsonNodeFactory;

/** {@link JsonSafeIntegers}: which values become strings, which are returned as the instance they were. */
public class JsonSafeIntegersTest {

    private static final long FIRST_ABOVE = MAX_SAFE_INTEGER + 1;
    private static final long FIRST_BELOW = MIN_SAFE_INTEGER - 1;
    private static final String FIRST_ABOVE_TEXT = "9007199254740992";
    private static final BigInteger TWO_TO_64 = BigInteger.ONE.shiftLeft(64);
    private static final String TWO_TO_64_TEXT = "18446744073709551616";
    private static final String CONVERTED_NULL = "the conversion returned null";

    private static Object convert(Object value) {
        Object converted = JsonSafeIntegers.toJsonSafe(value);
        System.out.println("[JsonSafeIntegersTest] " + describe(value) + " -> " + describe(converted));
        return converted;
    }

    private static Object convertNonNull(Object value) {
        return Objects.requireNonNull(convert(value), CONVERTED_NULL);
    }

    private static String describe(Object value) {
        if (value == null) {
            return "null";
        }
        String text = value instanceof Object[] array ? Arrays.deepToString(array)
                : value instanceof long[] longs ? Arrays.toString(longs)
                : String.valueOf(value);
        return value.getClass().getSimpleName() + ":" + text;
    }

    private static void assertUnchanged(Object value) {
        assertSame(value, convert(value));
    }

    @Test
    public void theBoundsAreJavaScriptsSafeIntegers() {
        assertEquals(9007199254740991L, MAX_SAFE_INTEGER);
        assertEquals(-9007199254740991L, MIN_SAFE_INTEGER);
    }

    @Test
    public void aLongIsAStringOnlyBeyondTheRange() {
        assertEquals(MAX_SAFE_INTEGER, convert(MAX_SAFE_INTEGER));
        assertEquals(MIN_SAFE_INTEGER, convert(MIN_SAFE_INTEGER));
        assertEquals(FIRST_ABOVE_TEXT, convert(FIRST_ABOVE));
        assertEquals("-" + FIRST_ABOVE_TEXT, convert(FIRST_BELOW));
        assertEquals(Long.toString(Long.MAX_VALUE), convert(Long.MAX_VALUE));
        assertEquals(Long.toString(Long.MIN_VALUE), convert(Long.MIN_VALUE));
    }

    @Test
    public void aBigIntegerIsAStringOnlyBeyondTheRange() {
        assertEquals(TWO_TO_64_TEXT, convert(TWO_TO_64));
        assertEquals("-" + TWO_TO_64_TEXT, convert(TWO_TO_64.negate()));
        assertUnchanged(BigInteger.TEN);
        assertUnchanged(BigInteger.valueOf(MAX_SAFE_INTEGER));
        assertUnchanged(BigInteger.valueOf(MIN_SAFE_INTEGER));
    }

    @Test
    public void aWholeBigDecimalBeyondTheRangeIsPlainDigits() {
        assertEquals(FIRST_ABOVE_TEXT, convert(new BigDecimal(FIRST_ABOVE_TEXT)));
        assertEquals(FIRST_ABOVE_TEXT, convert(new BigDecimal(FIRST_ABOVE_TEXT + ".000")));
        assertEquals("100000000000000000000", convert(new BigDecimal("1E+20")));
        assertEquals("-12345678901234567890", convert(new BigDecimal("-12345678901234567890.00")));
    }

    @Test
    public void otherBigDecimalsAreTheSameInstance() {
        for (String text : new String[] {"5.00", "1E+3", "12345678901234567890.5", "-12345678901234567890.5", "0.000",
                "9007199254740991", "-9007199254740991.0"}) {
            assertUnchanged(new BigDecimal(text));
        }
    }

    @Test
    public void floatingPointSmallTypesTextAndDocumentsAreUnchanged() {
        assertUnchanged(1.0E20);
        assertUnchanged(1.0E20f);
        assertUnchanged(Integer.MAX_VALUE);
        assertUnchanged((short) 7);
        assertUnchanged((byte) 7);
        assertUnchanged(Boolean.TRUE);
        assertUnchanged("9223372036854775808");
        assertUnchanged(JsonNodeFactory.instance.numberNode(new BigInteger("9223372036854775808")));
        assertNull(convert(null));
    }

    @Test
    public void anArrayWithAnUnsafeElementIsCopied() {
        Long[] longs = {FIRST_ABOVE, 42L, null};

        Object[] converted = (Object[]) convertNonNull(longs);

        assertArrayEquals(new Object[] {FIRST_ABOVE_TEXT, 42L, null}, converted);
        assertEquals(Object[].class, converted.getClass());
        assertEquals(Long.valueOf(FIRST_ABOVE), longs[0], "the given array is not changed");
        assertArrayEquals(new Object[] {FIRST_ABOVE_TEXT, 42L}, (Object[]) convertNonNull(new long[] {FIRST_ABOVE, 42L}));
        assertArrayEquals(new Object[] {1L, "-" + FIRST_ABOVE_TEXT}, (Object[]) convertNonNull(new long[] {1L, FIRST_BELOW}));
    }

    @Test
    public void nestedListsAreConvertedAndOnlyTheChangedLevelsCopied() {
        assertEquals(List.of(List.of(TWO_TO_64_TEXT)), convert(List.of(List.of(TWO_TO_64))));

        List<Integer> safe = List.of(1);
        List<Object> unsafe = List.of(TWO_TO_64);
        List<Object> outer = new ArrayList<>(List.of(safe, unsafe));

        List<?> converted = (List<?>) convertNonNull(outer);

        assertNotSame(outer, converted);
        assertSame(safe, converted.get(0), "the level without an unsafe element is not copied");
        assertEquals(List.of(TWO_TO_64_TEXT), converted.get(1));
        assertSame(unsafe, outer.get(1), "the given list is not changed");
    }

    @Test
    public void arraysAndListsWithoutAnUnsafeElementKeepTheirInstance() {
        assertUnchanged(new Integer[] {1, null, 3});
        assertUnchanged(new String[] {"a", "b"});
        assertUnchanged(new BigDecimal[] {new BigDecimal("1.50")});
        assertUnchanged(new Long[] {1L, MAX_SAFE_INTEGER});
        assertUnchanged(new long[] {1L, MIN_SAFE_INTEGER});
        assertUnchanged(new int[] {Integer.MAX_VALUE});
        assertUnchanged(new byte[] {1, 2});
        assertUnchanged(List.of("a", "b"));
        assertUnchanged(List.of(List.of(1L), List.of("b")));
    }
}
