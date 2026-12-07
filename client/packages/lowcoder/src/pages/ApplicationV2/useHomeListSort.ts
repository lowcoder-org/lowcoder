import { useCallback, useState } from "react";
import { getHomeListSort, HomeListSort, saveHomeListSort } from "../../util/localStorageUtil";

/** The sort of the home and folder lists: starts as the stored one, and a change is stored. */
export function useHomeListSort(): [HomeListSort | null, (sort: HomeListSort | null) => void] {
  const [sort, setSort] = useState(getHomeListSort);
  const changeSort = useCallback((next: HomeListSort | null) => {
    saveHomeListSort(next);
    setSort(next);
  }, []);
  return [sort, changeSort];
}
