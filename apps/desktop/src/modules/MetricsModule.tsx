import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
} from 'lucide-react';
import type { WorkspaceMetrics } from '@quetzalcoatl/contracts';

interface Props {
  metrics: WorkspaceMetrics | null;
}

const AUDIT_COLORS: Record<'approved' | 'in_review' | 'blocked', string> = {
  approved: '#15803D',
  in_review: '#B45309',
  blocked: '#B91C1C',
};

export function MetricsModule({ metrics }: Props) {
  if (!metrics) {
    return (
      <div className="flex h-full items-center justify-center bg-[#F7F8FB] p-6 text-[13px] text-[#667085]">
        Cargando métricas del workspace...
      </div>
    );
  }

  const kpiCards = [
    {
      label: 'Progreso Kanban',
      value: `${metrics.kpis.kanbanCompletionPct}%`,
      meta: `${metrics.kpis.totalTasks} tareas totales`,
      icon: CheckCircle2,
      iconBg: 'bg-[#ECFDF3]',
      tone: 'text-[#15803D]',
    },
    {
      label: 'ChangeSets auditados',
      value: `${metrics.kpis.auditedChangesets}/${metrics.kpis.totalChangesets}`,
      meta: 'Flujo human-in-the-loop',
      icon: ShieldCheck,
      iconBg: 'bg-[#EEF0FF]',
      tone: 'text-[#635BFF]',
    },
    {
      label: 'Proveedores BYOK',
      value: `${metrics.kpis.configuredProvidersCount}/5`,
      meta: 'Activos en bóveda o Keychain',
      icon: KeyRound,
      iconBg: 'bg-[#F1F3F8]',
      tone: 'text-[#101828]',
    },
    {
      label: 'Alertas abiertas',
      value: `${metrics.kpis.openWarningsCount}`,
      meta: `${metrics.kpis.criticalWarningsCount} crítica(s)`,
      icon: AlertTriangle,
      iconBg:
        metrics.kpis.criticalWarningsCount > 0 ? 'bg-[#FEF2F2]' : 'bg-[#FFFBEB]',
      tone:
        metrics.kpis.criticalWarningsCount > 0
          ? 'text-[#B91C1C]'
          : 'text-[#B45309]',
    },
  ];

  const nonZeroAudit = metrics.auditBreakdown.filter((item) => item.count > 0);
  const donutData =
    nonZeroAudit.length > 0
      ? nonZeroAudit
      : [{ status: 'approved' as const, label: 'Sin datos', count: 1 }];

  return (
    <div className="qtz-enter h-full overflow-y-auto bg-[#F7F8FB] px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[#101828]">
            Analytics y progreso
          </h1>
          <p className="mt-1 text-[13px] text-[#475467]">
            Telemetría calculada desde tareas Kanban, bóveda BYOK, advertencias y actividad por integrante
          </p>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpiCards.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="flex items-start justify-between gap-3 rounded-2xl border border-[#E6E8F0] bg-white p-5"
              >
                <div className="space-y-1.5">
                  <div className="text-[12.5px] font-medium text-[#475467]">
                    {kpi.label}
                  </div>
                  <div className="text-[28px] font-semibold leading-none tracking-tight text-[#101828] tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="text-[11.5px] text-[#667085]">{kpi.meta}</div>
                </div>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${kpi.iconBg} ${kpi.tone}`}
                >
                  <Icon className="h-4.5 w-4.5" strokeWidth={1.6} aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </div>

        {/* Charts grid */}
        <div className="grid gap-5 lg:grid-cols-12">
          <section className="rounded-2xl border border-[#E6E8F0] bg-white p-5 lg:col-span-8">
            <h2 className="mb-4 text-[14px] font-semibold text-[#101828]">
              Distribución de tareas Kanban
            </h2>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.kanbanByColumn} barSize={32}>
                  <CartesianGrid
                    stroke="#E6E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#475467' }}
                    axisLine={{ stroke: '#E6E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#667085' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F7F8FB' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E6E8F0',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="count"
                    name="Tareas"
                    fill="#635BFF"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-2xl border border-[#E6E8F0] bg-white p-5 lg:col-span-4">
            <h2 className="mb-3 text-[14px] font-semibold text-[#101828]">
              Estado de auditorías
            </h2>
            {nonZeroAudit.length === 0 ? (
              <div className="flex h-[220px] items-center justify-center rounded-xl border border-dashed border-[#D5D9E4] bg-[#F7F8FB] text-[12px] text-[#667085]">
                Sin datos aún
              </div>
            ) : (
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="count"
                      nameKey="label"
                      innerRadius={54}
                      outerRadius={80}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {donutData.map((entry) => (
                        <Cell
                          key={entry.label}
                          fill={AUDIT_COLORS[entry.status]}
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E6E8F0',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-2 flex flex-wrap justify-center gap-3 text-[11px] text-[#475467]">
              {metrics.auditBreakdown.map((item) => (
                <span key={item.status} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: AUDIT_COLORS[item.status] }}
                    aria-hidden="true"
                  />
                  {item.label}: <strong className="tabular-nums text-[#101828]">{item.count}</strong>
                </span>
              ))}
            </div>
          </section>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-[#E6E8F0] bg-white p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[#101828]">
                Capacidad y uso por proveedor BYOK
              </h2>
              {metrics.kpis.configuredProvidersCount === 0 && (
                <span className="rounded-full border border-[#E6E8F0] bg-[#F7F8FB] px-2.5 py-0.5 text-[11px] text-[#667085]">
                  Sin llaves activas
                </span>
              )}
            </div>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.providerUsage} barSize={26}>
                  <CartesianGrid
                    stroke="#E6E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#475467' }}
                    axisLine={{ stroke: '#E6E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[
                      0,
                      Math.max(1, ...metrics.providerUsage.map((p) => p.configuredKeys)),
                    ]}
                    tick={{ fontSize: 11, fill: '#667085' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F7F8FB' }}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E6E8F0',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="configuredKeys"
                    name="Llaves activas"
                    fill="#A5A1FF"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white">
            <header className="border-b border-[#E6E8F0] bg-[#F7F8FB] px-5 py-3 text-[13px] font-semibold text-[#101828]">
              Actividad por integrante
            </header>
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-[#E6E8F0] text-[#475467]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Integrante</th>
                  <th className="px-4 py-2.5 font-medium">Rol</th>
                  <th className="px-4 py-2.5 text-right font-medium">Tareas</th>
                  <th className="px-5 py-2.5 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E8F0]">
                {metrics.memberActivity.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-8 text-center text-[#667085]"
                    >
                      Sin integrantes activos registrados.
                    </td>
                  </tr>
                ) : (
                  metrics.memberActivity.map((m) => (
                    <tr key={m.userId} className="hover:bg-[#F7F8FB]">
                      <td className="px-5 py-2.5 font-medium text-[#101828]">
                        {m.displayName}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md border border-[#E6E8F0] bg-[#F7F8FB] px-2 py-0.5 text-[11px] capitalize text-[#475467]">
                          {m.role}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[#475467]">
                        {m.tasksAssigned}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#101828]">
                        {m.actionsCount}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </div>
      </div>
    </div>
  );
}
