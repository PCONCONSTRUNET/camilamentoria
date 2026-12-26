import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * In-memory page data kept while the app stays open, so returning to a tab shows the last data at
 * once while the page refetches in the background. Never persisted, and cleared on login/logout.
 */
interface PageEntry {
  loaded: boolean;
  values: Map<string, unknown>;
}

const pages = new Map<string, PageEntry>();

function entryOf(page: string): PageEntry {
  let entry = pages.get(page);
  if (!entry) {
    entry = { loaded: false, values: new Map() };
    pages.set(page, entry);
  }
  return entry;
}

export function clearPageCache(): void {
  pages.clear();
}

export function readPageValue<T>(page: string, name: string): T | undefined {
  return pages.get(page)?.values.get(name) as T | undefined;
}

export function writePageValue(page: string, name: string, value: unknown): void {
  const entry = entryOf(page);
  entry.values.set(name, value);
  entry.loaded = true;
}

function useCached<T>(
  page: string,
  name: string,
  initial: T,
  isServerData: boolean,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const values = pages.get(page)?.values;
    return values?.has(name) ? (values.get(name) as T) : initial;
  });
  const set = useCallback<Dispatch<SetStateAction<T>>>(
    (next) =>
      setValue((prev) => {
        const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        const entry = entryOf(page);
        entry.values.set(name, resolved);
        if (isServerData) entry.loaded = true;
        return resolved;
      }),
    [page, name, isServerData],
  );
  return [value, set];
}

/** `useState` for data fetched by a page, restored when the page is opened again. */
export function usePageState<T>(page: string, name: string, initial: T) {
  return useCached(page, name, initial, true);
}

/** `useState` for a filter that must stay in step with the cached list it produced. */
export function usePageFilter<T>(page: string, name: string, initial: T) {
  return useCached(page, name, initial, false);
}

/** Loading flag that only turns on until the page has data: later refreshes stay in the background. */
export function usePageLoading(page: string): [boolean, (next: boolean) => void] {
  const [loading, setLoading] = useState(() => !pages.get(page)?.loaded);
  const set = useCallback(
    (next: boolean) => setLoading(next && !pages.get(page)?.loaded),
    [page],
  );
  return [loading, set];
}
