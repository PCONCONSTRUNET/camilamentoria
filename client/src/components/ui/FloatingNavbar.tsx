import React from 'react';

interface FloatingNavbarProps {
  children: React.ReactNode;
  className?: string;
  barClassName?: string;
}

/**
 * Floating ultraviolet frosted-glass pill navbar shared between the Landing Page and Member Area.
 */
export function FloatingNavbar({
  children,
  className = '',
  barClassName = '',
}: FloatingNavbarProps) {
  return (
    <header className={`sticky top-2.5 z-30 mt-2.5 px-3 pt-safe sm:top-3 sm:px-6 ${className}`.trim()}>
      <div
        className={`uv-glass-nav relative mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 overflow-hidden rounded-full px-4 md:px-6 ${barClassName}`.trim()}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#A855F7] to-transparent opacity-90"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-8 -top-6 h-20 w-40 rounded-full bg-[#A855F7]/30 blur-xl"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-6 -right-8 h-20 w-44 rounded-full bg-[#7E22CE]/25 blur-xl"
        />
        <span
          aria-hidden="true"
          className="uv-ray-beam pointer-events-none absolute inset-y-0 left-0 w-28 bg-gradient-to-r from-transparent via-[#C084FC]/55 to-transparent blur-[2px]"
        />
        {children}
      </div>
    </header>
  );
}
