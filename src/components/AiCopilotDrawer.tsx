import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp, Loader2, Send, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/format';
import type { SqlCopilotResult } from '../types/business';

interface AiCopilotDrawerProps {
  open: boolean;
  onClose: () => void;
  token: string;
  darkMode: boolean;
  organizationName: string;
}

const DRAWER_PROMPTS = [
  'Which projects have the highest combined expense and labor burn?',
  'Show total spend and GST tax by category',
  'List all unresolved AI anomalies ordered by score',
  'Top team members by logged billable hours',
];

export function AiCopilotDrawer({
  open,
  onClose,
  token,
  darkMode,
  organizationName,
}: AiCopilotDrawerProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<SqlCopilotResult[]>([]);
  const [expandedSqlIdx, setExpandedSqlIdx] = useState<number | null>(null);

  if (!open) return null;

  async function runQuery(promptText?: string) {
    const q = (promptText ?? question).trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<SqlCopilotResult>('/api/bi/query', token, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setHistory((prev) => [res, ...prev]);
      setExpandedSqlIdx(null);
      if (!promptText) setQuestion('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to execute BI query.');
    } finally {
      setLoading(false);
    }
  }

  const gridStroke = darkMode ? '#1F2937' : '#E2E8F0';
  const axisColor = darkMode ? '#94A3B8' : '#64748B';

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="AI BI Copilot Drawer">
      <div
        className="fixed inset-0 bg-[#0F172A]/45"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white dark:bg-[#111827] border-l border-[#E2E8F0] dark:border-[#1F2937] h-full flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              <Sparkles className="w-4 h-4 text-[#2563EB] shrink-0" aria-hidden="true" />
              <span className="truncate">BI Copilot · Text-to-SQL</span>
            </div>
            <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
              Read-only PostgreSQL analytics for {organizationName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Copilot drawer"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Conversation Feed */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {history.length === 0 ? (
            <div className="space-y-4">
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                Ask natural-language questions about project burn rates, margins, logged hours, anomalies, or expense categories. Queries run in a tenant-isolated read-only PostgreSQL transaction.
              </p>
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  Suggested executive questions
                </div>
                <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md">
                  {DRAWER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      disabled={loading}
                      onClick={() => runQuery(p)}
                      className="w-full text-left px-3.5 py-2.5 text-xs text-[#0F172A] dark:text-[#E2E8F0] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            history.map((item, idx) => {
              const sqlExpanded = expandedSqlIdx === idx;
              return (
                <div
                  key={`${item.generatedAt}-${idx}`}
                  className="pb-6 border-b border-[#E2E8F0] dark:border-[#1F2937] last:border-b-0 space-y-3"
                >
                  <div className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                    {item.question}
                  </div>
                  <p className="text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] leading-relaxed">
                    {item.insight}
                  </p>

                  {/* Auto-derived chart when SQL returns label + numeric pairs */}
                  {item.chartData && item.chartData.points.length >= 2 && (
                    <div className="pt-2">
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mb-2 font-mono-num">
                        {item.chartData.valueKey} by {item.chartData.labelKey}
                      </div>
                      <div className="h-[170px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={item.chartData.points}
                            margin={{ top: 4, right: 6, left: 0, bottom: 16 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                            <XAxis
                              dataKey="label"
                              tick={{ fontSize: 10, fill: axisColor }}
                              interval={0}
                              angle={-18}
                              textAnchor="end"
                              axisLine={{ stroke: gridStroke }}
                              tickLine={false}
                            />
                            <YAxis
                              tick={{ fontSize: 10, fill: axisColor }}
                              axisLine={false}
                              tickLine={false}
                              width={52}
                              tickFormatter={(v) =>
                                Math.abs(Number(v)) >= 1000
                                  ? formatCurrency(Number(v), true)
                                  : String(v)
                              }
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
                                borderColor: darkMode ? '#334155' : '#E2E8F0',
                                color: darkMode ? '#F8FAFC' : '#0F172A',
                                borderRadius: '6px',
                                fontSize: '11px',
                              }}
                              formatter={(val) => [
                                Number(val ?? 0).toLocaleString(),
                                item.chartData?.valueKey ?? 'Value',
                              ]}
                            />
                            <Bar dataKey="value" fill="#2563EB" radius={[3, 3, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* Compact result rows */}
                  {item.rows.length > 0 && (
                    <div className="overflow-x-auto border border-[#E2E8F0] dark:border-[#1F2937] rounded-md">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#F8FAFC] dark:bg-[#0B1120] border-b border-[#E2E8F0] dark:border-[#1F2937] text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                            {item.columns.map((col) => (
                              <th key={col} className="py-1.5 px-2.5 font-medium whitespace-nowrap">
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] text-[11px] font-mono-num">
                          {item.rows.slice(0, 8).map((r, rIdx) => (
                            <tr key={rIdx}>
                              {item.columns.map((col) => (
                                <td
                                  key={col}
                                  className="py-1.5 px-2.5 text-[#0F172A] dark:text-[#E2E8F0] whitespace-nowrap"
                                >
                                  {r[col] == null ? '—' : String(r[col])}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Collapsible validated SQL */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setExpandedSqlIdx(sqlExpanded ? null : idx)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white"
                    >
                      {sqlExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      Validated SQL · {item.rowCount} rows
                    </button>
                    {sqlExpanded && (
                      <pre className="mt-2 p-3 bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded text-[11px] font-mono text-[#1E293B] dark:text-[#93C5FD] overflow-x-auto whitespace-pre-wrap">
                        {item.sql}
                      </pre>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {error && (
            <div className="p-3 border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/40 rounded-md text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              {error}
            </div>
          )}
        </div>

        {/* Bottom Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runQuery();
          }}
          className="p-4 border-t border-[#E2E8F0] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120] flex items-center gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about spend, runway, or tasks..."
            className="flex-1 px-3 py-2 text-xs bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            aria-label="Send BI Copilot query"
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Ask
          </button>
        </form>
      </aside>
    </div>
  );
}
