export type PagedLoadState = { loading: boolean; loadingMore: boolean; hasMore: boolean; failed: boolean };

export const INITIAL_PAGED_LOAD_STATE: PagedLoadState = { loading: true, loadingMore: false, hasMore: false, failed: false };

type Page<T> = { items: T[]; hasMore: boolean };
type FetchPage<T> = (page: number) => Promise<Page<T>>;

/**
 * Loads a filtered list page by page. The loader owns the current query and the
 * next page number, so a list can only ever contain pages of one query: a slow
 * answer for an earlier selection is dropped, and a reload always asks for the
 * selection that is active when it runs.
 */
export class PagedLoader<T> {
  private generation = 0;
  private nextPage = 0;
  private busy = false;
  private hasMore = false;
  private fetchPage: FetchPage<T> | null = null;

  constructor(
    private readonly onPage: (items: T[], first: boolean) => void,
    private readonly onState: (state: PagedLoadState) => void,
  ) {}

  /** Starts over with a new query. */
  start(fetchPage: FetchPage<T>): Promise<void> {
    this.fetchPage = fetchPage;
    return this.reload();
  }

  /** Loads the first page of the current query again. */
  reload(): Promise<void> {
    this.generation++;
    this.nextPage = 0;
    return this.request();
  }

  loadMore(): Promise<void> {
    return this.busy || !this.hasMore ? Promise.resolve() : this.request();
  }

  stop(): void {
    this.generation++;
  }

  private async request(): Promise<void> {
    if (!this.fetchPage) return;
    const generation = this.generation;
    const page = this.nextPage;
    const first = page === 0;
    this.busy = true;
    this.publish(first, false);
    try {
      const result = await this.fetchPage(page);
      if (generation !== this.generation) return;
      this.nextPage = page + 1;
      this.hasMore = result.hasMore;
      this.busy = false;
      this.onPage(result.items, first);
      this.publish(first, false);
    } catch (error) {
      if (generation !== this.generation) return;
      this.busy = false;
      this.publish(first, true);
      throw error;
    }
  }

  private publish(first: boolean, failed: boolean): void {
    this.onState({ loading: this.busy && first, loadingMore: this.busy && !first, hasMore: this.hasMore, failed });
  }
}
