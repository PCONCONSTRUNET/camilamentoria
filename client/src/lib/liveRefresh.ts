import { useEffect, useRef } from 'react';

const LIVE_EVENT = 'cim:admin-live';

/** Tells the open admin page that something changed on the server. */
export function announceLiveChange(): void {
  window.dispatchEvent(new Event(LIVE_EVENT));
}

/** Reloads a page's data in the background whenever something changes on the server. */
export function useLiveRefresh(reload: () => unknown): void {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const handle = () => {
      Promise.resolve(reloadRef.current()).catch(() => {
        // Keeps what is on screen; the next change tries again
      });
    };
    window.addEventListener(LIVE_EVENT, handle);
    return () => window.removeEventListener(LIVE_EVENT, handle);
  }, []);
}
