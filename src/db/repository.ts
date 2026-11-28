import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiAnomalies,
  expenses,
  monthlySnapshots,
  organizations,
  projects,
  tasks,
  timeLogs,
  users,
} from './schema.ts';
import {
  computeWorkspaceAnalytics,
  evaluateExpenseAnomaly,
} from '../server/mlEngine.ts';
import type {
  AiAnomalyRecord,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseStatus,
  MonthlySnapshotRecord,
  ProjectRecord,
  ProjectStatus,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TimeLogRecord,
  UserRole,
  WorkspacePayload,
} from '../types/business.ts';

function normalizeTaskStatus(raw: string): TaskStatus {
  if (raw === 'Done' || raw === 'Completed') return 'Completed';
  if (raw === 'In Progress' || raw === 'Review' || raw === 'Backlog') return raw;
  return 'Backlog';
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || email.split('@')[0] || 'Workspace Admin',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName || email.split('@')[0] || 'Workspace Admin',
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to synchronize user workspace.', { cause: error });
  }
}

export async function updateUserRole(uid: string, role: UserRole) {
  try {
    const [updated] = await db
      .update(users)
      .set({ role })
      .where(eq(users.uid, uid))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Update user role failed:', error);
    throw new Error('Failed to update user role.', { cause: error });
  }
}

export async function seedWorkspaceForUser(userUid: string) {
  try {
    // Ensure organization record exists
    const existingOrg = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.userUid, userUid))
      .limit(1);

    let orgId = existingOrg[0]?.id;
    if (!orgId) {
      const [createdOrg] = await db
        .insert(organizations)
        .values({
          userUid,
          name: 'Northstar Systems',
          currency: 'USD',
        })
        .returning();
      orgId = createdOrg.id;
    }

    const existing = await db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.userUid, userUid))
      .limit(1);

    if (existing.length > 0) return;

    // 1. Seed Projects
    const seededProjects = await db
      .insert(projects)
      .values([
        {
          userUid,
          organizationId: orgId,
          name: 'ERP Real-Time Ledger Sync',
          client: 'Helios Manufacturing',
          lead: 'Daniel Park',
          department: 'Engineering',
          plannedBudget: 54000,
          baseSpent: 26200,
          hourlyRate: 155,
          status: 'Active',
          startDate: '2026-09-01',
          dueDate: '2026-12-20',
        },
        {
          userUid,
          organizationId: orgId,
          name: 'Supply Chain Demand Forecaster',
          client: 'Vanguard Logistics',
          lead: 'Priya Nair',
          department: 'Data Science',
          plannedBudget: 44000,
          baseSpent: 25400,
          hourlyRate: 170,
          status: 'At Risk',
          startDate: '2026-08-15',
          dueDate: '2026-12-08',
        },
        {
          userUid,
          organizationId: orgId,
          name: 'Q4 Enterprise Revenue Engine',
          client: 'Internal Growth',
          lead: 'Elena Rostova',
          department: 'Marketing',
          plannedBudget: 29000,
          baseSpent: 10200,
          hourlyRate: 135,
          status: 'Active',
          startDate: '2026-10-01',
          dueDate: '2026-12-30',
        },
        {
          userUid,
          organizationId: orgId,
          name: 'ISO 27001 Security Controls',
          client: 'Internal Security',
          lead: 'Marcus Vance',
          department: 'Operations',
          plannedBudget: 21000,
          baseSpent: 7800,
          hourlyRate: 150,
          status: 'Active',
          startDate: '2026-10-10',
          dueDate: '2027-01-22',
        },
        {
          userUid,
          organizationId: orgId,
          name: 'Client Usage & Billing Portal',
          client: 'NexusCore Platform',
          lead: 'Sora Takahashi',
          department: 'Engineering',
          plannedBudget: 34000,
          baseSpent: 30900,
          hourlyRate: 155,
          status: 'Completed',
          startDate: '2026-07-01',
          dueDate: '2026-10-30',
        },
      ])
      .returning();

    const [pErp, pDemand, pGrowth, pIso, pPortal] = seededProjects;

    // 2. Seed Kanban Tasks
    const seededTasks = await db
      .insert(tasks)
      .values([
        {
          userUid,
          projectId: pErp.id,
          title: 'Idempotent webhook ingestion worker',
          assignee: 'Daniel Park',
          status: 'Completed',
          priority: 'High',
          storyPoints: 8,
          estimatedHours: 24,
          dueDate: '2026-10-15',
          completedAt: new Date('2026-10-14T16:00:00Z'),
        },
        {
          userUid,
          projectId: pErp.id,
          title: 'Multi-currency journal reconciliation',
          assignee: 'Sora Takahashi',
          status: 'Completed',
          priority: 'High',
          storyPoints: 5,
          estimatedHours: 16,
          dueDate: '2026-11-05',
          completedAt: new Date('2026-11-04T18:00:00Z'),
        },
        {
          userUid,
          projectId: pErp.id,
          title: '100k row/min delta load stress test',
          assignee: 'Daniel Park',
          status: 'Review',
          priority: 'Medium',
          storyPoints: 5,
          estimatedHours: 14,
          dueDate: '2026-12-04',
        },
        {
          userUid,
          projectId: pErp.id,
          title: 'SOC-2 immutable ledger export package',
          assignee: 'Marcus Vance',
          status: 'In Progress',
          priority: 'Medium',
          storyPoints: 3,
          estimatedHours: 10,
          dueDate: '2026-12-16',
        },
        {
          userUid,
          projectId: pDemand.id,
          title: 'Warehouse feature store & lag pipeline',
          assignee: 'Priya Nair',
          status: 'Completed',
          priority: 'High',
          storyPoints: 8,
          estimatedHours: 28,
          dueDate: '2026-10-10',
          completedAt: new Date('2026-10-12T15:00:00Z'),
        },
        {
          userUid,
          projectId: pDemand.id,
          title: 'GPU inference cluster latency tuning',
          assignee: 'Priya Nair',
          status: 'In Progress',
          priority: 'Critical',
          storyPoints: 8,
          estimatedHours: 16,
          dueDate: '2026-11-29',
        },
        {
          userUid,
          projectId: pDemand.id,
          title: 'Seasonal drift guardrails & retraining trigger',
          assignee: 'Devon Cho',
          status: 'Backlog',
          priority: 'Critical',
          storyPoints: 5,
          estimatedHours: 18,
          dueDate: '2026-12-06',
        },
        {
          userUid,
          projectId: pDemand.id,
          title: 'Executive scenario simulator UI handoff',
          assignee: 'Sora Takahashi',
          status: 'Backlog',
          priority: 'High',
          storyPoints: 5,
          estimatedHours: 16,
          dueDate: '2026-12-08',
        },
        {
          userUid,
          projectId: pGrowth.id,
          title: 'SQL warehouse attribution model',
          assignee: 'Elena Rostova',
          status: 'Completed',
          priority: 'High',
          storyPoints: 5,
          estimatedHours: 14,
          dueDate: '2026-10-25',
          completedAt: new Date('2026-10-24T17:00:00Z'),
        },
        {
          userUid,
          projectId: pGrowth.id,
          title: 'CFO benchmark report interactive deck',
          assignee: 'Elena Rostova',
          status: 'Completed',
          priority: 'Medium',
          storyPoints: 3,
          estimatedHours: 10,
          dueDate: '2026-11-12',
          completedAt: new Date('2026-11-11T19:00:00Z'),
        },
        {
          userUid,
          projectId: pGrowth.id,
          title: 'Account-based webinar conversion funnel',
          assignee: 'Elena Rostova',
          status: 'In Progress',
          priority: 'Medium',
          storyPoints: 5,
          estimatedHours: 12,
          dueDate: '2026-12-14',
        },
        {
          userUid,
          projectId: pIso.id,
          title: 'Vendor risk register & DPA audit',
          assignee: 'Marcus Vance',
          status: 'Completed',
          priority: 'High',
          storyPoints: 5,
          estimatedHours: 14,
          dueDate: '2026-11-02',
          completedAt: new Date('2026-11-01T15:00:00Z'),
        },
        {
          userUid,
          projectId: pIso.id,
          title: 'Automated secret rotation & RBAC checks',
          assignee: 'Marcus Vance',
          status: 'Review',
          priority: 'High',
          storyPoints: 5,
          estimatedHours: 16,
          dueDate: '2026-12-05',
        },
        {
          userUid,
          projectId: pIso.id,
          title: 'External penetration test remediation',
          assignee: 'Daniel Park',
          status: 'Backlog',
          priority: 'Medium',
          storyPoints: 5,
          estimatedHours: 16,
          dueDate: '2026-12-22',
        },
        {
          userUid,
          projectId: pPortal.id,
          title: 'Stripe webhook reconciliation & billing UI',
          assignee: 'Sora Takahashi',
          status: 'Completed',
          priority: 'High',
          storyPoints: 8,
          estimatedHours: 24,
          dueDate: '2026-10-28',
          completedAt: new Date('2026-10-27T18:00:00Z'),
        },
      ])
      .returning();

    // 3. Seed Time Logs
    await db.insert(timeLogs).values([
      {
        userUid,
        projectId: pErp.id,
        taskId: seededTasks[2].id,
        memberName: 'Daniel Park',
        workDate: '2026-11-26',
        hours: 7.5,
        billableRate: 155,
        notes: 'Load-tested Kafka & PostgreSQL batch writer at 110k rows/min',
      },
      {
        userUid,
        projectId: pDemand.id,
        taskId: seededTasks[5].id,
        memberName: 'Priya Nair',
        workDate: '2026-11-26',
        hours: 11.0,
        billableRate: 170,
        notes: 'Profiled A100 inference batching and reduced p95 latency from 410ms to 165ms',
      },
      {
        userUid,
        projectId: pDemand.id,
        taskId: seededTasks[5].id,
        memberName: 'Devon Cho',
        workDate: '2026-11-25',
        hours: 8.5,
        billableRate: 160,
        notes: 'Debugged feature scaling skew on Q4 retail distribution cohorts',
      },
      {
        userUid,
        projectId: pGrowth.id,
        taskId: seededTasks[10].id,
        memberName: 'Elena Rostova',
        workDate: '2026-11-25',
        hours: 6.0,
        billableRate: 135,
        notes: 'Configured HubSpot attribution pipeline and webinar conversion funnel',
      },
      {
        userUid,
        projectId: pIso.id,
        taskId: seededTasks[12].id,
        memberName: 'Marcus Vance',
        workDate: '2026-11-24',
        hours: 6.5,
        billableRate: 150,
        notes: 'Completed RBAC middleware audit and automated key-rotation runbook',
      },
      {
        userUid,
        projectId: pErp.id,
        taskId: seededTasks[3].id,
        memberName: 'Sora Takahashi',
        workDate: '2026-11-23',
        hours: 7.0,
        billableRate: 155,
        notes: 'Implemented signed audit ledger CSV & JSON export routes',
      },
    ]);

    // 4. Seed Expenses (with taxAmount & Isolation Forest anomaly scoring)
    const rawExpenses: Array<{
      projectId: number | null;
      expenseDate: string;
      vendor: string;
      description: string;
      category: ExpenseCategory;
      amount: number;
      taxAmount: number;
      status: ExpenseStatus;
      paymentMethod: string;
    }> = [
      {
        projectId: pDemand.id,
        expenseDate: '2026-11-26',
        vendor: 'Google Cloud Platform',
        description: 'Unscheduled A100 GPU training cluster burst (us-central1)',
        category: 'Cloud & Infrastructure',
        amount: 11850,
        taxAmount: 948,
        status: 'Flagged',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: pErp.id,
        expenseDate: '2026-11-25',
        vendor: 'AWS Production Cluster',
        description: 'Monthly Kubernetes & managed PostgreSQL hosting',
        category: 'Cloud & Infrastructure',
        amount: 3420,
        taxAmount: 274,
        status: 'Approved',
        paymentMethod: 'ACH Auto-Debit',
      },
      {
        projectId: pDemand.id,
        expenseDate: '2026-11-24',
        vendor: 'Snowflake Data Cloud',
        description: 'Warehouse compute credits & analytics storage',
        category: 'Cloud & Infrastructure',
        amount: 2690,
        taxAmount: 215,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: pIso.id,
        expenseDate: '2026-11-22',
        vendor: 'Cloudflare Enterprise',
        description: 'WAF, Zero Trust tunnels, and edge caching',
        category: 'Cloud & Infrastructure',
        amount: 1850,
        taxAmount: 148,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: pErp.id,
        expenseDate: '2026-11-21',
        vendor: 'Datadog Observability',
        description: 'APM traces, OpenTelemetry metrics, and log retention',
        category: 'Cloud & Infrastructure',
        amount: 2140,
        taxAmount: 171,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: null,
        expenseDate: '2026-11-20',
        vendor: 'Gusto Core Payroll',
        description: 'Bi-weekly engineering & product operations payroll',
        category: 'Payroll & Contractors',
        amount: 25400,
        taxAmount: 0,
        status: 'Approved',
        paymentMethod: 'Mercury Wire',
      },
      {
        projectId: pDemand.id,
        expenseDate: '2026-11-18',
        vendor: 'Apex ML Contractors',
        description: 'Senior PyTorch optimization sprint (60 hrs)',
        category: 'Payroll & Contractors',
        amount: 10800,
        taxAmount: 0,
        status: 'Approved',
        paymentMethod: 'Mercury Wire',
      },
      {
        projectId: pIso.id,
        expenseDate: '2026-11-16',
        vendor: 'Northbridge Security',
        description: 'External ISO 27001 gap audit & pen-test retainer',
        category: 'Payroll & Contractors',
        amount: 6400,
        taxAmount: 512,
        status: 'Pending',
        paymentMethod: 'ACH Transfer',
      },
      {
        projectId: pGrowth.id,
        expenseDate: '2026-11-15',
        vendor: 'LinkedIn Campaign Manager',
        description: 'Enterprise CFO & VP Operations acquisition ads',
        category: 'Marketing & Growth',
        amount: 4950,
        taxAmount: 396,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••8814',
      },
      {
        projectId: pGrowth.id,
        expenseDate: '2026-11-14',
        vendor: 'Google Ads Search',
        description: 'High-intent B2B analytics search campaigns',
        category: 'Marketing & Growth',
        amount: 3680,
        taxAmount: 294,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••8814',
      },
      {
        projectId: pGrowth.id,
        expenseDate: '2026-11-13',
        vendor: 'FinOps Summit Sponsorship',
        description: 'Unbudgeted executive booth tier upgrade & VIP dinner',
        category: 'Marketing & Growth',
        amount: 9650,
        taxAmount: 772,
        status: 'Flagged',
        paymentMethod: 'Mercury Wire',
      },
      {
        projectId: pGrowth.id,
        expenseDate: '2026-11-11',
        vendor: 'Studio Forma Editorial',
        description: 'Q4 industry benchmark report layout and charts',
        category: 'Marketing & Growth',
        amount: 2350,
        taxAmount: 188,
        status: 'Approved',
        paymentMethod: 'ACH Transfer',
      },
      {
        projectId: null,
        expenseDate: '2026-11-10',
        vendor: 'WeWork Executive Suite',
        description: 'Monthly studio headquarters & boardroom access',
        category: 'Operations',
        amount: 5400,
        taxAmount: 432,
        status: 'Approved',
        paymentMethod: 'ACH Auto-Debit',
      },
      {
        projectId: pIso.id,
        expenseDate: '2026-11-08',
        vendor: 'Vanta Compliance',
        description: 'Automated ISO 27001 evidence collection platform',
        category: 'Operations',
        amount: 2150,
        taxAmount: 172,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: pErp.id,
        expenseDate: '2026-11-06',
        vendor: 'Linear & GitHub Enterprise',
        description: 'Engineering issue tracking and CI/CD runner minutes',
        category: 'Software & SaaS',
        amount: 1980,
        taxAmount: 158,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••4102',
      },
      {
        projectId: pGrowth.id,
        expenseDate: '2026-11-05',
        vendor: 'HubSpot & Apollo RevOps',
        description: 'CRM seats and B2B account enrichment credits',
        category: 'Software & SaaS',
        amount: 2640,
        taxAmount: 211,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••8814',
      },
      {
        projectId: pErp.id,
        expenseDate: '2026-11-03',
        vendor: 'Delta Air Lines & Hotel',
        description: 'On-site client architecture workshop in Chicago (Helios)',
        category: 'Travel & Client',
        amount: 3120,
        taxAmount: 250,
        status: 'Pending',
        paymentMethod: 'Corporate Amex ••8814',
      },
      {
        projectId: pDemand.id,
        expenseDate: '2026-11-02',
        vendor: 'United Airlines',
        description: 'Vanguard Logistics kickoff visit — Dallas',
        category: 'Travel & Client',
        amount: 1460,
        taxAmount: 117,
        status: 'Approved',
        paymentMethod: 'Corporate Amex ••8814',
      },
    ];

    const expenseRows = rawExpenses.map((item, idx) => {
      const scored = evaluateExpenseAnomaly(
        {
          id: idx + 1,
          vendor: item.vendor,
          amount: item.amount,
          category: item.category,
          expenseDate: item.expenseDate,
        },
        rawExpenses.map((r, j) => ({
          id: j + 1,
          vendor: r.vendor,
          amount: r.amount,
          category: r.category,
          expenseDate: r.expenseDate,
        }))
      );
      return {
        userUid,
        projectId: item.projectId,
        expenseDate: item.expenseDate,
        vendor: item.vendor,
        description: item.description,
        category: item.category,
        amount: item.amount,
        taxAmount: item.taxAmount,
        extractionConfidence: 0.96,
        status: scored.isAnomaly ? 'Flagged' : item.status,
        paymentMethod: item.paymentMethod,
        receiptFilename: null,
        anomalyScore: scored.anomalyScore,
        isAnomaly: scored.isAnomaly,
        anomalyReason: scored.reason,
      };
    });

    const insertedExpenses = await db.insert(expenses).values(expenseRows).returning();

    // 5. Seed AI Anomalies table from flagged expenses + task cost overrun
    const anomalySeeds: Array<{
      userUid: string;
      entityType: 'expense' | 'task' | 'project';
      entityId: number;
      severity: 'Critical' | 'Watch' | 'Info';
      score: number;
      title: string;
      detail: string;
      resolved: boolean;
    }> = insertedExpenses
      .filter((e) => e.isAnomaly)
      .map((e) => ({
        userUid,
        entityType: 'expense',
        entityId: e.id,
        severity: e.anomalyScore >= 0.72 ? 'Critical' : 'Watch',
        score: e.anomalyScore,
        title: `Spend Spike · ${e.vendor} ($${e.amount.toLocaleString()})`,
        detail: e.anomalyReason ?? 'Flagged by Isolation Forest outlier detector.',
        resolved: false,
      }));

    anomalySeeds.push({
      userUid,
      entityType: 'task',
      entityId: seededTasks[5].id,
      severity: 'Critical',
      score: 0.84,
      title: 'Task Cost Overrun · GPU inference cluster latency tuning',
      detail:
        'Logged labor (19.5h / $3,230) exceeded planned task effort (16h / $2,720) by 18.8% on Supply Chain Demand Forecaster.',
      resolved: false,
    });

    await db.insert(aiAnomalies).values(anomalySeeds);

    // 6. Seed 12 Monthly Financial Snapshots
    await db.insert(monthlySnapshots).values([
      { userUid, monthKey: '2025-12', label: 'Dec 25', revenue: 112400, plannedSpend: 92000, actualSpend: 91200, cashBalance: 318000 },
      { userUid, monthKey: '2026-01', label: 'Jan 26', revenue: 118900, plannedSpend: 95000, actualSpend: 94100, cashBalance: 342800 },
      { userUid, monthKey: '2026-02', label: 'Feb 26', revenue: 121500, plannedSpend: 96000, actualSpend: 96800, cashBalance: 367500 },
      { userUid, monthKey: '2026-03', label: 'Mar 26', revenue: 129800, plannedSpend: 99000, actualSpend: 98400, cashBalance: 398900 },
      { userUid, monthKey: '2026-04', label: 'Apr 26', revenue: 134200, plannedSpend: 101000, actualSpend: 103100, cashBalance: 430000 },
      { userUid, monthKey: '2026-05', label: 'May 26', revenue: 131600, plannedSpend: 102000, actualSpend: 105400, cashBalance: 456200 },
      { userUid, monthKey: '2026-06', label: 'Jun 26', revenue: 141900, plannedSpend: 104000, actualSpend: 106200, cashBalance: 491900 },
      { userUid, monthKey: '2026-07', label: 'Jul 26', revenue: 146500, plannedSpend: 107000, actualSpend: 109800, cashBalance: 528600 },
      { userUid, monthKey: '2026-08', label: 'Aug 26', revenue: 149200, plannedSpend: 109000, actualSpend: 112300, cashBalance: 565500 },
      { userUid, monthKey: '2026-09', label: 'Sep 26', revenue: 158400, plannedSpend: 111000, actualSpend: 114900, cashBalance: 609000 },
      { userUid, monthKey: '2026-10', label: 'Oct 26', revenue: 164800, plannedSpend: 113000, actualSpend: 118400, cashBalance: 655400 },
      { userUid, monthKey: '2026-11', label: 'Nov 26', revenue: 171200, plannedSpend: 103000, actualSpend: 101930, cashBalance: 724670 },
    ]);
  } catch (error) {
    console.error('Workspace seeding failed:', error);
    throw new Error('Failed to initialize workspace records.', { cause: error });
  }
}

export async function getWorkspacePayload(userUid: string): Promise<WorkspacePayload> {
  try {
    const [userRows, orgRows, projRows, taskRows, logRows, expRows, anomalyRows, snapRows] =
      await Promise.all([
        db.select().from(users).where(eq(users.uid, userUid)).limit(1),
        db.select().from(organizations).where(eq(organizations.userUid, userUid)).limit(1),
        db.select().from(projects).where(eq(projects.userUid, userUid)).orderBy(desc(projects.id)),
        db.select().from(tasks).where(eq(tasks.userUid, userUid)).orderBy(desc(tasks.id)),
        db
          .select()
          .from(timeLogs)
          .where(eq(timeLogs.userUid, userUid))
          .orderBy(desc(timeLogs.workDate), desc(timeLogs.id)),
        db
          .select()
          .from(expenses)
          .where(eq(expenses.userUid, userUid))
          .orderBy(desc(expenses.expenseDate), desc(expenses.id)),
        db
          .select()
          .from(aiAnomalies)
          .where(eq(aiAnomalies.userUid, userUid))
          .orderBy(desc(aiAnomalies.id)),
        db.select().from(monthlySnapshots).where(eq(monthlySnapshots.userUid, userUid)),
      ]);

    const mappedProjects: ProjectRecord[] = projRows.map((p) => ({
      id: p.id,
      name: p.name,
      client: p.client,
      lead: p.lead,
      department: p.department,
      plannedBudget: p.plannedBudget,
      baseSpent: p.baseSpent,
      hourlyRate: p.hourlyRate,
      status: p.status as ProjectStatus,
      startDate: p.startDate,
      dueDate: p.dueDate,
    }));

    const mappedTasks: TaskRecord[] = taskRows.map((t) => ({
      id: t.id,
      projectId: t.projectId,
      title: t.title,
      assignee: t.assignee,
      status: normalizeTaskStatus(t.status),
      priority: t.priority as TaskPriority,
      storyPoints: t.storyPoints,
      estimatedHours: t.estimatedHours,
      dueDate: t.dueDate,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    }));

    const mappedLogs: TimeLogRecord[] = logRows.map((l) => ({
      id: l.id,
      projectId: l.projectId,
      taskId: l.taskId,
      memberName: l.memberName,
      workDate: l.workDate,
      hours: l.hours,
      billableRate: l.billableRate,
      notes: l.notes,
    }));

    const mappedExpenses: ExpenseRecord[] = expRows.map((e) => ({
      id: e.id,
      projectId: e.projectId,
      expenseDate: e.expenseDate,
      vendor: e.vendor,
      description: e.description,
      category: e.category as ExpenseCategory,
      amount: e.amount,
      taxAmount: e.taxAmount,
      extractionConfidence: e.extractionConfidence,
      status: e.status as ExpenseStatus,
      paymentMethod: e.paymentMethod,
      receiptFilename: e.receiptFilename,
      anomalyScore: e.anomalyScore,
      isAnomaly: e.isAnomaly,
      anomalyReason: e.anomalyReason,
    }));

    const mappedAnomalies: AiAnomalyRecord[] = anomalyRows.map((a) => ({
      id: a.id,
      entityType: a.entityType as 'expense' | 'task' | 'project',
      entityId: a.entityId,
      severity: a.severity as 'Critical' | 'Watch' | 'Info',
      score: a.score,
      title: a.title,
      detail: a.detail,
      resolved: a.resolved,
      createdAt: a.createdAt.toISOString(),
    }));

    const mappedSnapshots: MonthlySnapshotRecord[] = snapRows.map((s) => ({
      id: s.id,
      monthKey: s.monthKey,
      label: s.label,
      revenue: s.revenue,
      plannedSpend: s.plannedSpend,
      actualSpend: s.actualSpend,
      cashBalance: s.cashBalance,
    }));

    const analytics = computeWorkspaceAnalytics(
      mappedProjects,
      mappedTasks,
      mappedLogs,
      mappedExpenses,
      mappedSnapshots
    );

    const roleRaw = userRows[0]?.role;
    const userRole: UserRole =
      roleRaw === 'Project Manager' ? 'Project Manager' : 'Operations Lead';

    return {
      organizationName: orgRows[0]?.name ?? 'Northstar Systems',
      userRole,
      projects: mappedProjects,
      tasks: mappedTasks,
      timeLogs: mappedLogs,
      expenses: mappedExpenses,
      aiAnomalies: mappedAnomalies,
      monthlySnapshots: mappedSnapshots,
      analytics,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Failed to fetch workspace state:', error);
    throw new Error('Unable to load workspace data. Please retry.', { cause: error });
  }
}

export async function createProject(
  userUid: string,
  input: {
    name: string;
    client: string;
    lead: string;
    department: string;
    plannedBudget: number;
    hourlyRate?: number;
    dueDate: string;
  }
) {
  try {
    const [org] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.userUid, userUid))
      .limit(1);

    const [created] = await db
      .insert(projects)
      .values({
        userUid,
        organizationId: org?.id ?? null,
        name: input.name,
        client: input.client,
        lead: input.lead,
        department: input.department,
        plannedBudget: input.plannedBudget,
        baseSpent: 0,
        hourlyRate: input.hourlyRate ?? 150,
        status: 'Active',
        startDate: new Date().toISOString().slice(0, 10),
        dueDate: input.dueDate,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Create project failed:', error);
    throw new Error('Failed to create project.', { cause: error });
  }
}

export async function updateProjectStatus(
  userUid: string,
  projectId: number,
  status: ProjectStatus
) {
  try {
    const [updated] = await db
      .update(projects)
      .set({ status })
      .where(and(eq(projects.id, projectId), eq(projects.userUid, userUid)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Update project status failed:', error);
    throw new Error('Failed to update project status.', { cause: error });
  }
}

export async function createTask(
  userUid: string,
  input: {
    projectId: number;
    title: string;
    assignee: string;
    status: TaskStatus;
    priority: TaskPriority;
    storyPoints: number;
    estimatedHours: number;
    dueDate: string;
  }
) {
  try {
    const [ownedProject] = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.id, input.projectId), eq(projects.userUid, userUid)))
      .limit(1);

    if (!ownedProject) throw new Error('Project not found.');

    const [created] = await db
      .insert(tasks)
      .values({
        userUid,
        projectId: input.projectId,
        title: input.title,
        assignee: input.assignee,
        status: input.status,
        priority: input.priority,
        storyPoints: input.storyPoints,
        estimatedHours: input.estimatedHours,
        dueDate: input.dueDate,
        completedAt: input.status === 'Completed' ? new Date() : null,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Create task failed:', error);
    throw new Error('Failed to create Kanban task.', { cause: error });
  }
}

export async function updateTask(
  userUid: string,
  taskId: number,
  patch: Partial<{ status: TaskStatus; priority: TaskPriority; assignee: string; title: string }>
) {
  try {
    const setValues: Record<string, unknown> = {};
    if (patch.status) {
      setValues.status = patch.status;
      setValues.completedAt = patch.status === 'Completed' ? new Date() : null;
    }
    if (patch.priority) setValues.priority = patch.priority;
    if (patch.assignee) setValues.assignee = patch.assignee;
    if (patch.title) setValues.title = patch.title;

    const [updated] = await db
      .update(tasks)
      .set(setValues)
      .where(and(eq(tasks.id, taskId), eq(tasks.userUid, userUid)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Update task failed:', error);
    throw new Error('Failed to update Kanban task.', { cause: error });
  }
}

export async function deleteTask(userUid: string, taskId: number) {
  try {
    await db
      .delete(tasks)
      .where(and(eq(tasks.id, taskId), eq(tasks.userUid, userUid)));
  } catch (error) {
    console.error('Delete task failed:', error);
    throw new Error('Failed to delete task.', { cause: error });
  }
}

export async function createTimeLog(
  userUid: string,
  input: {
    projectId: number;
    taskId?: number | null;
    memberName: string;
    workDate: string;
    hours: number;
    billableRate: number;
    notes: string;
  }
) {
  try {
    const [ownedProject] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, input.projectId), eq(projects.userUid, userUid)))
      .limit(1);

    if (!ownedProject) throw new Error('Project not found.');

    const [created] = await db
      .insert(timeLogs)
      .values({
        userUid,
        projectId: input.projectId,
        taskId: input.taskId ?? null,
        memberName: input.memberName,
        workDate: input.workDate,
        hours: input.hours,
        billableRate: input.billableRate,
        notes: input.notes,
      })
      .returning();

    // Margin-Erosion Detector: flag if logged task hours exceed planned cost threshold
    if (input.taskId) {
      const [taskRow] = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, input.taskId), eq(tasks.userUid, userUid)))
        .limit(1);

      if (taskRow) {
        const taskLogs = await db
          .select()
          .from(timeLogs)
          .where(and(eq(timeLogs.taskId, taskRow.id), eq(timeLogs.userUid, userUid)));
        const loggedHours = taskLogs.reduce((s, l) => s + l.hours, 0);
        const actualCost = taskLogs.reduce((s, l) => s + l.hours * l.billableRate, 0);
        const plannedCost = taskRow.estimatedHours * ownedProject.hourlyRate;

        if (actualCost > plannedCost && plannedCost > 0) {
          const overrunPct = (((actualCost - plannedCost) / plannedCost) * 100).toFixed(1);
          await db.insert(aiAnomalies).values({
            userUid,
            entityType: 'task',
            entityId: taskRow.id,
            severity: Number(overrunPct) >= 25 ? 'Critical' : 'Watch',
            score: Math.min(0.98, Number((actualCost / plannedCost - 0.3).toFixed(2))),
            title: `Task Cost Overrun · ${taskRow.title}`,
            detail: `Logged labor (${loggedHours.toFixed(1)}h / $${Math.round(actualCost).toLocaleString()}) exceeded planned budget ($${Math.round(plannedCost).toLocaleString()}) by ${overrunPct}% on ${ownedProject.name}.`,
            resolved: false,
          });
        }
      }
    }

    return created;
  } catch (error) {
    console.error('Create time log failed:', error);
    throw new Error('Failed to record time log.', { cause: error });
  }
}

export async function deleteTimeLog(userUid: string, logId: number) {
  try {
    await db
      .delete(timeLogs)
      .where(and(eq(timeLogs.id, logId), eq(timeLogs.userUid, userUid)));
  } catch (error) {
    console.error('Delete time log failed:', error);
    throw new Error('Failed to delete time log.', { cause: error });
  }
}

export async function createExpenseWithAnomalyCheck(
  userUid: string,
  input: {
    projectId: number | null;
    expenseDate: string;
    vendor: string;
    description: string;
    category: ExpenseCategory;
    amount: number;
    taxAmount?: number;
    extractionConfidence?: number;
    paymentMethod: string;
    receiptFilename?: string | null;
  }
) {
  try {
    if (input.projectId != null) {
      const [owned] = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), eq(projects.userUid, userUid)))
        .limit(1);
      if (!owned) throw new Error('Selected project not found.');
    }

    const existing = await db
      .select({
        id: expenses.id,
        vendor: expenses.vendor,
        amount: expenses.amount,
        category: expenses.category,
        expenseDate: expenses.expenseDate,
      })
      .from(expenses)
      .where(eq(expenses.userUid, userUid));

    const anomaly = evaluateExpenseAnomaly(
      {
        vendor: input.vendor,
        amount: input.amount,
        category: input.category,
        expenseDate: input.expenseDate,
      },
      existing
    );

    const confidence =
      typeof input.extractionConfidence === 'number' ? input.extractionConfidence : 1.0;

    // Rule from Section 5.1: confidence > 0.85 auto-approved (if not anomalous), < 0.85 flagged for human verification
    let initialStatus: ExpenseStatus = 'Pending';
    if (anomaly.isAnomaly) {
      initialStatus = 'Flagged';
    } else if (input.receiptFilename && confidence > 0.85) {
      initialStatus = 'Approved';
    } else if (input.receiptFilename && confidence <= 0.85) {
      initialStatus = 'Flagged';
    }

    const [created] = await db
      .insert(expenses)
      .values({
        userUid,
        projectId: input.projectId,
        expenseDate: input.expenseDate,
        vendor: input.vendor,
        description: input.description,
        category: input.category,
        amount: input.amount,
        taxAmount: input.taxAmount ?? 0,
        extractionConfidence: confidence,
        status: initialStatus,
        paymentMethod: input.paymentMethod,
        receiptFilename: input.receiptFilename ?? null,
        anomalyScore: anomaly.anomalyScore,
        isAnomaly: anomaly.isAnomaly,
        anomalyReason: anomaly.reason,
      })
      .returning();

    if (anomaly.isAnomaly) {
      await db.insert(aiAnomalies).values({
        userUid,
        entityType: 'expense',
        entityId: created.id,
        severity: anomaly.isDuplicate || anomaly.anomalyScore >= 0.72 ? 'Critical' : 'Watch',
        score: anomaly.anomalyScore,
        title: anomaly.isDuplicate
          ? `Duplicate Invoice · ${created.vendor} ($${created.amount.toLocaleString()})`
          : `Spend Spike · ${created.vendor} ($${created.amount.toLocaleString()})`,
        detail: anomaly.reason,
        resolved: false,
      });
    }

    return { expense: created, anomaly };
  } catch (error) {
    console.error('Create expense failed:', error);
    throw new Error('Failed to log expense.', { cause: error });
  }
}

export async function bulkCreateExpenses(
  userUid: string,
  items: Array<{
    projectId: number | null;
    expenseDate: string;
    vendor: string;
    description: string;
    category: ExpenseCategory;
    amount: number;
    taxAmount: number;
    paymentMethod: string;
  }>
) {
  let imported = 0;
  let flagged = 0;
  for (const item of items.slice(0, 100)) {
    const res = await createExpenseWithAnomalyCheck(userUid, item);
    imported += 1;
    if (res.anomaly.isAnomaly) flagged += 1;
  }
  return { imported, flagged };
}

export async function updateExpenseStatus(
  userUid: string,
  expenseId: number,
  status: ExpenseStatus
) {
  try {
    const [updated] = await db
      .update(expenses)
      .set({ status })
      .where(and(eq(expenses.id, expenseId), eq(expenses.userUid, userUid)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Update expense status failed:', error);
    throw new Error('Failed to update expense status.', { cause: error });
  }
}

export async function deleteExpense(userUid: string, expenseId: number) {
  try {
    await db
      .delete(expenses)
      .where(and(eq(expenses.id, expenseId), eq(expenses.userUid, userUid)));
  } catch (error) {
    console.error('Delete expense failed:', error);
    throw new Error('Failed to delete expense.', { cause: error });
  }
}

export async function resolveAnomaly(userUid: string, anomalyId: number) {
  try {
    const [updated] = await db
      .update(aiAnomalies)
      .set({ resolved: true })
      .where(and(eq(aiAnomalies.id, anomalyId), eq(aiAnomalies.userUid, userUid)))
      .returning();
    return updated ?? null;
  } catch (error) {
    console.error('Resolve anomaly failed:', error);
    throw new Error('Failed to resolve anomaly alert.', { cause: error });
  }
}

export async function resetWorkspaceForUser(userUid: string) {
  try {
    await db.delete(aiAnomalies).where(eq(aiAnomalies.userUid, userUid));
    await db.delete(timeLogs).where(eq(timeLogs.userUid, userUid));
    await db.delete(expenses).where(eq(expenses.userUid, userUid));
    await db.delete(tasks).where(eq(tasks.userUid, userUid));
    await db.delete(projects).where(eq(projects.userUid, userUid));
    await db.delete(monthlySnapshots).where(eq(monthlySnapshots.userUid, userUid));
    await seedWorkspaceForUser(userUid);
  } catch (error) {
    console.error('Reset workspace failed:', error);
    throw new Error('Failed to reset workspace.', { cause: error });
  }
}
