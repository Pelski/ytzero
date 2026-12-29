import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { INITIAL_PAGED_LOAD_STATE, PagedLoader } from "./pagedLoader";

/**
 * Infinite list for one query. Pass a memoized `fetchPage`: a new function is a
 * new query and starts again from the first page. `onPage` receives each page.
 */
export function usePagedList<T>(
  fetchPage: (page: number) => Promise<{ items: T[]; hasMore: boolean }>,
  onPage: (items: T[], first: boolean) => void,
) {
  const [state, setState] = useState(INITIAL_PAGED_LOAD_STATE);
  const latestOnPage = useRef(onPage);
  useEffect(() => { latestOnPage.current = onPage; });
  const [loader] = useState(() => new PagedLoader<T>((items, first) => latestOnPage.current(items, first), setState));

  useEffect(() => {
    loader.start(fetchPage).catch(console.error);
    return () => loader.stop();
  }, [fetchPage, loader]);

  const reload = useCallback(() => loader.reload(), [loader]);
  const loadMore = useCallback(() => { loader.loadMore().catch(console.error); }, [loader]);
  return { ...state, reload, loadMore };
}

/** Loads the next page when its marker comes near the viewport. A failed page waits for a click. */
export function useLoadMoreOnScroll(
  marker: RefObject<HTMLElement | null>,
  { loading, loadingMore, hasMore, failed, loadMore }: { loading: boolean; loadingMore: boolean; hasMore: boolean; failed: boolean; loadMore: () => void },
  rootMargin: string,
) {
  useEffect(() => {
    const element = marker.current;
    if (!element || !hasMore || loading || loadingMore || failed) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) loadMore(); }, { rootMargin });
    observer.observe(element);
    return () => observer.disconnect();
  }, [failed, hasMore, loadMore, loading, loadingMore, marker, rootMargin]);
}
