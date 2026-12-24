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
  MaskedProviderKey,
  WorkspaceMetrics,
} from '@quetzalcoatl/contracts';
import type { HealthResponse } from '../lib/api.ts';
import type { ExecutionRun } from '../lib/executions.ts';
import {
  ProviderMark,
  type BrandProviderId,
} from '../components/brand/BrandMarks.tsx';

export type BackendHealthState = 'checking' | 'live' | 'sleeping' | 'error';

interface OverviewModuleProps {
  metrics: WorkspaceMetrics | null;
  keys: MaskedProviderKey[];
  changesets: ChangeSetRecord[];
  executions: ExecutionRun[];
  health: HealthResponse | null;
  healthState: BackendHealthState;
  healthLatencyMs: number | null;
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

type StackStatus = 'Active' | 'Expiring' | 'Pending' | 'Offline';

interface StackRow {
  id: BrandProviderId;
  name: string;
  subtitle: string;
  status: StackStatus;
  detail: string;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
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

const STATUS_STYLES: Record<
  StackStatus,
  { bg: string; text: string; dot: string; border: string }
> = {
  Active: {
    bg: 'bg-[#ECFDF3]',
    text: 'text-[#15803D]',
    dot: 'bg-[#15803D]',
    border: 'border-[#BBF7D0]',
  },
  Expiring: {
    bg: 'bg-[#FFFBEB]',
    text: 'text-[#B45309]',
    dot: 'bg-[#B45309]',
    border: 'border-[#FDE68A]',
  },
  Pending: {
    bg: 'bg-[#EEF0FF]',
    text: 'text-[#4338CA]',
    dot: 'bg-[#635BFF]',
    border: 'border-[#C7D2FE]',
  },
  Offline: {
    bg: 'bg-[#FEF2F2]',
    text: 'text-[#B91C1C]',
    dot: 'bg-[#B91C1C]',
    border: 'border-[#FECACA]',
  },
};

export function OverviewModule({
  metrics,
  keys,
  changesets,
  executions,
  health,
  healthState,
  healthLatencyMs,
  onRefreshHealth,
  onNavigate,
  onOpenTerminalDock,
}: OverviewModuleProps) {
  const [dataMode, setDataMode] = useState<'real' | 'demo'>('real');
  const [showApiSeries, setShowApiSeries] = useState(true);
  const [showLocalSeries, setShowLocalSeries] = useState(true);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const realUsageData = useMemo(() => {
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
      const key = run.startedAt.slice(0, 10);
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      if (run.kind === 'api') {
        bucket.apiCalls += 1;
      } else {
        bucket.localRuns += 1;
      }
    }

    for (const cs of changesets) {
      const key = cs.createdAt.slice(0, 10);
      const bucket = bucketMap.get(key);
      if (bucket) {
        bucket.apiCalls += 1;
      }
    }

    const totalProviderReqs =
      metrics?.providerUsage.reduce((sum, p) => sum + p.requests, 0) ?? 0;
    const todayBucket = buckets[buckets.length - 1];
    if (todayBucket && totalProviderReqs > 0) {
      todayBucket.apiCalls += totalProviderReqs;
    }

    return buckets;
  }, [executions, changesets, metrics]);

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

  const successfulLocalRuns = executions.filter(
    (r) => r.status === 'success',
  ).length;
  const completionPct = metrics?.kpis.kanbanCompletionPct ?? 0;
  const totalTasks = metrics?.kpis.totalTasks ?? 0;
  const configuredProviders = metrics?.kpis.configuredProvidersCount ?? 0;

  const hasKeyFor = (provider: 'openai' | 'anthropic' | 'gemini') =>
    keys.some((k) => k.provider === provider);

  const openRouterFallback = keys.some((k) => k.provider === 'openrouter');

  const stackRows: StackRow[] = [
    {
      id: 'openai',
      name: 'OpenAI',
      subtitle: hasKeyFor('openai')
        ? 'GPT-4.1 · Llave activa'
        : openRouterFallback
          ? 'Vía OpenRouter'
          : 'Sin llave configurada',
      status: hasKeyFor('openai')
        ? 'Active'
        : openRouterFallback
          ? 'Pending'
          : 'Pending',
      detail: 'API BYOK',
      primaryActionLabel: 'Configurar llave',
      onPrimaryAction: () => onNavigate('byok'),
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      subtitle: hasKeyFor('anthropic')
        ? 'Claude Sonnet · Llave activa'
        : openRouterFallback
          ? 'Vía OpenRouter'
          : 'Sin llave configurada',
      status: hasKeyFor('anthropic')
        ? 'Active'
        : openRouterFallback
          ? 'Pending'
          : 'Pending',
      detail: 'API BYOK',
      primaryActionLabel: 'Configurar llave',
      onPrimaryAction: () => onNavigate('byok'),
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      subtitle: hasKeyFor('gemini')
        ? 'Gemini 2.5 · Llave activa'
        : openRouterFallback
          ? 'Vía OpenRouter'
          : 'Sin llave configurada',
      status: hasKeyFor('gemini')
        ? 'Active'
        : openRouterFallback
          ? 'Pending'
          : 'Pending',
      detail: 'API + OAuth',
      primaryActionLabel: 'Configurar llave',
      onPrimaryAction: () => onNavigate('byok'),
    },
    {
      id: 'github',
      name: 'GitHub',
      subtitle:
        changesets.length > 0
          ? `${changesets.length} ChangeSet(s) vinculados`
          : 'Webhook / App listo para conectar',
      status: changesets.length > 0 ? 'Active' : 'Pending',
      detail: 'CI & PRs',
      primaryActionLabel: 'Abrir auditoría',
      onPrimaryAction: () => onNavigate('audit'),
    },
    {
      id: 'render',
      name: 'Render',
      subtitle:
        healthState === 'live'
          ? `Control Plane · ${healthLatencyMs ?? 0} ms`
          : healthState === 'sleeping'
            ? 'Iniciando o en reposo'
            : healthState === 'checking'
              ? 'Verificando /health'
              : 'Sin respuesta del backend',
      status:
        healthState === 'live'
          ? 'Active'
          : healthState === 'sleeping'
            ? 'Expiring'
            : healthState === 'checking'
              ? 'Pending'
              : 'Offline',
      detail: 'API host',
      primaryActionLabel: 'Verificar salud',
      onPrimaryAction: () => void onRefreshHealth(),
    },
    {
      id: 'aiven',
      name: 'Aiven',
      subtitle:
        health?.storeMode === 'postgres'
          ? `PostgreSQL + ${health.queueEngine}`
          : health?.storeMode === 'memory'
            ? 'Modo memoria local'
            : 'Esperando estado de /health',
      status:
        health?.storeMode === 'postgres'
          ? 'Active'
          : health?.storeMode === 'memory'
            ? 'Expiring'
            : 'Pending',
      detail: 'Database',
      primaryActionLabel: 'Ver analíticas',
      onPrimaryAction: () => onNavigate('analytics'),
    },
  ];

  const activeServicesCount = stackRows.filter((r) => r.status === 'Active').length;
  const openWarnings = metrics?.kpis.openWarningsCount ?? 0;

  return (
    <div className="qtz-enter h-full overflow-y-auto bg-[#F7F8FB] px-6 py-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[#101828]">
              Resumen operativo
            </h1>
            <p className="mt-1 text-[13px] text-[#475467]">
              Estado del Control Plane, ejecuciones recientes y servicios conectados en tiempo real
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenTerminalDock}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-[#E6E8F0] bg-white px-3.5 text-[13px] font-medium text-[#101828] transition-colors hover:border-[#635BFF] hover:text-[#635BFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
            >
              <Terminal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Abrir terminal
            </button>
            <button
              type="button"
              onClick={() => onNavigate('skills')}
              className="inline-flex h-9 items-center gap-2 rounded-[10px] bg-[#635BFF] px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-[#5248F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] focus-visible:ring-offset-2"
            >
              <Wrench className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              Gestionar skills
            </button>
          </div>
        </div>

        {/* 3 Equal-Height Top KPI Cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#E6E8F0] bg-white p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#475467]">
                Ejecuciones registradas
              </div>
              <div className="text-[30px] font-semibold leading-none tracking-tight text-[#101828] tabular-nums">
                {totalExecutionsCount}
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#ECFDF3] px-2 py-0.5 font-medium text-[#15803D] tabular-nums">
                  <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  {executions.length > 0
                    ? `${Math.round((successfulLocalRuns / executions.length) * 100)}%`
                    : '0%'}
                </span>
                <span className="text-[#667085]">
                  tasa local exitosa ({executions.length} runs)
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EEF0FF] text-[#635BFF]">
              <Activity className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            </span>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#E6E8F0] bg-white p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#475467]">
                Progreso del workspace
              </div>
              <div className="text-[30px] font-semibold leading-none tracking-tight text-[#101828] tabular-nums">
                {completionPct}%
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                {openWarnings > 0 ? (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FEF2F2] px-2 py-0.5 font-medium text-[#B91C1C] tabular-nums">
                    <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                    {openWarnings}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-[#ECFDF3] px-2 py-0.5 font-medium text-[#15803D]">
                    Sin alertas
                  </span>
                )}
                <span className="text-[#667085] tabular-nums">
                  {totalTasks} tareas en Kanban
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ECFDF3] text-[#15803D]">
              <CheckCircle2 className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            </span>
          </div>

          <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#E6E8F0] bg-white p-5">
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[#475467]">
                Servicios activos
              </div>
              <div className="text-[30px] font-semibold leading-none tracking-tight text-[#101828] tabular-nums">
                {activeServicesCount}/{stackRows.length}
              </div>
              <div className="flex items-center gap-1.5 text-[12px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium tabular-nums ${
                    healthState === 'live'
                      ? 'bg-[#ECFDF3] text-[#15803D]'
                      : 'bg-[#FFFBEB] text-[#B45309]'
                  }`}
                >
                  {configuredProviders}/5 BYOK
                </span>
                <span className="text-[#667085]">
                  {health?.storeMode === 'postgres'
                    ? 'Aiven PostgreSQL en línea'
                    : 'Pendiente de conexión DB'}
                </span>
              </div>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F1F3F8] text-[#101828]">
              <Server className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
            </span>
          </div>
        </div>

        {/* Main Asymmetric Content Row */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* App Usage & Executions Chart */}
          <section className="flex flex-col rounded-2xl border border-[#E6E8F0] bg-white p-5 xl:col-span-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold text-[#101828]">
                    App usage y ejecuciones
                  </h2>
                  {dataMode === 'demo' && (
                    <span className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[11px] font-medium text-[#B45309]">
                      Demo
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[12px] text-[#667085]">
                  Actividad de los últimos 7 días entre llamadas al Control Plane y runs locales
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="group"
                  aria-label="Origen de datos de la gráfica"
                  className="inline-flex rounded-[10px] border border-[#E6E8F0] bg-[#F7F8FB] p-0.5 text-[12px]"
                >
                  <button
                    type="button"
                    onClick={() => setDataMode('real')}
                    className={`rounded-[8px] px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                      dataMode === 'real'
                        ? 'bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    Datos reales
                  </button>
                  <button
                    type="button"
                    onClick={() => setDataMode('demo')}
                    className={`rounded-[8px] px-2.5 py-1 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                      dataMode === 'demo'
                        ? 'bg-white text-[#101828] shadow-[0_1px_2px_rgba(16,24,40,0.06)]'
                        : 'text-[#667085] hover:text-[#101828]'
                    }`}
                  >
                    Demo
                  </button>
                </div>
              </div>
            </div>

            {/* Interactive Legend + Summary */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E8F0] pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowApiSeries((v) => !v)}
                  aria-pressed={showApiSeries}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                    showApiSeries
                      ? 'border-[#C7D2FE] bg-[#EEF0FF] text-[#101828]'
                      : 'border-[#E6E8F0] bg-white text-[#667085] opacity-60'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#635BFF]" aria-hidden="true" />
                  API y auditorías
                  <span className="font-mono text-[11px] text-[#475467] tabular-nums">
                    {chartTotalApi}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLocalSeries((v) => !v)}
                  aria-pressed={showLocalSeries}
                  className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] ${
                    showLocalSeries
                      ? 'border-[#C7D2FE] bg-[#F7F8FB] text-[#101828]'
                      : 'border-[#E6E8F0] bg-white text-[#667085] opacity-60'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#A5A1FF]" aria-hidden="true" />
                  Skills y terminal
                  <span className="font-mono text-[11px] text-[#475467] tabular-nums">
                    {chartTotalLocal}
                  </span>
                </button>
              </div>
              <div className="text-[12px] text-[#475467] tabular-nums">
                Total periodo:{' '}
                <strong className="font-semibold text-[#101828]">{chartTotal}</strong>
                {dataMode === 'demo' && (
                  <span className="ml-2 text-[#15803D]">+18.4% vs semana anterior</span>
                )}
              </div>
            </div>

            {dataMode === 'real' && !hasRealTelemetry ? (
              <div className="flex h-[300px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D5D9E4] bg-[#F7F8FB] px-6 text-center mt-4">
                <Activity className="h-7 w-7 text-[#667085]" strokeWidth={1.5} aria-hidden="true" />
                <div className="mt-3 text-[14px] font-medium text-[#101828]">
                  Sin datos aún en los últimos 7 días
                </div>
                <p className="mt-1 max-w-md text-[12px] text-[#475467]">
                  Ejecuta una skill, corre un comando en la terminal o audita un ChangeSet para ver la telemetría real aquí.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={onOpenTerminalDock}
                    className="rounded-lg bg-[#635BFF] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#5248F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
                  >
                    Abrir terminal
                  </button>
                  <button
                    type="button"
                    onClick={() => setDataMode('demo')}
                    className="rounded-lg border border-[#E6E8F0] bg-white px-3 py-1.5 text-[12px] font-medium text-[#101828] hover:border-[#635BFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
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
                        border: '1px solid #E6E8F0',
                        borderRadius: '10px',
                        boxShadow: '0 4px 12px rgba(16, 24, 40, 0.08)',
                        fontSize: '12px',
                        color: '#101828',
                      }}
                    />
                    {showApiSeries && (
                      <Bar
                        dataKey="apiCalls"
                        name="API y auditorías"
                        stackId="usage"
                        fill="#635BFF"
                        radius={showLocalSeries ? [0, 0, 0, 0] : [6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                    {showLocalSeries && (
                      <Bar
                        dataKey="localRuns"
                        name="Skills y terminal"
                        stackId="usage"
                        fill="#A5A1FF"
                        radius={[6, 6, 0, 0]}
                        isAnimationActive={false}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          {/* Providers & Stack Status List */}
          <section className="flex flex-col rounded-2xl border border-[#E6E8F0] bg-white p-5 xl:col-span-4">
            <div className="flex items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="text-[15px] font-semibold text-[#101828]">
                  Proveedores y servicios
                </h2>
                <p className="mt-0.5 text-[12px] text-[#667085]">
                  Modelos BYOK e infraestructura
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('byok')}
                className="text-[12px] font-medium text-[#635BFF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] rounded"
              >
                Ver llaves
              </button>
            </div>

            <div className="divide-y divide-[#E6E8F0]">
              {stackRows.map((row) => {
                const badge = STATUS_STYLES[row.status];
                const menuOpen = openMenuId === row.id;
                return (
                  <div
                    key={row.id}
                    className="relative flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ProviderMark
                        provider={row.id}
                        className="h-9 w-9 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[#101828]">
                          {row.name}
                        </div>
                        <div className="truncate text-[12px] text-[#667085]">
                          {row.subtitle}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.bg} ${badge.text} ${badge.border}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${badge.dot}`}
                          aria-hidden="true"
                        />
                        {row.status}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuId((prev) => (prev === row.id ? null : row.id))
                        }
                        aria-label={`Acciones para ${row.name}`}
                        aria-expanded={menuOpen}
                        className="rounded-lg p-1 text-[#667085] transition-colors hover:bg-[#F7F8FB] hover:text-[#101828] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF]"
                      >
                        <MoreHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                      </button>

                      {menuOpen && (
                        <div
                          role="menu"
                          className="absolute top-12 right-0 z-20 w-44 rounded-xl border border-[#E6E8F0] bg-white p-1 shadow-[0_8px_24px_rgba(16,24,40,0.08)]"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              row.onPrimaryAction();
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium text-[#101828] hover:bg-[#F7F8FB]"
                          >
                            {row.primaryActionLabel}
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onOpenTerminalDock();
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#475467] hover:bg-[#F7F8FB] hover:text-[#101828]"
                          >
                            Abrir terminal
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setOpenMenuId(null);
                              onNavigate('executions');
                            }}
                            className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#475467] hover:bg-[#F7F8FB] hover:text-[#101828]"
                          >
                            Ver ejecuciones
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

        {/* Recent Executions Compact Table */}
        <section className="overflow-hidden rounded-2xl border border-[#E6E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#E6E8F0] px-5 py-3.5">
            <h2 className="text-[14px] font-semibold text-[#101828]">
              Últimas ejecuciones locales
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('executions')}
              className="text-[12px] font-medium text-[#635BFF] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#635BFF] rounded"
            >
              Ver historial completo
            </button>
          </div>
          {executions.length === 0 ? (
            <div className="px-5 py-8 text-center text-[13px] text-[#667085]">
              Sin ejecuciones locales aún. Las corridas de Terminal y Skills aparecerán aquí.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-[#E6E8F0] bg-[#F7F8FB] text-[#475467]">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">Ejecución</th>
                    <th className="px-4 py-2.5 font-medium">Tipo</th>
                    <th className="px-4 py-2.5 font-medium">Estado</th>
                    <th className="px-4 py-2.5 text-right font-medium">Duración</th>
                    <th className="px-5 py-2.5 text-right font-medium">Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E8F0]">
                  {executions.slice(0, 5).map((run) => (
                    <tr key={run.id} className="hover:bg-[#F7F8FB]">
                      <td className="px-5 py-2.5 font-medium text-[#101828]">
                        <div className="max-w-md truncate">{run.title}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[#475467] capitalize">
                        {run.kind}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            run.status === 'success'
                              ? 'border-[#BBF7D0] bg-[#ECFDF3] text-[#15803D]'
                              : run.status === 'error'
                                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                                : 'border-[#C7D2FE] bg-[#EEF0FF] text-[#4338CA]'
                          }`}
                        >
                          {run.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[#475467] tabular-nums">
                        {run.durationMs < 1000
                          ? `${run.durationMs} ms`
                          : `${(run.durationMs / 1000).toFixed(2)} s`}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono text-[#667085] tabular-nums">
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
