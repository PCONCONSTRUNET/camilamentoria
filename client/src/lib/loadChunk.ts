const RELOAD_KEY = 'elo_chunk_reload_at';

/**
 * Imports a page's code. After a new release the files of the version already open no longer
 * exist, so the first failure reloads the site to pick up the current ones.
 */
export function loadChunk<T>(loader: () => Promise<T>): Promise<T> {
  return loader().catch((err: unknown) => {
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        window.location.reload();
        return new Promise<T>(() => {}); // Keeps the loading state until the reload happens
      }
    } catch {
      // Without storage a reload could loop, so let the error screen handle it
    }
    throw err;
  });
}
