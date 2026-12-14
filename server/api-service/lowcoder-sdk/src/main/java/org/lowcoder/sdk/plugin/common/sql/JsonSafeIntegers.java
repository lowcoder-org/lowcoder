package org.lowcoder.sdk.plugin.common.sql;

import org.jetbrains.annotations.Nullable;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.List;

/**
 * Keeps whole numbers of a SQL result exact in the browser: a JavaScript number is an IEEE double, so
 * {@code JSON.parse} rounds an integer beyond ±{@value #MAX_SAFE_INTEGER}. Such a value is handed on as a string of
 * plain decimal digits (a leading {@code -} when negative), so it is written as a JSON string. The JSON type of a
 * column therefore depends on the size of each value.
 * <ul>
 * <li>{@code Long} and {@code BigInteger} outside the range become strings; {@code Integer}, {@code Short} and
 * {@code Byte} are always inside it.</li>
 * <li>A {@code BigDecimal} without a fractional part ({@code 5.00}, {@code 5E+3}) outside the range becomes a string
 * without exponent and fraction. Inside the range, and with a fractional part, it is returned unchanged.</li>
 * <li>{@code Float} and {@code Double} are unchanged: the browser holds them exactly as written.</li>
 * <li>Object arrays, {@code long[]} and lists are converted element by element, recursively. The given instance is
 * returned unless an element changes; only then is a copy made ({@code Object[]} for an array, {@code ArrayList}
 * for a list).</li>
 * <li>Everything else is unchanged.</li>
 * </ul>
 * Not covered: numbers inside a JSON document (a PostgreSQL {@code json} or {@code jsonb} value), fractional decimals
 * beyond a double's precision, and the results of plugins that do not read through the SQL result parsers (Mongo, REST,
 * the node-service plugins).
 */
public final class JsonSafeIntegers {

    /** JavaScript's {@code Number.MAX_SAFE_INTEGER}. */
    public static final long MAX_SAFE_INTEGER = 9_007_199_254_740_991L;
    public static final long MIN_SAFE_INTEGER = -MAX_SAFE_INTEGER;

    private static final BigInteger MAX_SAFE_BIG_INTEGER = BigInteger.valueOf(MAX_SAFE_INTEGER);
    private static final BigInteger MIN_SAFE_BIG_INTEGER = BigInteger.valueOf(MIN_SAFE_INTEGER);
    private static final BigDecimal MAX_SAFE_BIG_DECIMAL = BigDecimal.valueOf(MAX_SAFE_INTEGER);
    private static final BigDecimal MIN_SAFE_BIG_DECIMAL = BigDecimal.valueOf(MIN_SAFE_INTEGER);

    private JsonSafeIntegers() {
    }

    /** {@code value}, with every whole number a browser would round replaced by its decimal digits. */
    @Nullable
    public static Object toJsonSafe(@Nullable Object value) {
        if (value instanceof Long longValue) {
            return longValue > MAX_SAFE_INTEGER || longValue < MIN_SAFE_INTEGER ? Long.toString(longValue) : value;
        }
        if (value instanceof BigInteger bigInteger) {
            return bigInteger.compareTo(MAX_SAFE_BIG_INTEGER) > 0 || bigInteger.compareTo(MIN_SAFE_BIG_INTEGER) < 0
                    ? bigInteger.toString()
                    : value;
        }
        if (value instanceof BigDecimal bigDecimal) {
            return isUnsafeWholeNumber(bigDecimal) ? bigDecimal.toBigIntegerExact().toString() : value;
        }
        if (value instanceof Object[] array) {
            return convertArray(array);
        }
        if (value instanceof long[] array) {
            return convertLongArray(array);
        }
        if (value instanceof List<?> list) {
            return convertList(list);
        }
        return value;
    }

    private static boolean isUnsafeWholeNumber(BigDecimal value) {
        if (value.compareTo(MAX_SAFE_BIG_DECIMAL) <= 0 && value.compareTo(MIN_SAFE_BIG_DECIMAL) >= 0) {
            return false;
        }
        // outside the range, so not zero: no fractional part when nothing but zeros follows the decimal point
        return value.stripTrailingZeros().scale() <= 0;
    }

    private static Object convertArray(Object[] array) {
        Object[] copy = null;
        for (int i = 0; i < array.length; i++) {
            Object converted = toJsonSafe(array[i]);
            if (converted != array[i]) {
                if (copy == null) {
                    // an Object[], since the array's own element type cannot hold a String
                    copy = new Object[array.length];
                    System.arraycopy(array, 0, copy, 0, array.length);
                }
                copy[i] = converted;
            }
        }
        return copy == null ? array : copy;
    }

    private static Object convertLongArray(long[] array) {
        for (long element : array) {
            if (element > MAX_SAFE_INTEGER || element < MIN_SAFE_INTEGER) {
                Object[] copy = new Object[array.length];
                for (int i = 0; i < array.length; i++) {
                    copy[i] = toJsonSafe(array[i]);
                }
                return copy;
            }
        }
        return array;
    }

    private static Object convertList(List<?> list) {
        List<Object> copy = null;
        for (int i = 0; i < list.size(); i++) {
            Object element = list.get(i);
            Object converted = toJsonSafe(element);
            if (converted != element) {
                if (copy == null) {
                    copy = new ArrayList<>(list);
                }
                copy.set(i, converted);
            }
        }
        return copy == null ? list : copy;
    }
}
