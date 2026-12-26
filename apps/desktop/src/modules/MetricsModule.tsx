import { useState } from 'react';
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
import type {
  MetricsTimeseriesResponse,
  WorkspaceMetrics,
} from '@quetzalcoatl/contracts';

interface Props {
  metrics: WorkspaceMetrics | null;
  timeseries?: MetricsTimeseriesResponse | null;
}

const DEMO_SERIES = [
  { label: 'Lun', apiCalls: 42, localRuns: 14 },
  { label: 'Mar', apiCalls: 58, localRuns: 19 },
  { label: 'Mié', apiCalls: 51, localRuns: 23 },
  { label: 'Jue', apiCalls: 74, localRuns: 28 },
  { label: 'Vie', apiCalls: 66, localRuns: 31 },
  { label: 'Sáb', apiCalls: 29, localRuns: 12 },
  { label: 'Dom', apiCalls: 36, localRuns: 16 },
];

const AUDIT_COLORS: Record<'approved' | 'in_review' | 'blocked', string> = {
  approved: '#0D9488',
  in_review: '#F59E0B',
  blocked: '#E11D48',
};

export function MetricsModule({ metrics, timeseries }: Props) {
  const [seriesMode, setSeriesMode] = useState<'real' | 'demo'>('real');

  if (!metrics) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[13px] text-[#647980]">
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
      iconBg: 'bg-[#F0FDFA]',
      tone: 'text-[#0D9488]',
    },
    {
      label: 'ChangeSets auditados',
      value: `${metrics.kpis.auditedChangesets}/${metrics.kpis.totalChangesets}`,
      meta: 'Flujo human-in-the-loop',
      icon: ShieldCheck,
      iconBg: 'bg-[#ECFEFF]',
      tone: 'text-[#0891B2]',
    },
    {
      label: 'Proveedores BYOK',
      value: `${metrics.kpis.configuredProvidersCount}/5`,
      meta: 'Activos en bóveda o Keychain',
      icon: KeyRound,
      iconBg: 'bg-[#FFFBEB]',
      tone: 'text-[#D97706]',
    },
    {
      label: 'Alertas abiertas',
      value: `${metrics.kpis.openWarningsCount}`,
      meta: `${metrics.kpis.criticalWarningsCount} crítica(s)`,
      icon: AlertTriangle,
      iconBg:
        metrics.kpis.criticalWarningsCount > 0 ? 'bg-[#FFF1F2]' : 'bg-[#FFFBEB]',
      tone:
        metrics.kpis.criticalWarningsCount > 0
          ? 'text-[#BE123C]'
          : 'text-[#D97706]',
    },
  ];

  const nonZeroAudit = metrics.auditBreakdown.filter((item) => item.count > 0);
  const totalKanbanCount = metrics.kanbanByColumn.reduce((s, c) => s + c.count, 0);
  const hasProviderKeys = metrics.providerUsage.some((p) => p.configuredKeys > 0);
  const realSeries = timeseries?.points ?? [];
  const hasRealSeries = realSeries.some((p) => p.apiCalls > 0 || p.localRuns > 0);
  const activeSeries = seriesMode === 'demo' ? DEMO_SERIES : realSeries;

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <div>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0F1C20]">
            Analytics y progreso
          </h1>
          <p className="mt-1 text-[13px] text-[#43565C]">
            Telemetría real calculada desde Kanban, bóveda BYOK, advertencias y miembros activos
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kpiCards.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className="qtz-glass-card flex items-start justify-between gap-3 rounded-2xl p-5"
              >
                <div className="space-y-1.5">
                  <div className="text-[12.5px] font-medium text-[#43565C]">
                    {kpi.label}
                  </div>
                  <div className="font-mono text-[28px] font-semibold leading-none tracking-tight text-[#0F1C20] tabular-nums">
                    {kpi.value}
                  </div>
                  <div className="text-[11.5px] text-[#647980]">{kpi.meta}</div>
                </div>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${kpi.iconBg} ${kpi.tone}`}
                >
                  <Icon className="h-4.5 w-4.5" strokeWidth={1.7} aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </div>

        <section className="qtz-glass-card rounded-2xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                  App usage y ejecuciones (últimos 7 días)
                </h2>
                {seriesMode === 'demo' && (
                  <span className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
                    Demo
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] text-[#647980] tabular-nums">
                {timeseries
                  ? `${timeseries.totals.usageRequests} peticiones IA · ${timeseries.totals.tokens.toLocaleString('es-MX')} tokens · ${timeseries.totals.auditEvents} auditorías · ${timeseries.totals.localRuns} runs`
                  : 'Telemetría histórica desde usage_ledger, auditorías y ejecuciones sincronizadas'}
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[#DCE4E2] bg-[#F4F7F6] p-0.5 text-[12px]">
              <button
                type="button"
                onClick={() => setSeriesMode('real')}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  seriesMode === 'real'
                    ? 'bg-white text-[#0F1C20] shadow-sm'
                    : 'text-[#647980] hover:text-[#0F1C20]'
                }`}
              >
                Datos reales
              </button>
              <button
                type="button"
                onClick={() => setSeriesMode('demo')}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                  seriesMode === 'demo'
                    ? 'bg-white text-[#0F1C20] shadow-sm'
                    : 'text-[#647980] hover:text-[#0F1C20]'
                }`}
              >
                Demo
              </button>
            </div>
          </div>

          {seriesMode === 'real' && !hasRealSeries ? (
            <div className="flex h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C2CECB] bg-[#F4F7F6]/70 px-6 text-center">
              <p className="font-display text-[14px] font-semibold text-[#0F1C20]">
                Sin telemetría histórica aún
              </p>
              <p className="mt-1 text-[12px] text-[#647980]">
                Cuando uses el Chat Multi-IA, audites ChangeSets o ejecutes Terminal/Skills, la serie real aparecerá aquí.
              </p>
              <button
                type="button"
                onClick={() => setSeriesMode('demo')}
                className="mt-3 rounded-xl border border-[#DCE4E2] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0F1C20] hover:border-[#0D9488]"
              >
                Previsualizar serie Demo
              </button>
            </div>
          ) : (
            <div className="h-[230px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeSeries} barSize={28}>
                  <CartesianGrid stroke="#C2CECB" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#33484E' }}
                    axisLine={{ stroke: '#C2CECB' }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#43565C' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(13,148,136,0.06)' }}
                    contentStyle={{
                      backgroundColor: 'rgba(255,255,255,0.96)',
                      borderColor: '#DCE4E2',
                      borderRadius: '12px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar
                    dataKey="apiCalls"
                    name="API y auditorías"
                    stackId="ts"
                    fill="#0D9488"
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="localRuns"
                    name="Skills y terminal"
                    stackId="ts"
                    fill="#06B6D4"
                    radius={[6, 6, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <div className="grid gap-5 lg:grid-cols-12">
          <section className="qtz-glass-card rounded-2xl p-5 lg:col-span-8">
            <h2 className="mb-4 font-display text-[15px] font-semibold text-[#0F1C20]">
              Distribución de tareas Kanban
            </h2>
            {totalKanbanCount === 0 ? (
              <div className="flex h-[250px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C2CECB] bg-[#F4F7F6]/70 px-6 text-center">
                <p className="font-display text-[14px] font-semibold text-[#0F1C20]">
                  Sin tareas registradas aún
                </p>
                <p className="mt-1 text-[12px] text-[#647980]">
                  Crea tareas o carga la plantilla de sprint en <strong>Kanban</strong> para poblar esta distribución.
                </p>
              </div>
            ) : (
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.kanbanByColumn} barSize={34}>
                    <CartesianGrid stroke="#C2CECB" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#33484E' }}
                      axisLine={{ stroke: '#C2CECB' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: '#43565C' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(13,148,136,0.06)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.96)',
                        borderColor: '#DCE4E2',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="count"
                      name="Tareas"
                      radius={[8, 8, 0, 0]}
                      isAnimationActive={false}
                    >
                      {metrics.kanbanByColumn.map((entry) => (
                        <Cell
                          key={entry.column}
                          fill={
                            entry.column === 'done'
                              ? '#0D9488'
                              : entry.column === 'in_progress'
                                ? '#06B6D4'
                                : entry.column === 'in_audit'
                                  ? '#F59E0B'
                                  : '#43565C'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="qtz-glass-card rounded-2xl p-5 lg:col-span-4">
            <h2 className="mb-3 font-display text-[15px] font-semibold text-[#0F1C20]">
              Estado de auditorías
            </h2>
            {nonZeroAudit.length === 0 ? (
              <div className="flex h-[210px] items-center justify-center rounded-xl border border-dashed border-[#C2CECB] bg-[#F4F7F6]/70 text-[12px] text-[#647980]">
                Sin auditorías registradas aún
              </div>
            ) : (
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={nonZeroAudit}
                      dataKey="count"
                      nameKey="label"
                      innerRadius={54}
                      outerRadius={80}
                      paddingAngle={3}
                      isAnimationActive={false}
                    >
                      {nonZeroAudit.map((entry) => (
                        <Cell key={entry.label} fill={AUDIT_COLORS[entry.status]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.96)',
                        borderColor: '#DCE4E2',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-2 flex flex-wrap justify-center gap-3 text-[11px] text-[#43565C]">
              {metrics.auditBreakdown.map((item) => (
                <span key={item.status} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: AUDIT_COLORS[item.status] }}
                    aria-hidden="true"
                  />
                  {item.label}:{' '}
                  <strong className="font-mono text-[#0F1C20] tabular-nums">
                    {item.count}
                  </strong>
                </span>
              ))}
            </div>
          </section>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="qtz-glass-card rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-semibold text-[#0F1C20]">
                Capacidad por proveedor BYOK
              </h2>
              {!hasProviderKeys && (
                <span className="rounded-full bg-[#FFFBEB] px-2.5 py-0.5 text-[11px] font-medium text-[#92400E]">
                  Sin llaves activas
                </span>
              )}
            </div>
            {!hasProviderKeys ? (
              <div className="flex h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C2CECB] bg-[#F4F7F6]/70 px-6 text-center">
                <KeyRound className="h-6 w-6 text-[#D97706]" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-medium text-[#0F1C20]">
                  Aún no hay proveedores con llave activa
                </p>
                <p className="mt-1 text-[12px] text-[#647980]">
                  Configura OpenAI, Anthropic, Gemini, Groq u OpenRouter en <strong>Providers & Keys</strong>.
                </p>
              </div>
            ) : (
              <div className="h-[210px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.providerUsage} barSize={28}>
                    <CartesianGrid stroke="#C2CECB" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11.5, fill: '#33484E' }}
                      axisLine={{ stroke: '#C2CECB' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      domain={[
                        0,
                        Math.max(1, ...metrics.providerUsage.map((p) => p.configuredKeys)),
                      ]}
                      tick={{ fontSize: 11.5, fill: '#43565C' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(6,182,212,0.08)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.96)',
                        borderColor: '#DCE4E2',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="configuredKeys"
                      name="Llaves activas"
                      fill="#06B6D4"
                      radius={[8, 8, 0, 0]}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="qtz-glass-card overflow-hidden rounded-2xl">
            <header className="border-b border-[#DCE4E2]/80 bg-[#F4F7F6]/70 px-5 py-3 font-display text-[14px] font-semibold text-[#0F1C20]">
              Actividad por integrante
            </header>
            <table className="w-full text-left text-[12px]">
              <thead className="border-b border-[#DCE4E2]/80 text-[#43565C]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Integrante</th>
                  <th className="px-4 py-2.5 font-medium">Rol</th>
                  <th className="px-4 py-2.5 text-right font-medium">Tareas</th>
                  <th className="px-5 py-2.5 text-right font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE4E2]/70">
                {metrics.memberActivity.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-[#647980]">
                      Sin integrantes activos registrados.
                    </td>
                  </tr>
                ) : (
                  metrics.memberActivity.map((m) => (
                    <tr key={m.userId} className="hover:bg-[#F0FDFA]/50">
                      <td className="px-5 py-2.5 font-medium text-[#0F1C20]">
                        {m.displayName}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded-md bg-[#EBF1EF] px-2 py-0.5 text-[11px] capitalize text-[#43565C]">
                          {m.role}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#43565C] tabular-nums">
                        {m.tasksAssigned}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-[#0F1C20] tabular-nums">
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
