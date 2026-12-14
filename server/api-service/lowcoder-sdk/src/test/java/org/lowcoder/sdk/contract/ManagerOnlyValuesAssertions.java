package org.lowcoder.sdk.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.function.Consumer;

import org.lowcoder.sdk.config.JsonViews;
import org.lowcoder.sdk.models.DatasourceConnectionConfig;
import org.lowcoder.sdk.util.JsonUtils;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The shared assertions of the {@code *ManagerOnlyValuesTest} classes of the SDK and of the plugin modules (through the SDK
 * test-jar): what {@link DatasourceConnectionConfig#withoutManagerOnlyValues()} returns for a user who may use a datasource
 * but not manage it.
 *
 * <p>Limits: the markers are text searched in the JSON; a value the test did not mark is covered only by the tree
 * comparison, which names the members that were withheld.
 */
public final class ManagerOnlyValuesAssertions {

    private static final String TAG = "[ManagerOnlyValuesAssertions] ";

    private ManagerOnlyValuesAssertions() {
    }

    /**
     * Calls {@code withoutManagerOnlyValues()} on {@code original} and asserts, then returns the result:
     * <ul>
     *   <li>it is a new object, and its {@code Public} JSON is non-empty ({@code toJsonSafely} answers {@code ""} on a failure)
     *       and contains none of the {@code markers};</li>
     *   <li>its {@code Public} tree equals the original's {@code Public} tree after {@code withheldMembers} replaced exactly
     *       the withheld members;</li>
     *   <li>the original is not changed: its full JSON is as before and still contains every marker.</li>
     * </ul>
     */
    public static DatasourceConnectionConfig assertWithheld(DatasourceConnectionConfig original,
            Consumer<ObjectNode> withheldMembers, String... markers) {
        String originalJson = JsonUtils.toJson(original);
        JsonNode originalPublic = JsonUtils.readTree(JsonUtils.toJsonSafely(original, JsonViews.Public.class));
        for (String marker : markers) {
            assertTrue(originalJson.contains(marker), "the original holds the marker " + marker + ": " + originalJson);
        }

        DatasourceConnectionConfig result = original.withoutManagerOnlyValues();

        assertNotNull(result, "the result is not null");
        assertNotSame(original, result, "the result is a new object");
        String resultJson = JsonUtils.toJsonSafely(result, JsonViews.Public.class);
        System.out.println(TAG + original.getClass().getSimpleName() + " Public answer: " + resultJson);
        assertFalse(resultJson.isEmpty(), "the Public JSON of the result is written");
        for (String marker : markers) {
            assertFalse(resultJson.contains(marker), "the result carries the marker " + marker + ": " + resultJson);
        }
        ObjectNode expected = ((ObjectNode) originalPublic).deepCopy();
        withheldMembers.accept(expected);
        assertEquals(expected, JsonUtils.readTree(resultJson), "the Public tree is the original's with the withheld members replaced");
        assertEquals(originalJson, JsonUtils.toJson(original), "the original is not changed");
        return result;
    }

    /** {@code member} as an empty JSON array, for a list member that reads as empty. */
    public static void emptyList(ObjectNode tree, String member) {
        tree.set(member, JsonUtils.createArrayNode());
    }

    /** {@code member} as an empty JSON object, for a map member that reads as empty. */
    public static void emptyMap(ObjectNode tree, String member) {
        tree.set(member, JsonUtils.createObjectNode());
    }

    /** {@code member} as an explicit JSON null: the key stays. */
    public static void nullValue(ObjectNode tree, String member) {
        tree.putNull(member);
    }
}
