import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Plus, Search, Users } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { BottomSheet } from '../../components/ui/BottomSheet';
import { EmptyState } from '../../components/ui/EmptyState';
import { apiFetch, ApiError, formatPhoneBrMask } from '../../lib/api';
import { formatCpfBrMask } from '../../components/admin/ClientSearchPicker';
import { useToast } from '../../context/ToastContext';

interface ClientRow {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  cpf?: string;
  status: 'active' | 'pending' | 'suspended' | 'canceled';
  active_products_count: number;
  upcoming_mentorships_count: number;
  created_at: string;
}

interface ProductOption {
  id: string;
  name: string;
}

const STATUS_BADGE: Record<ClientRow['status'], { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  active: { label: 'Ativo', tone: 'success' },
  pending: { label: 'Pendente', tone: 'warning' },
  suspended: { label: 'Suspenso', tone: 'danger' },
  canceled: { label: 'Cancelado', tone: 'neutral' },
};

export function AdminClientsPage() {
  const { showToast } = useToast();
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [initialProductId, setInitialProductId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function loadClients(q = search, st = statusFilter) {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set('search', q);
      if (st) qs.set('status', st);
      const res = await apiFetch<{ clients: ClientRow[] }>(`/api/admin/clients?${qs.toString()}`);
      setClients(res.clients);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadClients();
    apiFetch<{ products: ProductOption[] }>('/api/admin/products')
      .then((res) => setProducts(res.products))
      .catch(() => {});
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/admin/clients', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          status: 'active',
          initialProductId: initialProductId || undefined,
        }),
      });
      showToast('Cliente cadastrada com sucesso!', 'success');
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setInitialProductId('');
      await loadClients();
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Erro ao cadastrar cliente.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5 animate-fade-slide">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#3E0049]">Clientes</h1>
          <p className="text-sm text-[#665B69]">
            Gerencie acessos, produtos liberados, pagamentos e agendamentos.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Nova cliente
        </Button>
      </div>

      {/* Filters */}
      <Card padding="sm" className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[#746978]" />
          <input
            type="search"
            placeholder="Buscar por nome, CPF, telefone ou e-mail..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              void loadClients(e.target.value, statusFilter);
            }}
            onKeyDown={(e) => e.key === 'Enter' && void loadClients(search, statusFilter)}
            className="min-h-[46px] w-full rounded-xl border-[1.5px] border-[#CBB9CE] bg-white pl-10 pr-3.5 text-sm focus:border-[#3E0049] focus:outline-none"
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            void loadClients(search, e.target.value);
          }}
        >
          <option value="">Todos os status</option>
          <option value="active">Ativo</option>
          <option value="pending">Pendente</option>
          <option value="suspended">Suspenso</option>
          <option value="canceled">Cancelado</option>
        </Select>
        <Button variant="secondary" onClick={() => void loadClients(search, statusFilter)}>
          Filtrar
        </Button>
      </Card>

      {loading ? (
        <div className="h-40 animate-pulse rounded-2xl bg-white border border-[#E8E1D9]" />
      ) : clients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="Nenhuma cliente encontrada"
          description="Ajuste a busca ou cadastre uma nova cliente manualmente."
        />
      ) : (
        <div className="space-y-2.5">
          {clients.map((c) => {
            const st = STATUS_BADGE[c.status];
            return (
              <Link key={c.id} to={`/studio-elo-7k9m/clientes/${c.id}`} className="block">
                <Card
                  padding="sm"
                  className="flex items-center justify-between gap-3 transition hover:border-[#3E0049] hover:shadow-[0_6px_20px_rgba(41,0,49,0.1)]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-[#1F1722]">
                        {c.full_name}
                      </p>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </div>
                    <p className="truncate text-xs text-[#665B69]">
                      {c.email}
                      {c.cpf ? ` • CPF ${formatCpfBrMask(c.cpf)}` : ''}
                      {c.phone ? ` • ${formatPhoneBrMask(c.phone)}` : ''}
                    </p>
                    <p className="mt-1 text-[11px] text-[#746978]">
                      {c.active_products_count} produto(s) ativo(s) •{' '}
                      {c.upcoming_mentorships_count} mentoria(s) agendada(s)
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-[#9A909D]" />
                </Card>
              </Link>
            );
          })}
        </div>
      )}

      <BottomSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Cadastrar Cliente"
        subtitle="Crie uma conta de membro e libere um programa opcionalmente."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Nome completo"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          <Input
            label="E-mail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            label="Telefone / WhatsApp"
            type="tel"
            placeholder="(11) 99999-9999"
            maxLength={19}
            value={phone}
            onChange={(e) => setPhone(formatPhoneBrMask(e.target.value))}
          />
          <Input
            label="Senha provisória (mínimo 8 caracteres)"
            type="password"
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <Select
            label="Liberar produto imediatamente (opcional)"
            value={initialProductId}
            onChange={(e) => setInitialProductId(e.target.value)}
          >
            <option value="">Nenhum no momento</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Button type="submit" fullWidth size="lg" loading={submitting}>
            Cadastrar cliente
          </Button>
        </form>
      </BottomSheet>
    </div>
  );
}
