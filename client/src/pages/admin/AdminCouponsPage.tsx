import { Tag } from 'lucide-react';
import { AdminCouponsPanel } from '../../components/admin/AdminCouponsPanel';

export function AdminCouponsPage() {
  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF4E3] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#945D06]">
            <Tag className="h-3.5 w-3.5" />
            Cupons &amp; Campanhas
          </div>
          <h1 className="mt-1.5 font-display text-3xl font-semibold text-[#3E0049]">
            Cupons de Desconto
          </h1>
          <p className="text-sm text-[#433946]">
            Crie cupons em porcentagem (%), valor fixo (R$) ou combinados (% + R$) com data de
            validade, limite de usos e bloqueio anti-fraude de 1 uso por cliente.
          </p>
        </div>
      </div>

      <AdminCouponsPanel />
    </div>
  );
}
