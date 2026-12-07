package org.lowcoder.api.home;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.lowcoder.api.home.AppListSort.Column.CREATOR;
import static org.lowcoder.api.home.AppListSort.Column.DESCRIPTION;
import static org.lowcoder.api.home.AppListSort.Column.LAST_MODIFY_TIME;
import static org.lowcoder.api.home.AppListSort.Column.NAME;
import static org.lowcoder.api.home.AppListSort.Column.TYPE;
import static org.lowcoder.api.home.AppListSort.Order.ASC;
import static org.lowcoder.api.home.AppListSort.Order.DESC;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.CALLS_REAL_METHODS;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.times;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.lowcoder.api.application.view.ApplicationInfoView;
import org.lowcoder.domain.application.model.ApplicationType;
import org.mockito.MockedStatic;

/** The server's sort of the home and folder lists (#887). */
class AppListSortTest {

    private static final String BOGUS = "bogus";

    private static ApplicationInfoView app(String id, String name, String title, String creator, String description,
                                           ApplicationType type, long modified, long viewed) {
        return ApplicationInfoView.builder().applicationId(id).name(name).title(title).createBy(creator).description(description)
                .applicationType(type.getValue()).lastModifyTime(Instant.ofEpochMilli(modified))
                .lastViewTime(Instant.ofEpochMilli(viewed)).build();
    }

    private static FolderInfoView folder(String id, String name, String creator, Long createAt, long viewed) {
        return FolderInfoView.builder().folderId(id).name(name).createBy(creator).createAt(createAt)
                .lastViewTime(Instant.ofEpochMilli(viewed)).build();
    }

    private static String idOf(Object element) {
        return element instanceof ApplicationInfoView application ? application.getApplicationId() : ((FolderInfoView) element).getFolderId();
    }

    private static List<String> sortedIds(AppListSort.Column column, AppListSort.Order order, List<?> elements) {
        List<String> ids = new AppListSort(column, order).sorted(elements).stream().map(AppListSortTest::idOf).toList();
        System.out.println("[AppListSortTest] " + column + " " + order + " " + elements.stream().map(AppListSortTest::idOf).toList() + " -> " + ids);
        return ids;
    }

    private static List<String> sortTexts(String... texts) {
        List<String> sorted = new ArrayList<>(Arrays.asList(texts));
        sorted.sort(AppListSort::compareText);
        System.out.println("[AppListSortTest] " + Arrays.toString(texts) + " -> " + sorted);
        return sorted;
    }

    private static void print(String input, Object result) {
        System.out.println("[AppListSortTest] " + input + " -> " + result);
    }

    private static String invalidParameter(String sortBy, String sortOrder) {
        String invalid = AppListSort.invalidParameter(sortBy, sortOrder);
        print("invalidParameter(sortBy=" + sortBy + ", sortOrder=" + sortOrder + ")", invalid);
        return invalid;
    }

    private static AppListSort sortOf(String sortBy, String sortOrder) {
        AppListSort sort = AppListSort.of(sortBy, sortOrder);
        print("of(sortBy=" + sortBy + ", sortOrder=" + sortOrder + ")", sort);
        return sort;
    }

    private static int compareText(String left, String right) {
        int result = AppListSort.compareText(left, right);
        print("compareText(" + left + ", " + right + ")", result);
        return result;
    }

    // ------------------------------------------------------------- parameters

    @Test
    void theParameterValuesAreThoseTheClientSends() {
        print("parameter values", Arrays.stream(AppListSort.Column.values()).map(AppListSort.Column::parameter).toList()
                + " " + Arrays.stream(AppListSort.Order.values()).map(AppListSort.Order::parameter).toList()
                + " " + AppListSort.SORT_BY_PARAMETER + " " + AppListSort.SORT_ORDER_PARAMETER);
        assertThat(Arrays.stream(AppListSort.Column.values()).map(AppListSort.Column::parameter))
                .containsExactly("name", "type", "creator", "description", "lastModifyTime");
        assertThat(Arrays.stream(AppListSort.Order.values()).map(AppListSort.Order::parameter)).containsExactly("asc", "desc");
        assertThat(AppListSort.SORT_BY_PARAMETER).isEqualTo("sortBy");
        assertThat(AppListSort.SORT_ORDER_PARAMETER).isEqualTo("sortOrder");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"  "})
    void aMissingParameterIsValid(String value) {
        assertThat(invalidParameter(value, value)).isNull();
    }

    @ParameterizedTest
    @CsvSource({"name,asc", "type,desc", "creator,asc", "description,desc", "lastModifyTime,asc"})
    void theValidValuesAreAccepted(String sortBy, String sortOrder) {
        assertThat(invalidParameter(sortBy, sortOrder)).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {BOGUS, "NAME", "Name", " name"})
    void anUnknownColumnIsNamed(String sortBy) {
        assertThat(invalidParameter(sortBy, null)).isEqualTo("sortBy=" + sortBy);
    }

    @ParameterizedTest
    @ValueSource(strings = {BOGUS, "ASC", "ascend"})
    void anUnknownOrderIsNamed_alsoWithoutAColumn(String sortOrder) {
        assertThat(invalidParameter("name", sortOrder)).isEqualTo("sortOrder=" + sortOrder);
        assertThat(invalidParameter(null, sortOrder)).isEqualTo("sortOrder=" + sortOrder);
    }

    @ParameterizedTest
    @NullAndEmptySource
    void withoutAColumnThereIsNoSort(String sortBy) {
        assertThat(sortOf(sortBy, "desc")).isNull();
    }

    @Test
    void theOrderDefaultsToAscending() {
        assertThat(sortOf("creator", null)).isEqualTo(new AppListSort(CREATOR, ASC));
        assertThat(sortOf("creator", " ")).isEqualTo(new AppListSort(CREATOR, ASC));
        assertThat(sortOf("lastModifyTime", "desc")).isEqualTo(new AppListSort(LAST_MODIFY_TIME, DESC));
    }

    // ------------------------------------------------------------------- text

    @Test
    void textIgnoresTheCaseOfTheInitial() {
        assertThat(sortTexts("mdl", "Data", "Users")).containsExactly("Data", "mdl", "Users");
    }

    @Test
    void numbersOrderByTheirValue() {
        assertThat(sortTexts("App 10", "App 2")).containsExactly("App 2", "App 10");
        assertThat(sortTexts("x 99999999999999999999", "x 9")).containsExactly("x 9", "x 99999999999999999999");
        assertThat(compareText("App 02", "App 2")).isZero();
    }

    @Test
    void caseAndAccentsDoNotMatter() {
        assertThat(compareText("Same", "SAME")).isZero();
        assertThat(compareText("Éclair", "eclair")).isZero();
    }

    @Test
    void spacesComeBeforeSymbolsBeforeDigitsBeforeLetters() {
        assertThat(sortTexts("a", "1 a", "_x", " leading")).containsExactly(" leading", "_x", "1 a", "a");
    }

    @Test
    void theShorterTextComesFirst() {
        assertThat(sortTexts("App 1a", "App 1", "App", "")).containsExactly("", "App", "App 1", "App 1a");
    }

    // ----------------------------------------------------------------- sorted

    /** Applications and folders whose order differs by every column. */
    private static List<Object> mixed() {
        return List.of(
                app("a1", "zulu", "Beta title", "carl", "second", ApplicationType.MODULE, 30, 0),
                folder("f1", "Delta", "alice", 10L, 0),
                app("a2", "Charlie", "{{ 'Aaa' }}", "Bob", null, ApplicationType.APPLICATION, 20, 0),
                app("a3", "alpha", "   ", null, "first", ApplicationType.NAV_LAYOUT, 40, 0));
    }

    @Test
    void byNameTheDisplayedTextCounts() {
        // shown as: a1 "Beta title" (plain title), f1 "Delta", a2 "Charlie" (expression title), a3 "alpha" (blank title)
        assertThat(sortedIds(NAME, ASC, mixed())).containsExactly("a3", "a1", "a2", "f1");
        assertThat(sortedIds(NAME, DESC, mixed())).containsExactly("f1", "a2", "a1", "a3");
    }

    @Test
    void byTypeTheNumberCounts_andAFolderIsAFolder() {
        assertThat(sortedIds(TYPE, ASC, mixed())).containsExactly("a2", "a1", "a3", "f1");
        assertThat(sortedIds(TYPE, DESC, mixed())).containsExactly("f1", "a3", "a1", "a2");
    }

    @Test
    void byCreatorAMissingNameComesFirst() {
        assertThat(sortedIds(CREATOR, ASC, mixed())).containsExactly("a3", "f1", "a2", "a1");
        assertThat(sortedIds(CREATOR, DESC, mixed())).containsExactly("a1", "a2", "f1", "a3");
    }

    @Test
    void byDescriptionAFolderAndAMissingTextAreEmpty() {
        // f1 and a2 are both empty: the tie keeps its order in both directions
        assertThat(sortedIds(DESCRIPTION, ASC, mixed())).containsExactly("a2", "f1", "a3", "a1");
        assertThat(sortedIds(DESCRIPTION, DESC, mixed())).containsExactly("a1", "a3", "a2", "f1");
    }

    @Test
    void byLastModificationAFolderCountsItsCreation() {
        assertThat(sortedIds(LAST_MODIFY_TIME, ASC, mixed())).containsExactly("f1", "a2", "a1", "a3");
        assertThat(sortedIds(LAST_MODIFY_TIME, DESC, mixed())).containsExactly("a3", "a1", "a2", "f1");
        assertThat(sortedIds(LAST_MODIFY_TIME, ASC, List.of(folder("late", "x", null, 5L, 0), folder("none", "y", null, null, 0))))
                .containsExactly("none", "late");
    }

    @Test
    void tiesFollowTheDefaultOrder_thenTheId_inBothDirections() {
        List<Object> tied = List.of(
                folder("f-b", "Same", "c", 1L, 5),
                folder("f-lower", "same", "c", 1L, 5),
                folder("f-a", "Same", "c", 1L, 5),
                folder("f-newest", "Same", "c", 1L, 9));

        // newest view first, then the name by code point, then the id
        assertThat(sortedIds(CREATOR, ASC, tied)).containsExactly("f-newest", "f-a", "f-b", "f-lower");
        assertThat(sortedIds(CREATOR, DESC, tied)).containsExactly("f-newest", "f-a", "f-b", "f-lower");
    }

    @Test
    void theGivenListIsLeftAsItIs() {
        List<Object> elements = new ArrayList<>(mixed());
        List<String> before = elements.stream().map(AppListSortTest::idOf).toList();
        new AppListSort(NAME, ASC).sorted(elements);
        print("given list " + before + " after a sort", elements.stream().map(AppListSortTest::idOf).toList());
        assertThat(elements).extracting(AppListSortTest::idOf).containsExactly("a1", "f1", "a2", "a3");
    }

    @Test
    void theKeyOfAnElementIsComputedOnce() {
        List<Object> elements = new ArrayList<>();
        for (int i = 0; i < 50; i++) {
            elements.add(app("id" + i, "name " + (i * 31 % 50), null, "c", null, ApplicationType.APPLICATION, i, 0));
        }
        try (MockedStatic<AppListSearch> search = mockStatic(AppListSearch.class, CALLS_REAL_METHODS)) {
            List<?> sorted = new AppListSort(NAME, ASC).sorted(elements);
            print("sort by name of " + elements.stream().map(AppListSortTest::idOf).toList(),
                    sorted.stream().map(AppListSortTest::idOf).toList());
            search.verify(() -> AppListSearch.label(any(), any()), times(elements.size()));
        }
    }

    @Test
    void anElementOfAnotherKindIsRefused() {
        List<String> notViews = List.of("not a view");
        Throwable thrown = catchThrowable(() -> new AppListSort(NAME, ASC).sorted(notViews));
        print("sort by name of " + notViews, thrown);
        assertThat(thrown)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining(String.class.getName());
    }
}
