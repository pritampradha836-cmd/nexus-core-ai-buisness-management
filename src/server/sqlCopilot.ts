import { GoogleGenAI, Type } from '@google/genai';
import { pool } from '../db/index.ts';
import type { SqlCopilotChartData, SqlCopilotResult } from '../types/business.ts';

const FORBIDDEN_SQL_TOKENS = [
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|MERGE|GRANT|REVOKE|COPY|EXECUTE|PREPARE|DEALLOCATE|VACUUM|ANALYZE|CLUSTER|REINDEX|LOCK|LISTEN|NOTIFY|CALL|DO|SET|RESET|SHOW|DISCARD|COMMENT|SECURITY|OWNER)\b/i,
  /\b(PG_CATALOG|INFORMATION_SCHEMA|PG_SLEEP|PG_READ_FILE|PG_LS_DIR|PG_STAT|LO_IMPORT|LO_EXPORT|DBLINK)\b/i,
  /\bPUBLIC\s*\./i,
  /--/,
  /\/\*/,
  /\*\//,
];

const SCHEMA_GUIDE = `
PostgreSQL Read-Only Business Views (already filtered to the authenticated workspace):
1. organizations(id, name, currency)
2. projects(id, name, client, lead, department, planned_budget, base_spent, hourly_rate, status, start_date, due_date)
3. tasks(id, project_id, title, assignee, status, priority, story_points, estimated_hours, due_date, completed_at)
   - status values: 'Backlog', 'In Progress', 'Review', 'Completed'
4. time_logs(id, project_id, task_id, member_name, work_date, hours, billable_rate, notes)
5. expenses(id, project_id, expense_date, vendor, description, category, amount, tax_amount, extraction_confidence, status, payment_method, anomaly_score, is_anomaly, anomaly_reason)
6. ai_anomalies(id, entity_type, entity_id, severity, score, title, detail, resolved, created_at)
7. monthly_snapshots(id, month_key, label, revenue, planned_spend, actual_spend, cash_balance)
`;

export function validateReadOnlySelectSql(rawSql: string): string {
  const cleaned = rawSql.trim().replace(/;+\s*$/, '').trim();
  if (!cleaned) {
    throw new Error('No SQL query was generated.');
  }
  if (cleaned.includes(';')) {
    throw new Error('Blocked multi-statement SQL query.');
  }
  if (!/^SELECT\b/i.test(cleaned)) {
    throw new Error('Only single SELECT queries are permitted.');
  }
  for (const pattern of FORBIDDEN_SQL_TOKENS) {
    if (pattern.test(cleaned)) {
      throw new Error('Generated SQL failed read-only safety validation.');
    }
  }
  if (cleaned.length > 2200) {
    throw new Error('Generated SQL query exceeded safety length limit.');
  }
  return cleaned;
}

function deriveChartData(
  columns: string[],
  rows: Array<Record<string, unknown>>
): SqlCopilotChartData | null {
  if (rows.length < 2 || columns.length < 2) return null;

  let labelKey: string | null = null;
  let valueKey: string | null = null;

  for (const col of columns) {
    const sample = rows[0][col];
    if (!labelKey && typeof sample === 'string' && isNaN(Number(sample))) {
      labelKey = col;
    } else if (
      !valueKey &&
      (typeof sample === 'number' ||
        (typeof sample === 'string' && sample.trim() !== '' && !isNaN(Number(sample))))
    ) {
      if (col !== 'id' && !col.endsWith('_id')) {
        valueKey = col;
      }
    }
  }

  if (!labelKey || !valueKey) return null;

  const points = rows.slice(0, 12).map((row) => ({
    label: String(row[labelKey!] ?? '—').slice(0, 22),
    value: Number(row[valueKey!]) || 0,
  }));

  return { labelKey, valueKey, points };
}

export async function runNaturalLanguageSqlCopilot(
  ai: GoogleGenAI,
  userUid: string,
  question: string
): Promise<SqlCopilotResult> {
  const sqlGenResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      'Translate the business analytics question below into a single safe PostgreSQL SELECT query.',
      'Rules:',
      '- Use ONLY the 7 views listed below (never add public. prefix and never reference user_uid).',
      '- Use standard PostgreSQL syntax (ROUND(val::numeric, 2), COALESCE, LEFT JOIN, GROUP BY, ORDER BY).',
      '- Always give aggregated columns clear snake_case aliases.',
      '- Never write INSERT, UPDATE, DELETE, DROP, WITH, or SQL comments.',
      SCHEMA_GUIDE,
      `QUESTION: ${question}`,
    ].join('\n'),
    config: {
      systemInstruction:
        'You are a Principal PostgreSQL BI Architect. Return strict JSON with a single clean PostgreSQL SELECT query and a 1-sentence explanation.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          sql: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['sql', 'explanation'],
      },
    },
  });

  const parsedPlan = JSON.parse((sqlGenResponse.text ?? '{}').trim()) as {
    sql?: string;
    explanation?: string;
  };

  const validatedSql = validateReadOnlySelectSql(parsedPlan.sql ?? '');

  const tenantSandboxedSql = `
    WITH
      organizations AS (
        SELECT id, name, currency FROM public.organizations WHERE user_uid = $1
      ),
      projects AS (
        SELECT id, name, client, lead, department, planned_budget, base_spent, hourly_rate, status, start_date, due_date
        FROM public.projects WHERE user_uid = $1
      ),
      tasks AS (
        SELECT id, project_id, title, assignee, status, priority, story_points, estimated_hours, due_date, completed_at
        FROM public.tasks WHERE user_uid = $1
      ),
      time_logs AS (
        SELECT id, project_id, task_id, member_name, work_date, hours, billable_rate, notes
        FROM public.time_logs WHERE user_uid = $1
      ),
      expenses AS (
        SELECT id, project_id, expense_date, vendor, description, category, amount, tax_amount, extraction_confidence, status, payment_method, anomaly_score, is_anomaly, anomaly_reason
        FROM public.expenses WHERE user_uid = $1
      ),
      ai_anomalies AS (
        SELECT id, entity_type, entity_id, severity, score, title, detail, resolved, created_at
        FROM public.ai_anomalies WHERE user_uid = $1
      ),
      monthly_snapshots AS (
        SELECT id, month_key, label, revenue, planned_spend, actual_spend, cash_balance
        FROM public.monthly_snapshots WHERE user_uid = $1
      )
    SELECT * FROM (${validatedSql}) AS _bi_query_result LIMIT 50
  `;

  const client = await pool.connect();
  let rows: Array<Record<string, unknown>> = [];
  let columns: string[] = [];

  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    await client.query("SET LOCAL statement_timeout = '4000'");
    const queryResult = await client.query(tenantSandboxedSql, [userUid]);
    await client.query('COMMIT');
    columns = queryResult.fields.map((f) => f.name);
    rows = queryResult.rows as Array<Record<string, unknown>>;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    console.error('Sandboxed BI SQL execution error:', err);
    throw new Error(
      'Unable to execute the generated SQL query against the workspace tables. Try rephrasing your question.'
    );
  } finally {
    client.release();
  }

  const chartData = deriveChartData(columns, rows);

  const insightResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: [
      `User Business Question: ${question}`,
      `Executed PostgreSQL Query: ${validatedSql}`,
      `Returned Rows (${rows.length}): ${JSON.stringify(rows.slice(0, 20))}`,
      'Write a crisp, executive 2-4 sentence insight summarizing the quantitative answer and one concrete recommended action. Use exact numbers from the rows.',
    ].join('\n'),
    config: {
      systemInstruction:
        'You are an applied Business Intelligence analyst. Ground every figure strictly in the returned SQL rows. Be concise and direct.',
    },
  });

  return {
    question,
    sql: validatedSql,
    explanation: parsedPlan.explanation ?? 'Validated read-only workspace query.',
    columns,
    rows,
    rowCount: rows.length,
    insight: (insightResponse.text ?? 'Query completed.').trim(),
    chartData,
    generatedAt: new Date().toISOString(),
  };
}
