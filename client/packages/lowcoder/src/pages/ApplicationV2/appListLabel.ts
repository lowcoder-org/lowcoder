import { isDynamicSegment } from "lowcoder-core";

/**
 * What the app lists show for an app. The server's search of the home and folder lists follows the same rule
 * (`AppListSearch`).
 */
interface ListedApp {
  name: string;
  title?: string;
}

/** A title the lists show: not blank, and without a `{{ }}` expression, which a list does not evaluate. */
export function isPlainAppTitle(title: string | undefined): title is string {
  return title !== undefined && title !== null && title.trim() !== "" && !isDynamicSegment(title);
}

/** The plain title of the app, else its name. */
export function appListLabel(entry: ListedApp): string {
  return isPlainAppTitle(entry.title) ? entry.title.trim() : entry.name;
}

/**
 * How the app lists compare text: as people read a name list, without regard to case or accents and with numbers by
 * their value (#887: a comparison by code points put every upper-case initial before every lower-case one).
 */
export const APP_LIST_COLLATOR_OPTIONS = { sensitivity: "base", numeric: true } as const;

/** Orders two texts of the app lists. */
export function compareAppListTexts(a: string, b: string): number {
  return a.localeCompare(b, undefined, APP_LIST_COLLATOR_OPTIONS);
}

/** Orders apps by the text the lists show. */
export function compareAppListLabels(a: ListedApp, b: ListedApp): number {
  return compareAppListTexts(appListLabel(a), appListLabel(b));
}
