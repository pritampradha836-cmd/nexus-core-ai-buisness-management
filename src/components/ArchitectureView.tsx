import { useState } from 'react';
import { Check, Copy, Expand, X } from 'lucide-react';

const POSTGRES_SCHEMA_SQL = `-- NexusCore AI — Production PostgreSQL Schema
-- Matches live Cloud SQL PostgreSQL tables managed via Drizzle ORM

CREATE TABLE organizations (
  id          SERIAL PRIMARY KEY,
  user_uid    TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL DEFAULT 'Meridian Digital Ops',
  currency    TEXT NOT NULL DEFAULT 'USD',
  fiscal_year TEXT NOT NULL DEFAULT 'FY2026',
  created_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id           SERIAL PRIMARY KEY,
  uid          TEXT NOT NULL UNIQUE,
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'Workspace Admin',
  role         TEXT NOT NULL DEFAULT 'Operations Lead', -- Operations Lead | Project Manager
  created_at   TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE projects (
  id              SERIAL PRIMARY KEY,
  user_uid        TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
  name            TEXT NOT NULL,
  client          TEXT NOT NULL,
  lead            TEXT NOT NULL,
  department      TEXT NOT NULL,
  planned_budget  DOUBLE PRECISION NOT NULL,
  base_spent      DOUBLE PRECISION NOT NULL DEFAULT 0,
  hourly_rate     DOUBLE PRECISION NOT NULL DEFAULT 145,
  status          TEXT NOT NULL DEFAULT 'Active',
  start_date      TEXT NOT NULL,
  due_date        TEXT NOT NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE tasks (
  id              SERIAL PRIMARY KEY,
  user_uid        TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  assignee        TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'Backlog',   -- Backlog | In Progress | Review | Completed
  priority        TEXT NOT NULL DEFAULT 'Medium',    -- Low | Medium | High | Critical
  story_points    INTEGER NOT NULL DEFAULT 3,
  estimated_hours DOUBLE PRECISION NOT NULL DEFAULT 8,
  due_date        TEXT NOT NULL,
  completed_at    TIMESTAMP,
  created_at      TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE time_logs (
  id            SERIAL PRIMARY KEY,
  user_uid      TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  project_id    INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id       INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  member_name   TEXT NOT NULL,
  work_date     TEXT NOT NULL,
  hours         DOUBLE PRECISION NOT NULL,
  billable_rate DOUBLE PRECISION NOT NULL DEFAULT 145,
  notes         TEXT NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE expenses (
  id                    SERIAL PRIMARY KEY,
  user_uid              TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  project_id            INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  expense_date          TEXT NOT NULL,
  vendor                TEXT NOT NULL,
  description           TEXT NOT NULL,
  category              TEXT NOT NULL,
  amount                DOUBLE PRECISION NOT NULL,
  tax_amount            DOUBLE PRECISION NOT NULL DEFAULT 0,
  extraction_confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  status                TEXT NOT NULL DEFAULT 'Pending', -- Approved | Pending | Flagged
  payment_method        TEXT NOT NULL,
  receipt_filename      TEXT,
  anomaly_score         DOUBLE PRECISION NOT NULL DEFAULT 0,
  is_anomaly            BOOLEAN NOT NULL DEFAULT FALSE,
  anomaly_reason        TEXT,
  created_at            TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE ai_anomalies (
  id          SERIAL PRIMARY KEY,
  user_uid    TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  entity_type TEXT NOT NULL, -- expense | task | project
  entity_id   INTEGER NOT NULL,
  severity    TEXT NOT NULL DEFAULT 'Watch', -- Critical | Watch | Info
  score       DOUBLE PRECISION NOT NULL DEFAULT 0,
  title       TEXT NOT NULL,
  detail      TEXT NOT NULL,
  resolved    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE monthly_snapshots (
  id            SERIAL PRIMARY KEY,
  user_uid      TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  month_key     TEXT NOT NULL,
  label         TEXT NOT NULL,
  revenue       DOUBLE PRECISION NOT NULL,
  planned_spend DOUBLE PRECISION NOT NULL,
  actual_spend  DOUBLE PRECISION NOT NULL,
  cash_balance  DOUBLE PRECISION NOT NULL
);

CREATE INDEX idx_expenses_user_date ON expenses (user_uid, expense_date DESC);
CREATE INDEX idx_tasks_project_status ON tasks (project_id, status);
CREATE INDEX idx_timelogs_project_date ON time_logs (project_id, work_date DESC);
CREATE INDEX idx_anomalies_user_open ON ai_anomalies (user_uid, resolved, created_at DESC);`;

const FASTAPI_ML_PYTHON = `# NexusCore AI — Production Python FastAPI + WebSockets + PyTorch + Scikit-Learn Reference
import re
from typing import Any
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from pydantic import BaseModel
import numpy as np
import torch
import torch.nn as nn
from sklearn.ensemble import IsolationForest, GradientBoostingRegressor

app = FastAPI(title="NexusCore AI — Realtime Analytics & ML Service")

# ── 1. Real-Time WebSocket Room Broadcaster ──────────────────────────────────
class WorkspaceConnectionManager:
    def __init__(self):
        self.rooms: dict[str, set[WebSocket]] = {}

    async def connect(self, uid: str, ws: WebSocket):
        await ws.accept()
        self.rooms.setdefault(uid, set()).add(ws)

    def disconnect(self, uid: str, ws: WebSocket):
        if uid in self.rooms:
            self.rooms[uid].discard(ws)

    async def broadcast(self, uid: str, event: str, payload: dict[str, Any]):
        for ws in list(self.rooms.get(uid, set())):
            try:
                await ws.send_json({"type": "workspace:updated", "event": event, "payload": payload})
            except Exception:
                self.disconnect(uid, ws)

manager = WorkspaceConnectionManager()

@app.websocket("/ws/{user_uid}")
async def workspace_stream(ws: WebSocket, user_uid: str):
    await manager.connect(user_uid, ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(user_uid, ws)

# ── 2. PyTorch Project Health & Margin Risk Scorer (0-100) ───────────────────
class ProjectRiskNet(nn.Module):
    def __init__(self):
        super().__init__()
        self.net = nn.Sequential(
            nn.Linear(5, 32), nn.ReLU(), nn.Dropout(0.1),
            nn.Linear(32, 16), nn.ReLU(),
            nn.Linear(16, 1), nn.Sigmoid(),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x) * 100.0

risk_model = ProjectRiskNet()
risk_model.eval()

class ProjectFeatureInput(BaseModel):
    burn_rate_ratio: float
    completion_ratio: float
    velocity_ratio: float
    critical_open_tasks: int
    flagged_anomalies: int

@app.post("/ml/project-risk")
def score_project_risk(payload: ProjectFeatureInput):
    x = torch.tensor([[
        payload.burn_rate_ratio, payload.completion_ratio, payload.velocity_ratio,
        payload.critical_open_tasks / 5.0, payload.flagged_anomalies / 3.0,
    ]], dtype=torch.float32)
    with torch.no_grad():
        neural_score = float(risk_model(x).item())

    burn_gap = max(0.0, payload.burn_rate_ratio - payload.completion_ratio) * 95.0
    velocity_penalty = max(0.0, 1.0 - payload.velocity_ratio) * 40.0
    score = int(min(99, max(5, 0.35 * neural_score + 0.65 * (burn_gap + velocity_penalty))))
    band = "Critical" if score >= 65 else "Watch" if score >= 35 else "Healthy"
    return {"risk_score": score, "health_score": 100 - score, "risk_band": band}

# ── 3. Predictive Burn-Rate & 90-Day Cash Runway Forecaster ──────────────────
class BurnForecastRequest(BaseModel):
    monthly_net_cashflows: list[float]
    current_cash_balance: float

@app.post("/ml/cash-runway-forecast")
def forecast_cash_runway(req: BurnForecastRequest):
    y = np.array(req.monthly_net_cashflows, dtype=np.float64)
    X = np.arange(len(y), dtype=np.float64).reshape(-1, 1)
    model = GradientBoostingRegressor(max_depth=2, n_estimators=40, random_state=42)
    model.fit(X, y)
    future_X = np.arange(len(y), len(y) + 3, dtype=np.float64).reshape(-1, 1)
    preds = [float(v) for v in model.predict(future_X)]
    cash_90d = req.current_cash_balance + sum(preds)
    return {"next_3_months_net": preds, "projected_90d_cash": round(cash_90d, 2)}

# ── 4. Isolation Forest + Z-Score + Duplicate Expense Detector ───────────────
class ExpenseAnomalyBatch(BaseModel):
    historical_amounts: list[float]
    existing_signatures: list[str]  # vendor|date|amount
    candidate_vendor: str
    candidate_date: str
    candidate_amount: float

@app.post("/ml/expense-anomaly")
def detect_expense_anomaly(batch: ExpenseAnomalyBatch):
    sig = f"{batch.candidate_vendor.lower().strip()}|{batch.candidate_date}|{round(batch.candidate_amount)}"
    if sig in batch.existing_signatures:
        return {"anomaly_score": 0.96, "is_duplicate": True, "is_anomaly": True}

    hist = np.array(batch.historical_amounts, dtype=np.float64)
    mean, std = float(np.mean(hist)), max(float(np.std(hist)), float(np.mean(hist)) * 0.18, 150.0)
    z_score = (batch.candidate_amount - mean) / std
    X_train = np.column_stack([np.log1p(hist), (hist - mean) / std])
    clf = IsolationForest(n_estimators=100, contamination=0.08, random_state=42).fit(X_train)
    x_cand = np.array([[np.log1p(batch.candidate_amount), z_score]])
    norm_score = round(min(0.99, max(0.05, 0.5 - float(clf.decision_function(x_cand)[0]))), 2)
    is_anomaly = bool((clf.predict(x_cand)[0] == -1 or z_score >= 1.8) and batch.candidate_amount > mean * 1.45)
    return {"anomaly_score": norm_score, "z_score": round(z_score, 2), "is_duplicate": False, "is_anomaly": is_anomaly}

# ── 5. Text-to-SQL Read-Only Guardrail Validator ─────────────────────────────
FORBIDDEN_SQL = re.compile(
    r"\\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|PG_SLEEP|SET)\\b",
    re.IGNORECASE,
)

def validate_readonly_sql(sql: str) -> str:
    cleaned = sql.strip().rstrip(";")
    if not cleaned.lower().startswith(("select ", "with ")):
        raise HTTPException(status_code=400, detail="Only SELECT queries are permitted.")
    if ";" in cleaned or "--" in cleaned or "/*" in cleaned or FORBIDDEN_SQL.search(cleaned):
        raise HTTPException(status_code=400, detail="Unsafe SQL statement blocked.")
    return cleaned`;

const SKETCHES = [
  {
    id: 'sk-1',
    title: 'Executive Analytics & Cashflow Overview',
    src: '/src/assets/images/sketch_analytics_dashboard_1795879694583.jpg',
    caption: 'Primary 1440px dashboard layout with KPI strip, planned vs actual chart, and AI Risk feed.',
  },
  {
    id: 'sk-2',
    title: 'Expense Ledger, Receipt OCR & Anomaly Flags',
    src: '/src/assets/images/sketch_expense_ledger_1795879697464.jpg',
    caption: 'Split-screen receipt OCR modal and ledger pairing Isolation Forest markers with GST/tax breakdown.',
  },
  {
    id: 'sk-3',
    title: 'Project Delivery Board & Data Science Lab',
    src: '/src/assets/images/sketch_datascience_projects_1795879698432.jpg',
    caption: 'Project profitability Kanban board linked to What-If Simulator and BI Copilot drawer.',
  },
];

export function ArchitectureView() {
  const [subTab, setSubTab] = useState<'schema' | 'fastapi' | 'sketches'>('schema');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<(typeof SKETCHES)[number] | null>(null);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
  }

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#1F2937]">
          <div>
            <h1 className="text-xl font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              NexusCore AI — Schema, ML Pipelines & Wireframe Deliverables
            </h1>
            <p className="mt-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
              Complete PostgreSQL DDL, Python FastAPI + WebSocket + PyTorch/Scikit-Learn reference service, and original interface sketches
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#0B1120] rounded-md w-fit">
            {(
              [
                { id: 'schema', label: 'PostgreSQL Schema' },
                { id: 'fastapi', label: 'FastAPI + ML Code' },
                { id: 'sketches', label: 'Interface Sketches' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  subTab === tab.id
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'schema' && (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-4 mb-3">
              <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Normalized 8-table PostgreSQL schema deployed on Cloud SQL (`organizations`, `users`, `projects`, `tasks`, `time_logs`, `expenses`, `ai_anomalies`, `monthly_snapshots`)
              </div>
              <button
                type="button"
                onClick={() => copyText('schema', POSTGRES_SCHEMA_SQL)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] rounded-md whitespace-nowrap shrink-0"
              >
                {copiedKey === 'schema' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    Copied SQL
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Schema
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md text-xs font-mono text-[#1E293B] dark:text-[#E2E8F0] overflow-x-auto leading-relaxed">
              {POSTGRES_SCHEMA_SQL}
            </pre>
          </div>
        )}

        {subTab === 'fastapi' && (
          <div className="mt-5">
            <div className="flex items-center justify-between gap-4 mb-3">
              <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                Modular Python FastAPI reference microservice (WebSockets, PyTorch `ProjectRiskNet`, GradientBoosting runway, IsolationForest + duplicate detector, and SQL validator)
              </div>
              <button
                type="button"
                onClick={() => copyText('fastapi', FASTAPI_ML_PYTHON)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] rounded-md whitespace-nowrap shrink-0"
              >
                {copiedKey === 'fastapi' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    Copied Python
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy FastAPI Code
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#1F2937] rounded-md text-xs font-mono text-[#1E293B] dark:text-[#E2E8F0] overflow-x-auto leading-relaxed">
              {FASTAPI_ML_PYTHON}
            </pre>
          </div>
        )}

        {subTab === 'sketches' && (
          <div className="mt-6 grid grid-cols-1 md:grid-cols-3 gap-6">
            {SKETCHES.map((sk) => (
              <div key={sk.id} className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => setLightbox(sk)}
                  className="group relative block w-full overflow-hidden rounded-lg border border-[#E2E8F0] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120]"
                >
                  <div className="aspect-video w-full overflow-hidden">
                    <img
                      src={sk.src}
                      alt={sk.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  </div>
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded bg-[#0F172A]/80 text-white text-[11px] inline-flex items-center gap-1">
                    <Expand className="w-3 h-3" />
                    Zoom
                  </span>
                </button>
                <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                  {sk.title}
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                  {sk.caption}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/85 flex items-center justify-center p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightbox(null)}
        >
          <div
            className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg max-w-5xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                {lightbox.title}
              </span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={lightbox.src}
              alt={lightbox.title}
              referrerPolicy="no-referrer"
              className="w-full h-auto max-h-[76vh] object-contain bg-[#0B1120]"
            />
          </div>
        </div>
      )}
    </div>
  );
}
