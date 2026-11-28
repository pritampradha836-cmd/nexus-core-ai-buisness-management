import type { ExpenseRecord, ProjectRecord } from '../types/business';

export const EXPENSE_CATEGORIES = [
  'Cloud & Infrastructure',
  'Payroll & Contractors',
  'Marketing & Growth',
  'Operations',
  'Software & SaaS',
  'Travel & Client',
] as const;

export function formatCurrency(value: number, compact = false): string {
  if (compact && Math.abs(value) >= 1000) {
    const k = value / 1000;
    return `${value < 0 ? '-' : ''}$${Math.abs(k).toFixed(Math.abs(k) >= 100 ? 0 : 1)}k`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatPercent(value: number, showSign = false): string {
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

export function exportExpensesToCsv(
  expenses: ExpenseRecord[],
  projects: ProjectRecord[]
): void {
  const projectMap = new Map(projects.map((p) => [p.id, p.name]));
  const headers = [
    'Date',
    'Vendor',
    'Description',
    'Category',
    'Project',
    'Amount (USD)',
    'GST/Tax (USD)',
    'Status',
    'Anomaly Score',
    'Anomaly Flag',
    'Payment Method',
  ];

  const escapeCell = (val: string | number | boolean) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = expenses.map((e) =>
    [
      e.expenseDate,
      e.vendor,
      e.description,
      e.category,
      e.projectId ? (projectMap.get(e.projectId) ?? 'Unassigned') : 'General Overhead',
      e.amount.toFixed(2),
      (e.taxAmount ?? 0).toFixed(2),
      e.status,
      e.anomalyScore.toFixed(2),
      e.isAnomaly ? 'Yes' : 'No',
      e.paymentMethod,
    ]
      .map(escapeCell)
      .join(',')
  );

  const csvContent = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute(
    'download',
    `nexuscore-expenses-${new Date().toISOString().slice(0, 10)}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
