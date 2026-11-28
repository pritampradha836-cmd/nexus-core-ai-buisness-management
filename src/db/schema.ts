import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Workspace Admin'),
  role: text('role').notNull().default('Operations Lead'), // Operations Lead | Project Manager
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull().default('Northstar Systems'),
  currency: text('currency').notNull().default('USD'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  organizationId: integer('organization_id').references(() => organizations.id, {
    onDelete: 'set null',
  }),
  name: text('name').notNull(),
  client: text('client').notNull(),
  lead: text('lead').notNull(),
  department: text('department').notNull(),
  plannedBudget: doublePrecision('planned_budget').notNull(),
  baseSpent: doublePrecision('base_spent').notNull().default(0),
  hourlyRate: doublePrecision('hourly_rate').notNull().default(145),
  status: text('status').notNull().default('Active'), // Active | Planning | At Risk | Completed
  startDate: text('start_date').notNull(),
  dueDate: text('due_date').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const tasks = pgTable('tasks', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  assignee: text('assignee').notNull(),
  status: text('status').notNull().default('Backlog'), // Backlog | In Progress | Review | Completed
  priority: text('priority').notNull().default('Medium'), // Low | Medium | High | Critical
  storyPoints: integer('story_points').notNull().default(3),
  estimatedHours: doublePrecision('estimated_hours').notNull().default(8),
  dueDate: text('due_date').notNull(),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const timeLogs = pgTable('time_logs', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  taskId: integer('task_id').references(() => tasks.id, { onDelete: 'set null' }),
  memberName: text('member_name').notNull(),
  workDate: text('work_date').notNull(),
  hours: doublePrecision('hours').notNull(),
  billableRate: doublePrecision('billable_rate').notNull().default(145),
  notes: text('notes').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id').references(() => projects.id, { onDelete: 'set null' }),
  expenseDate: text('expense_date').notNull(),
  vendor: text('vendor').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull(),
  amount: doublePrecision('amount').notNull(),
  taxAmount: doublePrecision('tax_amount').notNull().default(0),
  extractionConfidence: doublePrecision('extraction_confidence').notNull().default(1.0),
  status: text('status').notNull().default('Pending'), // Approved | Pending | Flagged
  paymentMethod: text('payment_method').notNull(),
  receiptFilename: text('receipt_filename'),
  anomalyScore: doublePrecision('anomaly_score').notNull().default(0),
  isAnomaly: boolean('is_anomaly').notNull().default(false),
  anomalyReason: text('anomaly_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiAnomalies = pgTable('ai_anomalies', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  entityType: text('entity_type').notNull(), // expense | task | project
  entityId: integer('entity_id').notNull(),
  severity: text('severity').notNull().default('Watch'), // Critical | Watch | Info
  score: doublePrecision('score').notNull().default(0),
  title: text('title').notNull(),
  detail: text('detail').notNull(),
  resolved: boolean('resolved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const monthlySnapshots = pgTable('monthly_snapshots', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  monthKey: text('month_key').notNull(),
  label: text('label').notNull(),
  revenue: doublePrecision('revenue').notNull(),
  plannedSpend: doublePrecision('planned_spend').notNull(),
  actualSpend: doublePrecision('actual_spend').notNull(),
  cashBalance: doublePrecision('cash_balance').notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  organizations: many(organizations),
  projects: many(projects),
  tasks: many(tasks),
  timeLogs: many(timeLogs),
  expenses: many(expenses),
  aiAnomalies: many(aiAnomalies),
  monthlySnapshots: many(monthlySnapshots),
}));

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  owner: one(users, { fields: [organizations.userUid], references: [users.uid] }),
  projects: many(projects),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, { fields: [projects.userUid], references: [users.uid] }),
  organization: one(organizations, {
    fields: [projects.organizationId],
    references: [organizations.id],
  }),
  tasks: many(tasks),
  timeLogs: many(timeLogs),
  expenses: many(expenses),
}));

export const tasksRelations = relations(tasks, ({ one, many }) => ({
  project: one(projects, { fields: [tasks.projectId], references: [projects.id] }),
  timeLogs: many(timeLogs),
}));

export const timeLogsRelations = relations(timeLogs, ({ one }) => ({
  project: one(projects, { fields: [timeLogs.projectId], references: [projects.id] }),
  task: one(tasks, { fields: [timeLogs.taskId], references: [tasks.id] }),
}));

export const expensesRelations = relations(expenses, ({ one }) => ({
  project: one(projects, { fields: [expenses.projectId], references: [projects.id] }),
}));
