import type {
  ExpenseCategory,
  ExpenseRecord,
  ForecastPoint,
  MonthlySnapshotRecord,
  ProjectHealthScore,
  ProjectRecord,
  TaskRecord,
  TimeLogRecord,
  WorkspaceAnalytics,
} from '../types/business.ts';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Cloud & Infrastructure',
  'Payroll & Contractors',
  'Marketing & Growth',
  'Operations',
  'Software & SaaS',
  'Travel & Client',
];

export const DEPARTMENT_PLANNED_BUDGETS: Record<ExpenseCategory, number> = {
  'Cloud & Infrastructure': 18500,
  'Payroll & Contractors': 46000,
  'Marketing & Growth': 16000,
  Operations: 9500,
  'Software & SaaS': 7200,
  'Travel & Client': 5800,
};

interface IsoNode {
  splitFeature: number;
  splitValue: number;
  left: IsoNode | null;
  right: IsoNode | null;
  size: number;
}

function createSeededRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function harmonicC(n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  const euler = 0.5772156649;
  return 2 * (Math.log(n - 1) + euler) - (2 * (n - 1)) / n;
}

function buildIsolationTree(
  points: number[][],
  currentDepth: number,
  maxDepth: number,
  rng: () => number
): IsoNode {
  if (currentDepth >= maxDepth || points.length <= 1) {
    return { splitFeature: -1, splitValue: 0, left: null, right: null, size: points.length };
  }

  const dims = points[0].length;
  const feature = Math.floor(rng() * dims);
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const pt of points) {
    if (pt[feature] < minVal) minVal = pt[feature];
    if (pt[feature] > maxVal) maxVal = pt[feature];
  }

  if (maxVal - minVal < 1e-9) {
    return { splitFeature: -1, splitValue: 0, left: null, right: null, size: points.length };
  }

  const splitValue = minVal + rng() * (maxVal - minVal);
  const leftPts: number[][] = [];
  const rightPts: number[][] = [];
  for (const pt of points) {
    if (pt[feature] < splitValue) leftPts.push(pt);
    else rightPts.push(pt);
  }

  if (leftPts.length === 0 || rightPts.length === 0) {
    return { splitFeature: -1, splitValue: 0, left: null, right: null, size: points.length };
  }

  return {
    splitFeature: feature,
    splitValue,
    left: buildIsolationTree(leftPts, currentDepth + 1, maxDepth, rng),
    right: buildIsolationTree(rightPts, currentDepth + 1, maxDepth, rng),
    size: points.length,
  };
}

function pathLength(point: number[], node: IsoNode, currentDepth: number): number {
  if (node.splitFeature === -1 || !node.left || !node.right) {
    return currentDepth + harmonicC(node.size);
  }
  if (point[node.splitFeature] < node.splitValue) {
    return pathLength(point, node.left, currentDepth + 1);
  }
  return pathLength(point, node.right, currentDepth + 1);
}

/**
 * Ensemble Isolation Forest + Rolling Category Z-Score + Duplicate Invoice Detector.
 */
export function evaluateExpenseAnomaly(
  candidate: {
    id?: number;
    vendor?: string;
    amount: number;
    category: string;
    expenseDate: string;
  },
  allExpenses: Array<{
    id?: number;
    vendor?: string;
    amount: number;
    category: string;
    expenseDate: string;
  }>,
  sigmaThreshold = 1.8
): {
  anomalyScore: number;
  zScore: number;
  categoryMean: number;
  isDuplicate: boolean;
  isAnomaly: boolean;
  reason: string;
} {
  // 1. Check for potential duplicate submission (same vendor + amount within 3 days)
  const candVendor = (candidate.vendor ?? '').trim().toLowerCase();
  const candDateMs = Date.parse(candidate.expenseDate);
  const duplicateHit = candVendor
    ? allExpenses.find((e) => {
        if (candidate.id != null && e.id === candidate.id) return false;
        const sameVendor = (e.vendor ?? '').trim().toLowerCase() === candVendor;
        const sameAmount = Math.abs(e.amount - candidate.amount) < 0.01;
        const eMs = Date.parse(e.expenseDate);
        const within3Days =
          Number.isFinite(candDateMs) &&
          Number.isFinite(eMs) &&
          Math.abs(candDateMs - eMs) <= 3 * 86400000;
        return sameVendor && sameAmount && within3Days;
      })
    : undefined;

  const isDuplicate = Boolean(duplicateHit);

  // 2. Category-normalized Leave-One-Out Z-Score
  const peers = allExpenses.filter(
    (e) => e.category === candidate.category && (candidate.id == null || e.id !== candidate.id)
  );
  const fallbackPool =
    peers.length >= 2
      ? peers
      : allExpenses.filter((e) => candidate.id == null || e.id !== candidate.id);

  const amounts = fallbackPool.map((p) => p.amount);
  const mean =
    amounts.length > 0
      ? amounts.reduce((a, b) => a + b, 0) / amounts.length
      : candidate.amount;

  const variance =
    amounts.length > 1
      ? amounts.reduce((sum, x) => sum + (x - mean) ** 2, 0) / amounts.length
      : (mean * 0.25) ** 2;
  const stdDev = Math.max(Math.sqrt(variance), mean * 0.18, 150);
  const zScore = (candidate.amount - mean) / stdDev;

  // 3. 48-tree Isolation Forest over 4D feature vector
  const combined = [...fallbackPool, candidate];
  const catStats = new Map<string, { mean: number; std: number; median: number }>();
  for (const cat of EXPENSE_CATEGORIES) {
    const vals = combined
      .filter((x) => x.category === cat)
      .map((x) => x.amount)
      .sort((a, b) => a - b);
    if (vals.length > 0) {
      const m = vals.reduce((a, b) => a + b, 0) / vals.length;
      const v = vals.reduce((s, x) => s + (x - m) ** 2, 0) / vals.length;
      const med = vals[Math.floor(vals.length / 2)];
      catStats.set(cat, {
        mean: m,
        std: Math.max(Math.sqrt(v), m * 0.2, 120),
        median: Math.max(med, 1),
      });
    }
  }

  const toFeature = (item: { amount: number; category: string; expenseDate: string }): number[] => {
    const st = catStats.get(item.category) ?? {
      mean: Math.max(mean, 1),
      std: stdDev,
      median: Math.max(mean, 1),
    };
    const dayOfMonth = Number(item.expenseDate.slice(8, 10)) || 15;
    return [
      Math.log1p(Math.max(0, item.amount)),
      (item.amount - st.mean) / st.std,
      item.amount / st.median,
      dayOfMonth / 31,
    ];
  };

  const featureMatrix = combined.map(toFeature);
  const candidateFeature = featureMatrix[featureMatrix.length - 1];

  const numTrees = 48;
  const sampleSize = Math.min(64, featureMatrix.length);
  const maxDepth = Math.max(3, Math.ceil(Math.log2(Math.max(sampleSize, 2))));
  const rng = createSeededRng(20261128);

  let totalPathLen = 0;
  for (let t = 0; t < numTrees; t++) {
    const tree = buildIsolationTree(featureMatrix, 0, maxDepth, rng);
    totalPathLen += pathLength(candidateFeature, tree, 0);
  }

  const avgPath = totalPathLen / numTrees;
  const cn = Math.max(harmonicC(sampleSize), 1);
  const isoRaw = Math.pow(2, -avgPath / cn);

  const zSignal = Math.max(0, Math.min(1, zScore / 4.0));
  let combinedScore = Number(
    Math.min(0.99, Math.max(0.05, isoRaw * 0.6 + zSignal * 0.4)).toFixed(2)
  );
  if (isDuplicate) {
    combinedScore = Math.max(combinedScore, 0.89);
  }

  const deviationPct = mean > 0 ? ((candidate.amount - mean) / mean) * 100 : 0;

  const isAnomaly =
    isDuplicate ||
    (zScore >= sigmaThreshold && candidate.amount > mean * 1.45) ||
    (combinedScore >= 0.66 && candidate.amount > mean * 1.5);

  let reason = `Normal distribution (IF ${combinedScore.toFixed(2)} · ${zScore >= 0 ? '+' : ''}${zScore.toFixed(1)}σ)`;
  if (isDuplicate) {
    reason = `Potential duplicate invoice: identical ${candidate.vendor} charge ($${candidate.amount.toLocaleString()}) already logged on ${duplicateHit?.expenseDate}`;
  } else if (isAnomaly) {
    reason = `Isolation Forest ${combinedScore.toFixed(2)} · +${zScore.toFixed(1)}σ (+${deviationPct.toFixed(0)}% vs ${candidate.category} peer mean $${Math.round(mean).toLocaleString()})`;
  }

  return {
    anomalyScore: combinedScore,
    zScore: Number(zScore.toFixed(2)),
    categoryMean: Math.round(mean),
    isDuplicate,
    isAnomaly,
    reason,
  };
}

/**
 * Project Health & Margin Risk Scorer (0–100 Risk Score).
 */
export function computeProjectHealthScores(
  projects: ProjectRecord[],
  tasks: TaskRecord[],
  timeLogs: TimeLogRecord[],
  expenses: ExpenseRecord[]
): ProjectHealthScore[] {
  const todayMs = Date.now();

  return projects.map((project) => {
    const projTasks = tasks.filter((t) => t.projectId === project.id);
    const projLogs = timeLogs.filter((l) => l.projectId === project.id);
    const projExpenses = expenses.filter((e) => e.projectId === project.id);

    const expenseSpend = projExpenses.reduce((sum, e) => sum + e.amount, 0);
    const laborSpend = projLogs.reduce((sum, l) => sum + l.hours * l.billableRate, 0);
    const totalSpend = project.baseSpent + expenseSpend + laborSpend;
    const burnRatePct =
      project.plannedBudget > 0 ? (totalSpend / project.plannedBudget) * 100 : 0;

    const totalPoints = projTasks.reduce((sum, t) => sum + t.storyPoints, 0);
    const completedPoints = projTasks
      .filter((t) => t.status === 'Completed')
      .reduce((sum, t) => sum + t.storyPoints, 0);
    const reviewCredit = projTasks
      .filter((t) => t.status === 'Review')
      .reduce((sum, t) => sum + t.storyPoints * 0.65, 0);

    const completionPct =
      totalPoints > 0
        ? Math.min(100, Math.round(((completedPoints + reviewCredit) / totalPoints) * 100))
        : project.status === 'Completed'
          ? 100
          : 0;

    const startMs = Date.parse(project.startDate) || todayMs - 30 * 86400000;
    const dueMs = Date.parse(project.dueDate) || todayMs + 30 * 86400000;
    const totalDuration = Math.max(dueMs - startMs, 86400000);
    const elapsedPct = Math.max(
      10,
      Math.min(100, ((todayMs - startMs) / totalDuration) * 100)
    );

    const velocityRatio = Number((completionPct / Math.max(elapsedPct, 15)).toFixed(2));

    const earnedValue = (Math.max(completionPct, 12) / 100) * project.plannedBudget;
    const cpi = totalSpend > 0 ? earnedValue / totalSpend : 1.0;
    const estimatedAtCompletion =
      project.status === 'Completed'
        ? Math.round(totalSpend)
        : Math.round(project.plannedBudget / Math.max(cpi, 0.35));

    const projectedMarginPct =
      project.plannedBudget > 0
        ? Number(
            (((project.plannedBudget - estimatedAtCompletion) / project.plannedBudget) * 100).toFixed(1)
          )
        : 0;

    const criticalOpenTasks = projTasks.filter(
      (t) => t.status !== 'Completed' && (t.priority === 'Critical' || t.priority === 'High')
    ).length;

    const anomalousExpenses = projExpenses.filter((e) => e.isAnomaly).length;

    let riskFloat = 0;
    const drivers: string[] = [];

    if (project.status === 'Completed') {
      riskFloat = Math.max(4, Math.min(25, Math.round(Math.max(0, burnRatePct - 92) * 1.5)));
      drivers.push(`Delivered at ${burnRatePct.toFixed(1)}% of planned budget`);
    } else {
      const burnProgressGap = Math.max(0, burnRatePct - completionPct);
      const burnComponent = Math.min(
        45,
        burnProgressGap * 0.95 + Math.max(0, burnRatePct - 85) * 1.1
      );
      const velocityLag = Math.max(0, 1.0 - velocityRatio);
      const velocityComponent = Math.min(35, velocityLag * 42 + criticalOpenTasks * 4.5);
      const overrunPct = Math.max(
        0,
        ((estimatedAtCompletion - project.plannedBudget) / Math.max(project.plannedBudget, 1)) * 100
      );
      const marginComponent = Math.min(20, overrunPct * 0.45 + anomalousExpenses * 8);

      riskFloat = Math.min(
        99,
        Math.max(6, Math.round(burnComponent + velocityComponent + marginComponent))
      );

      if (burnProgressGap >= 15) {
        drivers.push(`Spend burn (${burnRatePct.toFixed(0)}%) exceeds task completion (${completionPct}%)`);
      }
      if (velocityRatio < 0.85) {
        drivers.push(`Task velocity lagging schedule (${velocityRatio.toFixed(2)}x pace)`);
      }
      if (anomalousExpenses > 0) {
        drivers.push(`${anomalousExpenses} Isolation Forest expense outlier linked`);
      }
      if (criticalOpenTasks >= 2) {
        drivers.push(`${criticalOpenTasks} high/critical Kanban tasks still open`);
      }
      if (drivers.length === 0) {
        drivers.push(`Balanced burn (${burnRatePct.toFixed(0)}%) and delivery (${completionPct}%)`);
      }
    }

    const riskScore = Math.round(riskFloat);
    const riskBand: 'Healthy' | 'Watch' | 'Critical' =
      riskScore >= 65 ? 'Critical' : riskScore >= 35 ? 'Watch' : 'Healthy';

    return {
      projectId: project.id,
      projectName: project.name,
      client: project.client,
      lead: project.lead,
      department: project.department,
      status: project.status,
      plannedBudget: project.plannedBudget,
      expenseSpend: Math.round(expenseSpend),
      laborSpend: Math.round(laborSpend),
      totalSpend: Math.round(totalSpend),
      burnRatePct: Number(burnRatePct.toFixed(1)),
      totalPoints,
      completedPoints,
      completionPct,
      velocityRatio,
      estimatedAtCompletion,
      projectedMarginPct,
      riskScore,
      healthScore: 100 - riskScore,
      riskBand,
      drivers,
    };
  });
}

export function computeWorkspaceAnalytics(
  projects: ProjectRecord[],
  tasks: TaskRecord[],
  timeLogs: TimeLogRecord[],
  expenses: ExpenseRecord[],
  snapshots: MonthlySnapshotRecord[]
): WorkspaceAnalytics {
  const orderedSnapshots = [...snapshots].sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  const liveExpenseSum = expenses.reduce((s, e) => s + e.amount, 0);
  const totalLoggedHours = Number(timeLogs.reduce((s, l) => s + l.hours, 0).toFixed(1));
  const totalBillableValue = Math.round(
    timeLogs.reduce((s, l) => s + l.hours * l.billableRate, 0)
  );

  const syncedHistory = orderedSnapshots.map((snap, idx) => {
    if (idx === orderedSnapshots.length - 1) {
      const prevCash = idx > 0 ? orderedSnapshots[idx - 1].cashBalance : snap.cashBalance;
      const net = snap.revenue - liveExpenseSum;
      return {
        ...snap,
        actualSpend: liveExpenseSum,
        cashBalance: prevCash + net,
      };
    }
    return snap;
  });

  const latest = syncedHistory[syncedHistory.length - 1] ?? {
    monthKey: '2026-11',
    label: 'Nov 26',
    revenue: 171200,
    plannedSpend: 103000,
    actualSpend: liveExpenseSum,
    cashBalance: 720000,
  };
  const prev = syncedHistory[syncedHistory.length - 2] ?? latest;

  const netCashflow = Math.round(latest.revenue - latest.actualSpend);
  const netMarginPct =
    latest.revenue > 0 ? Number(((netCashflow / latest.revenue) * 100).toFixed(1)) : 0;
  const prevMarginPct =
    prev.revenue > 0 ? ((prev.revenue - prev.actualSpend) / prev.revenue) * 100 : netMarginPct;

  const revenueDeltaPct =
    prev.revenue > 0
      ? Number((((latest.revenue - prev.revenue) / prev.revenue) * 100).toFixed(1))
      : 0;
  const burnDeltaPct =
    prev.actualSpend > 0
      ? Number((((latest.actualSpend - prev.actualSpend) / prev.actualSpend) * 100).toFixed(1))
      : 0;
  const marginDeltaPts = Number((netMarginPct - prevMarginPct).toFixed(1));
  const spendVariance = Math.round(latest.actualSpend - latest.plannedSpend);

  // OLS Linear Regression + 6-month Cash Runway Forecast (3-month = 90-day cash checkpoint)
  const n = syncedHistory.length;
  const nets = syncedHistory.map((s) => s.revenue - s.actualSpend);
  const xs = syncedHistory.map((_, i) => i);
  const meanX = xs.reduce((a, b) => a + b, 0) / Math.max(n, 1);
  const meanY = nets.reduce((a, b) => a + b, 0) / Math.max(n, 1);

  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - meanX) * (nets[i] - meanY);
    sxx += (xs[i] - meanX) ** 2;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;

  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const fitted = intercept + slope * xs[i];
    ssRes += (nets[i] - fitted) ** 2;
    ssTot += (nets[i] - meanY) ** 2;
  }
  const rSquared =
    ssTot > 0 ? Number(Math.max(0, Math.min(0.99, 1 - ssRes / ssTot)).toFixed(2)) : 0.78;
  const sigmaRes = Math.max(Math.sqrt(ssRes / Math.max(n - 2, 1)), 4200);

  const timeline: ForecastPoint[] = syncedHistory.map((s) => ({
    label: s.label,
    isForecast: false,
    plannedSpend: Math.round(s.plannedSpend),
    actualSpend: Math.round(s.actualSpend),
    revenue: Math.round(s.revenue),
    historicalNet: Math.round(s.revenue - s.actualSpend),
    projectedNet: null,
    upper95: null,
    lower95: null,
    bandRange: null,
    cashBalance: Math.round(s.cashBalance),
  }));

  if (timeline.length > 0) {
    const lastPt = timeline[timeline.length - 1];
    const lastNet = lastPt.historicalNet ?? 0;
    timeline[timeline.length - 1] = {
      ...lastPt,
      projectedNet: lastNet,
      upper95: lastNet,
      lower95: lastNet,
      bandRange: [lastNet, lastNet],
    };
  }

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let [yearNum, monthNum] = latest.monthKey.split('-').map(Number);
  let runningCash = latest.cashBalance;
  let runway90dCash = latest.cashBalance;
  const projectedNets: number[] = [];

  for (let step = 1; step <= 6; step++) {
    monthNum += 1;
    if (monthNum > 12) {
      monthNum = 1;
      yearNum += 1;
    }
    const label = `${monthNames[monthNum - 1]} ${String(yearNum).slice(-2)}`;
    const projectedNet = Math.round(intercept + slope * (n - 1 + step));
    const margin95 = Math.round(1.96 * sigmaRes * Math.sqrt(step));
    const upper95 = projectedNet + margin95;
    const lower95 = projectedNet - margin95;
    runningCash = Math.round(runningCash + projectedNet);
    if (step === 3) runway90dCash = runningCash;
    projectedNets.push(projectedNet);

    timeline.push({
      label,
      isForecast: true,
      plannedSpend: null,
      actualSpend: null,
      revenue: null,
      historicalNet: null,
      projectedNet,
      upper95,
      lower95,
      bandRange: [lower95, upper95],
      cashBalance: runningCash,
    });
  }

  const avgProjectedNet =
    projectedNets.length > 0
      ? projectedNets.reduce((a, b) => a + b, 0) / projectedNets.length
      : netCashflow;

  const runwayMonths =
    netCashflow < 0
      ? Number(Math.max(0.5, latest.cashBalance / Math.abs(netCashflow)).toFixed(1))
      : avgProjectedNet < 0
        ? Number(Math.max(0.5, latest.cashBalance / Math.abs(avgProjectedNet)).toFixed(1))
        : null;

  const projectScores = computeProjectHealthScores(projects, tasks, timeLogs, expenses);
  const activeScores = projectScores.filter((p) => p.status !== 'Completed');
  const avgProjectRiskScore =
    activeScores.length > 0
      ? Math.round(activeScores.reduce((s, p) => s + p.riskScore, 0) / activeScores.length)
      : 0;

  const departmentBreakdown = EXPENSE_CATEGORIES.map((category) => {
    const actual = Math.round(
      expenses.filter((e) => e.category === category).reduce((s, e) => s + e.amount, 0)
    );
    const planned = DEPARTMENT_PLANNED_BUDGETS[category];
    const variance = actual - planned;
    const pctUsed = planned > 0 ? Number(((actual / planned) * 100).toFixed(1)) : 0;
    return { category, planned, actual, variance, pctUsed };
  }).sort((a, b) => b.actual - a.actual);

  return {
    monthlyRevenue: Math.round(latest.revenue),
    revenueDeltaPct,
    plannedSpend: Math.round(latest.plannedSpend),
    actualSpend: Math.round(latest.actualSpend),
    burnDeltaPct,
    spendVariance,
    netCashflow,
    netMarginPct,
    marginDeltaPts,
    cashBalance: Math.round(latest.cashBalance),
    runway90dCash,
    runwayMonths,
    flaggedAnomalyCount: expenses.filter((e) => e.isAnomaly).length,
    avgProjectRiskScore,
    totalLoggedHours,
    totalBillableValue,
    rSquared,
    projectScores,
    timeline,
    departmentBreakdown,
  };
}
