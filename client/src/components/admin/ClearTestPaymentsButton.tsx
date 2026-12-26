import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { apiFetch, ApiError, formatCurrencyBrl } from '../../lib/api';
import { useToast } from '../../context/ToastContext';

interface ClearablePreview {
  payments: Array<{ id: string; amount_cents: number; gateway: string; status: string }>;
  keptCount: number;
}

function downloadBackup(data: unknown): void {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = `pagamentos-apagados-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Deletes test/manual orders after saving a backup file. Real gateway charges are kept by the server. */
export function ClearTestPaymentsButton({ onCleared }: { onCleared: () => Promise<void> | void }) {
  const { showToast } = useToast();
  const [preview, setPreview] = useState<ClearablePreview | null>(null);
  const [busy, setBusy] = useState(false);

  async function openPreview() {
    setBusy(true);
    try {
      const res = await apiFetch<ClearablePreview>('/api/admin/finance/clearable-payments');
      if (res.payments.length === 0) {
        showToast('Não há pagamentos de teste para limpar.', 'info');
      } else {
        setPreview(res);
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao consultar pagamentos.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirmClear() {
    if (!preview) return;
    setBusy(true);
    try {
      downloadBackup(preview);
      const res = await apiFetch<{ deleted: number }>('/api/admin/finance/clear-payments', {
        method: 'POST',
        body: JSON.stringify({ paymentIds: preview.payments.map((p) => p.id) }),
      });
      setPreview(null);
      showToast(`${res.deleted} pagamento(s) apagado(s). A cópia foi baixada.`, 'success');
      await onCleared();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao limpar pagamentos.', 'error');
    } finally {
      setBusy(false);
    }
  }

  const list = preview?.payments ?? [];
  const approved = list.filter((p) => p.status === 'approved');
  const approvedTotal = approved.reduce((sum, p) => sum + Number(p.amount_cents), 0);
  const manual = list.filter((p) => p.gateway === 'manual').length;

  return (
    <div className="flex justify-end">
      <Button type="button" size="sm" variant="ghost" loading={busy && !preview} onClick={() => void openPreview()}>
        <Trash2 className="h-4 w-4 text-[#9E2A3B]" />
        <span className="text-[#9E2A3B]">Limpar pagamentos de teste</span>
      </Button>
      <ConfirmDialog
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        onConfirm={confirmClear}
        loading={busy}
        title="Limpar pagamentos de teste?"
        message={
          `${list.length} pagamento(s) serão apagados de vez, sendo ${approved.length} aprovado(s) ` +
          `(${formatCurrencyBrl(approvedTotal)}) e ${manual} lançado(s) manualmente. ` +
          'Uma cópia será baixada antes. Alunas e acessos já liberados não mudam.' +
          (preview?.keptCount
            ? ` ${preview.keptCount} cobrança(s) do gateway serão mantidas.`
            : '')
        }
        confirmLabel="Baixar cópia e apagar"
      />
    </div>
  );
}
