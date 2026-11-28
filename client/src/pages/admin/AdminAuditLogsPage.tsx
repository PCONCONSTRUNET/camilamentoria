import React, { useEffect, useState } from 'react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { apiFetch, formatActorRolePtBr, formatAuditActionPtBr, formatDateTimeSp } from '../../lib/api';

interface AuditRow {
  id: string;
  action: string;
  entity_type: string;
  summary: string;
  actor_name: string | null;
  actor_role: string | null;
  ip_address: string | null;
  created_at: string;
}

export function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);

  useEffect(() => {
    apiFetch<{ logs: AuditRow[] }>('/api/admin/audit-logs')
      .then((res) => setLogs(res.logs))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-4 animate-fade-slide">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#3E0049]">
          Registro de Auditoria
        </h1>
        <p className="text-sm text-[#665B69]">
          Histórico de segurança de ações administrativas, pagamentos e integrações.
        </p>
      </div>

      <div className="space-y-2">
        {logs.map((l) => (
          <Card key={l.id} padding="sm" className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="plum">{formatAuditActionPtBr(l.action)}</Badge>
              <span className="text-[11px] text-[#746978]">{formatDateTimeSp(l.created_at).full}</span>
            </div>
            <p className="text-sm font-medium text-[#1F1722]">{l.summary}</p>
            <p className="text-[11px] text-[#665B69]">
              Responsável: {l.actor_name || formatActorRolePtBr(l.actor_role)}
            </p>
          </Card>
        ))}
      </div>
    </div>
  );
}
