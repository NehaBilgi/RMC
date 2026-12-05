import React, { useState, useEffect, useMemo } from 'react';
import {
  Crown,
  IndianRupee,
  CheckCircle2,
  Clock,
  Receipt,
  Plus,
  Trash2,
  Edit2,
  RotateCcw,
  Printer,
  X,
  TrendingUp,
  Fuel,
  Users,
  Wrench,
  Layers,
  Building2,
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import { BILGI_QA_REV2_GGBS } from './MixDesignModule';

export type ExpenseCategoryType =
  | 'LABOUR_PAYMENT'
  | 'DIESEL'
  | 'HAULAGE_MATERIAL'
  | 'MAINTENANCE'
  | 'OTHER';

export interface OwnerExpenseItem {
  id: string;
  date: string;
  siteKey: string;
  category: ExpenseCategoryType;
  title: string;
  amount: number;
  paymentMode?: 'UPI' | 'CASH' | 'BANK';
  notes?: string;
}

interface PaymentRecord {
  paidAmount: number;
  status: 'CLEARED' | 'HALF_PAID' | 'PENDING';
}

const CATEGORY_LABELS: Record<ExpenseCategoryType, string> = {
  LABOUR_PAYMENT: 'Labour Payment',
  DIESEL: 'Diesel',
  HAULAGE_MATERIAL: 'Haulage / Material',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other Expense',
};

// Default rate per kg when not overridden in catalog or silo inward entries
const DEFAULT_CEMENT_RATE_PER_KG = 6.8; // ~₹340 per 50kg bag
const DEFAULT_GGBS_RATE_PER_KG = 4.2;

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'MBBILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const formatDateDMY = (dateStr: string) => {
  if (!dateStr) return '';
  const clean = String(dateStr).trim();
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return `${Number(isoMatch[3])}-${Number(isoMatch[2])}-${isoMatch[1]}`;
  }
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return `${Number(dmyMatch[1])}-${Number(dmyMatch[2])}-${dmyMatch[3]}`;
  }
  return dateStr;
};

const getCurrentMonthBounds = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const fmt = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  return { start: fmt(firstDay), end: fmt(lastDay) };
};

const resolveInvoicePayment = (
  grandTotal: number,
  saved?: PaymentRecord
): { paidAmount: number; pendingAmount: number } => {
  const total = Math.max(0, Number(grandTotal) || 0);
  if (!saved) return { paidAmount: 0, pendingAmount: total };
  if (saved.status === 'CLEARED') return { paidAmount: total, pendingAmount: 0 };
  const paid = Math.min(Math.max(0, Number(saved.paidAmount) || 0), total);
  return { paidAmount: paid, pendingAmount: Math.max(0, total - paid) };
};

const resolveCementAndGgbsRates = (siteKey: string): { cementRate: number; ggbsRate: number } => {
  let cementRate = DEFAULT_CEMENT_RATE_PER_KG;
  let ggbsRate = DEFAULT_GGBS_RATE_PER_KG;

  try {
    const catalogKeys = [
      `concrete360_raw_materials_${siteKey}`,
      'concrete360_raw_materials',
    ];
    for (const k of catalogKeys) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : (parsed?.items || parsed?.materials || []);
      if (Array.isArray(list)) {
        list.forEach((m: any) => {
          const n = String(m.name || m.materialName || m.id || '').toUpperCase();
          const unit = String(m.unit || '').toUpperCase();
          const val = Number(m.ratePerKg ?? m.rate ?? m.unitRate ?? m.price) || 0;
          if (val <= 0) return;
          if (n.includes('CEMENT') || n.includes('OPC')) {
            cementRate = unit === 'BAG' || unit === 'BAGS' ? val / 50 : val;
          } else if (n.includes('GGBS') || n.includes('SLAG')) {
            ggbsRate = unit === 'BAG' || unit === 'BAGS' ? val / 50 : val;
          }
        });
      }
    }

    // Check silo inward entries for explicit unit rate per kg if available
    const inwardRaw = localStorage.getItem('concrete360_silo_inward_entries');
    if (inwardRaw) {
      const inwardList = JSON.parse(inwardRaw);
      if (Array.isArray(inwardList)) {
        for (let i = inwardList.length - 1; i >= 0; i--) {
          const entry = inwardList[i];
          const rateKg = Number(entry?.ratePerKg);
          if (rateKg > 0 && entry?.silo === 'SILO_1_CEMENT') {
            cementRate = rateKg;
            break;
          }
        }
        for (let i = inwardList.length - 1; i >= 0; i--) {
          const entry = inwardList[i];
          const rateKg = Number(entry?.ratePerKg);
          if (rateKg > 0 && entry?.silo === 'SILO_2_GGBS') {
            ggbsRate = rateKg;
            break;
          }
        }
      }
    }
  } catch {}

  return { cementRate, ggbsRate };
};

export const OwnerViewPage: React.FC = () => {
  const getActiveSiteKey = () => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        try {
          const parsed = JSON.parse(activeRaw);
          if (parsed.name || parsed.siteName || parsed.id) {
            return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
          }
        } catch {
          return extractCleanSiteName(activeRaw);
        }
      }
      const selected = sessionStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'MBBILGI';
  };

  const monthBounds = getCurrentMonthBounds();
  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [scopeMode, setScopeMode] = useState<'ALL_SITES' | 'ACTIVE_SITE'>('ALL_SITES');
  const [fromDate, setFromDate] = useState<string>(monthBounds.start);
  const [toDate, setToDate] = useState<string>(monthBounds.end);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ExpenseCategoryType>('ALL');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Add / Edit Expense Modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);
  const [expDate, setExpDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [expCategory, setExpCategory] = useState<ExpenseCategoryType>('LABOUR_PAYMENT');
  const [expTitle, setExpTitle] = useState<string>('');
  const [expAmount, setExpAmount] = useState<string>('');
  const [expMode, setExpMode] = useState<'UPI' | 'CASH' | 'BANK'>('UPI');
  const [expNotes, setExpNotes] = useState<string>('');

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => {
      setCurrentSiteKey(getActiveSiteKey());
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_trips_updated', handleSync);
    window.addEventListener('concrete360_silo_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_trips_updated', handleSync);
      window.removeEventListener('concrete360_silo_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const readExpensesForSite = (siteKey: string): OwnerExpenseItem[] => {
    try {
      const raw = localStorage.getItem(`concrete360_owner_expenses_${siteKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.map((item: any, idx: number) => ({
          id: String(item.id || `EXP-${siteKey}-${idx}`),
          date: String(item.date || ''),
          siteKey: extractCleanSiteName(item.siteKey || siteKey),
          category: (item.category as ExpenseCategoryType) || 'OTHER',
          title: String(item.title || CATEGORY_LABELS[(item.category as ExpenseCategoryType) || 'OTHER']),
          amount: Math.max(0, Number(item.amount) || 0),
          paymentMode: item.paymentMode || 'UPI',
          notes: item.notes ? String(item.notes) : '',
        }));
      }
    } catch {}
    return [];
  };

  const writeExpensesForSite = (siteKey: string, list: OwnerExpenseItem[]) => {
    const cleanSite = extractCleanSiteName(siteKey);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_owner_expenses_${cleanSite}`, JSON.stringify(list));
      } catch {}
    });
    setRefreshTick((t) => t + 1);
  };

  const summaryData = useMemo(() => {
    const allSiteKeys = new Set<string>([currentSiteKey]);
    const invoicePrefix = 'concrete360_site_invoices_';
    const haulagePrefix = 'concrete360_site_haulage_trips_';
    const expensePrefix = 'concrete360_owner_expenses_';

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (key.startsWith(invoicePrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(invoicePrefix.length)));
        } else if (key.startsWith(haulagePrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(haulagePrefix.length)));
        } else if (key.startsWith(expensePrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(expensePrefix.length)));
        }
      }
    } catch {}

    const targetSites =
      scopeMode === 'ALL_SITES'
        ? Array.from(allSiteKeys).filter(Boolean)
        : [currentSiteKey];

    let totalSaleAmount = 0;
    let totalClearedAmount = 0;
    let totalPendingAmount = 0;
    let haulageExpenseTotal = 0;
    let totalCementKg = 0;
    let totalGgbsKg = 0;
    let cementAmount = 0;
    let ggbsAmount = 0;
    const allManualExpenses: OwnerExpenseItem[] = [];

    const siteBreakdownRows: Array<{
      siteKey: string;
      sale: number;
      cleared: number;
      pending: number;
      cementAmount: number;
      ggbsAmount: number;
      expenses: number;
      profit: number;
    }> = [];

    targetSites.forEach((sKey) => {
      const { cementRate, ggbsRate } = resolveCementAndGgbsRates(sKey);

      let paymentMap: Record<string, PaymentRecord> = {};
      try {
        const pRaw = localStorage.getItem(`concrete360_site_payments_${sKey}`);
        if (pRaw) paymentMap = JSON.parse(pRaw) || {};
      } catch {}

      let customMixes: Record<string, any> = {};
      try {
        customMixes = JSON.parse(localStorage.getItem(`concrete360_mixes_${sKey}_GGBS`) || '{}') || {};
      } catch {}

      let sSale = 0;
      let sCleared = 0;
      let sPending = 0;
      let sCementKg = 0;
      let sGgbsKg = 0;
      let sHaulage = 0;

      try {
        const invRaw = localStorage.getItem(`${invoicePrefix}${sKey}`);
        const invList = invRaw ? JSON.parse(invRaw) : [];
        if (Array.isArray(invList)) {
          invList.forEach((inv: any) => {
            if (fromDate && inv.date && inv.date < fromDate) return;
            if (toDate && inv.date && inv.date > toDate) return;

            const total = Number(inv.grandTotalINR || inv.grandTotal) || 0;
            const pay = resolveInvoicePayment(total, paymentMap[inv.id]);
            sSale += total;
            sCleared += pay.paidAmount;
            sPending += pay.pendingAmount;

            const vol = Number(inv.volumeM3) || 0;
            const gradeKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
            const qaFallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'];
            const customMix = customMixes[gradeKey];

            const cementPerM3 = customMix ? Number(customMix.cementKg) : qaFallback.cementKg;
            const ggbsPerM3 = customMix ? Number(customMix.mineralAdmixtureKg) : qaFallback.mineralAdmixtureKg;

            sCementKg += vol * (Number.isFinite(cementPerM3) ? cementPerM3 : qaFallback.cementKg);
            sGgbsKg += vol * (Number.isFinite(ggbsPerM3) ? ggbsPerM3 : qaFallback.mineralAdmixtureKg);
          });
        }
      } catch {}

      try {
        const hRaw = localStorage.getItem(`${haulagePrefix}${sKey}`);
        const hList = hRaw ? JSON.parse(hRaw) : [];
        if (Array.isArray(hList)) {
          hList.forEach((trip: any) => {
            const tDate = trip.tripDate || trip.date || '';
            if (fromDate && tDate && tDate < fromDate) return;
            if (toDate && tDate && tDate > toDate) return;
            sHaulage += Number(trip.totalAmount ?? trip.rentAmount ?? trip.rent) || 0;
          });
        }
      } catch {}

      const siteExpenses = readExpensesForSite(sKey).filter((exp) => {
        if (fromDate && exp.date && exp.date < fromDate) return false;
        if (toDate && exp.date && exp.date > toDate) return false;
        return true;
      });
      allManualExpenses.push(...siteExpenses);

      const sLabour = siteExpenses
        .filter((e) => e.category === 'LABOUR_PAYMENT')
        .reduce((sum, e) => sum + e.amount, 0);
      const sDiesel = siteExpenses
        .filter((e) => e.category === 'DIESEL')
        .reduce((sum, e) => sum + e.amount, 0);
      const sManualHaulage = siteExpenses
        .filter((e) => e.category === 'HAULAGE_MATERIAL')
        .reduce((sum, e) => sum + e.amount, 0);
      const sOther = siteExpenses
        .filter(
          (e) =>
            e.category !== 'LABOUR_PAYMENT' &&
            e.category !== 'DIESEL' &&
            e.category !== 'HAULAGE_MATERIAL'
        )
        .reduce((sum, e) => sum + e.amount, 0);

      const sCementAmt = Math.round(sCementKg * cementRate);
      const sGgbsAmt = Math.round(sGgbsKg * ggbsRate);
      const sTotalExpenses = Math.round(
        sHaulage + sManualHaulage + sLabour + sDiesel + sOther + sCementAmt + sGgbsAmt
      );
      const sSaleRounded = Math.round(sSale);
      const sClearedRounded = Math.round(sCleared);
      const sPendingRounded = Math.round(sPending);

      totalSaleAmount += sSaleRounded;
      totalClearedAmount += sClearedRounded;
      totalPendingAmount += sPendingRounded;
      haulageExpenseTotal += sHaulage + sManualHaulage;
      totalCementKg += sCementKg;
      totalGgbsKg += sGgbsKg;
      cementAmount += sCementAmt;
      ggbsAmount += sGgbsAmt;

      siteBreakdownRows.push({
        siteKey: sKey,
        sale: sSaleRounded,
        cleared: sClearedRounded,
        pending: sPendingRounded,
        cementAmount: sCementAmt,
        ggbsAmount: sGgbsAmt,
        expenses: sTotalExpenses,
        profit: sSaleRounded - sTotalExpenses,
      });
    });

    const labourTotal = allManualExpenses
      .filter((e) => e.category === 'LABOUR_PAYMENT')
      .reduce((sum, e) => sum + e.amount, 0);

    const dieselTotal = allManualExpenses
      .filter((e) => e.category === 'DIESEL')
      .reduce((sum, e) => sum + e.amount, 0);

    const otherManualTotal = allManualExpenses
      .filter(
        (e) =>
          e.category !== 'LABOUR_PAYMENT' &&
          e.category !== 'DIESEL' &&
          e.category !== 'HAULAGE_MATERIAL'
      )
      .reduce((sum, e) => sum + e.amount, 0);

    const combinedHaulageExpense = Math.round(haulageExpenseTotal);
    const totalExpenses = Math.round(
      labourTotal + dieselTotal + combinedHaulageExpense + otherManualTotal + cementAmount + ggbsAmount
    );

    const saleRounded = Math.round(totalSaleAmount);
    const clearedRounded = Math.round(totalClearedAmount);
    const pendingRounded = Math.round(totalPendingAmount);
    const netProfit = saleRounded - totalExpenses;
    const netCashAfterExpenses = clearedRounded - totalExpenses;
    const profitMarginPct = saleRounded > 0 ? Number(((netProfit / saleRounded) * 100).toFixed(1)) : 0;

    const visibleExpenses = allManualExpenses
      .filter((e) => categoryFilter === 'ALL' || e.category === categoryFilter)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    return {
      totalSaleAmount: saleRounded,
      totalClearedAmount: clearedRounded,
      totalPendingAmount: pendingRounded,
      totalExpenses,
      labourTotal: Math.round(labourTotal),
      dieselTotal: Math.round(dieselTotal),
      combinedHaulageExpense,
      otherManualTotal: Math.round(otherManualTotal),
      cementKg: Math.round(totalCementKg),
      ggbsKg: Math.round(totalGgbsKg),
      cementAmount,
      ggbsAmount,
      netProfit,
      netCashAfterExpenses,
      profitMarginPct,
      visibleExpenses,
      siteBreakdownRows,
    };
  }, [currentSiteKey, scopeMode, fromDate, toDate, categoryFilter, refreshTick]);

  const openAddModal = (presetCategory: ExpenseCategoryType = 'LABOUR_PAYMENT') => {
    setEditingExpenseId(null);
    setExpDate(new Date().toISOString().split('T')[0]);
    setExpCategory(presetCategory);
    setExpTitle('');
    setExpAmount('');
    setExpMode('UPI');
    setExpNotes('');
    setIsModalOpen(true);
  };

  const openEditModal = (item: OwnerExpenseItem) => {
    setEditingExpenseId(item.id);
    setExpDate(item.date || new Date().toISOString().split('T')[0]);
    setExpCategory(item.category);
    setExpTitle(item.title);
    setExpAmount(String(item.amount));
    setExpMode(item.paymentMode || 'UPI');
    setExpNotes(item.notes || '');
    setIsModalOpen(true);
  };

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(expAmount);
    if (!numericAmt || numericAmt <= 0) return;

    const targetSite = currentSiteKey;
    const currentList = readExpensesForSite(targetSite);

    const record: OwnerExpenseItem = {
      id: editingExpenseId || `EXP-${Date.now()}`,
      date: expDate,
      siteKey: targetSite,
      category: expCategory,
      title: expTitle.trim() || CATEGORY_LABELS[expCategory],
      amount: Math.round(numericAmt),
      paymentMode: expMode,
      notes: expNotes.trim(),
    };

    const nextList = editingExpenseId
      ? currentList.map((row) => (row.id === editingExpenseId ? record : row))
      : [record, ...currentList];

    writeExpensesForSite(targetSite, nextList);
    setIsModalOpen(false);
  };

  const handleDeleteExpense = (item: OwnerExpenseItem) => {
    if (!window.confirm(`Delete "${item.title}" (₹${item.amount.toLocaleString('en-IN')})?`)) {
      return;
    }
    const targetSite = extractCleanSiteName(item.siteKey || currentSiteKey);
    const currentList = readExpensesForSite(targetSite);
    const nextList = currentList.filter((row) => row.id !== item.id);
    writeExpensesForSite(targetSite, nextList);
  };

  const handlePrintOwnerReport = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const rowsHtml = summaryData.visibleExpenses
      .map(
        (exp, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${formatDateDMY(exp.date)}</td>
            <td>${exp.siteKey}</td>
            <td>${CATEGORY_LABELS[exp.category]}</td>
            <td><strong>${exp.title}</strong>${exp.notes ? `<br/><span style="color:#64748b;font-size:8.5px;">${exp.notes}</span>` : ''}</td>
            <td>${exp.paymentMode || 'UPI'}</td>
            <td class="right"><strong>₹${exp.amount.toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Owner Dashboard Statement - BILGI BUILDCON RMC</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; line-height: 1.4; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; }
            .header h1 { margin: 0; font-size: 17px; font-weight: 900; }
            .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
            .kpi-box { border: 1px solid #cbd5e1; padding: 8px; border-radius: 6px; background: #f8fafc; }
            .kpi-label { font-size: 8px; text-transform: uppercase; color: #475569; font-weight: bold; }
            .kpi-val { font-size: 13px; font-weight: 900; margin-top: 3px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th { background: #0f172a; color: #fff; padding: 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            .right { text-align: right; }
            .summary-foot { margin-top: 12px; border-top: 2px solid #0f172a; padding-top: 8px; display: flex; justify-content: flex-end; gap: 14px; font-weight: 800; font-size: 10px; flex-wrap: wrap; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>BILGI BUILDCON RMC — OWNER DASHBOARD</h1>
              <div style="color:#475569;">Scope: ${scopeMode === 'ALL_SITES' ? 'All Sites' : currentSiteKey}</div>
            </div>
            <div style="text-align:right;">
              Date: <strong>${formatDateDMY(new Date().toISOString().split('T')[0])}</strong>
            </div>
          </div>

          <div class="kpi-grid">
            <div class="kpi-box">
              <div class="kpi-label">Total Sale Amount</div>
              <div class="kpi-val">₹${summaryData.totalSaleAmount.toLocaleString('en-IN')}</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">Cleared Amount</div>
              <div class="kpi-val">₹${summaryData.totalClearedAmount.toLocaleString('en-IN')}</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">Amount Pending</div>
              <div class="kpi-val">₹${summaryData.totalPendingAmount.toLocaleString('en-IN')}</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-label">Total Expenses</div>
              <div class="kpi-val">₹${summaryData.totalExpenses.toLocaleString('en-IN')}</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Site</th>
                <th>Category</th>
                <th>Description</th>
                <th>Mode</th>
                <th class="right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || '<tr><td colspan="7" style="text-align:center;padding:14px;">No recorded expenses in selected filter.</td></tr>'}
            </tbody>
          </table>

          <div class="summary-foot">
            <span>Cement: ₹${summaryData.cementAmount.toLocaleString('en-IN')} (${(summaryData.cementKg / 1000).toFixed(2)} MT)</span>
            <span>GGBS: ₹${summaryData.ggbsAmount.toLocaleString('en-IN')} (${(summaryData.ggbsKg / 1000).toFixed(2)} MT)</span>
            <span>Labour: ₹${summaryData.labourTotal.toLocaleString('en-IN')}</span>
            <span>Diesel: ₹${summaryData.dieselTotal.toLocaleString('en-IN')}</span>
            <span>Net Profit: ₹${summaryData.netProfit.toLocaleString('en-IN')}</span>
          </div>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header Banner */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1">
            <Crown className="w-3 h-3" />
            <span>OWNER DASHBOARD ({scopeMode === 'ALL_SITES' ? 'ALL SITES OVERALL' : currentSiteKey})</span>
          </span>
          <h2 className="text-2xl font-black text-white mt-1.5">Owner Overview — All Sites, Cement, GGBS & Profit</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Consolidated sales, collections, cement & GGBS cost, labour/diesel expenses, and net profit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openAddModal('LABOUR_PAYMENT')}
            className="px-3.5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-blue-600/25 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
          >
            <Users className="w-4 h-4" />
            <span>+ Add Labour</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal('DIESEL')}
            className="px-3.5 py-2.5 bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-amber-600/25 flex items-center gap-1.5 cursor-pointer transition active:scale-95"
          >
            <Fuel className="w-4 h-4" />
            <span>+ Add Diesel / Expense</span>
          </button>

          <button
            type="button"
            onClick={handlePrintOwnerReport}
            className="px-3.5 py-2.5 bg-[#121d2f] hover:bg-[#1a2847] border border-[#1E293B] text-slate-200 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer transition"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Dashboard KPI Grid: Sale, Cleared, Pending, Expenses, Cement & GGBS, Profit */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
              Total Sale Amount
            </span>
            <IndianRupee className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-xl font-black text-white mt-2">
            ₹{summaryData.totalSaleAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1">
            {scopeMode === 'ALL_SITES' ? `${summaryData.siteBreakdownRows.length} sites total` : `Site: ${currentSiteKey}`}
          </p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Cleared Amount
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-black text-emerald-400 mt-2">
            ₹{summaryData.totalClearedAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1">
            Received / cleared
          </p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              Amount Pending
            </span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-black text-amber-400 mt-2">
            ₹{summaryData.totalPendingAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1">
            Balance due
          </p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
              Total Expenses
            </span>
            <Receipt className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-xl font-black text-rose-400 mt-2">
            ₹{summaryData.totalExpenses.toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1">
            Cement, GGBS, labour & trips
          </p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400">
              Cement & GGBS Amt
            </span>
            <Layers className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-xl font-black text-cyan-300 mt-2">
            ₹{(summaryData.cementAmount + summaryData.ggbsAmount).toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1 truncate">
            Cem: ₹{summaryData.cementAmount.toLocaleString('en-IN')} • GGBS: ₹{summaryData.ggbsAmount.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-5 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Net Profit
            </span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className={`text-xl font-black mt-2 ${summaryData.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {summaryData.netProfit < 0 ? '-' : ''}₹{Math.abs(summaryData.netProfit).toLocaleString('en-IN')}
          </div>
          <p className="text-[10px] text-slate-400 font-sans mt-1">
            {summaryData.profitMarginPct}% margin on sale
          </p>
        </div>
      </div>

      {/* Detailed Material & Expense Breakdown Strip */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-4 font-mono text-xs flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-slate-400">
            Cement: <strong className="text-cyan-300">₹{summaryData.cementAmount.toLocaleString('en-IN')}</strong> ({(summaryData.cementKg / 1000).toFixed(2)} MT)
          </span>
          <span className="text-slate-400">
            GGBS: <strong className="text-purple-300">₹{summaryData.ggbsAmount.toLocaleString('en-IN')}</strong> ({(summaryData.ggbsKg / 1000).toFixed(2)} MT)
          </span>
          <span className="text-slate-400">
            Labour: <strong className="text-blue-300">₹{summaryData.labourTotal.toLocaleString('en-IN')}</strong>
          </span>
          <span className="text-slate-400">
            Diesel: <strong className="text-amber-300">₹{summaryData.dieselTotal.toLocaleString('en-IN')}</strong>
          </span>
          <span className="text-slate-400">
            Haulage: <strong className="text-rose-300">₹{summaryData.combinedHaulageExpense.toLocaleString('en-IN')}</strong>
          </span>
          <span className="text-slate-400">
            Other: <strong className="text-slate-200">₹{summaryData.otherManualTotal.toLocaleString('en-IN')}</strong>
          </span>
        </div>

        <div className="text-slate-300">
          Cash Surplus (Cleared - Exp):{' '}
          <strong className={summaryData.netCashAfterExpenses >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {summaryData.netCashAfterExpenses < 0 ? '-' : ''}₹{Math.abs(summaryData.netCashAfterExpenses).toLocaleString('en-IN')}
          </strong>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col lg:flex-row lg:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setScopeMode('ALL_SITES')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                scopeMode === 'ALL_SITES'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              All Sites
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('ACTIVE_SITE')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                scopeMode === 'ACTIVE_SITE'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {currentSiteKey}
            </button>
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | ExpenseCategoryType)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none cursor-pointer text-xs"
          >
            <option value="ALL">All Expense Categories</option>
            <option value="LABOUR_PAYMENT">Labour Payment</option>
            <option value="DIESEL">Diesel</option>
            <option value="HAULAGE_MATERIAL">Haulage / Material</option>
            <option value="MAINTENANCE">Maintenance</option>
            <option value="OTHER">Other Expense</option>
          </select>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <span className="text-slate-400 text-[10px] font-bold uppercase">From:</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="bg-transparent text-white outline-none cursor-pointer text-xs"
            />
          </div>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <span className="text-slate-400 text-[10px] font-bold uppercase">To:</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="bg-transparent text-white outline-none cursor-pointer text-xs"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              const b = getCurrentMonthBounds();
              setFromDate(b.start);
              setToDate(b.end);
              setCategoryFilter('ALL');
            }}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openAddModal('OTHER')}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add Expense</span>
        </button>
      </div>

      {/* All Sites Profit & Material Breakdown Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-cyan-400" />
            <span>Site-Wise Sales, Cement & GGBS Cost, Expenses & Profit</span>
          </span>
          <span className="text-[11px] text-slate-400">
            {summaryData.siteBreakdownRows.length} Site(s)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Site</th>
                <th className="py-3.5 px-5 text-right">Sale Amount</th>
                <th className="py-3.5 px-5 text-right">Cleared</th>
                <th className="py-3.5 px-5 text-right">Pending</th>
                <th className="py-3.5 px-5 text-right">Cement Amt</th>
                <th className="py-3.5 px-5 text-right">GGBS Amt</th>
                <th className="py-3.5 px-5 text-right">Total Expenses</th>
                <th className="py-3.5 px-5 text-right">Net Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {summaryData.siteBreakdownRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500 font-sans">
                    No site records found.
                  </td>
                </tr>
              ) : (
                summaryData.siteBreakdownRows.map((row) => (
                  <tr key={row.siteKey} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-3.5 px-5 font-sans font-bold text-cyan-300">{row.siteKey}</td>
                    <td className="py-3.5 px-5 text-right font-bold text-white">
                      ₹{row.sale.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right font-bold text-emerald-400">
                      ₹{row.cleared.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right font-bold text-amber-400">
                      ₹{row.pending.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right text-cyan-300">
                      ₹{row.cementAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right text-purple-300">
                      ₹{row.ggbsAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right font-bold text-rose-400">
                      ₹{row.expenses.toLocaleString('en-IN')}
                    </td>
                    <td className={`py-3.5 px-5 text-right font-black ${row.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {row.profit < 0 ? '-' : ''}₹{Math.abs(row.profit).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recorded Expenses Table (Labour, Diesel & Other Expenses) */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Wrench className="w-4 h-4 text-rose-400" />
            <span>Labour Payments, Diesel & Other Expenses</span>
          </span>
          <span className="text-[11px] text-slate-400">
            {summaryData.visibleExpenses.length} Entry(ies)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-5">Site</th>
                <th className="py-3.5 px-5">Category</th>
                <th className="py-3.5 px-5">Description / Notes</th>
                <th className="py-3.5 px-5">Mode</th>
                <th className="py-3.5 px-5 text-right">Amount (₹)</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {summaryData.visibleExpenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 font-sans">
                    No labour payment, diesel, or other expense entries in this filter. Click “+ Add Labour” or “+ Add Diesel / Expense” to add one.
                  </td>
                </tr>
              ) : (
                summaryData.visibleExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-3.5 px-5 text-slate-300 font-bold">{formatDateDMY(exp.date)}</td>
                    <td className="py-3.5 px-5 text-cyan-300 font-bold">{exp.siteKey}</td>
                    <td className="py-3.5 px-5">
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                          exp.category === 'LABOUR_PAYMENT'
                            ? 'bg-blue-500/10 text-blue-300 border-blue-500/30'
                            : exp.category === 'DIESEL'
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                              : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {CATEGORY_LABELS[exp.category]}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 font-sans">
                      <div className="font-bold text-white">{exp.title}</div>
                      {exp.notes && <div className="text-[11px] text-slate-400">{exp.notes}</div>}
                    </td>
                    <td className="py-3.5 px-5 text-slate-400">{exp.paymentMode || 'UPI'}</td>
                    <td className="py-3.5 px-5 text-right font-extrabold text-rose-400">
                      ₹{exp.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                          title="Edit Expense"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                          title="Delete Expense"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Expense Modal */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-md overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div>
                <h3 className="text-white font-bold text-base">
                  {editingExpenseId ? 'Edit Expense' : `Add Expense (${currentSiteKey})`}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  Labour payment, diesel, or other site expense
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Category *</label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategoryType)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-amber-300 font-bold outline-none focus:border-cyan-500"
                  >
                    <option value="LABOUR_PAYMENT">Labour Payment</option>
                    <option value="DIESEL">Diesel</option>
                    <option value="HAULAGE_MATERIAL">Haulage / Material</option>
                    <option value="MAINTENANCE">Maintenance</option>
                    <option value="OTHER">Other Expense</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 font-bold mb-1">Title / Worker / Expense Name *</label>
                <input
                  type="text"
                  required
                  placeholder={
                    expCategory === 'LABOUR_PAYMENT'
                      ? 'e.g. Weekly labour wages / operator advance'
                      : expCategory === 'DIESEL'
                        ? 'e.g. TM / pump diesel filling'
                        : 'e.g. Spare parts / site expense'
                  }
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3.5 py-2 text-white outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    placeholder="0"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3.5 py-2 text-rose-400 font-mono font-bold outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Payment Mode</label>
                  <select
                    value={expMode}
                    onChange={(e) => setExpMode(e.target.value as 'UPI' | 'CASH' | 'BANK')}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="BANK">Bank Transfer</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 font-bold mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  placeholder="Any remarks..."
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3.5 py-2 text-white outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#1e293b]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-white font-bold bg-emerald-600 hover:bg-emerald-500 cursor-pointer transition"
                >
                  {editingExpenseId ? 'Update Expense' : 'Save Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default OwnerViewPage;
