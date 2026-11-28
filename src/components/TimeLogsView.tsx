import { useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { formatCurrency } from '../lib/format';
import type { WorkspacePayload } from '../types/business';

interface TimeLogsViewProps {
  workspace: WorkspacePayload;
  onCreateTimeLog: (payload: {
    projectId: number;
    taskId: number | null;
    memberName: string;
    workDate: string;
    hours: number;
    billableRate: number;
    notes: string;
  }) => Promise<void>;
  onDeleteTimeLog: (id: number) => Promise<void>;
}

export function TimeLogsView({
  workspace,
  onCreateTimeLog,
  onDeleteTimeLog,
}: TimeLogsViewProps) {
  const [projectId, setProjectId] = useState<string>(
    String(workspace.projects[0]?.id ?? '')
  );
  const [taskId, setTaskId] = useState<string>('');
  const [memberName, setMemberName] = useState('');
  const [workDate, setWorkDate] = useState(new Date().toISOString().slice(0, 10));
  const [hours, setHours] = useState('4.5');
  const [billableRate, setBillableRate] = useState('155');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const projectMap = useMemo(
    () => new Map(workspace.projects.map((p) => [p.id, p])),
    [workspace.projects]
  );

  const taskMap = useMemo(
    () => new Map(workspace.tasks.map((t) => [t.id, t])),
    [workspace.tasks]
  );

  const projectTasks = useMemo(
    () => workspace.tasks.filter((t) => String(t.projectId) === projectId),
    [workspace.tasks, projectId]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const pid = Number(projectId || workspace.projects[0]?.id);
    const hrs = Number(hours);
    const rate = Number(billableRate);
    if (!pid || !memberName.trim() || !Number.isFinite(hrs) || hrs <= 0 || submitting) return;

    setSubmitting(true);
    try {
      await onCreateTimeLog({
        projectId: pid,
        taskId: taskId ? Number(taskId) : null,
        memberName: memberName.trim(),
        workDate,
        hours: hrs,
        billableRate: rate > 0 ? rate : 150,
        notes: notes.trim() || 'Project engineering & analysis',
      });
      setMemberName('');
      setNotes('');
      setHours('4.0');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] dark:divide-[#1F2937]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Total Logged Hours
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
            {workspace.analytics.totalLoggedHours.toFixed(1)} hrs
          </div>
          <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Across {workspace.timeLogs.length} billable entries
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Total Labor Burn Value
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
            {formatCurrency(workspace.analytics.totalBillableValue)}
          </div>
          <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Factored directly into 0–100 Project Risk Scores
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
            Blended Hourly Rate
          </div>
          <div className="mt-1.5 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] font-mono-num">
            {workspace.analytics.totalLoggedHours > 0
              ? `${formatCurrency(
                  workspace.analytics.totalBillableValue / workspace.analytics.totalLoggedHours
                )}/hr`
              : '$0/hr'}
          </div>
          <div className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Weighted across active project leads
          </div>
        </div>
      </div>

      {/* Inline Time Entry Form */}
      <section className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6">
        <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Record Billable Time Log
        </h2>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
          Logging hours immediately updates project labor spend and recalculates margin risk over WebSockets
        </p>

        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Project
            </label>
            <select
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setTaskId('');
                const found = workspace.projects.find((p) => String(p.id) === e.target.value);
                if (found) setBillableRate(String(found.hourlyRate));
              }}
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            >
              {workspace.projects.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Linked Kanban Task (Optional)
            </label>
            <select
              value={taskId}
              onChange={(e) => setTaskId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            >
              <option value="">General Project Work</option>
              {projectTasks.map((t) => (
                <option key={t.id} value={String(t.id)}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Team Member
            </label>
            <input
              type="text"
              required
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              placeholder="e.g. Priya Nair"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Work Date
            </label>
            <input
              type="date"
              required
              value={workDate}
              onChange={(e) => setWorkDate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Hours
            </label>
            <input
              type="number"
              required
              min="0.5"
              max="24"
              step="0.5"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Rate ($/hr)
            </label>
            <input
              type="number"
              required
              min="25"
              step="5"
              value={billableRate}
              onChange={(e) => setBillableRate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <label className="block text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] mb-1">
              Work Summary Notes
            </label>
            <input
              type="text"
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Optimized batch SQL rollup indexes and verified p99 latency"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-60 whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              Log Hours
            </button>
          </div>
        </form>
      </section>

      {/* Time Log Ledger Table */}
      <section className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120] text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                <th className="py-3 pl-5 pr-3 font-medium">Date</th>
                <th className="py-3 px-3 font-medium">Member</th>
                <th className="py-3 px-3 font-medium">Project & Task</th>
                <th className="py-3 px-3 font-medium">Notes</th>
                <th className="py-3 px-3 font-medium text-right">Hours</th>
                <th className="py-3 px-3 font-medium text-right">Labor Cost</th>
                <th className="py-3 pl-3 pr-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] text-sm">
              {workspace.timeLogs.map((log) => {
                const proj = projectMap.get(log.projectId);
                const task = log.taskId ? taskMap.get(log.taskId) : null;
                return (
                  <tr
                    key={log.id}
                    className="hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40 transition-colors"
                  >
                    <td className="py-3.5 pl-5 pr-3 font-mono-num text-xs text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap">
                      {log.workDate}
                    </td>
                    <td className="py-3.5 px-3 font-medium text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                      {log.memberName}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                        {proj?.name ?? 'Project'}
                      </div>
                      <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        {task ? task.title : 'General Delivery'}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-xs text-[#475569] dark:text-[#CBD5E1] max-w-sm">
                      {log.notes}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-xs sm:text-sm text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                      {log.hours.toFixed(1)}h
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-xs sm:text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                      {formatCurrency(log.hours * log.billableRate)}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteTimeLog(log.id)}
                        aria-label="Delete time log"
                        className="p-1.5 text-[#64748B] dark:text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#F87171] rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
