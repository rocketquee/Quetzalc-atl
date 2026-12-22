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
  approved: '#16A34A',
  in_review: '#D97706',
  blocked: '#DC2626',
};

export function MetricsModule({ metrics }: Props) {
  if (!metrics) {
    return (
      <div className="p-6 text-xs text-[var(--text-secondary)]">
        Cargando métricas del workspace…
      </div>
    );
  }

  const kpiCards = [
    {
      label: 'Progreso Kanban',
      value: `${metrics.kpis.kanbanCompletionPct}%`,
      meta: `${metrics.kpis.totalTasks} tareas totales`,
      icon: CheckCircle2,
      tone: 'text-[var(--status-pass)]',
    },
    {
      label: 'ChangeSets auditados',
      value: `${metrics.kpis.auditedChangesets}/${metrics.kpis.totalChangesets}`,
      meta: 'Flujo human-in-the-loop',
      icon: ShieldCheck,
      tone: 'text-[var(--accent-primary)]',
    },
    {
      label: 'Proveedores BYOK',
      value: `${metrics.kpis.configuredProvidersCount}/5`,
      meta: 'Activos en bóveda/Keychain',
      icon: KeyRound,
      tone: 'text-[var(--text-primary)]',
    },
    {
      label: 'Alertas abiertas',
      value: `${metrics.kpis.openWarningsCount}`,
      meta: `${metrics.kpis.criticalWarningsCount} crítica(s)`,
      icon: AlertTriangle,
      tone:
        metrics.kpis.criticalWarningsCount > 0
          ? 'text-[var(--status-fail)]'
          : 'text-[var(--status-warn)]',
    },
  ];

  const nonZeroAudit = metrics.auditBreakdown.filter((item) => item.count > 0);
  const donutData =
    nonZeroAudit.length > 0
      ? nonZeroAudit
      : [{ status: 'approved' as const, label: 'Sin datos', count: 1 }];

  return (
    <div className="h-full overflow-y-auto px-6 py-5">
      <div className="mx-auto max-w-5xl space-y-5">
        <div>
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">
            Métricas / Progreso
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Estado real del proyecto calculado desde tareas Kanban, bóveda BYOK, advertencias y miembros activos.
          </p>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {kpiCards.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="space-y-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-secondary)]">
                  <span>{kpi.label}</span>
                  <Icon className={`h-3.5 w-3.5 ${kpi.tone}`} />
                </div>
                <div className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] tabular-nums">
                  {kpi.value}
                </div>
                <div className="text-[10px] text-[var(--text-secondary)]">
                  {kpi.meta}
                </div>
              </div>
            );
          })}
        </div>

        {/* Charts grid */}
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4 lg:col-span-2">
            <h2 className="mb-3 text-xs font-semibold text-[var(--text-primary)]">
              Distribución de tareas Kanban
            </h2>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.kanbanByColumn} barSize={32}>
                  <CartesianGrid
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                  <Bar
                    dataKey="count"
                    name="Tareas"
                    fill="#2563EB"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
            <h2 className="mb-3 text-xs font-semibold text-[var(--text-primary)]">
              Estado de auditorías
            </h2>
            <div className="h-[180px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="count"
                    nameKey="label"
                    innerRadius={48}
                    outerRadius={72}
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
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-3 text-[10px] text-[var(--text-secondary)]">
              {metrics.auditBreakdown.map((item) => (
                <span key={item.status} className="inline-flex items-center gap-1">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: AUDIT_COLORS[item.status] }}
                  />
                  {item.label}: <strong className="tabular-nums">{item.count}</strong>
                </span>
              ))}
            </div>
          </section>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)] p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">
                Capacidad / Tokens por proveedor BYOK
              </h2>
              {metrics.kpis.configuredProvidersCount === 0 && (
                <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                  Sin llaves activas
                </span>
              )}
            </div>
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.providerUsage} barSize={24}>
                  <CartesianGrid
                    stroke="#E2E8F0"
                    strokeDasharray="3 3"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: '#475569' }}
                    axisLine={{ stroke: '#E2E8F0' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={[0, Math.max(1, ...metrics.providerUsage.map((p) => p.configuredKeys))]}
                    tick={{ fontSize: 10, fill: '#475569' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '11px',
                    }}
                  />
                  <Bar
                    dataKey="configuredKeys"
                    name="Llaves activas"
                    fill="#16A34A"
                    radius={[5, 5, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-canvas)]">
            <header className="border-b border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs font-semibold text-[var(--text-primary)]">
              Actividad por integrante
            </header>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] text-[10px] uppercase tracking-wide text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2 font-medium">Integrante</th>
                  <th className="px-4 py-2 font-medium">Rol</th>
                  <th className="px-4 py-2 text-right font-medium">Tareas</th>
                  <th className="px-4 py-2 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {metrics.memberActivity.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-6 text-center text-[var(--text-secondary)]"
                    >
                      Sin integrantes activos registrados.
                    </td>
                  </tr>
                ) : (
                  metrics.memberActivity.map((m) => (
                    <tr key={m.userId}>
                      <td className="px-4 py-2 font-medium text-[var(--text-primary)]">
                        {m.displayName}
                      </td>
                      <td className="px-4 py-2">
                        <span className="rounded border border-[var(--border-default)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          {m.role}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {m.tasksAssigned}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-[var(--text-primary)]">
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
