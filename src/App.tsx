import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Clock,
  Code2,
  Cpu,
  FolderKanban,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase';
import { apiRequest } from './lib/api';
import { AiCopilotDrawer } from './components/AiCopilotDrawer';
import { ArchitectureView } from './components/ArchitectureView';
import { DataScienceView } from './components/DataScienceView';
import { ExpenseLedgerView } from './components/ExpenseLedgerView';
import { KanbanProjectsView } from './components/KanbanProjectsView';
import { LogExpenseModal } from './components/LogExpenseModal';
import type { BulkExpenseRow } from './components/LogExpenseModal';
import { OverviewView } from './components/OverviewView';
import { TimeLogsView } from './components/TimeLogsView';
import type {
  ExpenseCategory,
  ExpenseStatus,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  UserRole,
  WorkspacePayload,
  WorkspaceTab,
} from './types/business';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  breadcrumb: string;
  icon: typeof BarChart3;
}> = [
  { id: 'overview', label: 'Command Centre', breadcrumb: 'Executive Command Centre', icon: BarChart3 },
  { id: 'kanban', label: 'Projects & Kanban', breadcrumb: 'Project Profitability Kanban', icon: FolderKanban },
  { id: 'expenses', label: 'Expenses & OCR', breadcrumb: 'Smart Expense & Receipt Ledger', icon: ReceiptText },
  { id: 'timelogs', label: 'Time Logs', breadcrumb: 'Billable Time Logs', icon: Clock },
  { id: 'datascience', label: 'Simulator & ML', breadcrumb: 'What-If Simulator, ML & BI Copilot', icon: Cpu },
  { id: 'architecture', label: 'Schema & ML Code', breadcrumb: 'PostgreSQL Schema & FastAPI Reference', icon: Code2 },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [darkMode, setDarkMode] = useState(true);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);

  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logModalMode, setLogModalMode] = useState<'ocr' | 'csv'>('ocr');
  const [logModalProjectId, setLogModalProjectId] = useState<number | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  // Sync Tailwind .dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Listen to Firebase Auth state (token kept strictly in React memory)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const token = await firebaseUser.getIdToken();
          setIdToken(token);
        } catch {
          setIdToken(null);
        }
      } else {
        setIdToken(null);
        setWorkspace(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const getFreshToken = useCallback(async (): Promise<string> => {
    if (!auth.currentUser) {
      throw new Error('Please sign in to continue.');
    }
    const token = await auth.currentUser.getIdToken();
    setIdToken(token);
    return token;
  }, []);

  const fetchWorkspace = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const token = await getFreshToken();
      const data = await apiRequest<WorkspacePayload>('/api/workspace', token);
      setWorkspace(data);
    } catch (err: unknown) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to load workspace data.'
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, [getFreshToken]);

  // Load workspace once authenticated
  useEffect(() => {
    if (user && idToken) {
      fetchWorkspace();
    }
  }, [user, idToken, fetchWorkspace]);

  // Real-time WebSocket connection for instant KPI & chart updates across tabs/sessions
  useEffect(() => {
    if (!user || !idToken) return;
    let active = true;

    const connectSocket = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'auth', token: idToken }));
      };

      socket.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as {
            type?: string;
            payload?: WorkspacePayload;
          };
          if (msg.type === 'workspace:updated' && msg.payload) {
            setWorkspace(msg.payload);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      socket.onclose = () => {
        if (!active) return;
        reconnectTimerRef.current = window.setTimeout(connectSocket, 3000);
      };
    };

    connectSocket();

    return () => {
      active = false;
      if (reconnectTimerRef.current != null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [user, idToken]);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.'
      );
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSignOut() {
    wsRef.current?.close();
    await signOut(auth);
  }

  async function mutateWorkspace(path: string, method: string, body?: unknown) {
    const token = await getFreshToken();
    const updated = await apiRequest<WorkspacePayload>(path, token, {
      method,
      body: body ? JSON.stringify(body) : undefined,
    });
    setWorkspace(updated);
  }

  async function handleSwitchRole(role: UserRole) {
    await mutateWorkspace('/api/user/role', 'PATCH', { role });
    if (role === 'Project Manager' && activeTab === 'overview') {
      setActiveTab('kanban');
    } else if (role === 'Operations Lead' && activeTab === 'kanban') {
      setActiveTab('overview');
    }
  }

  async function handleCreateProject(payload: {
    name: string;
    client: string;
    lead: string;
    department: string;
    plannedBudget: number;
    hourlyRate: number;
    dueDate: string;
  }) {
    await mutateWorkspace('/api/projects', 'POST', payload);
  }

  async function handleUpdateProjectStatus(projectId: number, status: ProjectStatus) {
    await mutateWorkspace(`/api/projects/${projectId}`, 'PATCH', { status });
  }

  async function handleCreateTask(payload: {
    projectId: number;
    title: string;
    assignee: string;
    status: TaskStatus;
    priority: TaskPriority;
    storyPoints: number;
    estimatedHours: number;
    dueDate: string;
  }) {
    await mutateWorkspace('/api/tasks', 'POST', payload);
  }

  async function handleUpdateTaskStatus(taskId: number, status: TaskStatus) {
    await mutateWorkspace(`/api/tasks/${taskId}`, 'PATCH', { status });
  }

  async function handleDeleteTask(taskId: number) {
    await mutateWorkspace(`/api/tasks/${taskId}`, 'DELETE');
  }

  async function handleCreateTimeLog(payload: {
    projectId: number;
    taskId: number | null;
    memberName: string;
    workDate: string;
    hours: number;
    billableRate: number;
    notes: string;
  }) {
    await mutateWorkspace('/api/timelogs', 'POST', payload);
  }

  async function handleDeleteTimeLog(id: number) {
    await mutateWorkspace(`/api/timelogs/${id}`, 'DELETE');
  }

  async function handleCreateExpense(payload: {
    projectId: number | null;
    expenseDate: string;
    vendor: string;
    description: string;
    category: ExpenseCategory;
    amount: number;
    taxAmount: number;
    extractionConfidence: number;
    paymentMethod: string;
    receiptFilename: string | null;
  }) {
    await mutateWorkspace('/api/expenses', 'POST', payload);
  }

  async function handleBulkImportExpenses(rows: BulkExpenseRow[]) {
    await mutateWorkspace('/api/expenses/bulk', 'POST', { rows });
  }

  async function handleUpdateExpenseStatus(id: number, status: ExpenseStatus) {
    await mutateWorkspace(`/api/expenses/${id}`, 'PATCH', { status });
  }

  async function handleDeleteExpense(id: number) {
    await mutateWorkspace(`/api/expenses/${id}`, 'DELETE');
  }

  async function handleResolveAnomaly(id: number) {
    await mutateWorkspace(`/api/anomalies/${id}/resolve`, 'PATCH');
  }

  async function handleResetWorkspace() {
    await mutateWorkspace('/api/workspace/reset', 'POST');
  }

  function handleSelectTab(tab: WorkspaceTab) {
    setActiveTab(tab);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openExpenseModal(mode: 'ocr' | 'csv', projectId: number | null = null) {
    setLogModalMode(mode);
    setLogModalProjectId(projectId);
    setLogModalOpen(true);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
        <div className="flex items-center gap-2.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
          <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
          Loading NexusCore AI...
        </div>
      </div>
    );
  }

  if (!user || !idToken) {
    return (
      <div className="min-h-screen flex flex-col justify-between bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC] p-6">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight">NexusCore AI</span>
          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label="Toggle color theme"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md text-[#334155] dark:text-[#CBD5E1]"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'Light Mode' : 'Dark Mode'}
          </button>
        </header>

        <main className="max-w-md w-full mx-auto bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-8 my-12">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Sign in to NexusCore AI
          </h1>
          <p className="mt-2 text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            Unified real-time business intelligence combining project profitability Kanban, multimodal receipt OCR, What-If margin simulation, and a conversational Text-to-SQL BI Copilot.
          </p>

          {authError && (
            <div className="mt-4 p-3 rounded-md border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/40 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleSignIn}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md disabled:opacity-60 transition-colors"
          >
            {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
            {signingIn ? 'Signing in...' : 'Continue with Google'}
          </button>

          <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#1F2937] space-y-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <div>Real-time WebSocket analytics recalculation on every mutation</div>
            <div>Multimodal receipt OCR with confidence routing & CSV bulk import</div>
            <div>Isolation Forest anomaly alerts, What-If Simulator & SQL Copilot</div>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto text-xs text-[#64748B] dark:text-[#94A3B8] text-center">
          NexusCore AI · Real-Time Financial & Operational Intelligence
        </footer>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === activeTab) ?? NAV_ITEMS[0];
  const openAlerts = workspace?.aiAnomalies.filter((a) => !a.resolved).length ?? 0;
  const activeRole: UserRole = workspace?.userRole ?? 'Operations Lead';

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] dark:bg-[#0B1120] text-[#0F172A] dark:text-[#F8FAFC]">
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#0F172A]/60 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Fixed 248px Enterprise Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[248px] bg-white dark:bg-[#111827] border-r border-[#E2E8F0] dark:border-[#1F2937] flex flex-col transition-transform duration-200 ease-out lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between">
          <button
            type="button"
            onClick={() => handleSelectTab('overview')}
            className="text-base font-bold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap shrink-0"
          >
            NexusCore AI
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="p-1 text-[#64748B] dark:text-[#94A3B8] lg:hidden"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Persona Role Switcher (Section 3: Operations Lead vs Project Manager) */}
        <div className="px-3 pt-4 pb-2">
          <div className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8] px-1 mb-1.5">
            Workflow Persona
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] dark:bg-[#0B1120] rounded-md">
            {(['Operations Lead', 'Project Manager'] as const).map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => handleSwitchRole(role)}
                className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  activeRole === role
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {role === 'Operations Lead' ? 'Ops Lead' : 'Project Mgr'}
              </button>
            ))}
          </div>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#EFF6FF] dark:bg-[#1E3A8A]/35 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F8FAFC] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/50'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'overview' && openAlerts > 0 && (
                  <span className="text-xs font-mono-num text-[#DC2626] dark:text-[#F87171] shrink-0">
                    {openAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E8F0] dark:border-[#1F2937] space-y-3">
          <button
            type="button"
            onClick={() => setCopilotOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] bg-[#EFF6FF] dark:bg-[#1E3A8A]/25 border border-[#BFDBFE] dark:border-[#1E3A8A] rounded-md hover:bg-[#DBEAFE] dark:hover:bg-[#1E3A8A]/40 transition-colors whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Open BI Copilot Drawer
          </button>

          <div className="text-xs pt-1">
            <div className="font-medium text-[#0F172A] dark:text-[#F8FAFC] truncate">
              {user.displayName || 'Workspace Admin'}
            </div>
            <div className="text-[#64748B] dark:text-[#94A3B8] truncate">
              {activeRole} · {workspace?.organizationName ?? 'NexusCore'}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>

          <button
            type="button"
            onClick={handleResetWorkspace}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F8FAFC] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Starter Dataset
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-[248px]">
        {/* Top Bar Contract: Breadcrumb on left + Single primary CTA on right */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-xs border-b border-[#E2E8F0] dark:border-[#1F2937] px-4 sm:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="p-2 -ml-2 text-[#475569] dark:text-[#94A3B8] lg:hidden"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-[#64748B] dark:text-[#94A3B8] hidden sm:inline whitespace-nowrap">
                NexusCore AI
              </span>
              <span className="text-[#CBD5E1] dark:text-[#334155] hidden sm:inline">/</span>
              <h1 className="font-semibold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                {activeNav.breadcrumb}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openExpenseModal('ocr', null)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Log Expense
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1380px] w-full mx-auto">
          {workspaceError && (
            <div className="mb-6 p-4 border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/40 rounded-md flex items-center justify-between gap-4 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
              <span>{workspaceError}</span>
              <button
                type="button"
                onClick={fetchWorkspace}
                className="font-semibold underline whitespace-nowrap shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loadingWorkspace && !workspace ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-80 bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg animate-pulse" />
            </div>
          ) : workspace ? (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  workspace={workspace}
                  darkMode={darkMode}
                  onNavigate={handleSelectTab}
                  onOpenLogExpense={() => openExpenseModal('ocr', null)}
                  onResolveAnomaly={handleResolveAnomaly}
                  onOpenCopilot={() => setCopilotOpen(true)}
                />
              )}

              {activeTab === 'kanban' && (
                <KanbanProjectsView
                  workspace={workspace}
                  onCreateProject={handleCreateProject}
                  onUpdateProjectStatus={handleUpdateProjectStatus}
                  onCreateTask={handleCreateTask}
                  onUpdateTaskStatus={handleUpdateTaskStatus}
                  onDeleteTask={handleDeleteTask}
                  onLogExpenseForProject={(pid) => openExpenseModal('ocr', pid)}
                />
              )}

              {activeTab === 'expenses' && (
                <ExpenseLedgerView
                  workspace={workspace}
                  onUpdateStatus={handleUpdateExpenseStatus}
                  onDeleteExpense={handleDeleteExpense}
                  onOpenLogExpense={() => openExpenseModal('ocr', null)}
                  onOpenCsvImport={() => openExpenseModal('csv', null)}
                />
              )}

              {activeTab === 'timelogs' && (
                <TimeLogsView
                  workspace={workspace}
                  onCreateTimeLog={handleCreateTimeLog}
                  onDeleteTimeLog={handleDeleteTimeLog}
                />
              )}

              {activeTab === 'datascience' && (
                <DataScienceView
                  workspace={workspace}
                  token={idToken}
                  darkMode={darkMode}
                />
              )}

              {activeTab === 'architecture' && <ArchitectureView />}
            </>
          ) : null}
        </main>
      </div>

      {workspace && idToken && (
        <>
          <LogExpenseModal
            key={`${logModalOpen}-${logModalMode}-${logModalProjectId ?? 'none'}`}
            open={logModalOpen}
            initialMode={logModalMode}
            token={idToken}
            defaultProjectId={logModalProjectId}
            projects={workspace.projects}
            onClose={() => setLogModalOpen(false)}
            onSubmit={handleCreateExpense}
            onBulkImport={handleBulkImportExpenses}
          />

          <AiCopilotDrawer
            open={copilotOpen}
            onClose={() => setCopilotOpen(false)}
            token={idToken}
            darkMode={darkMode}
            organizationName={workspace.organizationName}
          />
        </>
      )}
    </div>
  );
}
