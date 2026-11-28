export type WorkspaceTab =
  | 'overview'
  | 'kanban'
  | 'expenses'
  | 'timelogs'
  | 'datascience'
  | 'architecture';

export type UserRole = 'Operations Lead' | 'Project Manager';

export type ExpenseCategory =
  | 'Cloud & Infrastructure'
  | 'Payroll & Contractors'
  | 'Marketing & Growth'
  | 'Operations'
  | 'Software & SaaS'
  | 'Travel & Client';

export type ExpenseStatus = 'Approved' | 'Pending' | 'Flagged';
export type ProjectStatus = 'Active' | 'Planning' | 'At Risk' | 'Completed';
export type TaskStatus = 'Backlog' | 'In Progress' | 'Review' | 'Completed';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export interface ProjectRecord {
  id: number;
  name: string;
  client: string;
  lead: string;
  department: string;
  plannedBudget: number;
  baseSpent: number;
  hourlyRate: number;
  status: ProjectStatus;
  startDate: string;
  dueDate: string;
}

export interface TaskRecord {
  id: number;
  projectId: number;
  title: string;
  assignee: string;
  status: TaskStatus;
  priority: TaskPriority;
  storyPoints: number;
  estimatedHours: number;
  dueDate: string;
  completedAt: string | null;
}

export interface TimeLogRecord {
  id: number;
  projectId: number;
  taskId: number | null;
  memberName: string;
  workDate: string;
  hours: number;
  billableRate: number;
  notes: string;
}

export interface ExpenseRecord {
  id: number;
  projectId: number | null;
  expenseDate: string;
  vendor: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  taxAmount: number;
  extractionConfidence: number;
  status: ExpenseStatus;
  paymentMethod: string;
  receiptFilename: string | null;
  anomalyScore: number;
  isAnomaly: boolean;
  anomalyReason: string | null;
}

export interface AiAnomalyRecord {
  id: number;
  entityType: 'expense' | 'task' | 'project';
  entityId: number;
  severity: 'Critical' | 'Watch' | 'Info';
  score: number;
  title: string;
  detail: string;
  resolved: boolean;
  createdAt: string;
}

export interface MonthlySnapshotRecord {
  id: number;
  monthKey: string;
  label: string;
  revenue: number;
  plannedSpend: number;
  actualSpend: number;
  cashBalance: number;
}

export interface ProjectHealthScore {
  projectId: number;
  projectName: string;
  client: string;
  lead: string;
  department: string;
  status: ProjectStatus;
  plannedBudget: number;
  expenseSpend: number;
  laborSpend: number;
  totalSpend: number;
  burnRatePct: number;
  totalPoints: number;
  completedPoints: number;
  completionPct: number;
  velocityRatio: number;
  estimatedAtCompletion: number;
  projectedMarginPct: number;
  riskScore: number; // 0-100 (higher = higher risk)
  healthScore: number; // 100 - riskScore
  riskBand: 'Healthy' | 'Watch' | 'Critical';
  drivers: string[];
}

export interface ForecastPoint {
  label: string;
  isForecast: boolean;
  plannedSpend: number | null;
  actualSpend: number | null;
  revenue: number | null;
  historicalNet: number | null;
  projectedNet: number | null;
  upper95: number | null;
  lower95: number | null;
  bandRange: [number, number] | null;
  cashBalance: number;
}

export interface WorkspaceAnalytics {
  monthlyRevenue: number;
  revenueDeltaPct: number;
  plannedSpend: number;
  actualSpend: number;
  burnDeltaPct: number;
  spendVariance: number;
  netCashflow: number;
  netMarginPct: number;
  marginDeltaPts: number;
  cashBalance: number;
  runway90dCash: number;
  runwayMonths: number | null; // null = Cash-Flow Positive
  flaggedAnomalyCount: number;
  avgProjectRiskScore: number;
  totalLoggedHours: number;
  totalBillableValue: number;
  rSquared: number;
  projectScores: ProjectHealthScore[];
  timeline: ForecastPoint[];
  departmentBreakdown: Array<{
    category: ExpenseCategory;
    planned: number;
    actual: number;
    variance: number;
    pctUsed: number;
  }>;
}

export interface WorkspacePayload {
  organizationName: string;
  userRole: UserRole;
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  timeLogs: TimeLogRecord[];
  expenses: ExpenseRecord[];
  aiAnomalies: AiAnomalyRecord[];
  monthlySnapshots: MonthlySnapshotRecord[];
  analytics: WorkspaceAnalytics;
  updatedAt: string;
}

export interface ReceiptExtractionResult {
  vendor: string;
  expenseDate: string;
  amount: number;
  taxAmount: number;
  category: ExpenseCategory;
  description: string;
  paymentMethod: string;
  confidenceNote: string;
  fieldConfidence: {
    vendor: number;
    expenseDate: number;
    amount: number;
    taxAmount: number;
    category: number;
    overall: number;
  };
  autoApproveEligible: boolean;
  previewAnomaly: {
    anomalyScore: number;
    zScore: number;
    isDuplicate: boolean;
    isAnomaly: boolean;
    reason: string;
  };
}

export interface SqlCopilotChartData {
  labelKey: string;
  valueKey: string;
  points: Array<{ label: string; value: number }>;
}

export interface SqlCopilotResult {
  question: string;
  sql: string;
  explanation: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  insight: string;
  chartData: SqlCopilotChartData | null;
  generatedAt: string;
}

export interface AiAuditReport {
  executiveSummary: string;
  keyFindings: Array<{
    title: string;
    detail: string;
    severity: 'positive' | 'watch' | 'alert';
  }>;
  costActions: Array<{
    action: string;
    estimatedMonthlyImpact: string;
    owner: string;
  }>;
  projectRisks: Array<{
    projectName: string;
    diagnosis: string;
    mitigation: string;
  }>;
}
