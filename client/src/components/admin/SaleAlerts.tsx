import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { PartyPopper, Volume2, X } from 'lucide-react';
import { apiFetch, formatCurrencyBrl } from '../../lib/api';
import { announceLiveChange } from '../../lib/liveRefresh';
import { isSaleSoundMuted, playSaleSound, unlockSaleSound } from '../../lib/saleSound';

export interface SaleAlertItem {
  id: string;
  clientName: string;
  productName: string;
  amountCents: number;
}

const POLL_MS = 8_000;
export const TEST_SALE_EVENT = 'cim:admin-test-sale';

/**
 * Watches the server from whichever admin page is open: announces approved payments with a chime
 * and makes the page refresh itself when anything changes.
 */
export function SaleAlerts({ onChange }: { onChange: () => void }) {
  const [alerts, setAlerts] = useState<SaleAlertItem[]>([]);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const seen = new Set<string>();
    let since = '';
    let revision = '';
    let busy = false;
    let missedSound = false;

    async function handleInteraction() {
      if (!(await unlockSaleSound())) return;
      setSoundBlocked(false);
      if (missedSound) {
        missedSound = false;
        void playSaleSound(); // A sale arrived while the browser was still blocking sound
      }
    }

    function announce(items: SaleAlertItem[]) {
      setAlerts((prev) => [...items, ...prev].slice(0, 4));
      if (isSaleSoundMuted()) return;
      void playSaleSound().then((played) => {
        missedSound = !played;
        setSoundBlocked(!played);
      });
    }

    async function poll() {
      if (busy) return;
      busy = true;
      try {
        const res = await apiFetch<{ now: string; revision: string; sales: SaleAlertItem[] }>(
          `/api/admin/finance/new-sales${since ? `?since=${encodeURIComponent(since)}` : ''}`,
        );
        const fresh = res.sales.filter((s) => !seen.has(s.id));
        for (const s of res.sales) seen.add(s.id);
        // The first answer is only the starting point: older sales are not news
        if (since && fresh.length > 0) {
          announce(fresh);
        }
        if (since && res.revision !== revision) {
          announceLiveChange();
          onChangeRef.current();
        }
        revision = res.revision;
        since = res.now;
      } catch {
        // Offline or session ended: the next round picks up from the same point
      } finally {
        busy = false;
      }
    }

    function handleTest() {
      announce([
        {
          id: `test-${Date.now()}`,
          clientName: 'Cliente de teste',
          productName: 'Exemplo de pacote',
          amountCents: 160_000,
        },
      ]);
    }

    // Tell right away when the browser is blocking sound, instead of only when a sale is missed
    if (!isSaleSoundMuted()) void unlockSaleSound().then((ok) => setSoundBlocked(!ok));
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const handleVisible = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('pointerdown', handleInteraction);
    window.addEventListener('keydown', handleInteraction);
    window.addEventListener(TEST_SALE_EVENT, handleTest);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
      window.removeEventListener(TEST_SALE_EVENT, handleTest);
    };
  }, []);

  // Makes the sale noticeable in the browser tab while another tab is in use
  useEffect(() => {
    if (alerts.length === 0) return;
    const original = document.title;
    document.title = `(${alerts.length}) Nova venda! — ELO Admin`;
    return () => {
      document.title = original;
    };
  }, [alerts.length]);

  const soundButton = soundBlocked && (
    <button
      type="button"
      className="fixed bottom-24 right-4 z-[60] flex items-center gap-2 rounded-full bg-[#C98C0E] px-4 py-2.5 text-sm font-semibold text-white shadow-lg lg:bottom-6"
    >
      <Volume2 className="h-4 w-4" />
      Clique para ativar o som das vendas
    </button>
  );

  if (alerts.length === 0) return <>{soundButton}</>;
  return (
    <>
    {soundButton}
    <div
      role="alert"
      className="fixed inset-x-3 top-3 z-[70] flex flex-col gap-2 sm:left-auto sm:right-5 sm:top-5 sm:w-96"
    >
      {alerts.map((a) => (
        <div
          key={a.id}
          className="animate-fade-slide flex items-start gap-3 rounded-2xl border-[1.5px] border-[#BFE3D0] bg-white p-4 shadow-[0_16px_40px_rgba(41,0,49,0.22)]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ECF7F1] text-[#1C6445]">
            <PartyPopper className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-[#1C6445]">Nova mentoria comprada!</p>
            <p className="mt-0.5 text-sm font-semibold text-[#1F1722]">{a.clientName}</p>
            <p className="text-xs text-[#594E5C]">
              {a.productName} • <strong>{formatCurrencyBrl(a.amountCents)}</strong>
            </p>
            <Link
              to="/studio-elo-7k9m/financeiro"
              onClick={() => setAlerts([])}
              className="mt-1.5 inline-block text-xs font-semibold text-[#3E0049] underline"
            >
              Ver no Financeiro
            </Link>
          </div>
          <button
            type="button"
            aria-label="Fechar alerta de venda"
            onClick={() => setAlerts((prev) => prev.filter((x) => x.id !== a.id))}
            className="rounded-lg p-1.5 text-[#665B69] hover:bg-[#F4ECF6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
    </>
  );
}
