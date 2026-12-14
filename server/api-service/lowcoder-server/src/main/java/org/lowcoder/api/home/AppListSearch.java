package org.lowcoder.api.home;

import java.util.regex.Pattern;

import jakarta.annotation.Nullable;

import org.apache.commons.lang3.Strings;

/**
 * The search rule of an application list that shows titles: the name, or a plain title, contains the text, ignoring case. A
 * title is plain when it is not blank and holds no {@code {{ }}} expression; the list shows the name instead of any other.
 * It is the client's rule ({@code appListLabel.ts}).
 */
final class AppListSearch {

    /** An expression as the client recognizes one ({@code isDynamicSegment} of lowcoder-core). */
    private static final Pattern EXPRESSION = Pattern.compile("\\{\\{[\\s\\S]*?\\}\\}");

    private AppListSearch() {
    }

    static boolean matches(String name, @Nullable String title, String query) {
        return Strings.CI.contains(name, query) || isPlainTitle(title) && Strings.CI.contains(title.strip(), query);
    }

    /** What a list shows for an application: the plain title, else the name (the client's {@code appListLabel}). */
    static String label(String name, @Nullable String title) {
        return isPlainTitle(title) ? title.strip() : name;
    }

    private static boolean isPlainTitle(@Nullable String title) {
        return title != null && !title.isBlank() && !EXPRESSION.matcher(title).find();
    }
}
