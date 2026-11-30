import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
}

/**
 * Branded confirmation modal replacing native browser `window.confirm`
 * with consistent mobile-first UX.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  tone = 'danger',
  loading = false,
}: ConfirmDialogProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title} maxWidthClass="sm:max-w-md">
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 rounded-2xl border p-3.5 text-xs leading-relaxed ${
            tone === 'danger'
              ? 'border-[#F2CAD0] bg-[#FDF0F2] text-[#7D1E2D]'
              : 'border-[#DFD2E3] bg-[#FAF6FB] text-[#433946]'
          }`}
        >
          <span
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              tone === 'danger'
                ? 'bg-[#9E2A3B]/10 text-[#9E2A3B]'
                : 'bg-[#3E0049]/10 text-[#3E0049]'
            }`}
          >
            <AlertTriangle className="h-4 w-4" />
          </span>
          <p className="pt-0.5 text-sm leading-snug">{message}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button type="button" variant="outline" fullWidth onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === 'danger' ? 'danger' : 'primary'}
            fullWidth
            loading={loading}
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
