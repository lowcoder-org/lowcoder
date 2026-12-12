/**
 * Sorting and searching of the lists in the State view of the left panel (issue #2203).
 *
 * Limits of this mechanism:
 * - The search matches the name only, as a case-insensitive substring. There is no fuzzy match and no match on
 *   type, data or label.
 * - A matching container shows only its matching descendants, not its whole subtree.
 * - "Global Data Variables" is neither sorted differently nor filtered.
 * - The sort is display-only. It changes neither the DSL, nor the bottom panel's drag order, nor the Layers panel.
 * - Sections are not opened by the search. A collapsed section with matches shows only its header until the user
 *   opens it.
 * - The search text is not persisted. It is lost when the State menu is left or the page reloads.
 */
import type { Key } from "react";
import _ from "lodash";
import type { UICompType } from "comps/uiCompRegistry";

export type LeftPanelTreeNode = {
  key: string;
  title: string;
  type?: UICompType;
  children: LeftPanelTreeNode[];
};

export const LEFT_PANEL_SORT_LOCALE = "en";
export const LEFT_PANEL_SEARCH_TOGGLE_TEST_ID = "left-panel-search-toggle";
export const LEFT_PANEL_SEARCH_INPUT_TEST_ID = "left-panel-search-input";
export const LEFT_PANEL_SEARCH_EMPTY_TEST_ID = "left-panel-search-empty";

const LEFT_PANEL_COLLATOR = new Intl.Collator(LEFT_PANEL_SORT_LOCALE, {
  sensitivity: "base",
  numeric: true,
});

/** Case-insensitive, natural-number order. Ties are broken by code-unit order, so the order is total. */
export function compareLeftPanelNames(a: string, b: string): number {
  const collated = LEFT_PANEL_COLLATOR.compare(a, b);
  if (collated !== 0) {
    return collated;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Returns new arrays and new nodes, sorted at every level. The input is never mutated. */
export function sortTreeByTitle(nodes: LeftPanelTreeNode[]): LeftPanelTreeNode[] {
  return [...nodes]
    .sort((a, b) => compareLeftPanelNames(a.title, b.title) || compareLeftPanelNames(a.key, b.key))
    .map((node) => ({ ...node, children: sortTreeByTitle(node.children) }));
}

export function normalizeLeftPanelSearch(text: string): string {
  return text.trim().toLowerCase();
}

export function matchesLeftPanelSearch(name: string, normalizedSearch: string): boolean {
  return name.toLowerCase().includes(normalizedSearch);
}

/** A node is kept if its title matches or any descendant is kept; a kept node keeps only its kept children. */
export function filterTreeBySearch(nodes: LeftPanelTreeNode[], text: string): LeftPanelTreeNode[] {
  const normalized = normalizeLeftPanelSearch(text);
  if (!normalized) {
    return nodes;
  }
  const filter = (list: LeftPanelTreeNode[]): LeftPanelTreeNode[] =>
    list.flatMap((node) => {
      const children = filter(node.children);
      return matchesLeftPanelSearch(node.title, normalized) || children.length
        ? [{ ...node, children }]
        : [];
    });
  return filter(nodes);
}

/** Every node that has children. */
export function getExpandableKeys(nodes: LeftPanelTreeNode[]): string[] {
  return nodes.flatMap((node) =>
    node.children.length ? [node.key, ...getExpandableKeys(node.children)] : []
  );
}

export function isLeafInFullTree(fullParentKeys: ReadonlySet<string>, key: Key): boolean {
  return !fullParentKeys.has(String(key));
}

/**
 * The collapsed keys of both trees share one state, so only this tree's keys are replaced:
 * the previous keys outside this tree, plus this tree's keys that antd no longer reports as expanded.
 */
export function nextSearchCollapsedKeys(
  prev: Key[],
  treeExpandableKeys: string[],
  expandedFromTree: Key[]
): Key[] {
  return _.union(_.difference(prev, treeExpandableKeys), _.difference(treeExpandableKeys, expandedFromTree));
}

/**
 * Groups are ranked by the first index at which each type appears in the input, then sorted by name inside
 * each group. The group order thus comes from `bottomResComInfoList()` itself.
 */
export function sortBottomResInfos<T extends { name: string; type: string }>(infos: T[]): T[] {
  const groupRank = new Map<string, number>();
  infos.forEach((info) => {
    if (!groupRank.has(info.type)) {
      groupRank.set(info.type, groupRank.size);
    }
  });
  return [...infos].sort(
    (a, b) =>
      (groupRank.get(a.type) as number) - (groupRank.get(b.type) as number) ||
      compareLeftPanelNames(a.name, b.name)
  );
}

export function filterInfosBySearch<T extends { name: string }>(infos: T[], text: string): T[] {
  const normalized = normalizeLeftPanelSearch(text);
  if (!normalized) {
    return infos;
  }
  return infos.filter((info) => matchesLeftPanelSearch(info.name, normalized));
}
