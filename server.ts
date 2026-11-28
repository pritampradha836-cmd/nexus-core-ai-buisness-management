import 'dotenv/config';
import express from 'express';
import type { Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, Type } from '@google/genai';
import { requireAuth, verifyBearerToken } from './src/middleware/auth.ts';
import type { AuthRequest } from './src/middleware/auth.ts';
import {
  bulkCreateExpenses,
  createExpenseWithAnomalyCheck,
  createProject,
  createTask,
  createTimeLog,
  deleteExpense,
  deleteTask,
  deleteTimeLog,
  getOrCreateUser,
  getWorkspacePayload,
  resetWorkspaceForUser,
  resolveAnomaly,
  seedWorkspaceForUser,
  updateExpenseStatus,
  updateProjectStatus,
  updateTask,
  updateUserRole,
} from './src/db/repository.ts';
import {
  evaluateExpenseAnomaly,
  EXPENSE_CATEGORIES,
} from './src/server/mlEngine.ts';
import { runNaturalLanguageSqlCopilot } from './src/server/sqlCopilot.ts';
import type {
  ExpenseCategory,
  ExpenseStatus,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  UserRole,
} from './src/types/business.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '10mb' }));

const wsRooms = new Map<string, Set<WebSocket>>();

function addSocketToRoom(uid: string, ws: WebSocket) {
  let set = wsRooms.get(uid);
  if (!set) {
    set = new Set();
    wsRooms.set(uid, set);
  }
  set.add(ws);
}

function removeSocketFromRoom(uid: string, ws: WebSocket) {
  const set = wsRooms.get(uid);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) wsRooms.delete(uid);
}

async function broadcastWorkspaceUpdate(uid: string, event: string) {
  const payload = await getWorkspacePayload(uid);
  const sockets = wsRooms.get(uid);
  if (sockets && sockets.size > 0) {
    const message = JSON.stringify({
      type: 'workspace:updated',
      event,
      payload,
    });
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(message);
      }
    }
  }
  return payload;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Check your API key in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function syncUserFromReq(req: AuthRequest) {
  const uid = req.user?.uid;
  const email = req.user?.email ?? 'workspace-user@nexuscore.ai';
  const name = typeof req.user?.name === 'string' ? req.user.name : undefined;
  if (!uid) throw new Error('Missing authenticated UID');
  await getOrCreateUser(uid, email, name);
  return uid;
}

app.get('/api/health', (_req, res: Response) => {
  res.json({ ok: true, service: 'nexuscore-ai' });
});

// ── Workspace & Persona Role API ─────────────────────────────────────────────
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    await seedWorkspaceForUser(uid);
    const payload = await getWorkspacePayload(uid);
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace.' });
  }
});

app.patch('/api/user/role', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { role } = req.body ?? {};
    const allowed: UserRole[] = ['Operations Lead', 'Project Manager'];
    if (!allowed.includes(role)) {
      res.status(400).json({ error: 'Invalid persona role.' });
      return;
    }
    await updateUserRole(uid, role);
    const payload = await broadcastWorkspaceUpdate(uid, 'role:updated');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to switch role.' });
  }
});

app.post('/api/workspace/reset', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    await resetWorkspaceForUser(uid);
    const payload = await broadcastWorkspaceUpdate(uid, 'workspace:reset');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to reset workspace.' });
  }
});

// ── Projects API ─────────────────────────────────────────────────────────────
app.post('/api/projects', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { name, client, lead, department, plannedBudget, hourlyRate, dueDate } = req.body ?? {};
    const budgetNum = Number(plannedBudget);
    if (!name || !client || !lead || !Number.isFinite(budgetNum) || budgetNum <= 0) {
      res.status(400).json({ error: 'Valid name, client, lead, and positive plannedBudget are required.' });
      return;
    }

    await createProject(uid, {
      name: String(name).trim().slice(0, 140),
      client: String(client).trim().slice(0, 120),
      lead: String(lead).trim().slice(0, 100),
      department: String(department || 'Engineering').trim().slice(0, 60),
      plannedBudget: budgetNum,
      hourlyRate: Number.isFinite(Number(hourlyRate)) && Number(hourlyRate) > 0 ? Number(hourlyRate) : 150,
      dueDate: String(dueDate || '2027-02-28').slice(0, 20),
    });

    const payload = await broadcastWorkspaceUpdate(uid, 'project:created');
    res.status(201).json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create project.' });
  }
});

app.patch('/api/projects/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const projectId = Number(req.params.id);
    const { status } = req.body ?? {};
    const allowed: ProjectStatus[] = ['Active', 'Planning', 'At Risk', 'Completed'];
    if (!Number.isInteger(projectId) || !allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid project ID or status.' });
      return;
    }

    await updateProjectStatus(uid, projectId, status);
    const payload = await broadcastWorkspaceUpdate(uid, 'project:updated');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update project.' });
  }
});

// ── Kanban Tasks API ─────────────────────────────────────────────────────────
app.post('/api/tasks', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { projectId, title, assignee, status, priority, storyPoints, estimatedHours, dueDate } =
      req.body ?? {};

    const validStatuses: TaskStatus[] = ['Backlog', 'In Progress', 'Review', 'Completed'];
    const validPriorities: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];
    const parsedProjectId = Number(projectId);

    if (!Number.isInteger(parsedProjectId) || !title || !assignee) {
      res.status(400).json({ error: 'Project, title, and assignee are required.' });
      return;
    }

    await createTask(uid, {
      projectId: parsedProjectId,
      title: String(title).trim().slice(0, 160),
      assignee: String(assignee).trim().slice(0, 80),
      status: validStatuses.includes(status) ? status : 'Backlog',
      priority: validPriorities.includes(priority) ? priority : 'Medium',
      storyPoints: Math.min(21, Math.max(1, Number(storyPoints) || 3)),
      estimatedHours: Math.min(200, Math.max(1, Number(estimatedHours) || 8)),
      dueDate: String(dueDate || '2026-12-30').slice(0, 20),
    });

    const payload = await broadcastWorkspaceUpdate(uid, 'task:created');
    res.status(201).json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create task.' });
  }
});

app.patch('/api/tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }

    const { status, priority } = req.body ?? {};
    const validStatuses: TaskStatus[] = ['Backlog', 'In Progress', 'Review', 'Completed'];
    const validPriorities: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];

    const patch: Partial<{ status: TaskStatus; priority: TaskPriority }> = {};
    if (status && validStatuses.includes(status)) patch.status = status;
    if (priority && validPriorities.includes(priority)) patch.priority = priority;

    await updateTask(uid, taskId, patch);
    const payload = await broadcastWorkspaceUpdate(uid, 'task:updated');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update task.' });
  }
});

app.delete('/api/tasks/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const taskId = Number(req.params.id);
    if (!Number.isInteger(taskId)) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }

    await deleteTask(uid, taskId);
    const payload = await broadcastWorkspaceUpdate(uid, 'task:deleted');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete task.' });
  }
});

// ── Time Logs API ────────────────────────────────────────────────────────────
app.post('/api/timelogs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { projectId, taskId, memberName, workDate, hours, billableRate, notes } = req.body ?? {};
    const parsedProjectId = Number(projectId);
    const parsedHours = Number(hours);

    if (!Number.isInteger(parsedProjectId) || !memberName || !Number.isFinite(parsedHours) || parsedHours <= 0) {
      res.status(400).json({ error: 'Project, member name, and positive hours are required.' });
      return;
    }

    await createTimeLog(uid, {
      projectId: parsedProjectId,
      taskId: taskId ? Number(taskId) : null,
      memberName: String(memberName).trim().slice(0, 100),
      workDate: String(workDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
      hours: Math.min(24, parsedHours),
      billableRate: Math.max(25, Number(billableRate) || 150),
      notes: String(notes || 'Project delivery work').trim().slice(0, 300),
    });

    const payload = await broadcastWorkspaceUpdate(uid, 'timelog:created');
    res.status(201).json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to log hours.' });
  }
});

app.delete('/api/timelogs/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const logId = Number(req.params.id);
    if (!Number.isInteger(logId)) {
      res.status(400).json({ error: 'Invalid time log ID.' });
      return;
    }

    await deleteTimeLog(uid, logId);
    const payload = await broadcastWorkspaceUpdate(uid, 'timelog:deleted');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete time log.' });
  }
});

// ── Expenses API + CSV Bulk Import + Multimodal Receipt OCR ──────────────────
app.post('/api/expenses', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const {
      projectId,
      expenseDate,
      vendor,
      description,
      category,
      amount,
      taxAmount,
      extractionConfidence,
      paymentMethod,
      receiptFilename,
    } = req.body ?? {};

    const parsedAmount = Number(amount);
    if (!vendor || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ error: 'Vendor and positive amount are required.' });
      return;
    }

    const validCategory: ExpenseCategory = EXPENSE_CATEGORIES.includes(category)
      ? category
      : 'Operations';

    const { anomaly } = await createExpenseWithAnomalyCheck(uid, {
      projectId: projectId ? Number(projectId) : null,
      expenseDate: String(expenseDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
      vendor: String(vendor).trim().slice(0, 140),
      description: String(description || `${validCategory} invoice`).trim().slice(0, 300),
      category: validCategory,
      amount: parsedAmount,
      taxAmount: Math.max(0, Number(taxAmount) || 0),
      extractionConfidence:
        Number.isFinite(Number(extractionConfidence))
          ? Math.min(1, Math.max(0, Number(extractionConfidence)))
          : 1.0,
      paymentMethod: String(paymentMethod || 'Corporate Amex ••4102').slice(0, 80),
      receiptFilename: receiptFilename ? String(receiptFilename).slice(0, 160) : null,
    });

    const payload = await broadcastWorkspaceUpdate(uid, 'expense:created');
    res.status(201).json({ ...payload, lastAnomalyCheck: anomaly });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create expense.' });
  }
});

app.post('/api/expenses/bulk', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { rows } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Provide at least one expense row for bulk CSV import.' });
      return;
    }

    const normalized = rows
      .filter((r) => r && r.vendor && Number(r.amount) > 0)
      .slice(0, 100)
      .map((r) => ({
        projectId: r.projectId ? Number(r.projectId) : null,
        expenseDate: String(r.expenseDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
        vendor: String(r.vendor).trim().slice(0, 140),
        description: String(r.description || 'CSV imported transaction').trim().slice(0, 260),
        category: (EXPENSE_CATEGORIES.includes(r.category)
          ? r.category
          : 'Operations') as ExpenseCategory,
        amount: Number(r.amount),
        taxAmount: Math.max(0, Number(r.taxAmount) || 0),
        paymentMethod: String(r.paymentMethod || 'CSV Bulk Import').slice(0, 80),
      }));

    if (normalized.length === 0) {
      res.status(400).json({ error: 'No valid rows with vendor and positive amount found in CSV.' });
      return;
    }

    const summary = await bulkCreateExpenses(uid, normalized);
    const payload = await broadcastWorkspaceUpdate(uid, 'expense:bulk_imported');
    res.status(201).json({ ...payload, bulkSummary: summary });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Bulk CSV import failed.' });
  }
});

app.patch('/api/expenses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const expenseId = Number(req.params.id);
    const { status } = req.body ?? {};
    const allowed: ExpenseStatus[] = ['Approved', 'Pending', 'Flagged'];
    if (!Number.isInteger(expenseId) || !allowed.includes(status)) {
      res.status(400).json({ error: 'Invalid expense ID or status.' });
      return;
    }

    await updateExpenseStatus(uid, expenseId, status);
    const payload = await broadcastWorkspaceUpdate(uid, 'expense:updated');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update expense.' });
  }
});

app.delete('/api/expenses/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const expenseId = Number(req.params.id);
    if (!Number.isInteger(expenseId)) {
      res.status(400).json({ error: 'Invalid expense ID.' });
      return;
    }

    await deleteExpense(uid, expenseId);
    const payload = await broadcastWorkspaceUpdate(uid, 'expense:deleted');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete expense.' });
  }
});

// ── AI Anomalies Resolution Endpoint ─────────────────────────────────────────
app.patch('/api/anomalies/:id/resolve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const anomalyId = Number(req.params.id);
    if (!Number.isInteger(anomalyId)) {
      res.status(400).json({ error: 'Invalid anomaly ID.' });
      return;
    }
    await resolveAnomaly(uid, anomalyId);
    const payload = await broadcastWorkspaceUpdate(uid, 'anomaly:resolved');
    res.json(payload);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to resolve alert.' });
  }
});

// ── Multimodal Receipt OCR & Confidence Extraction ───────────────────────────
app.post('/api/expenses/extract-receipt', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { base64Data, mimeType, fileName } = req.body ?? {};
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

    if (!base64Data || typeof base64Data !== 'string' || !allowedMimes.includes(mimeType)) {
      res.status(400).json({ error: 'Please upload a valid JPEG, PNG, WebP, or PDF receipt.' });
      return;
    }

    if (base64Data.length > 8_500_000) {
      res.status(413).json({ error: 'Receipt file exceeds the 6MB upload limit.' });
      return;
    }

    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: `Extract structured accounting fields from this receipt or invoice (${fileName || 'uploaded document'}). Classify category into exactly one of: ${EXPENSE_CATEGORIES.join(', ')}. Include GST/sales tax in taxAmount (0 if none listed). Provide calibrated field-level confidence scores between 0.0 and 1.0 for vendor, expenseDate, amount, taxAmount, category, and overall. Use YYYY-MM-DD for expenseDate (default to ${new Date().toISOString().slice(0, 10)} if unclear). Return strict JSON.`,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are a multimodal invoice OCR & extraction engine. Return accurate extracted fields plus honest 0.0-1.0 confidence scores for each field.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vendor: { type: Type.STRING },
            expenseDate: { type: Type.STRING },
            amount: { type: Type.NUMBER },
            taxAmount: { type: Type.NUMBER },
            category: { type: Type.STRING },
            description: { type: Type.STRING },
            paymentMethod: { type: Type.STRING },
            confidenceNote: { type: Type.STRING },
            fieldConfidence: {
              type: Type.OBJECT,
              properties: {
                vendor: { type: Type.NUMBER },
                expenseDate: { type: Type.NUMBER },
                amount: { type: Type.NUMBER },
                taxAmount: { type: Type.NUMBER },
                category: { type: Type.NUMBER },
                overall: { type: Type.NUMBER },
              },
              required: ['vendor', 'expenseDate', 'amount', 'taxAmount', 'category', 'overall'],
            },
          },
          required: [
            'vendor',
            'expenseDate',
            'amount',
            'taxAmount',
            'category',
            'description',
            'paymentMethod',
            'confidenceNote',
            'fieldConfidence',
          ],
        },
      },
    });

    const extracted = JSON.parse((response.text ?? '{}').trim());
    const validCategory: ExpenseCategory = EXPENSE_CATEGORIES.includes(extracted.category)
      ? extracted.category
      : 'Operations';
    const parsedAmount = Math.max(1, Number(extracted.amount) || 0);
    const parsedTax = Math.max(0, Number(extracted.taxAmount) || 0);
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(extracted.expenseDate)
      ? extracted.expenseDate
      : new Date().toISOString().slice(0, 10);

    const clampConf = (v: unknown) =>
      Number(Math.min(0.99, Math.max(0.2, Number(v) || 0.85)).toFixed(2));
    const fc = extracted.fieldConfidence ?? {};
    const fieldConfidence = {
      vendor: clampConf(fc.vendor),
      expenseDate: clampConf(fc.expenseDate),
      amount: clampConf(fc.amount),
      taxAmount: clampConf(fc.taxAmount),
      category: clampConf(fc.category),
      overall: clampConf(fc.overall),
    };

    const currentWorkspace = await getWorkspacePayload(uid);
    const previewAnomaly = evaluateExpenseAnomaly(
      {
        vendor: String(extracted.vendor || ''),
        amount: parsedAmount,
        category: validCategory,
        expenseDate: parsedDate,
      },
      currentWorkspace.expenses
    );

    res.json({
      vendor: String(extracted.vendor || 'Unknown Vendor').slice(0, 120),
      expenseDate: parsedDate,
      amount: parsedAmount,
      taxAmount: parsedTax,
      category: validCategory,
      description: String(extracted.description || 'Extracted receipt charge').slice(0, 240),
      paymentMethod: String(extracted.paymentMethod || 'Corporate Amex ••4102').slice(0, 80),
      confidenceNote: String(extracted.confidenceNote || 'Extracted via multimodal OCR.'),
      fieldConfidence,
      autoApproveEligible: fieldConfidence.overall > 0.85 && !previewAnomaly.isAnomaly,
      previewAnomaly: {
        anomalyScore: previewAnomaly.anomalyScore,
        zScore: previewAnomaly.zScore,
        isDuplicate: previewAnomaly.isDuplicate,
        isAnomaly: previewAnomaly.isAnomaly,
        reason: previewAnomaly.reason,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Receipt OCR extraction failed.';
    res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
  }
});

// ── Natural Language BI Copilot (Validated Read-Only PostgreSQL SQL) ─────────
app.post('/api/bi/query', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const { question } = req.body ?? {};
    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Please enter a business analytics question.' });
      return;
    }

    const ai = getGeminiClient();
    const result = await runNaturalLanguageSqlCopilot(ai, uid, question.trim().slice(0, 500));
    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'BI Copilot query failed.';
    res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
  }
});

// ── Executive AI Audit Endpoint ──────────────────────────────────────────────
app.post('/api/ai/analyze', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = await syncUserFromReq(req);
    const workspace = await getWorkspacePayload(uid);
    const ai = getGeminiClient();

    const prompt = [
      'You are the Principal Data Scientist and Fractional CFO inside NexusCore AI.',
      'Analyze this live PostgreSQL workspace snapshot and return a concise, quantitative executive audit.',
      'Cite exact dollar figures, 0-100 project risk scores, Isolation Forest anomaly scores, and vendor names.',
      '',
      `ANALYTICS KPI SUMMARY: ${JSON.stringify({
        monthlyRevenue: workspace.analytics.monthlyRevenue,
        plannedSpend: workspace.analytics.plannedSpend,
        actualSpend: workspace.analytics.actualSpend,
        netMarginPct: workspace.analytics.netMarginPct,
        cashBalance: workspace.analytics.cashBalance,
        runway90dCash: workspace.analytics.runway90dCash,
        runwayMonths: workspace.analytics.runwayMonths ?? 'Cash-Flow Positive',
        avgProjectRiskScore: workspace.analytics.avgProjectRiskScore,
        totalLoggedHours: workspace.analytics.totalLoggedHours,
      })}`,
      `PROJECT RISK SCORES (0-100): ${JSON.stringify(workspace.analytics.projectScores)}`,
      `ACTIVE AI ANOMALIES: ${JSON.stringify(workspace.aiAnomalies.filter((a) => !a.resolved))}`,
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        systemInstruction:
          'Return strict JSON adhering to the schema. Cite exact metrics from the live database.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            keyFindings: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  severity: { type: Type.STRING },
                },
                required: ['title', 'detail', 'severity'],
              },
            },
            costActions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  action: { type: Type.STRING },
                  estimatedMonthlyImpact: { type: Type.STRING },
                  owner: { type: Type.STRING },
                },
                required: ['action', 'estimatedMonthlyImpact', 'owner'],
              },
            },
            projectRisks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  projectName: { type: Type.STRING },
                  diagnosis: { type: Type.STRING },
                  mitigation: { type: Type.STRING },
                },
                required: ['projectName', 'diagnosis', 'mitigation'],
              },
            },
          },
          required: ['executiveSummary', 'keyFindings', 'costActions', 'projectRisks'],
        },
      },
    });

    const report = JSON.parse((response.text ?? '{}').trim());
    res.json({ report, generatedAt: new Date().toISOString() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Executive audit failed.';
    res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let authedUid: string | null = null;

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          const decoded = await verifyBearerToken(msg.token);
          authedUid = decoded.uid;
          addSocketToRoom(decoded.uid, ws);
          ws.send(JSON.stringify({ type: 'auth:ok' }));
        }
      } catch {
        ws.send(JSON.stringify({ type: 'auth:error' }));
        ws.close();
      }
    });

    ws.on('close', () => {
      if (authedUid) {
        removeSocketFromRoom(authedUid, ws);
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NexusCore AI full-stack server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
