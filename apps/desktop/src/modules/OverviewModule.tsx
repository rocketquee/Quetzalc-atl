import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  MoreHorizontal,
  Server,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  ChangeSetRecord,
  CustomProviderRecord,
  MaskedProviderKey,
  MetricsTimeseriesResponse,
  WorkspaceMetrics,
} from '@quetzalcoatl/contracts';
import type { HealthResponse, ServerWakeState } from '../lib/api.ts';
import type { ExecutionRun } from '../lib/executions.ts';
import {
  EXTENDED_PROVIDERS_CATALOG,
  type ProviderWorkspacePrefs,
} from '../lib/providers-catalog.ts';
import { ProviderMark } from '../components/brand/BrandMarks.tsx';

export type BackendHealthState = 'checking' | 'live' | 'sleeping' | 'error';

interface OverviewModuleProps {
  metrics: WorkspaceMetrics | null;
  timeseries?: MetricsTimeseriesResponse | null;
  keys: MaskedProviderKey[];
  changesets: ChangeSetRecord[];
  executions: ExecutionRun[];
  health: HealthResponse | null;
  healthState: BackendHealthState;
  healthLatencyMs: number | null;
  wakeState?: ServerWakeState;
  providerPrefs: ProviderWorkspacePrefs;
  customProviders?: CustomProviderRecord[];
  onToggleProvider: (id: string) => void;
  onRefreshHealth: () => Promise<void>;
  onNavigate: (
    nav:
      | 'analytics'
      | 'skills'
      | 'terminal'
      | 'byok'
      | 'executions'
      | 'audit'
      | 'settings',
  ) => void;
  onOpenTerminalDock: () => void;
}

const DEMO_USAGE_SERIES = [
  { label: 'Lun', apiCalls: 42, localRuns: 14 },
  { label: 'Mar', apiCalls: 58, localRuns: 19 },
  { label: 'Mié', apiCalls: 51, localRuns: 23 },
  { label: 'Jue', apiCalls: 74, localRuns: 28 },
  { label: 'Vie', apiCalls: 66, localRuns: 31 },
  { label: 'Sáb', apiCalls: 29, localRuns: 12 },
  { label: 'Dom', apiCalls: 36, localRuns: 16 },
];

type PillStatus = 'Active' | 'Pending' | 'Warning' | 'Offline';

const STATUS_BADGE: Record<
  PillStatus,
  { bg: string; text: string; dot: string; border: string }
> = {
  Active: {
    bg: 'bg-[#EFF7F6]',
    text: 'text-[#0B4747]',
    dot: 'bg-[#0F5C5C]',
    border: 'border-[#B8DADA]',
  },
  Warning: {
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#92400E]',
    dot: 'bg-[#F59E0B]',
    border: 'border-[#FDE68A]',
  },
  Pending: {
    bg: 'bg-[#ECFEFF]',
    text: 'text-[#0E7490]',
    dot: 'bg-[#06B6D4]',
    border: 'border-[#A5F3FC]',
  },
  Offline: {
    bg: 'bg-[#FFF1F2]',
    text: 'text-[#BE123C]',
    dot: 'bg-[#E11D48]',
    border: 'border-[#FECDD3]',
  },
};

export function OverviewModule({
  metrics,
  timeseries,
  keys,
  changesets,
  executions,
  health,
  healthState,
  healthLatencyMs,
  wakeState,
  providerPrefs,
  customProviders = [],
  onToggleProvider,
  onRefreshHealth,
  onNavigate,
  onOpenTerminalDock,
}: OverviewModuleProps) {
  const [dataMode, setDataMode] = useState<'real' | 'demo'>('real');
  const [showApiSeries, setShowApiSeries] = useState(true);
  const [showLocalSeries, setShowLocalSeries] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const realUsageData = useMemo(() => {
    if (timeseries && timeseries.points.length > 0) {
      const buckets = timeseries.points.map((p) => ({
        key: p.date,
        label: p.label,
        apiCalls: p.apiCalls,
        localRuns: p.localRuns,
      }));
      const bucketMap = new Map(buckets.map((b) => [b.key, b]));
      for (const run of executions) {
        if (run.synced) continue;
        const bucket = bucketMap.get(run.startedAt.slice(0, 10));
        if (!bucket) continue;
        if (run.kind === 'api') bucket.apiCalls += 1;
        else bucket.localRuns += 1;
      }
      return buckets;
    }

    const dayLabels = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const now = new Date();
    const buckets: Array<{
      key: string;
      label: string;
      apiCalls: number;
      localRuns: number;
    }> = [];

    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const isoDay = d.toISOString().slice(0, 10);
      buckets.push({
        key: isoDay,
        label: dayLabels[d.getDay()] ?? isoDay.slice(5),
        apiCalls: 0,
        localRuns: 0,
      });
    }

    const bucketMap = new Map(buckets.map((b) => [b.key, b]));

    for (const run of executions) {
      const bucket = bucketMap.get(run.startedAt.slice(0, 10));
      if (!bucket) continue;
      if (run.kind === 'api') bucket.apiCalls += 1;
      else bucket.localRuns += 1;
    }

    for (const cs of changesets) {
      const bucket = bucketMap.get(cs.createdAt.slice(0, 10));
      if (bucket) bucket.apiCalls += 1;
    }

    const totalProviderReqs =
      metrics?.providerUsage.reduce((sum, p) => sum + p.requests, 0) ?? 0;
    const todayBucket = buckets[buckets.length - 1];
    if (todayBucket && totalProviderReqs > 0) {
      todayBucket.apiCalls += totalProviderReqs;
    }

    return buckets;
  }, [timeseries, executions, changesets, metrics]);

  const hasRealTelemetry = useMemo(
    () => realUsageData.some((d) => d.apiCalls > 0 || d.localRuns > 0),
    [realUsageData],
  );

  const chartData = dataMode === 'demo' ? DEMO_USAGE_SERIES : realUsageData;
  const chartTotalApi = chartData.reduce((s, d) => s + d.apiCalls, 0);
  const chartTotalLocal = chartData.reduce((s, d) => s + d.localRuns, 0);
  const chartTotal =
    (showApiSeries ? chartTotalApi : 0) + (showLocalSeries ? chartTotalLocal : 0);

  const totalExecutionsCount =
    executions.length +
    (metrics?.kpis.auditedChangesets ?? 0) +
    (metrics?.providerUsage.reduce((sum, p) => sum + p.requests, 0) ?? 0);

  const successfulLocalRuns = executions.filter((r) => r.status === 'success').length;
  const completionPct = metrics?.kpis.kanbanCompletionPct ?? 0;
  const totalTasks = metrics?.kpis.totalTasks ?? 0;
  const configuredProviders = metrics?.kpis.configuredProvidersCount ?? 0;
  const openWarnings = metrics?.kpis.openWarningsCount ?? 0;

  const pinnedItems = useMemo(() => {
    const favorites = new Set(providerPrefs.favorites);
    const list = EXTENDED_PROVIDERS_CATALOG.filter((p) => favorites.has(p.id));
    const extras = customProviders.map((cp) => ({
      id: cp.providerId,
      brandId: 'custom' as const,
      name: cp.name,
      category: 'cloud_llm' as const,
      backendByokId: cp.providerId,
      description: `${cp.protocol} · ${cp.defaultModel}`,
      defaultBaseUrl: cp.baseUrl,
      requiresSecret: cp.requiresApiKey,
      models: [cp.defaultModel],
      probePath: '/models',
      authStyle: 'bearer' as const,
    }));
    const combined = [
      ...(list.length > 0 ? list : EXTENDED_PROVIDERS_CATALOG.slice(0, 6)),
      ...extras,
    ];
    return combined.slice(0, 9);
  }, [providerPrefs.favorites, customProviders]);

  const stackRows = pinnedItems.map((item) => {
    const enabled = providerPrefs.enabled[item.id] ?? false;
    const hasKey = item.backendByokId
      ? keys.some((k) => k.provider === item.backendByokId)
      : false;
    const modelLabel =
      providerPrefs.defaultModel[item.id] ?? item.models[0] ?? '';

    let status: PillStatus = 'Pending';
    let subtitle = item.description;

    if (!enabled) {
      status = 'Pending';
      subtitle = 'Desactivado en este workspace';
    } else if (item.id === 'render') {
      status =
        healthState === 'live'
          ? 'Active'
          : healthState === 'sleeping'
            ? 'Warning'
            : healthState === 'checking'
              ? 'Pending'
              : 'Offline';
      subtitle =
        wakeState?.status === 'waking'
          ? `Despertando en Render (${wakeState.nextRetryInSec}s)`
          : healthState === 'live'
            ? `Live · ${healthLatencyMs ?? 0} ms`
            : healthState === 'sleeping'
              ? 'Iniciando o en reposo'
              : 'Sin respuesta de /health';
    } else if (item.id === 'aiven') {
      status =
        health?.storeMode === 'postgres'
          ? 'Active'
          : health?.storeMode === 'memory'
            ? 'Warning'
            : 'Pending';
      subtitle =
        health?.storeMode === 'postgres'
          ? `PostgreSQL + ${health.queueEngine}`
          : 'Esperando estado de DB';
    } else if (item.id === 'github') {
      status = changesets.length > 0 ? 'Active' : 'Pending';
      subtitle =
        changesets.length > 0
          ? `${changesets.length} ChangeSet(s) vinculados`
          : 'OAuth / Webhook listo';
    } else if (hasKey) {
      status = 'Active';
      subtitle = modelLabel ? `${modelLabel} · Llave lista` : 'Llave configurada';
    } else if (item.requiresSecret) {
      status = 'Warning';
      subtitle = modelLabel ? `${modelLabel} · Sin llave` : 'Sin llave configurada';
    }

    return { item, enabled, status, subtitle };
  });

  const activeServicesCount = stackRows.filter((r) => r.status === 'Active').length;

  return (
    <div className="qtz-enter h-full overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#0A1210]">
              Resumen operativo
            </h1>
            <p className="mt-1 text-[13px] text-[#43565C]">
              Estado del Control Plane, ejecuciones recientes y proveedores activos del equipo
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenTerminalDock}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white/85 px-4 text-[13px] font-medium text-[#0A1210] transition-colors hover:border-[#0F5C5C] hover:text-[#0B4747]"
            >
              <Terminal className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              Abrir terminal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('skills')}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#0F5C5C] px-4 text-[13px] font-medium text-white shadow-[0_8px_20px_-8px_rgba(13,148,136,0.55)] transition-colors hover:bg-[#0B4747]"
            >
              <Wrench className="h-4 w-4" strokeWidth={1.6} aria-hidden="true" />
              Gestionar skills
            </button>
          </div>
        </div>

        {/* 3 Equal-Height KPI Cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="qtz-glass-card qtz-glass-card-interactive flex items-start justify-between gap-4 rounded-2xl p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#43565C]">
                Ejecuciones registradas
              </div>
              <div className="font-mono text-[30px] font-semibold leading-none tracking-tight text-[#0A1210] tabular-nums">
                {totalExecutionsCount}
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EFF7F6] px-2 py-0.5 font-medium text-[#0B4747] tabular-nums">
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  {executions.length > 0
                    ? `${Math.round((successfulLocalRuns / executions.length) * 100)}%`
                    : '0%'}
                </span>
                <span className="text-[#647980]">
                  éxito local ({executions.length} runs)
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EFF7F6] text-[#0F5C5C]">
              <Activity className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
          </div>

          <div className="qtz-glass-card qtz-glass-card-interactive flex items-start justify-between gap-4 rounded-2xl p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#43565C]">
                Progreso del workspace
              </div>
              <div className="font-mono text-[30px] font-semibold leading-none tracking-tight text-[#0A1210] tabular-nums">
                {completionPct}%
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                {openWarnings > 0 ? (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF1F2] px-2 py-0.5 font-medium text-[#BE123C] tabular-nums">
                    <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                    {openWarnings}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EFF7F6] px-2 py-0.5 font-medium text-[#0B4747]">
                    Sin alertas
                  </span>
                )}
                <span className="text-[#647980] tabular-nums">
                  {totalTasks} tareas en Kanban
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ECFEFF] text-[#0891B2]">
              <CheckCircle2 className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
          </div>

          <div className="qtz-glass-card qtz-glass-card-interactive flex items-start justify-between gap-4 rounded-2xl p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#43565C]">
                Servicios activos
              </div>
              <div className="font-mono text-[30px] font-semibold leading-none tracking-tight text-[#0A1210] tabular-nums">
                {activeServicesCount}/{stackRows.length}
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium tabular-nums ${
                    configuredProviders > 0
                      ? 'bg-[#EFF7F6] text-[#0B4747]'
                      : 'bg-[#FFFBEB] text-[#92400E]'
                  }`}
                >
                  {configuredProviders}/5 BYOK
                </span>
                <span className="text-[#647980]">
                  {health?.storeMode === 'postgres'
                    ? 'Aiven PostgreSQL en línea'
                    : 'Pendiente estado DB'}
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FFFBEB] text-[#D97706]">
              <Server className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
          </div>
        </div>

        {/* Main Asymmetric Row */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* App usage stacked bar chart */}
          <section className="qtz-glass-card flex flex-col rounded-2xl p-5 xl:col-span-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-[16px] font-semibold text-[#0A1210]">
                    Uso y ejecuciones
                  </h2>
                  {dataMode === 'demo' && (
                    <span className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#92400E]">
                      Demo
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[#647980]">
                  Últimos 7 días entre llamadas al Control Plane y runs locales
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F8FAFA] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setDataMode('real')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    dataMode === 'real'
                      ? 'bg-white text-[#0A1210] shadow-sm'
                      : 'text-[#647980] hover:text-[#0A1210]'
                  }`}
                >
                  Datos reales
                </button>
                <button
                  type="button"
                  onClick={() => setDataMode('demo')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    dataMode === 'demo'
                      ? 'bg-white text-[#0A1210] shadow-sm'
                      : 'text-[#647980] hover:text-[#0A1210]'
                  }`}
                >
                  Demo
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB]/80 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowApiSeries((v) => !v)}
                  aria-pressed={showApiSeries}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                    showApiSeries
                      ? 'border-[#B8DADA] bg-[#EFF7F6] text-[#0A1210]'
                      : 'border-[#E5E7EB] bg-white text-[#647980] opacity-60'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#0F5C5C]" aria-hidden="true" />
                  API y auditorías
                  <span className="font-mono text-[11px] text-[#43565C] tabular-nums">
                    {chartTotalApi}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLocalSeries((v) => !v)}
                  aria-pressed={showLocalSeries}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors ${
                    showLocalSeries
                      ? 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0A1210]'
                      : 'border-[#E5E7EB] bg-white text-[#647980] opacity-60'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#06B6D4]" aria-hidden="true" />
                  Skills y terminal
                  <span className="font-mono text-[11px] text-[#43565C] tabular-nums">
                    {chartTotalLocal}
                  </span>
                </button>
              </div>
              <div className="text-[12px] text-[#43565C] tabular-nums">
                Total:{' '}
                <strong className="font-mono font-semibold text-[#0A1210]">
                  {chartTotal}
                </strong>
                {dataMode === 'demo' && (
                  <span className="ml-2 font-medium text-[#D97706]">
                    +18.4% vs semana anterior
                  </span>
                )}
              </div>
            </div>

            {dataMode === 'real' && !hasRealTelemetry ? (
              <div className="mt-4 flex h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-[#C2CECB] bg-[#F8FAFA]/70 px-6 text-center">
                <Activity className="h-7 w-7 text-[#0F5C5C]" strokeWidth={1.6} aria-hidden="true" />
                <div className="mt-3 font-display text-[15px] font-semibold text-[#0A1210]">
                  Sin datos aún en los últimos 7 días
                </div>
                <p className="mt-1 max-w-md text-[12.5px] text-[#43565C]">
                  Ejecuta una skill, corre un comando en la terminal o audita un ChangeSet para ver la telemetría real aquí.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenTerminalDock}
                    className="rounded-xl bg-[#0F5C5C] px-3.5 py-2 text-[12px] font-medium text-white hover:bg-[#0B4747]"
                  >
                    Abrir terminal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDataMode('demo')}
                    className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-[12px] font-medium text-[#0A1210] hover:border-[#0F5C5C]"
                  >
                    Previsualizar serie Demo
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    barSize={28}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke="#E5E7EB"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: '#43565C' }}
                      axisLine={{ stroke: '#E5E7EB' }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: '#647980' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(13,148,136,0.06)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(255,255,255,0.95)',
                        border: '1px solid #E5E7EB',
                        borderRadius: '12px',
                        boxShadow: '0 8px 24px rgba(11,18,21,0.1)',
                        fontSize: '12px',
                        color: '#0A1210',
                      }}
                    />
                    {showApiSeries && (
                      <Bar
                        dataKey="apiCalls"
                        name="API y auditorías"
                        stackId="usage"
                        fill="#0F5C5C"
                        radius={showLocalSeries ? [0, 0, 0, 0] : [6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                    {showLocalSeries && (
                      <Bar
                        dataKey="localRuns"
                        name="Skills y terminal"
                        stackId="usage"
                        fill="#2A8C82"
                        radius={[6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Pinned / Active Providers Quick Panel */}
          <section className="qtz-glass-card flex flex-col rounded-2xl p-5 xl:col-span-4">
            <div className="flex items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="font-display text-[16px] font-semibold text-[#0A1210]">
                  Proveedores y servicios
                </h2>
                <p className="mt-0.5 text-[12px] text-[#647980]">
                  Favoritos y estado rápido del stack
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('byok')}
                className="text-[12px] font-medium text-[#0B4747] hover:underline"
              >
                Ver catálogo
              </button>
            </div>

            <div className="divide-y divide-[#E5E7EB]/70">
              {stackRows.map(({ item, enabled, status, subtitle }) => {
                const badge = STATUS_BADGE[status];
                const menuOpen = openMenuId === item.id;
                return (
                  <div
                    key={item.id}
                    className="relative flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark provider={item.brandId} className="h-9 w-9 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[#0A1210]">
                          {item.name}
                        </div>
                        <div className="truncate text-[11.5px] text-[#647980]">
                          {subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.bg} ${badge.text} ${badge.border}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} aria-hidden="true" />
                        {status}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId((prev) => (prev === item.id ? null : item.id))
                        }
                        aria-label={`Acciones para ${item.name}`}
                        className="rounded-lg p-1 text-[#647980] hover:bg-[#EBF1EF] hover:text-[#0A1210]"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div
                          role="menu"
                          className="absolute top-11 right-0 z-20 w-44 rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-xl"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onToggleProvider(item.id);
                            }}
                            className="flex w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-[#0A1210] hover:bg-[#F8FAFA]"
                          >
                            {enabled ? 'Desactivar' : 'Activar'}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              if (item.id === 'render') void onRefreshHealth();
                              else onNavigate('byok');
                            }}
                            className="flex w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#43565C] hover:bg-[#F8FAFA]"
                          >
                            {item.id === 'render' ? 'Verificar salud' : 'Configurar'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Recent Local Executions */}
        <section className="qtz-glass-card overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-[#E5E7EB]/80 px-5 py-3.5">
            <h2 className="font-display text-[14.5px] font-semibold text-[#0A1210]">
              Últimas ejecuciones locales
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('executions')}
              className="text-[12px] font-medium text-[#0B4747] hover:underline"
            >
              Ver historial completo
            </button>
          </div>
          {executions.length === 0 ? (
            <div className="px-5 py-8 text-center text-[13px] text-[#647980]">
              Sin ejecuciones locales aún. Las corridas de Terminal y Skills aparecerán aquí.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[#E5E7EB]/80 bg-[#F8FAFA]/70 text-[#43565C]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Ejecución</th>
                    <th className="px-4 py-2.5 font-medium">Tipo</th>
                    <th className="px-4 py-2.5 font-medium">Estado</th>
                    <th className="px-4 py-2.5 text-right font-medium">Duración</th>
                    <th className="px-5 py-2.5 text-right font-medium">Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]/70">
                  {executions.slice(0, 5).map((run) => (
                    <tr key={run.id} className="hover:bg-[#EFF7F6]/50">
                      <td className="px-5 py-2.5 font-medium text-[#0A1210]">
                        <div className="max-w-md truncate">{run.title}</div>
                      </td>
                      <td className="px-4 py-2.5 capitalize text-[#43565C]">
                        {run.kind}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            run.status === 'success'
                              ? 'border-[#B8DADA] bg-[#EFF7F6] text-[#0B4747]'
                              : run.status === 'error'
                                ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]'
                                : 'border-[#A5F3FC] bg-[#ECFEFF] text-[#0E7490]'
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#43565C] tabular-nums">
                        {run.durationMs < 1000
                          ? `${run.durationMs} ms`
                          : `${(run.durationMs / 1000).toFixed(2)} s`}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-[#647980] tabular-nums">
                        {new Date(run.startedAt).toLocaleTimeString('es-MX', {
                          hour12: false,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
