import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { EXPENSE_CATEGORIES, formatCurrency } from '../lib/format';
import type {
  ExpenseCategory,
  ProjectRecord,
  ReceiptExtractionResult,
} from '../types/business';

export interface BulkExpenseRow {
  projectId: number | null;
  expenseDate: string;
  vendor: string;
  description: string;
  category: ExpenseCategory;
  amount: number;
  taxAmount: number;
  paymentMethod: string;
}

interface LogExpenseModalProps {
  open: boolean;
  initialMode?: 'ocr' | 'csv';
  token: string;
  defaultProjectId?: number | null;
  projects: ProjectRecord[];
  onClose: () => void;
  onSubmit: (payload: {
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
  }) => Promise<void>;
  onBulkImport: (rows: BulkExpenseRow[]) => Promise<void>;
}

const SAMPLE_CSV = `date,vendor,amount,tax_amount,category,description,payment_method
2026-11-26,Cloudflare Enterprise,1420.00,113.60,Cloud & Infrastructure,Edge WAF & R2 storage overage,Corporate Amex ••4102
2026-11-27,Linear Workspace,640.00,51.20,Software & SaaS,Quarterly seat expansion for delivery pods,Corporate Amex ••8814
2026-11-28,AWS GPU Spot Burst,19400.00,1552.00,Cloud & Infrastructure,Unscheduled H100 cluster spike during fine-tune,Corporate Amex ••4102`;

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvRows(
  rawCsv: string,
  defaultProjectId: number | null
): BulkExpenseRow[] {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const idxDate = header.findIndex((h) => h.includes('date'));
  const idxVendor = header.findIndex((h) => h.includes('vendor') || h.includes('merchant'));
  const idxAmount = header.findIndex((h) => h === 'amount' || h.includes('total'));
  const idxTax = header.findIndex((h) => h.includes('tax') || h.includes('gst'));
  const idxCategory = header.findIndex((h) => h.includes('cat'));
  const idxDesc = header.findIndex((h) => h.includes('desc') || h.includes('memo'));
  const idxPay = header.findIndex((h) => h.includes('pay') || h.includes('method'));

  const out: BulkExpenseRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const vendor = cells[idxVendor >= 0 ? idxVendor : 1] || '';
    const amountRaw = Number((cells[idxAmount >= 0 ? idxAmount : 2] || '').replace(/[^0-9.-]/g, ''));
    if (!vendor || !Number.isFinite(amountRaw) || amountRaw <= 0) continue;

    const taxRaw =
      idxTax >= 0
        ? Number((cells[idxTax] || '0').replace(/[^0-9.-]/g, ''))
        : 0;
    const catCandidate = cells[idxCategory >= 0 ? idxCategory : 4] || 'Operations';
    const matchedCat =
      EXPENSE_CATEGORIES.find(
        (c) => c.toLowerCase() === catCandidate.toLowerCase()
      ) ?? 'Operations';

    out.push({
      projectId: defaultProjectId,
      expenseDate:
        cells[idxDate >= 0 ? idxDate : 0] || new Date().toISOString().slice(0, 10),
      vendor,
      amount: amountRaw,
      taxAmount: Number.isFinite(taxRaw) && taxRaw >= 0 ? taxRaw : 0,
      category: matchedCat,
      description: cells[idxDesc >= 0 ? idxDesc : 5] || `${matchedCat} CSV import`,
      paymentMethod: cells[idxPay >= 0 ? idxPay : 6] || 'CSV Bulk Import',
    });
  }
  return out;
}

export function LogExpenseModal({
  open,
  initialMode = 'ocr',
  token,
  defaultProjectId = null,
  projects,
  onClose,
  onSubmit,
  onBulkImport,
}: LogExpenseModalProps) {
  const [mode, setMode] = useState<'ocr' | 'csv'>(initialMode);

  // Split-screen OCR / Manual form state
  const [vendor, setVendor] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Cloud & Infrastructure');
  const [amount, setAmount] = useState('');
  const [taxAmount, setTaxAmount] = useState('0');
  const [expenseDate, setExpenseDate] = useState(new Date().toISOString().slice(0, 10));
  const [projectId, setProjectId] = useState<string>(defaultProjectId ? String(defaultProjectId) : '');
  const [paymentMethod, setPaymentMethod] = useState('Corporate Amex ••4102');
  const [receiptFilename, setReceiptFilename] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractionNote, setExtractionNote] = useState<string | null>(null);
  const [fieldConfidence, setFieldConfidence] = useState<
    ReceiptExtractionResult['fieldConfidence'] | null
  >(null);
  const [autoApproveEligible, setAutoApproveEligible] = useState<boolean | null>(null);
  const [previewAnomaly, setPreviewAnomaly] = useState<
    ReceiptExtractionResult['previewAnomaly'] | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  // CSV Bulk Import state
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [csvProjectId, setCsvProjectId] = useState<string>(
    defaultProjectId ? String(defaultProjectId) : ''
  );
  const [csvSubmitting, setCsvSubmitting] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const parsedCsvPreview = parseCsvRows(
    csvText,
    csvProjectId ? Number(csvProjectId) : null
  );

  function renderConfidenceLabel(score: number | undefined) {
    if (score === undefined) return null;
    const pct = Math.round(score * 100);
    const high = score > 0.85;
    return (
      <span
        className={`text-[11px] font-mono-num ${
          high
            ? 'text-[#16A34A] dark:text-[#4ADE80]'
            : 'text-[#D97706] dark:text-[#FBBF24]'
        }`}
      >
        {pct}% {high ? 'Auto' : 'Verify'}
      </span>
    );
  }

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.type)) {
      setExtractError('Unsupported file format. Upload a JPEG, PNG, WebP, or PDF receipt.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setExtractError('Receipt exceeds the 6MB size limit.');
      return;
    }

    setExtracting(true);
    setExtractError(null);
    setExtractionNote(null);

    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });

      setPreviewUrl(dataUrl);
      setPreviewMime(file.type);
      const commaIdx = dataUrl.indexOf(',');
      const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

      const extracted = await apiRequest<ReceiptExtractionResult>(
        '/api/expenses/extract-receipt',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            base64Data,
            mimeType: file.type,
            fileName: file.name,
          }),
        }
      );

      setVendor(extracted.vendor);
      setExpenseDate(extracted.expenseDate);
      setAmount(String(extracted.amount));
      setTaxAmount(String(extracted.taxAmount ?? 0));
      setCategory(extracted.category);
      setDescription(extracted.description);
      setPaymentMethod(extracted.paymentMethod);
      setReceiptFilename(file.name);
      setExtractionNote(extracted.confidenceNote);
      setFieldConfidence(extracted.fieldConfidence);
      setAutoApproveEligible(extracted.autoApproveEligible);
      setPreviewAnomaly(extracted.previewAnomaly);
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : 'Automated OCR extraction failed.');
    } finally {
      setExtracting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsedAmount = Number(amount);
    const parsedTax = Math.max(0, Number(taxAmount) || 0);
    if (!vendor.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || submitting) return;

    setSubmitting(true);
    try {
      await onSubmit({
        projectId: projectId ? Number(projectId) : null,
        expenseDate,
        vendor: vendor.trim(),
        description: description.trim() || `${category} expenditure`,
        category,
        amount: parsedAmount,
        taxAmount: parsedTax,
        extractionConfidence: fieldConfidence?.overall ?? 1.0,
        paymentMethod,
        receiptFilename,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCsvFileUpload(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvError(null);
  }

  async function handleCsvImportSubmit() {
    if (parsedCsvPreview.length === 0 || csvSubmitting) {
      setCsvError('Provide at least one valid CSV row with vendor and positive amount.');
      return;
    }
    setCsvSubmitting(true);
    setCsvError(null);
    try {
      await onBulkImport(parsedCsvPreview);
      onClose();
    } catch (err: unknown) {
      setCsvError(err instanceof Error ? err.message : 'Bulk CSV import failed.');
    } finally {
      setCsvSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="log-expense-title"
    >
      <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-lg w-full max-w-4xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header with Mode Toggle */}
        <div className="px-6 py-4 border-b border-[#E2E8F0] dark:border-[#1F2937] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3
              id="log-expense-title"
              className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]"
            >
              Smart Expense & Receipt Logger
            </h3>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
              Multimodal OCR extraction with field-level confidence thresholds (&gt;85% auto-approve) or CSV batch import
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#0B1120] rounded-md">
              <button
                type="button"
                onClick={() => setMode('ocr')}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  mode === 'ocr'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8]'
                }`}
              >
                Receipt OCR & Manual
              </button>
              <button
                type="button"
                onClick={() => setMode('csv')}
                className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                  mode === 'csv'
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-white shadow-xs'
                    : 'text-[#64748B] dark:text-[#94A3B8]'
                }`}
              >
                CSV Bulk Import
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* View 2 Split-Screen Body */}
        {mode === 'ocr' ? (
          <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0] dark:divide-[#1F2937]">
            {/* Left Pane: Drag-and-Drop Receipt Image/PDF Previewer */}
            <div className="lg:col-span-5 p-6 bg-[#F8FAFC] dark:bg-[#0B1120] flex flex-col">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                className="hidden"
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  handleFileSelect(e.dataTransfer.files?.[0] ?? null);
                }}
                className={`flex-1 min-h-[260px] border border-dashed rounded-lg p-5 flex flex-col items-center justify-center text-center transition-colors ${
                  isDragging
                    ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#1E3A8A]/20'
                    : 'border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#111827]'
                }`}
              >
                {extracting ? (
                  <div className="space-y-2.5">
                    <Loader2 className="w-7 h-7 text-[#2563EB] animate-spin mx-auto" />
                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                      Running Multimodal Receipt OCR...
                    </div>
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      Extracting vendor, GST/tax, line amount, and Isolation Forest check
                    </p>
                  </div>
                ) : previewUrl ? (
                  <div className="w-full space-y-3">
                    {previewMime?.startsWith('image/') ? (
                      <div className="w-full max-h-[260px] overflow-hidden rounded border border-[#E2E8F0] dark:border-[#1F2937] bg-[#0F172A]">
                        <img
                          src={previewUrl}
                          alt="Uploaded receipt preview"
                          className="w-full h-full max-h-[260px] object-contain mx-auto"
                        />
                      </div>
                    ) : (
                      <div className="py-10 px-4 rounded border border-[#E2E8F0] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0B1120] space-y-2">
                        <FileText className="w-8 h-8 text-[#2563EB] mx-auto" />
                        <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                          {receiptFilename}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          PDF invoice parsed via multimodal pipeline
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                    >
                      Replace receipt file
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Upload className="w-7 h-7 text-[#64748B] dark:text-[#94A3B8] mx-auto" />
                    <div>
                      <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                        Drop receipt image or PDF here
                      </div>
                      <p className="mt-1 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        PNG, JPEG, WebP, or PDF up to 6MB. Auto-populates vendor, amount, GST/tax, and category.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3.5 py-2 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:border-[#2563EB]"
                    >
                      Browse Receipt File
                    </button>
                  </div>
                )}
              </div>

              {extractError && (
                <p className="mt-3 text-xs text-[#DC2626] dark:text-[#F87171]">{extractError}</p>
              )}

              {fieldConfidence && (
                <div className="mt-4 pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#334155] dark:text-[#CBD5E1]">
                      Overall OCR Confidence
                    </span>
                    <span
                      className={`font-mono-num font-semibold inline-flex items-center gap-1 ${
                        autoApproveEligible
                          ? 'text-[#16A34A] dark:text-[#4ADE80]'
                          : 'text-[#D97706] dark:text-[#FBBF24]'
                      }`}
                    >
                      {autoApproveEligible ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {Math.round(fieldConfidence.overall * 100)}% ·{' '}
                      {autoApproveEligible ? 'Auto-Approve (>85%)' : 'Human Verification (<85%)'}
                    </span>
                  </div>
                  {extractionNote && (
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                      {extractionNote}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Right Pane: Auto-Filled Editable Fields with Confidence Indicators */}
            <form onSubmit={handleSubmit} className="lg:col-span-7 p-6 space-y-4 flex flex-col">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      Vendor Name
                    </label>
                    {renderConfidenceLabel(fieldConfidence?.vendor)}
                  </div>
                  <input
                    type="text"
                    required
                    value={vendor}
                    onChange={(e) => setVendor(e.target.value)}
                    placeholder="e.g. Snowflake Data Cloud"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      Expense Date
                    </label>
                    {renderConfidenceLabel(fieldConfidence?.expenseDate)}
                  </div>
                  <input
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      Total Amount (USD)
                    </label>
                    {renderConfidenceLabel(fieldConfidence?.amount)}
                  </div>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      GST / Tax Amount (USD)
                    </label>
                    {renderConfidenceLabel(fieldConfidence?.taxAmount)}
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={taxAmount}
                    onChange={(e) => setTaxAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-sm font-mono-num bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                      Category
                    </label>
                    {renderConfidenceLabel(fieldConfidence?.category)}
                  </div>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Project Tag
                  </label>
                  <select
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="">General Overhead (Unallocated)</option>
                    {projects.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Line Description / Memo
                  </label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Monthly GPU inference cluster"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value="Corporate Amex ••4102">Corporate Amex ••4102</option>
                    <option value="Corporate Amex ••8814">Corporate Amex ••8814</option>
                    <option value="Mercury Wire">Mercury Wire</option>
                    <option value="ACH Transfer">ACH Transfer</option>
                  </select>
                </div>
              </div>

              {previewAnomaly?.isAnomaly && (
                <div className="p-3.5 border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#450A0A]/50 rounded-md text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626] dark:text-[#F87171]" />
                  <div>
                    <div className="font-semibold">
                      {previewAnomaly.isDuplicate ? 'Duplicate Invoice Detected' : 'Isolation Forest Pre-Check Flagged'} (
                      {previewAnomaly.anomalyScore.toFixed(2)} · {formatCurrency(Number(amount) || 0)})
                    </div>
                    <p className="mt-0.5">{previewAnomaly.reason}</p>
                  </div>
                </div>
              )}

              <div className="mt-auto pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] bg-white dark:bg-[#1F2937] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:bg-[#F8FAFC] dark:hover:bg-[#334155]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save & Score Expense
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* CSV Bulk Import Mode */
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <FileSpreadsheet className="w-5 h-5 text-[#2563EB] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                    Bulk Expense CSV Importer
                  </div>
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    Every imported row is automatically scored by the Isolation Forest & duplicate detector
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <input
                  ref={csvFileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => handleCsvFileUpload(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => csvFileInputRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC] bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md hover:border-[#2563EB]"
                >
                  Upload .CSV File
                </button>
                <select
                  value={csvProjectId}
                  onChange={(e) => setCsvProjectId(e.target.value)}
                  aria-label="Default project tag for CSV rows"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#F8FAFC]"
                >
                  <option value="">General Overhead</option>
                  {projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      Tag: {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1] mb-1.5">
                CSV Data (columns: date, vendor, amount, tax_amount, category, description, payment_method)
              </label>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-3 text-xs font-mono bg-[#F8FAFC] dark:bg-[#0B1120] border border-[#E2E8F0] dark:border-[#334155] rounded-md text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            {parsedCsvPreview.length > 0 && (
              <div className="border border-[#E2E8F0] dark:border-[#1F2937] rounded-md overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F8FAFC] dark:bg-[#0B1120] border-b border-[#E2E8F0] dark:border-[#1F2937] text-[#64748B] dark:text-[#94A3B8]">
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Vendor</th>
                      <th className="py-2 px-3 font-medium">Category</th>
                      <th className="py-2 px-3 font-medium text-right">Amount</th>
                      <th className="py-2 px-3 font-medium text-right">GST/Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9] dark:divide-[#1F2937]">
                    {parsedCsvPreview.slice(0, 8).map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                          {row.expenseDate}
                        </td>
                        <td className="py-2 px-3 font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                          {row.vendor}
                        </td>
                        <td className="py-2 px-3 text-[#475569] dark:text-[#CBD5E1]">
                          {row.category}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num text-[#0F172A] dark:text-[#F8FAFC]">
                          {formatCurrency(row.amount)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                          {formatCurrency(row.taxAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {csvError && (
              <p className="text-xs text-[#DC2626] dark:text-[#F87171]">{csvError}</p>
            )}

            <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#1F2937] flex items-center justify-between">
              <span className="text-xs font-mono-num text-[#64748B] dark:text-[#94A3B8]">
                {parsedCsvPreview.length} valid rows · Total{' '}
                {formatCurrency(parsedCsvPreview.reduce((s, r) => s + r.amount, 0))}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#334155] dark:text-[#CBD5E1] border border-[#E2E8F0] dark:border-[#334155] rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={csvSubmitting || parsedCsvPreview.length === 0}
                  onClick={handleCsvImportSubmit}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#2563EB] rounded-md hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {csvSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Import & Run Anomaly Pipeline
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
