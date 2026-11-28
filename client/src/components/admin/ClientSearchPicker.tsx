import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { formatPhoneBrMask } from '../../lib/api';

export interface SearchableClient {
  id: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  cpf?: string | null;
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function formatCpfBrMask(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length !== 11) return raw || '';
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9, 11)}`;
}

export function matchesClientSearch(
  client: {
    full_name?: string | null;
    email?: string | null;
    phone?: string | null;
    cpf?: string | null;
    extra?: string | null;
  },
  rawQuery: string,
): boolean {
  const q = normalizeText(rawQuery);
  if (!q) return true;

  const haystack = normalizeText(
    [client.full_name, client.email, client.phone, client.cpf, client.extra]
      .filter(Boolean)
      .join(' '),
  );
  if (haystack.includes(q)) return true;

  const qDigits = rawQuery.replace(/\D/g, '');
  if (qDigits.length >= 2) {
    const digitsHaystack = `${String(client.cpf ?? '').replace(/\D/g, '')} ${String(client.phone ?? '').replace(/\D/g, '')}`;
    if (digitsHaystack.includes(qDigits)) return true;
  }

  return false;
}

interface ClientSearchPickerProps<T extends SearchableClient> {
  label?: string;
  clients: T[];
  value: string;
  onChange: (userId: string, client: T | undefined) => void;
  formatOption?: (client: T) => string;
  required?: boolean;
}

export function ClientSearchPicker<T extends SearchableClient>({
  label = 'Cliente / Participante',
  clients,
  value,
  onChange,
  formatOption,
  required = true,
}: ClientSearchPickerProps<T>) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => clients.filter((c) => matchesClientSearch(c, query)),
    [clients, query],
  );

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === value) ?? filtered[0],
    [clients, filtered, value],
  );

  function handleQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    const nextFiltered = clients.filter((c) => matchesClientSearch(c, nextQuery));
    if (nextFiltered.length > 0 && !nextFiltered.some((c) => c.id === value)) {
      onChange(nextFiltered[0].id, nextFiltered[0]);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-sm font-medium text-[#1F1722]">{label}</label>
        <span className="text-[11px] font-medium text-[#665B69]">
          {filtered.length} {filtered.length === 1 ? 'cliente encontrado' : 'clientes encontrados'}
        </span>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#746978]" />
        <input
          type="search"
          aria-label="Pesquisar cliente por nome, CPF, telefone ou e-mail"
          placeholder="Pesquisar por nome, CPF, telefone ou e-mail..."
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          className="min-h-[42px] w-full rounded-xl border-[1.5px] border-[#DDD3C8] bg-[#FAF8F5] pl-9 pr-3 text-sm text-[#1F1722] placeholder:text-[#746978] focus:border-[#3E0049] focus:bg-white focus:outline-none"
        />
      </div>

      <select
        value={filtered.some((c) => c.id === value) ? value : (filtered[0]?.id ?? '')}
        onChange={(e) => {
          const found = clients.find((c) => c.id === e.target.value);
          onChange(e.target.value, found);
        }}
        required={required}
        className="min-h-[46px] w-full rounded-xl border-[1.5px] border-[#CBB9CE] bg-white px-3.5 text-sm text-[#1F1722] focus:border-[#3E0049] focus:outline-none"
      >
        {filtered.length === 0 ? (
          <option value="">Nenhum cliente corresponde à pesquisa</option>
        ) : (
          filtered.map((c) => (
            <option key={c.id} value={c.id}>
              {formatOption ? formatOption(c) : c.full_name}
            </option>
          ))
        )}
      </select>

      {selectedClient && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2 text-[11px] text-[#594E5C]">
          {selectedClient.email && (
            <span>
              E-mail: <strong className="text-[#1F1722]">{selectedClient.email}</strong>
            </span>
          )}
          {selectedClient.cpf && (
            <span>
              CPF: <strong className="text-[#1F1722]">{formatCpfBrMask(selectedClient.cpf)}</strong>
            </span>
          )}
          {selectedClient.phone && (
            <span>
              Telefone: <strong className="text-[#1F1722]">{formatPhoneBrMask(selectedClient.phone)}</strong>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
