import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Kanban,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatCurrency, formatPercent } from '../lib/format';
import type {
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  WorkspacePayload,
} from '../types/business';

interface KanbanProjectsViewProps {
  workspace: WorkspacePayload;
  onCreateProject: (payload: {
    name: string;
    client: string;
    lead: string;
    department: string;
    plannedBudget: number;
    hourlyRate: number;
    dueDate: string;
  }) => Promise<void>;
  onUpdateProjectStatus: (projectId: number, status: ProjectStatus) => Promise<void>;
  onCreateTask: (payload: {
    projectId: number;
    title: string;
    assignee: string;
    status: TaskStatus;
    priority: TaskPriority;
    storyPoints: number;
    estimatedHours: number;
    dueDate: string;
  }) => Promise<void>;
  onUpdateTaskStatus: (taskId: number, status: TaskStatus) => Promise<void>;
  onDeleteTask: (taskId: number) => Promise<void>;
  onLogExpenseForProject: (projectId: number) => void;
}

const COLUMNS: TaskStatus[] = ['Backlog', 'In Progress', 'Review', 'Completed'];

export function KanbanProjectsView({
  workspace,
  onCreateProject,
  onUpdateProjectStatus,
  onCreateTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onLogExpenseForProject,
}: KanbanProjectsViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<number | 'all'>('all');
  const [boardView, setBoardView] = useState<'kanban' | 'timeline'>('kanban');
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);

  // Project form
  const [pName, setPName] = useState('');
  const [pClient, setPClient] = useState('');
  const [pLead, setPLead] = useState('');
  const [pDept, setPDept] = useState('Engineering');
  const [pBudget, setPBudget] = useState('40000');
  const [pRate, setPRate] = useState('155');
  const [pDue, setPDue] = useState('2027-02-28');

  // Task form
  const [tProjectId, setTProjectId] = useState<string>(
    String(workspace.projects[0]?.id ?? '')
  );
  const [tTitle, setTTitle] = useState('');
  const [tAssignee, setTAssignee] = useState('');
  const [tStatus, setTStatus] = useState<TaskStatus>('Backlog');
  const [tPriority, setTPriority] = useState<TaskPriority>('Medium');
  const [tPoints, setTPoints] = useState('5');
  const [tHours, setTHours] = useState('12');
  const [tDue, setTDue] = useState('2026-12-20');

  const projectMap = useMemo(
    () => new Map(workspace.projects.map((p) => [p.id, p])),
    [workspace.projects]
  );

  // Per-task real-time labor cost impact from linked time_logs
  const taskCostMap = useMemo(() => {
    const map = new Map<number, { loggedHours: number; liveCost: number }>();
    for (const log of workspace.timeLogs) {
      if (!log.taskId) continue;
      const cur = map.get(log.taskId) ?? { loggedHours: 0, liveCost: 0 };
      cur.loggedHours += log.hours;
      cur.liveCost += log.hours * log.billableRate;
      map.set(log.taskId, cur);
    }
    return map;
  }, [workspace.timeLogs]);

  const visibleTasks = useMemo(() => {
    if (selectedProjectId === 'all') return workspace.tasks;
    return workspace.tasks.filter((t) => t.projectId === selectedProjectId);
  }, [workspace.tasks, selectedProjectId]);

  const timelineSortedTasks = useMemo(
    () => [...visibleTasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [visibleTasks]
  );

  const selectedRisk = useMemo(() => {
    if (selectedProjectId === 'all') return null;
    return (
      workspace.analytics.projectScores.find((p) => p.projectId === selectedProjectId) ?? null
    );
  }, [workspace.analytics.projectScores, selectedProjectId]);

  async function handleProjectSubmit(e: React.FormEvent) {
    e.preventDefault();
    const budgetNum = Number(pBudget);
    const rateNum = Number(pRate);
    if (!pName.trim() || !pClient.trim() || !pLead.trim() || budgetNum <= 0) return;
    await onCreateProject({
      name: pName.trim(),
      client: pClient.trim(),
      lead: pLead.trim(),
      department: pDept,
      plannedBudget: budgetNum,
      hourlyRate: rateNum > 0 ? rateNum : 150,
      dueDate: pDue,
    });
    setPName('');
    setPClient('');
    setPLead('');
    setShowProjectModal(false);
  }

  async function handleTaskSubmit(e: React.FormEvent) {
    e.preventDefault();
    const pid = Number(tProjectId || workspace.projects[0]?.id);
    if (!pid || !tTitle.trim() || !tAssignee.trim()) return;
    await onCreateTask({
      projectId: pid,
      title: tTitle.trim(),
      assignee: tAssignee.trim(),
      status: tStatus,
      priority: tPriority,
      storyPoints: Number(tPoints) || 3,
      estimatedHours: Number(tHours) || 8,
      dueDate: tDue,
    });
    setTTitle('');
    setTAssignee('');
    setShowTaskModal(false);
  }

  function nextStatus(current: TaskStatus): TaskStatus {
    const idx = COLUMNS.indexOf(current);
    return COLUMNS[(idx + 1) % COLUMNS.length];
  }

  return (
    <div className="space-y-6">
      {/* Project Filter Strip, View Toggle & Actions */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md">
          <button
            type="button"
            onClick={() => setSelectedProjectId('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
              selectedProjectId === 'all'
                ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            All Projects ({workspace.tasks.length})
          </button>
          {workspace.projects.map((p) => {
            const score = workspace.analytics.projectScores.find(
              (s) => s.projectId === p.id
            );
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProjectId(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  selectedProjectId === p.id
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {p.name}
                {score ? ` · ${score.riskScore}` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md">
            <button
              type="button"
              onClick={() => setBoardView('kanban')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                boardView === 'kanban'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              Kanban Board
            </button>
            <button
              type="button"
              onClick={() => setBoardView('timeline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                boardView === 'timeline'
                  ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                  : 'text-[#64748B] dark:text-[#94A3B8]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Timeline Tracker
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowProjectModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Project
          </button>
          <button
            type="button"
            onClick={() => {
              if (selectedProjectId !== 'all') {
                setTProjectId(String(selectedProjectId));
              } else if (workspace.projects[0]) {
                setTProjectId(String(workspace.projects[0].id));
              }
              setShowTaskModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Task
          </button>
        </div>
      </div>

      {/* Focused Project Live Budget & Risk Score Strip */}
      {selectedRisk && (
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {selectedRisk.projectName}
              </h2>
              <select
                value={selectedRisk.status}
                onChange={(e) =>
                  onUpdateProjectStatus(selectedRisk.projectId, e.target.value as ProjectStatus)
                }
                aria-label="Update project status"
                className="px-2 py-1 text-xs bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded text-[#0F172A] dark:text-[#F8FAFC]"
              >
                <option value="Active">Active</option>
                <option value="Planning">Planning</option>
                <option value="At Risk">At Risk</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              {selectedRisk.drivers.join(' · ')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs font-mono-num">
            <div>
              <span className="block text-[#64748B] dark:text-[#94A3B8]">Risk Score</span>
              <span
                className={`text-base font-semibold ${
                  selectedRisk.riskBand === 'Critical'
                    ? 'text-[#DC2626] dark:text-[#F87171]'
                    : selectedRisk.riskBand === 'Watch'
                      ? 'text-[#D97706] dark:text-[#FBBF24]'
                      : 'text-[#16A34A] dark:text-[#4ADE80]'
                }`}
              >
                {selectedRisk.riskScore}/100 ({selectedRisk.riskBand})
              </span>
            </div>
            <div>
              <span className="block text-[#64748B] dark:text-[#94A3B8]">Budget Remaining</span>
              <span className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {formatCurrency(Math.max(0, selectedRisk.plannedBudget - selectedRisk.totalSpend))}
              </span>
            </div>
            <div>
              <span className="block text-[#64748B] dark:text-[#94A3B8]">EAC Margin</span>
              <span className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {formatPercent(selectedRisk.projectedMarginPct)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onLogExpenseForProject(selectedRisk.projectId)}
              className="font-sans text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
            >
              + Log Project Expense
            </button>
          </div>
        </div>
      )}

      {/* View 3 Mode A: 4-Column Project Profitability Kanban Board */}
      {boardView === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 items-start">
          {COLUMNS.map((col) => {
            const colTasks = visibleTasks.filter((t) => t.status === col);
            const colPoints = colTasks.reduce((s, t) => s + t.storyPoints, 0);

            return (
              <div
                key={col}
                onDragOver={(e) => e.preventDefault()}
                onDrop={async () => {
                  if (draggedTaskId != null) {
                    await onUpdateTaskStatus(draggedTaskId, col);
                    setDraggedTaskId(null);
                  }
                }}
                className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg flex flex-col min-h-[440px]"
              >
                <div className="px-4 py-3.5 border-b border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    {col}
                  </span>
                  <span className="text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                    {colTasks.length} · {colPoints} pts
                  </span>
                </div>

                <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937] flex-1">
                  {colTasks.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#94A3B8]">
                      Drop a task here or add a new item
                    </div>
                  ) : (
                    colTasks.map((task) => {
                      const proj = projectMap.get(task.projectId);
                      const rate = proj?.hourlyRate ?? 150;
                      const estCost = task.estimatedHours * rate;
                      const costInfo = taskCostMap.get(task.id) ?? {
                        loggedHours: 0,
                        liveCost: 0,
                      };
                      const costBurnPct =
                        estCost > 0 ? Math.round((costInfo.liveCost / estCost) * 100) : 0;
                      const isOverrun = costBurnPct > 100;

                      return (
                        <div
                          key={task.id}
                          draggable
                          onDragStart={() => setDraggedTaskId(task.id)}
                          className="p-4 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40 cursor-grab active:cursor-grabbing transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] leading-snug">
                              {task.title}
                            </h4>
                            <button
                              type="button"
                              onClick={() => onDeleteTask(task.id)}
                              aria-label={`Delete ${task.title}`}
                              className="p-1 text-[#94A3B8] hover:text-[#DC2626] dark:hover:text-[#F87171] shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="mt-1.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
                            {proj?.name ?? 'Project'} · {task.assignee}
                          </div>

                          <div className="mt-2 flex items-center justify-between text-[11px] font-mono-num">
                            <span
                              className={`font-medium inline-flex items-center gap-1 ${
                                task.priority === 'Critical'
                                  ? 'text-[#DC2626] dark:text-[#F87171]'
                                  : task.priority === 'High'
                                    ? 'text-[#D97706] dark:text-[#FBBF24]'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                              }`}
                            >
                              {task.priority === 'Critical' && (
                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              )}
                              {task.priority} · {task.storyPoints} pts
                            </span>
                            <span className="text-[#94A3B8]">{task.dueDate}</span>
                          </div>

                          {/* Estimated Effort vs. Live Cost Impact Burn Bar */}
                          <div className="mt-3 space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono-num">
                              <span className="text-[#64748B] dark:text-[#94A3B8]">
                                Est {task.estimatedHours}h ({formatCurrency(estCost)})
                              </span>
                              <span
                                className={
                                  isOverrun
                                    ? 'font-semibold text-[#DC2626] dark:text-[#F87171]'
                                    : 'text-[#0F172A] dark:text-[#E2E8F0]'
                                }
                              >
                                Live {formatCurrency(costInfo.liveCost)} ({costBurnPct}%)
                              </span>
                            </div>
                            <div className="h-1.5 w-full bg-[#F1F5F9] dark:bg-[#1E293B] rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  isOverrun
                                    ? 'bg-[#DC2626]'
                                    : costBurnPct >= 80
                                      ? 'bg-[#D97706]'
                                      : 'bg-[#2563EB]'
                                }`}
                                style={{ width: `${Math.min(100, costBurnPct)}%` }}
                              />
                            </div>
                          </div>

                          <div className="mt-3 pt-2.5 border-t border-[#F1F5F9] dark:border-[#1F2937] flex items-center justify-between">
                            <select
                              value={task.status}
                              onChange={(e) =>
                                onUpdateTaskStatus(task.id, e.target.value as TaskStatus)
                              }
                              aria-label={`Move ${task.title}`}
                              className="text-[11px] bg-transparent text-[#64748B] dark:text-[#94A3B8] focus:outline-none cursor-pointer"
                            >
                              {COLUMNS.map((c) => (
                                <option key={c} value={c} className="bg-white dark:bg-[#111827]">
                                  {c}
                                </option>
                              ))}
                            </select>

                            {col !== 'Completed' && (
                              <button
                                type="button"
                                onClick={() => onUpdateTaskStatus(task.id, nextStatus(col))}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                              >
                                Move to {nextStatus(col)}
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* View 3 Mode B: Integrated Timeline Tracker with Live Cost Burn */
        <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Delivery Timeline & Cost Impact Tracker
              </h2>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                Tasks ordered by target due date with estimated effort vs. real-time billable cost impact
              </p>
            </div>
            <span className="text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8]">
              {timelineSortedTasks.length} tasks
            </span>
          </div>

          <div className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
            {timelineSortedTasks.map((task) => {
              const proj = projectMap.get(task.projectId);
              const rate = proj?.hourlyRate ?? 150;
              const estCost = task.estimatedHours * rate;
              const costInfo = taskCostMap.get(task.id) ?? {
                loggedHours: 0,
                liveCost: 0,
              };
              const burnPct = estCost > 0 ? Math.round((costInfo.liveCost / estCost) * 100) : 0;
              const stageProgress =
                task.status === 'Completed'
                  ? 100
                  : task.status === 'Review'
                    ? 80
                    : task.status === 'In Progress'
                      ? 48
                      : 14;

              return (
                <div
                  key={task.id}
                  className="px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/35 transition-colors"
                >
                  <div className="lg:col-span-4 min-w-0">
                    <div className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate">
                      {task.title}
                    </div>
                    <div className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
                      {proj?.name ?? 'Project'} · {task.assignee} · {task.priority}
                    </div>
                  </div>

                  <div className="lg:col-span-4 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                      <span>{task.status}</span>
                      <span>Due {task.dueDate}</span>
                    </div>
                    <div className="h-2 w-full bg-[#F1F5F9] dark:bg-[#1E293B] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          task.status === 'Completed'
                            ? 'bg-[#16A34A]'
                            : burnPct > 100
                              ? 'bg-[#DC2626]'
                              : 'bg-[#2563EB]'
                        }`}
                        style={{ width: `${stageProgress}%` }}
                      />
                    </div>
                  </div>

                  <div className="lg:col-span-2 text-right font-mono-num text-xs">
                    <div
                      className={
                        burnPct > 100
                          ? 'font-semibold text-[#DC2626] dark:text-[#F87171]'
                          : 'font-medium text-[#0F172A] dark:text-[#F8FAFC]'
                      }
                    >
                      {formatCurrency(costInfo.liveCost)} / {formatCurrency(estCost)}
                    </div>
                    <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {costInfo.loggedHours.toFixed(1)}h of {task.estimatedHours}h est
                    </div>
                  </div>

                  <div className="lg:col-span-2 flex items-center justify-end gap-2">
                    <select
                      value={task.status}
                      onChange={(e) =>
                        onUpdateTaskStatus(task.id, e.target.value as TaskStatus)
                      }
                      aria-label={`Status for ${task.title}`}
                      className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                    >
                      {COLUMNS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Project Modal */}
      {showProjectModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Create Project
              </h3>
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
                className="p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleProjectSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  required
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  placeholder="e.g. Realtime Warehouse ETL"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Client
                  </label>
                  <input
                    type="text"
                    required
                    value={pClient}
                    onChange={(e) => setPClient(e.target.value)}
                    placeholder="e.g. Apex Logistics"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Lead
                  </label>
                  <input
                    type="text"
                    required
                    value={pLead}
                    onChange={(e) => setPLead(e.target.value)}
                    placeholder="e.g. Daniel Park"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Department
                  </label>
                  <select
                    value={pDept}
                    onChange={(e) => setPDept(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    <option value="Engineering">Engineering</option>
                    <option value="Data Science">Data Science</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Operations">Operations</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Planned Budget
                  </label>
                  <input
                    type="number"
                    required
                    min="1000"
                    value={pBudget}
                    onChange={(e) => setPBudget(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Rate ($/hr)
                  </label>
                  <input
                    type="number"
                    required
                    min="50"
                    value={pRate}
                    onChange={(e) => setPRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Target Due Date
                </label>
                <input
                  type="date"
                  required
                  value={pDue}
                  onChange={(e) => setPDue(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                />
              </div>
              <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowProjectModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155] rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8]"
                >
                  Create Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Kanban Task Modal */}
      {showTaskModal && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#1F2937]">
              <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Add Kanban Task
              </h3>
              <button
                type="button"
                onClick={() => setShowTaskModal(false)}
                className="p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleTaskSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Project
                </label>
                <select
                  value={tProjectId}
                  onChange={(e) => setTProjectId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                >
                  {workspace.projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Task Title
                </label>
                <input
                  type="text"
                  required
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  placeholder="e.g. Benchmark Isolation Forest drift thresholds"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Assignee
                  </label>
                  <input
                    type="text"
                    required
                    value={tAssignee}
                    onChange={(e) => setTAssignee(e.target.value)}
                    placeholder="e.g. Priya Nair"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Priority
                  </label>
                  <select
                    value={tPriority}
                    onChange={(e) => setTPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                    <option value="Critical">Critical</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Column
                  </label>
                  <select
                    value={tStatus}
                    onChange={(e) => setTStatus(e.target.value as TaskStatus)}
                    className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  >
                    {COLUMNS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Points
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="21"
                    value={tPoints}
                    onChange={(e) => setTPoints(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Est. Hours
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={tHours}
                    onChange={(e) => setTHours(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Due Date
                  </label>
                  <input
                    type="date"
                    required
                    value={tDue}
                    onChange={(e) => setTDue(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                  />
                </div>
              </div>
              <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowTaskModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155] rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8]"
                >
                  Create Task
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
