import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, Check, Sparkles } from 'lucide-react';
import { formatCurrency, formatPercent } from '../lib/format';
import type { WorkspacePayload, WorkspaceTab } from '../types/business';

interface OverviewViewProps {
  workspace: WorkspacePayload;
  darkMode: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onOpenLogExpense: () => void;
  onResolveAnomaly: (id: number) => Promise<void>;
  onOpenCopilot: () => void;
}

export function OverviewView({
  workspace,
  darkMode,
  onNavigate,
  onOpenLogExpense,
  onResolveAnomaly,
  onOpenCopilot,
}: OverviewViewProps) {
  const [chartMode, setChartMode] = useState<'spend' | 'runway'>('spend');
  const [showResolved, setShowResolved] = useState(false);
  const { analytics } = workspace;

  const historicalTimeline = useMemo(
    () => analytics.timeline.filter((pt) => !pt.isForecast),
    [analytics.timeline]
  );

  const visibleAnomalies = useMemo(() => {
    const items = showResolved
      ? workspace.aiAnomalies
      : workspace.aiAnomalies.filter((a) => !a.resolved);
    return items.slice(0, 7);
  }, [workspace.aiAnomalies, showResolved]);

  const openAnomalyCount = useMemo(
    () => workspace.aiAnomalies.filter((a) => !a.resolved).length,
    [workspace.aiAnomalies]
  );

  const gridStroke = darkMode ? '#1F2937' : '#E2E8F0';
  const axisColor = darkMode ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
    borderColor: darkMode ? '#334155' : '#E2E8F0',
    color: darkMode ? '#F8FAFC' : '#0F172A',
    borderRadius: '6px',
    fontSize: '12px',
  };

  return (
    <div className="space-y-8">
      {/* View 1 Top Section: 4 Live KPI Cards with MoM % Trend Deltas */}
      <section aria-label="Executive Financial KPIs">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] dark:divide-[#1F2937]">
          {/* 1. Total Revenue */}
          <div className="p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              Total Revenue (Monthly)
            </div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
              {formatCurrency(analytics.monthlyRevenue)}
            </div>
            <div
              className={`mt-1.5 text-xs font-mono-num ${
                analytics.revenueDeltaPct >= 0
                  ? 'text-[#16A34A] dark:text-[#4ADE80]'
                  : 'text-[#DC2626] dark:text-[#F87171]'
              }`}
            >
              {formatPercent(analytics.revenueDeltaPct, true)} MoM · {workspace.organizationName}
            </div>
          </div>

          {/* 2. Active Burn Rate */}
          <div className="p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              Active Burn Rate
            </div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
              {formatCurrency(analytics.actualSpend)}
            </div>
            <div
              className={`mt-1.5 text-xs font-mono-num ${
                analytics.spendVariance > 0
                  ? 'text-[#DC2626] dark:text-[#F87171]'
                  : 'text-[#16A34A] dark:text-[#4ADE80]'
              }`}
            >
              {formatPercent(analytics.burnDeltaPct, true)} MoM ·{' '}
              {analytics.spendVariance > 0 ? '+' : ''}
              {formatCurrency(analytics.spendVariance)} vs plan
            </div>
          </div>

          {/* 3. Net Margin % */}
          <div className="p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              Net Margin %
            </div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
              {formatPercent(analytics.netMarginPct)}
            </div>
            <div
              className={`mt-1.5 text-xs font-mono-num ${
                analytics.marginDeltaPts >= 0
                  ? 'text-[#16A34A] dark:text-[#4ADE80]'
                  : 'text-[#DC2626] dark:text-[#F87171]'
              }`}
            >
              {analytics.marginDeltaPts >= 0 ? '+' : ''}
              {analytics.marginDeltaPts.toFixed(1)} pts MoM · {formatCurrency(analytics.netCashflow)} net
            </div>
          </div>

          {/* 4. Cash Runway */}
          <div className="p-5">
            <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
              Cash Runway & 90-Day Outlook
            </div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
              {analytics.runwayMonths ? `${analytics.runwayMonths} mo` : formatCurrency(analytics.cashBalance)}
            </div>
            <div
              className={`mt-1.5 text-xs font-mono-num ${
                analytics.runwayMonths && analytics.runwayMonths < 9
                  ? 'text-[#DC2626] dark:text-[#F87171]'
                  : 'text-[#16A34A] dark:text-[#4ADE80]'
              }`}
            >
              {analytics.runwayMonths
                ? `Cash ${formatCurrency(analytics.cashBalance)} · 90d ${formatCurrency(analytics.runway90dCash)}`
                : `Cash-Flow Positive · 90d ${formatCurrency(analytics.runway90dCash)}`}
            </div>
          </div>
        </div>
      </section>

      {/* View 1 Main Asymmetric Split: Left ~65% Dual-Series Chart | Right ~35% Live AI Risk & Anomaly Feed */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left ~65% (8 cols): Planned Budget vs. Actual Spend + Cash Runway Projection */}
        <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {chartMode === 'spend'
                  ? 'Planned Budget vs. Actual Spend'
                  : '90-Day & 6-Month Cash Runway Projection'}
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {chartMode === 'spend'
                  ? 'Monthly budget plan versus live operating burn updated in real time via WebSockets'
                  : `OLS cashflow projection with 95% confidence interval (R² ${analytics.rSquared.toFixed(2)})`}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#0B1120] rounded-md w-fit">
              <button
                type="button"
                onClick={() => setChartMode('spend')}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'spend'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Planned vs. Actual
              </button>
              <button
                type="button"
                onClick={() => setChartMode('runway')}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  chartMode === 'runway'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                Cash Runway
              </button>
            </div>
          </div>

          <div className="mt-6 h-[320px] w-full flex-1">
            {chartMode === 'spend' ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={historicalTimeline} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCurrency(Number(v), true)}
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => formatCurrency(Number(value ?? 0))}
                  />
                  <Bar
                    dataKey="plannedSpend"
                    name="Planned Budget"
                    fill={darkMode ? '#334155' : '#CBD5E1'}
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar dataKey="actualSpend" name="Actual Spend" fill="#2563EB" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={analytics.timeline} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={{ stroke: gridStroke }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCurrency(Number(v), true)}
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value, name) => {
                      if (Array.isArray(value)) {
                        return [
                          `${formatCurrency(Number(value[0] ?? 0))} to ${formatCurrency(Number(value[1] ?? 0))}`,
                          '95% CI Net Cashflow',
                        ];
                      }
                      return [formatCurrency(Number(value ?? 0)), String(name ?? '')];
                    }}
                  />
                  <ReferenceLine y={0} stroke={axisColor} strokeDasharray="3 3" />
                  <Area
                    type="monotone"
                    dataKey="bandRange"
                    name="95% CI"
                    fill="#2563EB"
                    fillOpacity={0.14}
                    stroke="none"
                  />
                  <Line
                    type="monotone"
                    dataKey="cashBalance"
                    name="Cash Balance"
                    stroke="#16A34A"
                    strokeWidth={2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="historicalNet"
                    name="Historical Net"
                    stroke={darkMode ? '#E2E8F0' : '#0F172A'}
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    connectNulls={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="projectedNet"
                    name="Projected Net (OLS)"
                    stroke="#2563EB"
                    strokeWidth={2.25}
                    strokeDasharray="5 3"
                    dot={{ r: 3 }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Right ~35% (4 cols): Live AI Risk & Anomaly Feed */}
        <div className="lg:col-span-4 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                AI Risk & Anomaly Feed
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                {openAnomalyCount} open alerts · Portfolio Risk {analytics.avgProjectRiskScore}/100
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowResolved((s) => !s)}
              className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
            >
              {showResolved ? 'Open only' : 'Show all'}
            </button>
          </div>

          <div className="mt-3 divide-y divide-[#F1F5F9] dark:divide-[#1F2937] flex-1 overflow-y-auto max-h-[300px]">
            {visibleAnomalies.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
                No unresolved anomaly or margin-erosion alerts.
              </div>
            ) : (
              visibleAnomalies.map((alert) => {
                const targetTab: WorkspaceTab =
                  alert.entityType === 'expense' ? 'expenses' : 'kanban';
                return (
                  <div
                    key={alert.id}
                    className={`py-3.5 first:pt-1 last:pb-1 ${alert.resolved ? 'opacity-55' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                        <AlertTriangle
                          className={`w-3.5 h-3.5 shrink-0 ${
                            alert.severity === 'Critical'
                              ? 'text-[#DC2626] dark:text-[#F87171]'
                              : 'text-[#D97706] dark:text-[#FBBF24]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="leading-snug">{alert.title}</span>
                      </div>
                      <span
                        className={`text-[11px] font-mono-num font-semibold whitespace-nowrap shrink-0 ${
                          alert.severity === 'Critical'
                            ? 'text-[#DC2626] dark:text-[#F87171]'
                            : 'text-[#D97706] dark:text-[#FBBF24]'
                        }`}
                      >
                        {alert.score.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                      {alert.detail}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() => onNavigate(targetTab)}
                        className="font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline inline-flex items-center gap-1"
                      >
                        Drill down
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      {!alert.resolved ? (
                        <button
                          type="button"
                          onClick={() => onResolveAnomaly(alert.id)}
                          className="inline-flex items-center gap-1 text-[#64748B] dark:text-[#94A3B8] hover:text-[#16A34A] dark:hover:text-[#4ADE80]"
                        >
                          <Check className="w-3 h-3" />
                          Resolve
                        </button>
                      ) : (
                        <span className="text-[#94A3B8]">Resolved</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={onOpenCopilot}
              className="inline-flex items-center gap-1.5 font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Query in BI Copilot
            </button>
            <button
              type="button"
              onClick={() => onNavigate('datascience')}
              className="text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
            >
              What-If Simulator
            </button>
          </div>
        </div>
      </section>

      {/* Secondary Row: Project Health & Margin Risk Scorer + Department Spend */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Project Health & Margin Risk Scorer (0–100)
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                Composite risk combining Kanban velocity, time-log labor burn, and expenses
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('kanban')}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
            >
              Kanban & Timeline
            </button>
          </div>

          <div className="mt-2 overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1F2937] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 pr-3 font-medium">Project</th>
                  <th className="py-3 px-3 font-medium text-right">Total Spend</th>
                  <th className="py-3 px-3 font-medium text-right">EAC Margin</th>
                  <th className="py-3 pl-3 font-medium text-right">Risk Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] text-sm">
                {analytics.projectScores.map((p) => (
                  <tr
                    key={p.projectId}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40 transition-colors"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC] text-xs sm:text-sm">
                        {p.projectName}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                        {p.client} · {p.completionPct}% completed · {p.burnRatePct}% budget burned
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                      {formatCurrency(p.totalSpend)}
                      <span className="block text-[11px] text-[#94A3B8]">
                        of {formatCurrency(p.plannedBudget)}
                      </span>
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono-num text-xs sm:text-sm font-medium whitespace-nowrap ${
                        p.projectedMarginPct < 0
                          ? 'text-[#DC2626] dark:text-[#F87171]'
                          : p.projectedMarginPct < 15
                            ? 'text-[#D97706] dark:text-[#FBBF24]'
                            : 'text-[#16A34A] dark:text-[#4ADE80]'
                      }`}
                    >
                      {formatPercent(p.projectedMarginPct)}
                    </td>
                    <td className="py-3 pl-3 text-right whitespace-nowrap">
                      <div
                        className={`inline-flex items-center gap-1 font-mono-num text-xs sm:text-sm font-semibold ${
                          p.riskBand === 'Critical'
                            ? 'text-[#DC2626] dark:text-[#F87171]'
                            : p.riskBand === 'Watch'
                              ? 'text-[#D97706] dark:text-[#FBBF24]'
                              : 'text-[#16A34A] dark:text-[#4ADE80]'
                        }`}
                      >
                        {p.riskBand === 'Critical' && (
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        {p.riskScore}/100 · {p.riskBand}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <div>
              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Department Spend vs. Plan
              </h3>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                Current month variance across operating cost centers
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
            >
              Ledger
            </button>
          </div>

          <div className="mt-4 divide-y divide-[#F1F5F9] dark:divide-[#1F2937] flex-1">
            {analytics.departmentBreakdown.map((dept) => {
              const over = dept.variance > 0;
              return (
                <div key={dept.category} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                      {dept.category}
                    </span>
                    <span
                      className={`font-mono-num font-medium ${
                        over
                          ? 'text-[#DC2626] dark:text-[#F87171]'
                          : 'text-[#16A34A] dark:text-[#4ADE80]'
                      }`}
                    >
                      {over ? '+' : ''}
                      {formatCurrency(dept.variance)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                    <span>Actual {formatCurrency(dept.actual)}</span>
                    <span>Plan {formatCurrency(dept.planned)} ({dept.pctUsed}%)</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full bg-[#F1F5F9] dark:bg-[#1E293B] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        dept.pctUsed > 100
                          ? 'bg-[#DC2626]'
                          : dept.pctUsed > 85
                            ? 'bg-[#D97706]'
                            : 'bg-[#2563EB]'
                      }`}
                      style={{ width: `${Math.min(100, dept.pctUsed)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-5 pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between text-xs">
            <span className="text-[#64748B] dark:text-[#94A3B8]">
              Scan a receipt or bulk import CSV?
            </span>
            <button
              type="button"
              onClick={onOpenLogExpense}
              className="font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
            >
              Open Smart Logger
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
