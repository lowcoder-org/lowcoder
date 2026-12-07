package org.lowcoder.api.home;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

/** The search rule of the lists that show titles; the plain-title cases are those of the client's {@code appListLabel}. */
class AppListSearchTest {

    private static boolean matches(String name, String title, String query) {
        boolean matched = AppListSearch.matches(name, title, query);
        System.out.println("[AppListSearchTest] name=" + name + " title=" + title + " query=" + query + " -> " + matched);
        return matched;
    }

    @Test
    void theNameMatchesAsBefore_ignoringCase() {
        assertThat(matches("Alpha tool", null, "alpha")).isTrue();
        assertThat(matches("Alpha tool", "Sales", "TOOL")).isTrue();
        assertThat(matches("Alpha tool", "Sales", "beta")).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"Plain title", "  Plain title  ", "{Plain title}", "{{Plain title"})
    void aPlainTitleMatches_ignoringCase(String title) {
        assertThat(matches("internal", title, "plain TITLE")).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"{{ \"Hidden\" }}", "Hidden {{ a }} text", "{{\nHidden\n}}"})
    void theTextOfAnExpressionTitleNeverMatches(String title) {
        assertThat(matches("internal", title, "Hidden")).isFalse();
    }

    private static String label(String name, String title) {
        String label = AppListSearch.label(name, title);
        System.out.println("[AppListSearchTest] name=" + name + " title=" + title + " label=" + label);
        return label;
    }

    @Test
    void theLabelIsAPlainTitleWithoutItsSurroundingSpaces() {
        assertThat(label("internal", "Sales")).isEqualTo("Sales");
        assertThat(label("internal", "  Sales  ")).isEqualTo("Sales");
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "   ", "{{ \"Runtime title\" }}"})
    void theLabelIsTheNameWithoutAPlainTitle(String title) {
        assertThat(label("internal", title)).isEqualTo("internal");
    }

    @Test
    void theSpacesAroundATitleAreNotPartOfIt_andABlankTitleMatchesNothing() {
        assertThat(matches("internal", "  Sales  ", " Sales")).isFalse();
        assertThat(matches("internal", "   ", "  ")).isFalse();
        assertThat(matches("internal", "", "x")).isFalse();
    }
}
