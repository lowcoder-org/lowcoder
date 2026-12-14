package org.lowcoder.api.home;

import java.text.Normalizer;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import jakarta.annotation.Nullable;

import org.apache.commons.lang3.StringUtils;
import org.lowcoder.api.application.view.ApplicationInfoView;
import org.lowcoder.domain.application.model.ApplicationType;

/**
 * The sort of the home and folder lists, which the server applies to the whole list before it cuts a page (#887). The key
 * is the value the client's column shows. Elements with equal keys keep the list's default order (last view time newest
 * first, then name by code point) and then the id, in both directions, so the order is total.
 *
 * <p>Text is compared without regard to case or accents, with runs of ASCII digits by their value, and with spaces before
 * symbols before digits before letters ({@link #compareText}). That is the client's {@code compareAppListLabels} for
 * ordinary names, not for every text: symbols order here by code point, {@code ß} is not {@code ss}, non-ASCII digits
 * order by code point, and no locale tailoring applies.
 */
public record AppListSort(Column column, Order order) {

    public static final String SORT_BY_PARAMETER = "sortBy";
    public static final String SORT_ORDER_PARAMETER = "sortOrder";

    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");

    public enum Column {
        NAME("name"), TYPE("type"), CREATOR("creator"), DESCRIPTION("description"), LAST_MODIFY_TIME("lastModifyTime");

        private final String parameter;

        Column(String parameter) {
            this.parameter = parameter;
        }

        public String parameter() {
            return parameter;
        }

        @Nullable
        public static Column fromParameter(String parameter) {
            return Arrays.stream(values()).filter(column -> column.parameter.equals(parameter)).findFirst().orElse(null);
        }
    }

    public enum Order {
        ASC("asc"), DESC("desc");

        private final String parameter;

        Order(String parameter) {
            this.parameter = parameter;
        }

        public String parameter() {
            return parameter;
        }

        @Nullable
        public static Order fromParameter(String parameter) {
            return Arrays.stream(values()).filter(order -> order.parameter.equals(parameter)).findFirst().orElse(null);
        }
    }

    /** {@code <parameter>=<value>} for the first of the two request parameters that holds an unknown value, else null. */
    @Nullable
    static String invalidParameter(@Nullable String sortBy, @Nullable String sortOrder) {
        if (StringUtils.isNotBlank(sortBy) && Column.fromParameter(sortBy) == null) {
            return SORT_BY_PARAMETER + "=" + sortBy;
        }
        if (StringUtils.isNotBlank(sortOrder) && Order.fromParameter(sortOrder) == null) {
            return SORT_ORDER_PARAMETER + "=" + sortOrder;
        }
        return null;
    }

    /** The requested sort, or null without a column. Call only with parameters {@link #invalidParameter} accepts. */
    @Nullable
    static AppListSort of(@Nullable String sortBy, @Nullable String sortOrder) {
        if (StringUtils.isBlank(sortBy)) {
            return null;
        }
        return new AppListSort(Column.fromParameter(sortBy), StringUtils.isBlank(sortOrder) ? Order.ASC : Order.fromParameter(sortOrder));
    }

    /** A new list of the {@link ApplicationInfoView}s and {@link FolderInfoView}s in this order. */
    List<Object> sorted(List<?> elements) {
        Comparator<Keyed> byKey = Comparator.comparing(Keyed::text, AppListSort::compareFolded).thenComparingLong(Keyed::number);
        Comparator<Keyed> comparator = (order == Order.DESC ? byKey.reversed() : byKey)
                .thenComparing(Comparator.comparingLong(Keyed::lastViewTime).reversed())
                .thenComparing(Keyed::name)
                .thenComparing(Keyed::id);
        // each key is computed once, not at every comparison
        return elements.stream()
                .map(this::keyed)
                .sorted(comparator)
                .map(Keyed::element)
                .toList();
    }

    /** An element with its sort key ({@code text} or {@code number}, the other one neutral) and its tie-breaks. */
    private record Keyed(Object element, String text, long number, long lastViewTime, String name, String id) {
    }

    private Keyed keyed(Object element) {
        if (element instanceof ApplicationInfoView application) {
            String text = switch (column) {
                case NAME -> AppListSearch.label(application.getName(), application.getTitle());
                case CREATOR -> application.getCreateBy();
                case DESCRIPTION -> application.getDescription();
                case TYPE, LAST_MODIFY_TIME -> null;
            };
            long number = switch (column) {
                case TYPE -> application.getApplicationType();
                case LAST_MODIFY_TIME -> application.getLastModifyTime();
                case NAME, CREATOR, DESCRIPTION -> 0;
            };
            return new Keyed(element, fold(text), number, application.getLastViewTime(), application.getName(), application.getApplicationId());
        }
        if (element instanceof FolderInfoView folder) {
            String text = switch (column) {
                case NAME -> folder.getName();
                case CREATOR -> folder.getCreateBy();
                // the list shows no description for a folder
                case DESCRIPTION, TYPE, LAST_MODIFY_TIME -> null;
            };
            long number = switch (column) {
                case TYPE -> ApplicationType.FOLDER.getValue();
                // the list shows a folder's creation time in the "last modified" column
                case LAST_MODIFY_TIME -> folder.getCreateAt() == null ? 0 : folder.getCreateAt();
                case NAME, CREATOR, DESCRIPTION -> 0;
            };
            return new Keyed(element, fold(text), number, folder.getLastViewTime(), folder.getName(), folder.getFolderId());
        }
        throw new IllegalStateException("not an element of an application list: " + element.getClass().getName());
    }

    /** The server's form of the client's {@code localeCompare} with {@code sensitivity: "base", numeric: true}. */
    static int compareText(String a, String b) {
        return compareFolded(fold(a), fold(b));
    }

    /** Without case and accents; null as the empty text. */
    private static String fold(@Nullable String text) {
        if (text == null) {
            return "";
        }
        return COMBINING_MARKS.matcher(Normalizer.normalize(text, Normalizer.Form.NFD)).replaceAll("").toLowerCase(Locale.ROOT);
    }

    private static int compareFolded(String a, String b) {
        int i = 0;
        int j = 0;
        while (i < a.length() && j < b.length()) {
            int first = a.codePointAt(i);
            int second = b.codePointAt(j);
            if (isAsciiDigit(first) && isAsciiDigit(second)) {
                int endA = digitRunEnd(a, i);
                int endB = digitRunEnd(b, j);
                int result = compareNumbers(a.substring(i, endA), b.substring(j, endB));
                if (result != 0) {
                    return result;
                }
                i = endA;
                j = endB;
                continue;
            }
            int result = Integer.compare(characterClass(first), characterClass(second));
            if (result == 0) {
                result = Integer.compare(first, second);
            }
            if (result != 0) {
                return result;
            }
            i += Character.charCount(first);
            j += Character.charCount(second);
        }
        return Boolean.compare(i < a.length(), j < b.length());
    }

    private static boolean isAsciiDigit(int codePoint) {
        return codePoint >= '0' && codePoint <= '9';
    }

    private static int digitRunEnd(String text, int start) {
        int end = start;
        while (end < text.length() && isAsciiDigit(text.charAt(end))) {
            end++;
        }
        return end;
    }

    /** Two runs of digits by their value, of any length. */
    private static int compareNumbers(String a, String b) {
        String first = StringUtils.stripStart(a, "0");
        String second = StringUtils.stripStart(b, "0");
        int result = Integer.compare(first.length(), second.length());
        return result != 0 ? result : first.compareTo(second);
    }

    /** Spaces, then symbols and punctuation, then digits, then letters. */
    private static int characterClass(int codePoint) {
        if (Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint)) {
            return 0;
        }
        if (Character.isDigit(codePoint)) {
            return 2;
        }
        return Character.isLetter(codePoint) ? 3 : 1;
    }
}
