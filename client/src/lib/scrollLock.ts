import { useEffect } from 'react';

let activeLocks = 0;
let prevHtmlOverflow = '';
let prevBodyOverflow = '';

/**
 * Locks both <html> and <body> scrolling while any modal/drawer is open,
 * using reference counting so nested overlays restore scrolling safely.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;

    if (activeLocks === 0) {
      prevHtmlOverflow = document.documentElement.style.overflow;
      prevBodyOverflow = document.body.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }
    activeLocks += 1;

    return () => {
      activeLocks = Math.max(0, activeLocks - 1);
      if (activeLocks === 0) {
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.overflow = prevBodyOverflow;
      }
    };
  }, [locked]);
}
