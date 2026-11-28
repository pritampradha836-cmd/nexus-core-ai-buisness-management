import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Flag,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  exportExpensesToCsv,
  formatCurrency,
} from '../lib/format';
import type {
  ExpenseCategory,
  ExpenseStatus,
  WorkspacePayload,
} from '../types/business';

interface ExpenseLedgerViewProps {
  workspace: WorkspacePayload;
  onUpdateStatus: (id: number, status: ExpenseStatus) => Promise<void>;
  onDeleteExpense: (id: number) => Promise<void>;
  onOpenLogExpense: () => void;
  onOpenCsvImport: () => void;
}

export function ExpenseLedgerView({
  workspace,
  onUpdateStatus,
  onDeleteExpense,
  onOpenLogExpense,
  onOpenCsvImport,
}: ExpenseLedgerViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ExpenseCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | ExpenseStatus | 'Anomalies'>('All');

  const projectMap = useMemo(
    () => new Map(workspace.projects.map((p) => [p.id, p.name])),
    [workspace.projects]
  );

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspace.expenses.filter((exp) => {
      if (categoryFilter !== 'All' && exp.category !== categoryFilter) return false;
      if (statusFilter === 'Anomalies') {
        if (!exp.isAnomaly) return false;
      } else if (statusFilter !== 'All' && exp.status !== statusFilter) {
        return false;
      }
      if (q) {
        const projName = exp.projectId ? (projectMap.get(exp.projectId) ?? '') : '';
        const haystack = `${exp.vendor} ${exp.description} ${exp.category} ${projName}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [workspace.expenses, categoryFilter, statusFilter, search, projectMap]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
    [filteredExpenses]
  );

  const filteredTaxTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (e.taxAmount ?? 0), 0),
    [filteredExpenses]
  );

  const anomalyCount = useMemo(
    () => workspace.expenses.filter((e) => e.isAnomaly).length,
    [workspace.expenses]
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] dark:divide-[#1F2937]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Filtered Ledger Total
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
            {formatCurrency(filteredTotal)}
          </div>
          <div className="mt-1 text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8]">
            {filteredExpenses.length} of {workspace.expenses.length} items · {formatCurrency(filteredTaxTotal)} GST/Tax
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Pending Verification
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
            {workspace.expenses.filter((e) => e.status === 'Pending').length} items
          </div>
          <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8] font-mono-num">
            {formatCurrency(
              workspace.expenses
                .filter((e) => e.status === 'Pending')
                .reduce((s, e) => s + e.amount, 0)
            )}{' '}
            awaiting review (&le;85% OCR or manual)
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Isolation Forest & Duplicate Flags
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#DC2626] dark:text-[#F87171] font-mono-num">
            {anomalyCount} flagged
          </div>
          <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Scored automatically on receipt or CSV submission
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg">
        <div className="p-4 border-b border-[#E2E8F0] dark:border-[#1F2937] flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor, memo, category, or project..."
              aria-label="Search expenses"
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#0B1120] rounded-md">
              {(['All', 'Approved', 'Pending', 'Flagged', 'Anomalies'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    statusFilter === st
                      ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | ExpenseCategory)}
              aria-label="Filter category"
              className="px-3 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md"
            >
              <option value="All">All Categories</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenCsvImport}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Bulk CSV Import
            </button>

            <button
              type="button"
              onClick={() => exportExpensesToCsv(filteredExpenses, workspace.projects)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]">
              No matching transactions
            </p>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Clear filters or log a new expense / upload a receipt.
            </p>
            <button
              type="button"
              onClick={onOpenLogExpense}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8]"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Expense
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 pl-5 pr-3 font-medium whitespace-nowrap">Date</th>
                  <th className="py-3 px-3 font-medium">Vendor & Memo</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Category · Project</th>
                  <th className="py-3 px-3 font-medium whitespace-nowrap">Status · ML & OCR</th>
                  <th className="py-3 px-3 font-medium text-right whitespace-nowrap">Amount & Tax</th>
                  <th className="py-3 pl-3 pr-5 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] text-sm">
                {filteredExpenses.map((exp) => {
                  const projName = exp.projectId ? projectMap.get(exp.projectId) : null;
                  const confPct = Math.round((exp.extractionConfidence ?? 1) * 100);
                  const lowConfidence = (exp.extractionConfidence ?? 1) <= 0.85;
                  return (
                    <tr
                      key={exp.id}
                      className={`hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40 transition-colors ${
                        exp.isAnomaly ? 'bg-[#FEF2F2]/40 dark:bg-[#450A0A]/20' : ''
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3 font-mono-num text-xs text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap align-top">
                        {exp.expenseDate}
                      </td>
                      <td className="py-3.5 px-3 align-top max-w-xs">
                        <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC] text-sm">
                          {exp.vendor}
                        </div>
                        <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 line-clamp-1">
                          {exp.description}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] mt-0.5 flex flex-wrap items-center gap-2">
                          <span>{exp.paymentMethod}</span>
                          {exp.receiptFilename && (
                            <span className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA]">
                              <FileText className="w-3 h-3" />
                              {exp.receiptFilename}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 align-top">
                        <div className="text-xs font-medium text-[#334155] dark:text-[#E2E8F0]">
                          {exp.category}
                        </div>
                        <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                          {projName ?? 'General Overhead'}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <div
                          className={`text-xs font-medium ${
                            exp.status === 'Approved'
                              ? 'text-[#16A34A] dark:text-[#4ADE80]'
                              : exp.status === 'Flagged'
                                ? 'text-[#DC2626] dark:text-[#F87171]'
                                : 'text-[#D97706] dark:text-[#FBBF24]'
                          }`}
                        >
                          {exp.status}
                          {(exp.receiptFilename || lowConfidence) && (
                            <span
                              className={`ml-2 font-mono-num text-[11px] ${
                                lowConfidence
                                  ? 'text-[#D97706] dark:text-[#FBBF24]'
                                  : 'text-[#64748B] dark:text-[#94A3B8]'
                              }`}
                            >
                              · OCR {confPct}%
                            </span>
                          )}
                        </div>
                        {exp.isAnomaly ? (
                          <div
                            title={exp.anomalyReason ?? undefined}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono-num text-[#DC2626] dark:text-[#F87171]"
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            Outlier · IF {exp.anomalyScore.toFixed(2)}
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] font-mono-num text-[#94A3B8]">
                            IF {exp.anomalyScore.toFixed(2)} · Nominal
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap align-top">
                        <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                          {formatCurrency(exp.amount)}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] mt-0.5">
                          {exp.taxAmount > 0 ? `incl. ${formatCurrency(exp.taxAmount)} tax` : 'No tax'}
                        </div>
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap align-top">
                        <div className="inline-flex items-center gap-1">
                          {exp.status !== 'Approved' && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(exp.id, 'Approved')}
                              title="Approve"
                              className="p-1.5 text-[#64748B] dark:text-[#94A3B8] hover:text-[#16A34A] dark:hover:text-[#4ADE80] rounded"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {exp.status !== 'Flagged' && (
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(exp.id, 'Flagged')}
                              title="Flag"
                              className="p-1.5 text-[#64748B] dark:text-[#94A3B8] hover:text-[#D97706] dark:hover:text-[#FBBF24] rounded"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(exp.id)}
                            title="Delete"
                            className="p-1.5 text-[#64748B] dark:text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#F87171] rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
