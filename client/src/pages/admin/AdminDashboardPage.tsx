import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Circle,
  CreditCard,
  Repeat,
  TrendingUp,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import {
  apiFetch,
  BILLING_CYCLE_LABELS,
  formatCurrencyBrl,
  formatDateTimeSp,
  type BillingCycle,
} from '../../lib/api';

interface DashboardData {
  metrics: {
    totalMembers: number;
    activeMembers: number;
    newClients: number;
    paymentsApprovedCount: number;
    paymentsApprovedCents: number;
    paymentsPendingCount: number;
    paymentsPendingCents: number;
    upcomingMentorships: number;
    completedMentorships: number;
    totalRevenueCents: number;
    monthRevenueCents: number;
    activeMensalSubscriptions: number;
    activePackage6Subscriptions: number;
    certificatesIssuedCount: number;
  };
  charts: {
    revenueByMonth: Array<{
      monthKey: string;
      label: string;
      totalCents: number;
      count: number;
    }>;
    revenueByProduct: Array<{
      id: string;
      name: string;
      billingCycle: string;
      subscribersCount: number;
      revenueCents: number;
    }>;
    paymentMethods: Array<{
      method: string;
      label: string;
      count: number;
      totalCents: number;
    }>;
    sessionsStatus: {
      completed: number;
      scheduled: number;
      canceled: number;
    };
    certificateProgress: {
      eligible6Count: number;
      inProgressCount: number;
      notStartedCount: number;
    };
  };
  upcomingSessions: Array<{
    id: string;
    title: string;
    starts_at: string;
    duration_minutes: number;
    client_name: string;
    conference_status: string;
    meet_url: string | null;
    manual_meet_url: string | null;
  }>;
  setupChecklist?: {
    hasActiveProducts: boolean;
    hasContactConfigured: boolean;
    hasPaymentGatewayConfigured: boolean;
    hasGoogleConnected: boolean;
    hasIntroVideo: boolean;
    hasChangedDefaultPassword: boolean;
  };
}

const DONUT_COLORS = ['#3E0049', '#C98C0E', '#1C6445', '#7C3AED', '#B45309'];

export function AdminDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [chartMode, setChartMode] = useState<'combo' | 'area'>('combo');

  useEffect(() => {
    apiFetch<DashboardData>('/api/admin/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white" />
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="h-72 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white lg:col-span-7" />
          <div className="h-72 animate-pulse rounded-2xl border border-[#E8E1D9] bg-white lg:col-span-5" />
        </div>
      </div>
    );
  }

  const m = data?.metrics;
  const charts = data?.charts;

  const kpis = [
    {
      label: 'Membros ativos',
      value: String(m?.activeMembers ?? 0),
      sub: `${m?.totalMembers ?? 0} total • +${m?.newClients ?? 0} novos (30d)`,
      icon: UserCheck,
      accent: 'border-t-[#3E0049]',
    },
    {
      label: 'Assinaturas Mensais',
      value: String(m?.activeMensalSubscriptions ?? 0),
      sub: 'Planos 1–2 sessões ativos',
      icon: Repeat,
      accent: 'border-t-[#C98C0E]',
    },
    {
      label: 'Pacotes 6 Sessões',
      value: String(m?.activePackage6Subscriptions ?? 0),
      sub: 'Planos semestrais ativos',
      icon: Calendar,
      accent: 'border-t-[#3E0049]',
    },
    {
      label: 'Faturamento do mês',
      value: formatCurrencyBrl(m?.monthRevenueCents ?? 0),
      sub: `Total acumulado: ${formatCurrencyBrl(m?.totalRevenueCents ?? 0)}`,
      icon: TrendingUp,
      accent: 'border-t-[#1C6445]',
    },
    {
      label: 'Pagamentos recebidos',
      value: formatCurrencyBrl(m?.paymentsApprovedCents ?? 0),
      sub: `${m?.paymentsApprovedCount ?? 0} aprovado(s)`,
      icon: CreditCard,
      accent: 'border-t-[#1C6445]',
    },
    {
      label: 'Pagamentos pendentes',
      value: formatCurrencyBrl(m?.paymentsPendingCents ?? 0),
      sub: `${m?.paymentsPendingCount ?? 0} aguardando`,
      icon: CreditCard,
      accent: 'border-t-[#C98C0E]',
    },
    {
      label: 'Sessões realizadas',
      value: String(m?.completedMentorships ?? 0),
      sub: `${m?.upcomingMentorships ?? 0} próxima(s) agendada(s)`,
      icon: Video,
      accent: 'border-t-[#3E0049]',
    },
    {
      label: 'Certificados emitidos',
      value: String(m?.certificatesIssuedCount ?? 0),
      sub: 'Conclusão após 6 sessões',
      icon: Award,
      accent: 'border-t-[#C98C0E]',
    },
  ];

  // Revenue SVG Chart calculations
  const months = charts?.revenueByMonth ?? [];
  const maxRevenue = Math.max(10000, ...months.map((item) => item.totalCents));
  const svgW = 560;
  const svgH = 195;
  const padL = 18;
  const padR = 18;
  const padT = 22;
  const padB = 28;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;
  const points = months.map((item, idx) => {
    const x =
      months.length <= 1 ? padL + innerW / 2 : padL + (idx * innerW) / (months.length - 1);
    const ratio = item.totalCents / maxRevenue;
    const y = padT + innerH - ratio * innerH;
    return { ...item, x, y, idx };
  });
  const linePolyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    points.length > 0
      ? `M ${points[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} ` +
        points.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ') +
        ` L ${points[points.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

  const activePoint = hoveredMonthIdx !== null ? points[hoveredMonthIdx] : points[points.length - 1];

  // Product Distribution Donut calculations
  const productsChart = charts?.revenueByProduct ?? [];
  const totalProductVal = productsChart.reduce(
    (acc, item) => acc + (item.revenueCents > 0 ? item.revenueCents : item.subscribersCount * 100),
    0,
  );
  const donutRadius = 56;
  const donutCirc = 2 * Math.PI * donutRadius;
  let runningOffset = 0;
  const donutSegments = productsChart.map((item, i) => {
    const rawVal = item.revenueCents > 0 ? item.revenueCents : item.subscribersCount * 100;
    const share = totalProductVal > 0 ? rawVal / totalProductVal : 0;
    const dash = share * donutCirc;
    const segment = {
      ...item,
      color: DONUT_COLORS[i % DONUT_COLORS.length],
      sharePercent: Math.round(share * 100),
      dashArray: `${dash} ${donutCirc}`,
      dashOffset: -runningOffset,
    };
    runningOffset += dash;
    return segment;
  });

  // Sessions Funnel & Certificate Progress
  const sess = charts?.sessionsStatus ?? { completed: 0, scheduled: 0, canceled: 0 };
  const totalSess = sess.completed + sess.scheduled + sess.canceled;
  const certProg = charts?.certificateProgress ?? {
    eligible6Count: 0,
    inProgressCount: 0,
    notStartedCount: 0,
  };
  const totalCertBucket =
    certProg.eligible6Count + certProg.inProgressCount + certProg.notStartedCount;

  // Payment methods & approval rate
  const payMethods = charts?.paymentMethods ?? [];
  const totalApprovedCents = m?.paymentsApprovedCents ?? 0;
  const totalPendingCents = m?.paymentsPendingCents ?? 0;
  const totalAllPayCents = totalApprovedCents + totalPendingCents;
  const approvalRate =
    totalAllPayCents > 0 ? Math.round((totalApprovedCents / totalAllPayCents) * 100) : 100;

  return (
    <div className="space-y-4 sm:space-y-6 animate-fade-slide">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#3E0049] sm:text-3xl">
            Visão Geral
          </h1>
          <p className="text-xs text-[#665B69] sm:text-sm">
            Mentoria ELO — Camila Machado • Controle de sessões, assinaturas, conteúdos e faturamento.
          </p>
        </div>
        <div className="no-scrollbar -mx-3.5 flex gap-2 overflow-x-auto px-3.5 pb-0.5 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          <Link to="/studio-elo-7k9m/clientes" className="shrink-0">
            <Button size="sm" variant="secondary" className="whitespace-nowrap">
              <Users className="h-3.5 w-3.5" />
              Clientes
            </Button>
          </Link>
          <Link to="/studio-elo-7k9m/assinaturas" className="shrink-0">
            <Button size="sm" variant="outline" className="whitespace-nowrap">
              <Repeat className="h-3.5 w-3.5" />
              Assinaturas
            </Button>
          </Link>
          <Link to="/studio-elo-7k9m/conteudos" className="shrink-0">
            <Button size="sm" variant="outline" className="whitespace-nowrap">
              <BookOpen className="h-3.5 w-3.5" />
              Conteúdos
            </Button>
          </Link>
          <Link to="/studio-elo-7k9m/certificados" className="shrink-0">
            <Button size="sm" variant="outline" className="whitespace-nowrap">
              <Award className="h-3.5 w-3.5" />
              Certificados
            </Button>
          </Link>
          <Link to="/studio-elo-7k9m/mentorias" className="shrink-0">
            <Button size="sm" variant="primary" className="whitespace-nowrap">
              Agenda 1:1
            </Button>
          </Link>
        </div>
      </div>

      {/* Guided Production Launch Checklist */}
      {data?.setupChecklist &&
        (() => {
          const cl = data.setupChecklist;
          const items = [
            {
              done: cl.hasPaymentGatewayConfigured,
              label: 'Configurar Mercado Pago (Pix e Cartão)',
              to: '/studio-elo-7k9m/gateways',
            },
            {
              done: cl.hasActiveProducts,
              label: 'Cadastrar pacotes / planos na Landing Page',
              to: '/studio-elo-7k9m/produtos',
            },
            {
              done: cl.hasContactConfigured,
              label: 'Preencher WhatsApp e e-mail de atendimento',
              to: '/studio-elo-7k9m/configuracoes',
            },
            {
              done: cl.hasChangedDefaultPassword,
              label: 'Atualizar senha inicial da administradora',
              to: '/studio-elo-7k9m/configuracoes?tab=seguranca',
            },
            {
              done: cl.hasIntroVideo,
              label: 'Adicionar vídeo de apresentação na Home',
              to: '/studio-elo-7k9m/configuracoes?tab=video',
            },
            {
              done: cl.hasGoogleConnected,
              label: 'Conectar Google Calendar & Meet (opcional)',
              to: '/studio-elo-7k9m/configuracoes?integracao=google',
            },
          ];
          const doneCount = items.filter((i) => i.done).length;
          if (doneCount === items.length) return null;

          return (
            <Card padding="sm" className="border-[#E5D3A7] bg-[#FFFDF8] space-y-3 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#9A6306]">
                    Checklist de Lançamento ({doneCount}/{items.length} concluídos)
                  </p>
                  <p className="text-xs text-[#594E5C]">
                    Complete os passos abaixo para deixar a plataforma pronta para receber vendas em produção.
                  </p>
                </div>
                <div className="h-2 w-28 overflow-hidden rounded-full bg-[#EFE5CD]">
                  <div
                    className="h-full rounded-full bg-[#3E0049] transition-all"
                    style={{ width: `${Math.round((doneCount / items.length) * 100)}%` }}
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => (
                  <Link
                    key={item.label}
                    to={item.to}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      item.done
                        ? 'border-[#CFEAD9] bg-[#F4FBF7] text-[#17553B]'
                        : 'border-[#E6DFEC] bg-white text-[#3E0049] hover:border-[#3E0049]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {item.done ? (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1C6445]" />
                      ) : (
                        <Circle className="h-4 w-4 shrink-0 text-[#C98C0E]" />
                      )}
                      <span className={item.done ? 'line-through opacity-80 truncate' : 'truncate'}>
                        {item.label}
                      </span>
                    </span>
                    {!item.done && <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-70" />}
                  </Link>
                ))}
              </div>
            </Card>
          );
        })()}

      {/* 4x2 Balanced KPI Grid (2-col on mobile to eliminate vertical bloat) */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <Card
              key={item.label}
              padding="sm"
              className={`flex items-start justify-between gap-2 border-t-[3px] p-3 sm:gap-3 sm:p-4 ${item.accent}`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-semibold text-[#594E5C] sm:text-xs">
                  {item.label}
                </p>
                <p className="mt-1 truncate text-base font-bold text-[#3E0049] sm:mt-1.5 sm:text-lg">
                  {item.value}
                </p>
                {item.sub && (
                  <p className="mt-0.5 line-clamp-1 text-[10px] text-[#665B69] sm:text-[11px]">
                    {item.sub}
                  </p>
                )}
              </div>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E2D0E7] bg-[#F4ECF6] text-[#3E0049] sm:h-10 sm:w-10 sm:rounded-xl">
                <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
            </Card>
          );
        })}
      </div>

      {/* Top Row Charts: Monthly Revenue Curve/Bars + Plan Distribution Donut */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Desempenho Financeiro (6 meses)
              </p>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Evolução de Faturamento
              </h2>
            </div>
            <div className="flex items-center gap-1 rounded-xl border border-[#E8E1D9] bg-[#FAF8F5] p-1">
              <button
                type="button"
                onClick={() => setChartMode('combo')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  chartMode === 'combo'
                    ? 'bg-[#3E0049] text-white'
                    : 'text-[#594E5C] hover:text-[#1F1722]'
                }`}
              >
                Barras + Curva
              </button>
              <button
                type="button"
                onClick={() => setChartMode('area')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  chartMode === 'area'
                    ? 'bg-[#3E0049] text-white'
                    : 'text-[#594E5C] hover:text-[#1F1722]'
                }`}
              >
                Área Contínua
              </button>
            </div>
          </div>

          {activePoint && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3.5 py-2 text-xs">
              <span className="font-semibold text-[#3E0049]">
                Mês selecionado: <strong>{activePoint.label}</strong>
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[#594E5C]">{activePoint.count} venda(s)</span>
                <span className="font-bold text-[#1C6445]">
                  {formatCurrencyBrl(activePoint.totalCents)}
                </span>
              </div>
            </div>
          )}

          <div className="w-full overflow-hidden">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-52 w-full" role="img" aria-label="Gráfico de evolução de faturamento">
              <defs>
                <linearGradient id="eloRevGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3E0049" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#3E0049" stopOpacity="0.02" />
                </linearGradient>
                <linearGradient id="eloBarGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#C98C0E" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#3E0049" stopOpacity="0.88" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                const gy = padT + innerH - step * innerH;
                return (
                  <line
                    key={step}
                    x1={padL}
                    x2={svgW - padR}
                    y1={gy}
                    y2={gy}
                    stroke="#EFEAE4"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Gradient Area */}
              {areaPath && <path d={areaPath} fill="url(#eloRevGrad)" />}

              {/* Vertical Bars when in Combo Mode */}
              {chartMode === 'combo' &&
                points.map((p) => {
                  const barW = 28;
                  const barH = Math.max(4, padT + innerH - p.y);
                  const isActive = activePoint?.idx === p.idx;
                  return (
                    <rect
                      key={`bar-${p.monthKey}`}
                      x={p.x - barW / 2}
                      y={p.y}
                      width={barW}
                      height={barH}
                      rx="6"
                      fill="url(#eloBarGrad)"
                      opacity={isActive ? 0.95 : 0.45}
                      className="cursor-pointer transition-opacity"
                      onMouseEnter={() => setHoveredMonthIdx(p.idx)}
                      onClick={() => setHoveredMonthIdx(p.idx)}
                    />
                  );
                })}

              {/* Trend Line */}
              {linePolyline && (
                <polyline
                  fill="none"
                  stroke="#3E0049"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={linePolyline}
                />
              )}

              {/* Data Nodes & Labels */}
              {points.map((p) => {
                const isActive = activePoint?.idx === p.idx;
                return (
                  <g
                    key={`node-${p.monthKey}`}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredMonthIdx(p.idx)}
                    onClick={() => setHoveredMonthIdx(p.idx)}
                  >
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isActive ? 6.5 : 4.5}
                      fill="#FFFFFF"
                      stroke={isActive ? '#C98C0E' : '#3E0049'}
                      strokeWidth={isActive ? 3 : 2.5}
                    />
                    <text
                      x={p.x}
                      y={svgH - 7}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={isActive ? '700' : '500'}
                      fill={isActive ? '#3E0049' : '#665B69'}
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </Card>

        {/* Donut Chart: Plan Distribution */}
        <Card className="flex flex-col justify-between space-y-4 overflow-hidden lg:col-span-5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
              Mix de Pacotes
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
              Receita por Plano
            </h2>
          </div>

          <div className="flex flex-col items-center gap-4">
            <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90" role="img" aria-label="Gráfico de distribuição por plano">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke="#F1ECE6"
                  strokeWidth="18"
                />
                {donutSegments.map((seg) => (
                  <circle
                    key={seg.id}
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="18"
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                  />
                ))}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#665B69]">
                  Total
                </span>
                <span className="text-sm font-bold text-[#3E0049]">
                  {formatCurrencyBrl(m?.totalRevenueCents ?? 0)}
                </span>
              </div>
            </div>

            <div className="w-full min-w-0 space-y-2">
              {donutSegments.length === 0 ? (
                <p className="text-xs text-[#665B69]">Nenhum plano cadastrado.</p>
              ) : (
                donutSegments.map((seg) => (
                  <div
                    key={seg.id}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#1F1722]">{seg.name}</p>
                        <p className="truncate text-[10px] text-[#665B69]">
                          {BILLING_CYCLE_LABELS[seg.billingCycle as BillingCycle] ?? seg.billingCycle} •{' '}
                          {seg.subscribersCount} ativa(s)
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-bold text-[#3E0049]">{seg.sharePercent}%</p>
                      <p className="text-[10px] text-[#665B69]">
                        {formatCurrencyBrl(seg.revenueCents)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Bottom Row Charts: Sessions & Certificate Funnel + Payment Methods & Approval Gauge */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Acompanhamento 1:1
              </p>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Sessões & Meta Certificado (6/6)
              </h2>
            </div>
            <Link to="/studio-elo-7k9m/assinaturas" className="text-xs font-semibold text-[#3E0049] hover:underline">
              Gerenciar →
            </Link>
          </div>

          {/* Stacked Bar of Mentorship Status */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#433946]">
              <span>Status geral das sessões ({totalSess})</span>
              <span className="text-[#1C6445]">{sess.completed} realizada(s)</span>
            </div>
            <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
              {totalSess > 0 && (
                <>
                  <div
                    className="bg-[#1C6445] transition-all"
                    style={{ width: `${(sess.completed / totalSess) * 100}%` }}
                    title={`Realizadas: ${sess.completed}`}
                  />
                  <div
                    className="bg-[#C98C0E] transition-all"
                    style={{ width: `${(sess.scheduled / totalSess) * 100}%` }}
                    title={`Agendadas: ${sess.scheduled}`}
                  />
                  <div
                    className="bg-[#9E2A3B] transition-all"
                    style={{ width: `${(sess.canceled / totalSess) * 100}%` }}
                    title={`Canceladas: ${sess.canceled}`}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap gap-4 text-[11px] text-[#594E5C]">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#1C6445]" />
                Realizadas ({sess.completed})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#C98C0E]" />
                Agendadas ({sess.scheduled})
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#9E2A3B]" />
                Canceladas ({sess.canceled})
              </span>
            </div>
          </div>

          {/* Student Certificate Journey Funnel */}
          <div className="space-y-2.5 border-t border-[#EFEAE4] pt-3">
            <p className="text-xs font-semibold text-[#3E0049]">
              Progresso das alunas para Certificado de Conclusão
            </p>
            {[
              {
                label: 'Aptas ao Certificado (6+ sessões)',
                count: certProg.eligible6Count,
                color: 'bg-[#1C6445]',
              },
              {
                label: 'Em acompanhamento (1 a 5 sessões)',
                count: certProg.inProgressCount,
                color: 'bg-[#3E0049]',
              },
              {
                label: 'Aguardando 1ª sessão',
                count: certProg.notStartedCount,
                color: 'bg-[#D4C4D8]',
              },
            ].map((row) => {
              const pct = totalCertBucket > 0 ? Math.round((row.count / totalCertBucket) * 100) : 0;
              return (
                <div key={row.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#433946]">{row.label}</span>
                    <span className="font-semibold text-[#1F1722]">
                      {row.count} aluna(s) ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#F2ECE5]">
                    <div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A86F05]">
                Conversão & Recebimentos
              </p>
              <h2 className="font-display text-2xl font-semibold text-[#3E0049]">
                Meios de Pagamento
              </h2>
            </div>
            <Link to="/studio-elo-7k9m/financeiro" className="text-xs font-semibold text-[#3E0049] hover:underline">
              Ver financeiro →
            </Link>
          </div>

          {/* Approval Rate Gauge */}
          <div className="rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#3E0049]">Taxa de aprovação financeira</span>
              <span className="text-sm font-bold text-[#1C6445]">{approvalRate}%</span>
            </div>
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#E8E1D9]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#3E0049] to-[#1C6445]"
                style={{ width: `${approvalRate}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-[#594E5C]">
              <span>Aprovado: {formatCurrencyBrl(totalApprovedCents)}</span>
              <span>Pendente: {formatCurrencyBrl(totalPendingCents)}</span>
            </div>
          </div>

          {/* Proportional Bars by Payment Method */}
          <div className="space-y-2.5">
            {payMethods.length === 0 ? (
              <p className="text-xs text-[#665B69]">Nenhum pagamento aprovado registrado ainda.</p>
            ) : (
              payMethods.map((pm, idx) => {
                const pct =
                  totalApprovedCents > 0 ? Math.round((pm.totalCents / totalApprovedCents) * 100) : 0;
                const barColors = ['bg-[#3E0049]', 'bg-[#C98C0E]', 'bg-[#1C6445]'];
                return (
                  <div key={pm.method} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1F1722]">
                        {pm.label} <span className="font-normal text-[#665B69]">({pm.count}x)</span>
                      </span>
                      <span className="font-bold text-[#3E0049]">
                        {formatCurrencyBrl(pm.totalCents)} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#EFEAE4]">
                      <div
                        className={`h-full rounded-full ${barColors[idx % barColors.length]}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </Card>
      </div>

      {/* Upcoming Mentorships */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xl font-semibold text-[#3E0049] sm:text-2xl">
            Próximas Mentorias Individuais
          </h2>
          <Link
            to="/studio-elo-7k9m/mentorias"
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#3E0049] hover:underline"
          >
            Ver agenda →
          </Link>
        </div>

        {!data?.upcomingSessions.length ? (
          <p className="text-sm text-[#665B69]">Nenhuma mentoria individual agendada no momento.</p>
        ) : (
          <div className="space-y-2.5">
            {data.upcomingSessions.map((s) => {
              const fmt = formatDateTimeSp(s.starts_at);
              const link = s.manual_meet_url || s.meet_url;
              return (
                <div
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EFEAE4] bg-[#FAF8F5] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1F1722]">{s.title}</p>
                    <p className="text-xs text-[#665B69]">
                      {s.client_name} • {fmt.full} ({s.duration_minutes} min)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={link ? 'success' : 'warning'}>
                      {link ? 'Link pronto' : 'Sem link'}
                    </Badge>
                    {link && (
                      <a href={link} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="secondary">
                          Abrir Meet
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
