import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Loader2, RotateCcw, Send } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency, formatPercent } from '../lib/format';
import type {
  AiAuditReport,
  SqlCopilotResult,
  WorkspacePayload,
} from '../types/business';

interface DataScienceViewProps {
  workspace: WorkspacePayload;
  token: string;
  darkMode: boolean;
}

const SUGGESTED_BI_QUERIES = [
  'Show total expense spend by category ordered from highest to lowest',
  'Which projects have the highest combined expenses and logged billable labor cost?',
  'List all expenses flagged as Isolation Forest anomalies with vendor, amount, and anomaly score',
  'Summarize total billable hours and labor value logged by each team member',
];

export function DataScienceView({
  workspace,
  token,
  darkMode,
}: DataScienceViewProps) {
  // Interactive What-If Financial Simulator state (Client-side live recalculation)
  const [teamAllocationPct, setTeamAllocationPct] = useState(100);
  const [billingRate, setBillingRate] = useState(155);
  const [timelineDelayWeeks, setTimelineDelayWeeks] = useState(0);
  const [expenseDriftPct, setExpenseDriftPct] = useState(0);

  // Natural Language BI Copilot state
  const [question, setQuestion] = useState('');
  const [biLoading, setBiLoading] = useState(false);
  const [biError, setBiError] = useState<string | null>(null);
  const [biResult, setBiResult] = useState<SqlCopilotResult | null>(null);

  // Executive AI Audit state
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditReport, setAuditReport] = useState<AiAuditReport | null>(null);
  const [auditTime, setAuditTime] = useState<string | null>(null);

  const { analytics } = workspace;

  // Client-side What-If Simulator model
  const simulation = useMemo(() => {
    const baseRevenue = Math.max(1, analytics.monthlyRevenue);
    const baseBurn = analytics.actualSpend;
    const baseRate =
      analytics.totalLoggedHours > 0
        ? analytics.totalBillableValue / analytics.totalLoggedHours
        : 155;

    const allocFactor = teamAllocationPct / 100;
    const rateFactor = billingRate / Math.max(50, baseRate);
    const delayOverhead = timelineDelayWeeks * 2850; // weekly carrying & coordination drag
    const laborShare = Math.min(0.65, Math.max(0.32, analytics.totalBillableValue / Math.max(1, baseBurn * 3)));
    const nonLaborBurn = baseBurn * (1 - laborShare);
    const laborBurn = baseBurn * laborShare;

    const simBurn =
      laborBurn * allocFactor +
      nonLaborBurn * (1 + expenseDriftPct / 100) +
      delayOverhead;

    // Revenue scales conservatively with billing rate & allocation, dampened by timeline delays
    const delayRevenuePenalty = Math.max(0.75, 1 - timelineDelayWeeks * 0.025);
    const simRevenue =
      baseRevenue * (0.55 + 0.45 * rateFactor * Math.min(1.25, allocFactor)) * delayRevenuePenalty;

    const simNet = simRevenue - simBurn;
    const simMarginPct = (simNet / Math.max(1, simRevenue)) * 100;
    const marginDelta = simMarginPct - analytics.netMarginPct;

    // 90-day (3-month) simulated cash trajectory
    const curve = [0, 1, 2, 3].map((m) => ({
      month: m === 0 ? 'Now' : `+${m * 30}d`,
      baselineCash: Math.round(analytics.cashBalance + analytics.netCashflow * m),
      simulatedCash: Math.round(analytics.cashBalance + simNet * m),
    }));

    const sim90dCash = curve[3].simulatedCash;
    const simRunwayMonths =
      simNet < 0 ? Number((analytics.cashBalance / Math.abs(simNet)).toFixed(1)) : null;

    return {
      simRevenue,
      simBurn,
      simNet,
      simMarginPct,
      marginDelta,
      sim90dCash,
      simRunwayMonths,
      curve,
    };
  }, [analytics, teamAllocationPct, billingRate, timelineDelayWeeks, expenseDriftPct]);

  const anomalyChartData = useMemo(() => {
    return [...workspace.expenses]
      .sort((a, b) => b.anomalyScore - a.anomalyScore)
      .slice(0, 10)
      .map((e) => ({
        vendor: e.vendor.length > 16 ? `${e.vendor.slice(0, 15)}…` : e.vendor,
        fullVendor: e.vendor,
        score: e.anomalyScore,
        amount: e.amount,
        isAnomaly: e.isAnomaly,
      }));
  }, [workspace.expenses]);

  const flaggedExpenses = useMemo(
    () =>
      workspace.expenses
        .filter((e) => e.isAnomaly)
        .sort((a, b) => b.anomalyScore - a.anomalyScore),
    [workspace.expenses]
  );

  async function handleRunBiQuery(promptText?: string) {
    const q = (promptText ?? question).trim();
    if (!q || biLoading) return;
    setBiLoading(true);
    setBiError(null);
    try {
      const res = await apiRequest<SqlCopilotResult>('/api/bi/query', token, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setBiResult(res);
      if (!promptText) setQuestion('');
    } catch (err: unknown) {
      setBiError(err instanceof Error ? err.message : 'BI query execution failed.');
    } finally {
      setBiLoading(false);
    }
  }

  async function handleRunAudit() {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await apiRequest<{ report: AiAuditReport; generatedAt: string }>(
        '/api/ai/analyze',
        token,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setAuditReport(res.report);
      setAuditTime(res.generatedAt);
    } catch (err: unknown) {
      setAuditError(err instanceof Error ? err.message : 'Executive audit failed.');
    } finally {
      setAuditLoading(false);
    }
  }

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
      {/* 1. Interactive What-If Financial Simulator (Section 4 Module 4) */}
      <section className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#1F2937]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Interactive What-If Margin & Cash Runway Simulator
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Adjust team allocation, blended billing rates, schedule delays, and expense drift to stress-test projected margins in real time
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setTeamAllocationPct(100);
              setBillingRate(155);
              setTimelineDelayWeeks(0);
              setExpenseDriftPct(0);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:border-[#2563EB] w-fit whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Baseline
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Sliders */}
          <div className="lg:col-span-5 space-y-5">
            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="sim-alloc" className="font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Team Allocation Capacity
                </label>
                <span className="font-mono-num font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {teamAllocationPct}%
                </span>
              </div>
              <input
                id="sim-alloc"
                type="range"
                min={60}
                max={140}
                step={5}
                value={teamAllocationPct}
                onChange={(e) => setTeamAllocationPct(Number(e.target.value))}
                className="w-full nexus-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="sim-rate" className="font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Blended Billing Rate
                </label>
                <span className="font-mono-num font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  ${billingRate}/hr
                </span>
              </div>
              <input
                id="sim-rate"
                type="range"
                min={100}
                max={240}
                step={5}
                value={billingRate}
                onChange={(e) => setBillingRate(Number(e.target.value))}
                className="w-full nexus-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="sim-delay" className="font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Project Timeline Delay
                </label>
                <span className="font-mono-num font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {timelineDelayWeeks === 0 ? 'On Schedule' : `+${timelineDelayWeeks} wks`}
                </span>
              </div>
              <input
                id="sim-delay"
                type="range"
                min={0}
                max={12}
                step={1}
                value={timelineDelayWeeks}
                onChange={(e) => setTimelineDelayWeeks(Number(e.target.value))}
                className="w-full nexus-slider"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-2">
                <label htmlFor="sim-drift" className="font-medium text-[#334155] dark:text-[#CBD5E1]">
                  Non-Labor Expense Drift
                </label>
                <span className="font-mono-num font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {expenseDriftPct > 0 ? `+${expenseDriftPct}%` : `${expenseDriftPct}%`}
                </span>
              </div>
              <input
                id="sim-drift"
                type="range"
                min={-20}
                max={30}
                step={2}
                value={expenseDriftPct}
                onChange={(e) => setExpenseDriftPct(Number(e.target.value))}
                className="w-full nexus-slider"
              />
            </div>
          </div>

          {/* Right Live Simulated Outputs + 90-Day Curve */}
          <div className="lg:col-span-7 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#E2E8F0] dark:border-[#1F2937] rounded-md divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] dark:divide-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120]">
              <div className="p-4">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Simulated Net Margin
                </div>
                <div
                  className={`mt-1 text-xl font-semibold font-mono-num ${
                    simulation.simMarginPct < 0
                      ? 'text-[#DC2626] dark:text-[#F87171]'
                      : simulation.simMarginPct < 15
                        ? 'text-[#D97706] dark:text-[#FBBF24]'
                        : 'text-[#16A34A] dark:text-[#4ADE80]'
                  }`}
                >
                  {formatPercent(simulation.simMarginPct)}
                </div>
                <div className="mt-0.5 text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                  {simulation.marginDelta >= 0 ? '+' : ''}
                  {simulation.marginDelta.toFixed(1)} pts vs live
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Simulated Monthly Burn
                </div>
                <div className="mt-1 text-xl font-semibold font-mono-num text-[#0F172A] dark:text-[#F8FAFC]">
                  {formatCurrency(simulation.simBurn)}
                </div>
                <div className="mt-0.5 text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                  Rev {formatCurrency(simulation.simRevenue)}
                </div>
              </div>

              <div className="p-4">
                <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  Simulated 90-Day Cash
                </div>
                <div className="mt-1 text-xl font-semibold font-mono-num text-[#0F172A] dark:text-[#F8FAFC]">
                  {formatCurrency(simulation.sim90dCash)}
                </div>
                <div className="mt-0.5 text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                  {simulation.simRunwayMonths
                    ? `${simulation.simRunwayMonths} mo runway`
                    : 'Cash-Flow Positive'}
                </div>
              </div>
            </div>

            <div className="h-[195px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={simulation.curve} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="month"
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
                    formatter={(val, name) => [formatCurrency(Number(val ?? 0)), String(name ?? '')]}
                  />
                  <Line
                    type="monotone"
                    dataKey="baselineCash"
                    name="Baseline Cash"
                    stroke={darkMode ? '#64748B' : '#94A3B8'}
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="simulatedCash"
                    name="Simulated Cash"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={{ r: 3.5 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Natural Language BI Copilot (Validated PostgreSQL -> Chart-Ready JSON + Insights) */}
      <section className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6">
        <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Conversational BI Copilot (Text-to-SQL + Chart Generation)
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Translates plain-English questions into validated read-only PostgreSQL SELECT queries and returns analytical summaries with chart-ready JSON
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunBiQuery();
          }}
          className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask anything about projects, Kanban tasks, billable time logs, or expenses..."
            className="flex-1 px-3.5 py-2.5 text-sm bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="submit"
            disabled={biLoading || !question.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {biLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            Run BI Query
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <span className="text-[11px] text-[#94A3B8]">Quick prompts:</span>
          {SUGGESTED_BI_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              disabled={biLoading}
              onClick={() => handleRunBiQuery(q)}
              className="text-xs text-[#2563EB] dark:text-[#60A5FA] hover:underline text-left"
            >
              {q}
            </button>
          ))}
        </div>

        {biError && (
          <div className="mt-4 p-3.5 border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/40 rounded-md text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {biError}
          </div>
        )}

        {biResult && (
          <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#1F2937] space-y-5">
            <div>
              <div className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                Actionable Executive Insight
              </div>
              <p className="mt-1.5 text-sm text-[#0F172A] dark:text-[#F8FAFC] leading-relaxed">
                {biResult.insight}
              </p>
            </div>

            {biResult.chartData && biResult.chartData.points.length >= 2 && (
              <div className="border border-[#E2E8F0] dark:border-[#1F2937] rounded-md p-4 bg-[#F8FAFC] dark:bg-[#0B1120]">
                <div className="text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8] mb-3">
                  Chart Visualization · {biResult.chartData.valueKey} by {biResult.chartData.labelKey}
                </div>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={biResult.chartData.points}
                      margin={{ top: 8, right: 12, left: 0, bottom: 20 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 10, fill: axisColor }}
                        interval={0}
                        angle={-16}
                        textAnchor="end"
                        axisLine={{ stroke: gridStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: axisColor }}
                        axisLine={false}
                        tickLine={false}
                        width={60}
                        tickFormatter={(v) =>
                          Math.abs(Number(v)) >= 1000
                            ? formatCurrency(Number(v), true)
                            : String(v)
                        }
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val) => [
                          Number(val ?? 0).toLocaleString(),
                          biResult.chartData?.valueKey ?? 'Value',
                        ]}
                      />
                      <Bar dataKey="value" fill="#2563EB" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-[#94A3B8] mb-1.5">
                <span className="font-semibold">Validated Read-Only SQL Query</span>
                <span className="font-mono-num">{biResult.rowCount} rows returned</span>
              </div>
              <pre className="p-3.5 bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md text-xs font-mono text-[#1E293B] dark:text-[#93C5FD] overflow-x-auto whitespace-pre-wrap">
                {biResult.sql}
              </pre>
            </div>

            {biResult.rows.length > 0 && (
              <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1F2937] rounded-md">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0B1120] border-b border-[#E2E8F0] dark:border-[#1F2937] text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                      {biResult.columns.map((col) => (
                        <th key={col} className="py-2.5 px-3 font-medium whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] text-xs font-mono-num">
                    {biResult.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/30">
                        {biResult.columns.map((col) => (
                          <td
                            key={col}
                            className="py-2.5 px-3 text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap"
                          >
                            {row[col] == null ? '—' : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Project Health & Margin Risk Scorer (0–100) + Isolation Forest Anomaly Chart */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Project Health & Margin Risk Scorer (0–100)
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
              Combines Kanban story-point velocity, elapsed schedule pace, labor + expense burn rate, and EAC compression
            </p>
          </div>

          <div className="mt-4 divide-y divide-[#F1F5F9] dark:divide-[#1F2937] flex-1">
            {analytics.projectScores.map((p) => (
              <div key={p.projectId} className="py-4 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      {p.projectName}
                    </div>
                    <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 font-mono-num">
                      Burn {p.burnRatePct}% · Velocity {p.velocityRatio}x · EAC{' '}
                      {formatCurrency(p.estimatedAtCompletion)} ({formatPercent(p.projectedMarginPct)} margin)
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-lg font-bold font-mono-num ${
                        p.riskBand === 'Critical'
                          ? 'text-[#DC2626] dark:text-[#F87171]'
                          : p.riskBand === 'Watch'
                            ? 'text-[#D97706] dark:text-[#FBBF24]'
                            : 'text-[#16A34A] dark:text-[#4ADE80]'
                      }`}
                    >
                      {p.riskScore}
                      <span className="text-xs font-normal text-[#94A3B8]">/100</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {p.riskBand}
                    </div>
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full bg-[#F1F5F9] dark:bg-[#1E293B] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      p.riskBand === 'Critical'
                        ? 'bg-[#DC2626]'
                        : p.riskBand === 'Watch'
                          ? 'bg-[#D97706]'
                          : 'bg-[#16A34A]'
                    }`}
                    style={{ width: `${p.riskScore}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-[#475569] dark:text-[#CBD5E1]">
                  {p.drivers.join(' · ')}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6 flex flex-col">
          <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
            <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Isolation Forest Expense Anomaly Detector
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
              48-tree Isolation Forest path-length score combined with leave-one-out category Z-score & duplicate detector (threshold ≥ 0.66)
            </p>
          </div>

          <div className="mt-4 h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={anomalyChartData} margin={{ top: 8, right: 8, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="vendor"
                  tick={{ fontSize: 10, fill: axisColor }}
                  angle={-22}
                  textAnchor="end"
                  interval={0}
                  axisLine={{ stroke: gridStroke }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 1]}
                  tick={{ fontSize: 11, fill: axisColor }}
                  axisLine={false}
                  tickLine={false}
                  width={36}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(val) => [`${Number(val ?? 0).toFixed(2)}`, 'Isolation Forest Score']}
                />
                <ReferenceLine y={0.66} stroke="#DC2626" strokeDasharray="3 3" />
                <Bar dataKey="score" radius={[3, 3, 0, 0]}>
                  {anomalyChartData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.isAnomaly ? '#DC2626' : '#2563EB'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
            {flaggedExpenses.length === 0 ? (
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                No expense anomalies flagged currently.
              </p>
            ) : (
              flaggedExpenses.map((exp) => (
                <div key={exp.id} className="py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      {exp.vendor}
                    </span>
                    <span className="text-xs font-mono-num font-semibold text-[#DC2626] dark:text-[#F87171] inline-flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      {formatCurrency(exp.amount)} · IF {exp.anomalyScore.toFixed(2)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8]">
                    {exp.anomalyReason}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* 4. One-Click Executive AI Audit */}
      <section className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#1F2937]">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Automated CFO & ML Executive Audit
            </h2>
            <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Synthesizes live project risk scores, Isolation Forest flags, and cash runway into prioritized actions
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunAudit}
            disabled={auditLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {auditLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {auditLoading ? 'Running Audit...' : 'Generate Executive Audit'}
          </button>
        </div>

        {auditError && (
          <div className="mt-4 p-3.5 border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/40 rounded-md text-xs text-[#991B1B] dark:text-[#FCA5A5]">
            {auditError}
          </div>
        )}

        {auditReport ? (
          <div className="mt-5 space-y-6">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
                  Executive Synthesis
                </h3>
                {auditTime && (
                  <span className="text-[11px] font-mono-num text-[#94A3B8]">
                    {new Date(auditTime).toLocaleTimeString()}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm text-[#0F172A] dark:text-[#F8FAFC] leading-relaxed">
                {auditReport.executiveSummary}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937]">
              <div>
                <h4 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] mb-3">
                  Key Quantitative Findings
                </h4>
                <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                  {auditReport.keyFindings.map((f, idx) => (
                    <div key={idx} className="py-3 first:pt-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                          {f.title}
                        </span>
                        <span
                          className={`text-xs font-medium capitalize ${
                            f.severity === 'alert'
                              ? 'text-[#DC2626] dark:text-[#F87171]'
                              : f.severity === 'watch'
                                ? 'text-[#D97706] dark:text-[#FBBF24]'
                                : 'text-[#16A34A] dark:text-[#4ADE80]'
                          }`}
                        >
                          {f.severity}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
                        {f.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8] mb-3">
                  Recommended Cost & Margin Actions
                </h4>
                <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                  {auditReport.costActions.map((act, idx) => (
                    <div key={idx} className="py-3 first:pt-0">
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                          {act.action}
                        </span>
                        <span className="text-xs font-mono-num font-semibold text-[#16A34A] dark:text-[#4ADE80] whitespace-nowrap shrink-0">
                          {act.estimatedMonthlyImpact}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
                        Owner: {act.owner}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-4 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Run an audit at any time to evaluate your latest PostgreSQL records and receive prioritized cost and delivery interventions.
          </p>
        )}
      </section>
    </div>
  );
}
