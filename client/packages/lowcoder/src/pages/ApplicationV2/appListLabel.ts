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

/** Orders apps by the text the lists show. */
export function compareAppListLabels(a: ListedApp, b: ListedApp): number {
  const labelA = appListLabel(a);
  const labelB = appListLabel(b);
  if (labelA === labelB) {
    return 0;
  }
  return labelA > labelB ? 1 : -1;
}
