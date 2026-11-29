package org.lowcoder.api.home;

/**
 * What the name filter of an application list compares. A list that shows an application's title is searched by what it
 * shows as well as by the name; every other caller keeps the name-only rule.
 */
public enum AppListNameMatch {
    /** The name only. */
    NAME,
    /** The name, or the title when it is a plain one ({@link AppListSearch}): for the home and folder lists. */
    NAME_OR_PLAIN_TITLE
}
