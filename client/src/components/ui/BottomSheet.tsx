import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../../lib/scrollLock';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

/**
 * Mobile-first modal: renders as an elevated bottom sheet on smartphones
 * and adapts into a high-contrast centered dialog on larger screens.
 */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'md:max-w-lg',
}: BottomSheetProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-hidden bg-[#1A0D1E]/60 backdrop-blur-[3px] md:items-center md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-sheet-up flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border-2 border-[#A889B5] bg-white ring-2 ring-[#3E0049]/15 shadow-[0_-20px_56px_rgba(41,0,49,0.3)] md:rounded-3xl md:shadow-[0_28px_72px_rgba(41,0,49,0.32)] ${maxWidthClass}`}
      >
        <div className="h-1.5 w-full shrink-0 bg-[#3E0049]" />
        <div className="flex shrink-0 justify-center bg-[#FAF6FB] pt-2.5 md:hidden">
          <span className="h-1.5 w-12 rounded-full bg-[#C98C0E]/55" />
        </div>
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#E8DCEC] bg-[#FAF6FB] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold leading-tight text-[#3E0049]">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#594E5C]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E3D0E8] bg-white text-[#3E0049] transition hover:bg-[#F4ECF6]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>
  );
}
