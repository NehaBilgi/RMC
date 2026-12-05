import React, { useState, useEffect, useMemo } from 'react';
import {
  Crown,
  IndianRupee,
  CheckCircle2,
  Clock,
  Receipt,
  Trash2,
  Edit2,
  RotateCcw,
  Printer,
  X,
  TrendingUp,
  TrendingDown,
  Fuel,
  Users,
  Wrench,
  Layers,
  Building2,
  CalendarRange,
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import { supabase } from '../../lib/supabase';
import { BILGI_QA_REV2_GGBS } from './MixDesignModule';

export type ExpenseCategoryType =
  | 'LABOUR_PAYMENT'
  | 'DIESEL'
  | 'HAULAGE_MATERIAL'
  | 'MAINTENANCE'
  | 'OTHER';

export type PnlBreakdownMode = 'PER_SITE' | 'MONTH_WISE' | 'WEEK_WISE' | 'YEAR_WISE';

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

interface PnlBreakdownRow {
  key: string;
  label: string;
  subLabel?: string;
  sale: number;
  cleared: number;
  pending: number;
  cementAmount: number;
  ggbsAmount: number;
  expenses: number;
  pnl: number;
  canClearStale?: boolean;
  siteKeyForClear?: string;
}

const CATEGORY_LABELS: Record<ExpenseCategoryType, string> = {
  LABOUR_PAYMENT: 'Labour Payment',
  DIESEL: 'Diesel',
  HAULAGE_MATERIAL: 'Haulage / Material',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other Expense',
};

const BREAKDOWN_LABELS: Record<PnlBreakdownMode, string> = {
  PER_SITE: 'Per Site',
  MONTH_WISE: 'Month-Wise',
  WEEK_WISE: 'Week-Wise',
  YEAR_WISE: 'Year-Wise',
};

const DEFAULT_CEMENT_RATE_PER_KG = 6.8;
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

const parseDateParts = (dateStr?: string): { year: number; month: number; day: number; ms: number } | null => {
  if (!dateStr) return null;
  const clean = String(dateStr).trim();

  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const ms = new Date(y, m - 1, d).getTime();
    return Number.isNaN(ms) ? null : { year: y, month: m, day: d, ms };
  }

  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    const ms = new Date(y, m - 1, d).getTime();
    return Number.isNaN(ms) ? null : { year: y, month: m, day: d, ms };
  }

  const parsed = Date.parse(clean);
  if (Number.isNaN(parsed)) return null;
  const dt = new Date(parsed);
  return {
    year: dt.getFullYear(),
    month: dt.getMonth() + 1,
    day: dt.getDate(),
    ms: dt.getTime(),
  };
};

const parseComparableDate = (dateStr?: string): number => {
  return parseDateParts(dateStr)?.ms || 0;
};

const getWeekBucket = (dateStr?: string): { key: string; label: string; sortKey: number } => {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    return { key: 'UNSCHEDULED', label: 'Unscheduled', sortKey: 0 };
  }
  const weekNum = Math.min(5, Math.max(1, Math.ceil(parts.day / 7)));
  const monthShort = new Date(parts.year, parts.month - 1, 1).toLocaleString('en-IN', {
    month: 'short',
  });
  const startDay = (weekNum - 1) * 7 + 1;
  const endDay = Math.min(new Date(parts.year, parts.month, 0).getDate(), weekNum * 7);
  return {
    key: `${parts.year}-${String(parts.month).padStart(2, '0')}-W${weekNum}`,
    label: `Week ${weekNum} (${monthShort} ${startDay}–${endDay}, ${parts.year})`,
    sortKey: parts.year * 10000 + parts.month * 100 + weekNum,
  };
};

const getMonthBucket = (dateStr?: string): { key: string; label: string; sortKey: number } => {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    return { key: 'UNSCHEDULED', label: 'Unscheduled', sortKey: 0 };
  }
  const monthName = new Date(parts.year, parts.month - 1, 1).toLocaleString('en-IN', {
    month: 'long',
  });
  return {
    key: `${parts.year}-${String(parts.month).padStart(2, '0')}`,
    label: `${monthName} ${parts.year}`,
    sortKey: parts.year * 100 + parts.month,
  };
};

const getYearBucket = (dateStr?: string): { key: string; label: string; sortKey: number } => {
  const parts = parseDateParts(dateStr);
  if (!parts) {
    return { key: 'UNSCHEDULED', label: 'Unscheduled', sortKey: 0 };
  }
  return {
    key: String(parts.year),
    label: `FY / Year ${parts.year}`,
    sortKey: parts.year,
  };
};

const isWithinDateFilter = (dateStr: string | undefined, fromStr: string, toStr: string): boolean => {
  if (!fromStr && !toStr) return true;
  const itemMs = parseComparableDate(dateStr);
  if (!itemMs) return true;
  if (fromStr) {
    const fromMs = parseComparableDate(fromStr);
    if (fromMs && itemMs < fromMs) return false;
  }
  if (toStr) {
    const toMs = parseComparableDate(toStr);
    if (toMs && itemMs > toMs) return false;
  }
  return true;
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

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [scopeMode, setScopeMode] = useState<'ALL_SITES' | 'ACTIVE_SITE'>('ALL_SITES');
  const [breakdownMode, setBreakdownMode] = useState<PnlBreakdownMode>('PER_SITE');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [showAllSitesEvenZero, setShowAllSitesEvenZero] = useState<boolean>(false);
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

  const handleClearSiteExpenses = async (siteKey: string) => {
    const cleanSite = extractCleanSiteName(siteKey);
    if (!window.confirm(`Clear all haulage & manual expenses for "${cleanSite}"?`)) return;

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.removeItem(`concrete360_owner_expenses_${cleanSite}`);
        localStorage.removeItem(`concrete360_site_haulage_trips_${cleanSite}`);
      } catch {}
    });

    if (supabase) {
      try {
        await (supabase as any).from('haulage_trips').delete().eq('site_name', cleanSite);
      } catch {}
    }

    window.dispatchEvent(new CustomEvent('concrete360_trips_updated', { detail: { siteKey: cleanSite } }));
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

    const siteBreakdownRows: PnlBreakdownRow[] = [];
    const timeBuckets = new Map<
      string,
      PnlBreakdownRow & { sortKey: number }
    >();

    const addToTimeBucket = (
      dateStr: string | undefined,
      delta: {
        sale?: number;
        cleared?: number;
        pending?: number;
        cementAmount?: number;
        ggbsAmount?: number;
        expenses?: number;
      }
    ) => {
      if (breakdownMode === 'PER_SITE') return;
      const bucket =
        breakdownMode === 'MONTH_WISE'
          ? getMonthBucket(dateStr)
          : breakdownMode === 'WEEK_WISE'
            ? getWeekBucket(dateStr)
            : getYearBucket(dateStr);

      const existing = timeBuckets.get(bucket.key) || {
        key: bucket.key,
        label: bucket.label,
        sortKey: bucket.sortKey,
        sale: 0,
        cleared: 0,
        pending: 0,
        cementAmount: 0,
        ggbsAmount: 0,
        expenses: 0,
        pnl: 0,
      };

      existing.sale += Math.round(delta.sale || 0);
      existing.cleared += Math.round(delta.cleared || 0);
      existing.pending += Math.round(delta.pending || 0);
      existing.cementAmount += Math.round(delta.cementAmount || 0);
      existing.ggbsAmount += Math.round(delta.ggbsAmount || 0);
      existing.expenses += Math.round(delta.expenses || 0);
      existing.pnl = existing.sale - existing.expenses;

      timeBuckets.set(bucket.key, existing);
    };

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
            if (!isWithinDateFilter(inv.date, fromDate, toDate)) return;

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

            const invCementKg = vol * (Number.isFinite(cementPerM3) ? cementPerM3 : qaFallback.cementKg);
            const invGgbsKg = vol * (Number.isFinite(ggbsPerM3) ? ggbsPerM3 : qaFallback.mineralAdmixtureKg);
            const invCementAmt = Math.round(invCementKg * cementRate);
            const invGgbsAmt = Math.round(invGgbsKg * ggbsRate);

            sCementKg += invCementKg;
            sGgbsKg += invGgbsKg;

            addToTimeBucket(inv.date, {
              sale: total,
              cleared: pay.paidAmount,
              pending: pay.pendingAmount,
              cementAmount: invCementAmt,
              ggbsAmount: invGgbsAmt,
              expenses: invCementAmt + invGgbsAmt,
            });
          });
        }
      } catch {}

      try {
        const hRaw = localStorage.getItem(`${haulagePrefix}${sKey}`);
        const hList = hRaw ? JSON.parse(hRaw) : [];
        if (Array.isArray(hList)) {
          hList.forEach((trip: any) => {
            const tDate = trip.tripDate || trip.date || '';
            if (!isWithinDateFilter(tDate, fromDate, toDate)) return;
            const hAmt = Number(trip.totalAmount ?? trip.rentAmount ?? trip.rent) || 0;
            sHaulage += hAmt;

            addToTimeBucket(tDate, {
              expenses: hAmt,
            });
          });
        }
      } catch {}

      const siteExpenses = readExpensesForSite(sKey).filter((exp) =>
        isWithinDateFilter(exp.date, fromDate, toDate)
      );
      allManualExpenses.push(...siteExpenses);

      siteExpenses.forEach((exp) => {
        addToTimeBucket(exp.date, {
          expenses: exp.amount,
        });
      });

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
        key: sKey,
        label: sKey,
        sale: sSaleRounded,
        cleared: sClearedRounded,
        pending: sPendingRounded,
        cementAmount: sCementAmt,
        ggbsAmount: sGgbsAmt,
        expenses: sTotalExpenses,
        pnl: sSaleRounded - sTotalExpenses,
        canClearStale: sTotalExpenses > 0 && sSaleRounded === 0 && sCementAmt === 0 && sGgbsAmt === 0,
        siteKeyForClear: sKey,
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
    const profitMarginPct = saleRounded > 0 ? Number(((netProfit / saleRounded) * 100).toFixed(1)) : 0;

    const visibleRows: PnlBreakdownRow[] =
      breakdownMode === 'PER_SITE'
        ? showAllSitesEvenZero
          ? siteBreakdownRows
          : siteBreakdownRows.filter(
              (r) =>
                r.key === currentSiteKey ||
                r.sale > 0 ||
                r.cleared > 0 ||
                r.pending > 0 ||
                r.expenses > 0
            )
        : Array.from(timeBuckets.values())
            .sort((a, b) => b.sortKey - a.sortKey)
            .map(({ sortKey: _sk, ...rest }) => rest);

    const visibleExpenses = [...allManualExpenses].sort((a, b) =>
      parseComparableDate(b.date) - parseComparableDate(a.date)
    );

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
      profitMarginPct,
      visibleRows,
      visibleExpenses,
    };
  }, [currentSiteKey, scopeMode, breakdownMode, fromDate, toDate, showAllSitesEvenZero, refreshTick]);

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

    const rowsHtml = summaryData.visibleRows
      .map(
        (r, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${r.label}</strong></td>
            <td class="right">₹${r.sale.toLocaleString('en-IN')}</td>
            <td class="right">₹${r.cleared.toLocaleString('en-IN')}</td>
            <td class="right">₹${r.pending.toLocaleString('en-IN')}</td>
            <td class="right">₹${r.cementAmount.toLocaleString('en-IN')}</td>
            <td class="right">₹${r.ggbsAmount.toLocaleString('en-IN')}</td>
            <td class="right">₹${r.expenses.toLocaleString('en-IN')}</td>
            <td>${r.pnl >= 0 ? 'PROFIT' : 'LOSS'}</td>
            <td class="right"><strong>${r.pnl < 0 ? '-' : ''}₹${Math.abs(r.pnl).toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Owner P&L (${BREAKDOWN_LABELS[breakdownMode]}) - BILGI BUILDCON RMC</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; }
            h1 { margin: 0; font-size: 17px; font-weight: 900; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            th { background: #0f172a; color: #fff; padding: 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            .right { text-align: right; }
          </style>
        </head>
        <body>
          <h1>BILGI BUILDCON RMC — OWNER P&L (${BREAKDOWN_LABELS[breakdownMode].toUpperCase()})</h1>
          <div>Sale: ₹${summaryData.totalSaleAmount.toLocaleString('en-IN')} | Cleared: ₹${summaryData.totalClearedAmount.toLocaleString('en-IN')} | Pending: ₹${summaryData.totalPendingAmount.toLocaleString('en-IN')} | Expenses: ₹${summaryData.totalExpenses.toLocaleString('en-IN')} | Net ${summaryData.netProfit >= 0 ? 'Profit' : 'Loss'}: ${summaryData.netProfit < 0 ? '-' : ''}₹${Math.abs(summaryData.netProfit).toLocaleString('en-IN')}</div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>${BREAKDOWN_LABELS[breakdownMode]}</th>
                <th class="right">Sale</th>
                <th class="right">Cleared</th>
                <th class="right">Pending</th>
                <th class="right">Cement</th>
                <th class="right">GGBS</th>
                <th class="right">Expenses</th>
                <th>P&L</th>
                <th class="right">Amount</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const isOverallProfit = summaryData.netProfit >= 0;

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Card (Dashboard Style) */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <Crown className="w-3 h-3" />
              <span>{scopeMode === 'ALL_SITES' ? 'All Sites Overall' : currentSiteKey}</span>
            </span>
            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border inline-flex items-center gap-1 ${
                isOverallProfit
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
              }`}
            >
              {isOverallProfit ? (
                <TrendingUp className="w-3 h-3" />
              ) : (
                <TrendingDown className="w-3 h-3" />
              )}
              <span>
                {isOverallProfit ? 'Profit' : 'Loss'}: {summaryData.netProfit < 0 ? '-' : ''}₹
                {Math.abs(summaryData.netProfit).toLocaleString('en-IN')}
              </span>
            </span>
          </div>
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">Owner Profit & Loss Dashboard</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Total sales, cleared and pending payments, cement & GGBS cost, expenses, and site/week/month/year P&L.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openAddModal('LABOUR_PAYMENT')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-blue-600/30 transition cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>+ Labour</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal('DIESEL')}
            className="px-4 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Fuel className="w-4 h-4 text-amber-400" />
            <span>+ Diesel / Expense</span>
          </button>

          <button
            type="button"
            onClick={handlePrintOwnerReport}
            className="px-3.5 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-slate-200 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Main 4 KPI Cards (Dashboard Style) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Total Sale Amount
            </span>
            <IndianRupee className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-black text-blue-400 mt-2">
            ₹{summaryData.totalSaleAmount.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            {scopeMode === 'ALL_SITES' ? 'All Sites Billed Total' : `Site: ${currentSiteKey}`}
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Cleared Amount
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            ₹{summaryData.totalClearedAmount.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Received / Cleared Payments
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Amount Pending
            </span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            ₹{summaryData.totalPendingAmount.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Balance Due
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Total Expenses
            </span>
            <Receipt className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            ₹{summaryData.totalExpenses.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Cement, GGBS, Labour & Trips
          </span>
        </div>
      </div>

      {/* Inline Profit & Loss Mode Bar (Per Site / Month-Wise / Week-Wise / Year-Wise) */}
      <div className="bg-[#0b1322] border border-[#1b273d] px-4 py-3 rounded-2xl shadow-xl font-mono text-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] uppercase font-bold text-slate-400 mr-1">
            P&L View:
          </span>
          {(Object.keys(BREAKDOWN_LABELS) as PnlBreakdownMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setBreakdownMode(mode)}
              className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer transition ${
                breakdownMode === mode
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'bg-[#070d1a] text-slate-300 hover:text-white border border-[#1b273d]'
              }`}
            >
              {BREAKDOWN_LABELS[mode]}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summaryData.visibleRows.slice(0, 3).map((row) => (
            <span
              key={row.key}
              className="px-2.5 py-1 rounded-xl bg-[#070d1a] border border-[#1b273d] text-[11px]"
            >
              <strong className="text-cyan-300">{row.label}:</strong>{' '}
              <span className={row.pnl >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {row.pnl >= 0 ? 'Profit ' : 'Loss '}
                {row.pnl < 0 ? '-' : ''}₹{Math.abs(row.pnl).toLocaleString('en-IN')}
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Bottom Two Dashboard Panels: Cement, GGBS & Profit/Loss + Expenses */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl space-y-3">
          <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-8 h-8 rounded-xl border flex items-center justify-center ${
                  isOverallProfit
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-400'
                }`}
              >
                {isOverallProfit ? (
                  <TrendingUp className="w-4 h-4" />
                ) : (
                  <TrendingDown className="w-4 h-4" />
                )}
              </div>
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Cement, GGBS & Net {isOverallProfit ? 'Profit' : 'Loss'}
                </h3>
                <p className="text-[11px] text-slate-400 font-sans">
                  Material cost & profit/loss summary
                </p>
              </div>
            </div>
            <span className={`text-sm font-black ${isOverallProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
              {summaryData.netProfit < 0 ? '-' : ''}₹{Math.abs(summaryData.netProfit).toLocaleString('en-IN')}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl">
              <span className="text-[10px] text-cyan-400 uppercase block font-bold">Cement Amount</span>
              <strong className="text-base text-white block mt-0.5">
                ₹{summaryData.cementAmount.toLocaleString('en-IN')}
              </strong>
              <span className="text-[10px] text-slate-500">{(summaryData.cementKg / 1000).toFixed(2)} MT</span>
            </div>
            <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl">
              <span className="text-[10px] text-purple-400 uppercase block font-bold">GGBS Amount</span>
              <strong className="text-base text-cyan-300 block mt-0.5">
                ₹{summaryData.ggbsAmount.toLocaleString('en-IN')}
              </strong>
              <span className="text-[10px] text-slate-500">{(summaryData.ggbsKg / 1000).toFixed(2)} MT</span>
            </div>
          </div>

          <div className="flex items-center justify-between bg-[#070d1a] border border-[#1b273d] px-4 py-3 rounded-2xl text-xs">
            <span className="text-slate-400">
              Net {isOverallProfit ? 'Profit' : 'Loss'} ({summaryData.profitMarginPct}% Margin):
            </span>
            <strong className={isOverallProfit ? 'text-emerald-400' : 'text-rose-400'}>
              {summaryData.netProfit < 0 ? '-' : ''}₹{Math.abs(summaryData.netProfit).toLocaleString('en-IN')}
            </strong>
          </div>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl space-y-3">
          <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Labour, Diesel & Haulage
                </h3>
                <p className="text-[11px] text-slate-400 font-sans">
                  Operating expense breakdown
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openAddModal('OTHER')}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold rounded-xl cursor-pointer transition"
            >
              + Add Expense
            </button>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
              <span className="text-slate-300 font-bold">Labour Payment</span>
              <strong className="text-cyan-300">₹{summaryData.labourTotal.toLocaleString('en-IN')}</strong>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
              <span className="text-slate-300 font-bold">Diesel</span>
              <strong className="text-amber-300">₹{summaryData.dieselTotal.toLocaleString('en-IN')}</strong>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
              <span className="text-slate-300 font-bold">Haulage / Other</span>
              <strong className="text-rose-400">
                ₹{(summaryData.combinedHaulageExpense + summaryData.otherManualTotal).toLocaleString('en-IN')}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Breakdown Mode & Filter Strip */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-wrap items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
            <span className="px-2 text-[10px] text-slate-400 uppercase font-bold hidden sm:inline-flex items-center gap-1">
              <CalendarRange className="w-3.5 h-3.5 text-cyan-400" />
              <span>View:</span>
            </span>
            {(Object.keys(BREAKDOWN_LABELS) as PnlBreakdownMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBreakdownMode(mode)}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                  breakdownMode === mode
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {BREAKDOWN_LABELS[mode]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setScopeMode('ALL_SITES')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                scopeMode === 'ALL_SITES' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All Sites
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('ACTIVE_SITE')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                scopeMode === 'ACTIVE_SITE' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {currentSiteKey}
            </button>
          </div>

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

          {breakdownMode === 'PER_SITE' && (
            <button
              type="button"
              onClick={() => setShowAllSitesEvenZero((v) => !v)}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer"
            >
              {showAllSitesEvenZero ? 'Active Sites Only' : 'Show All Sites'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
              setShowAllSitesEvenZero(false);
            }}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>All Dates</span>
          </button>
        </div>

        <div className="text-slate-400">
          Showing <strong className="text-white">{summaryData.visibleRows.length}</strong>{' '}
          {breakdownMode === 'PER_SITE' ? 'site(s)' : 'period(s)'}
        </div>
      </div>

      {/* Profit & Loss Table (Per Site / Month-Wise / Week-Wise / Year-Wise) */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-cyan-400" />
            <span>
              {BREAKDOWN_LABELS[breakdownMode]} Profit & Loss Statement (
              {scopeMode === 'ALL_SITES' ? 'All Sites' : currentSiteKey})
            </span>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">{BREAKDOWN_LABELS[breakdownMode]}</th>
                <th className="py-3.5 px-5 text-right">Sale Amount</th>
                <th className="py-3.5 px-5 text-right">Cleared</th>
                <th className="py-3.5 px-5 text-right">Pending</th>
                <th className="py-3.5 px-5 text-right">Cement Amt</th>
                <th className="py-3.5 px-5 text-right">GGBS Amt</th>
                <th className="py-3.5 px-5 text-right">Expenses</th>
                <th className="py-3.5 px-5 text-center">P&L</th>
                <th className="py-3.5 px-5 text-right">Net Profit / Loss</th>
                {breakdownMode === 'PER_SITE' && <th className="py-3.5 px-4 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {summaryData.visibleRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={breakdownMode === 'PER_SITE' ? 10 : 9}
                    className="py-10 text-center text-slate-500 font-sans"
                  >
                    No records found for this filter.
                  </td>
                </tr>
              ) : (
                summaryData.visibleRows.map((row) => {
                  const rowIsProfit = row.pnl >= 0;
                  return (
                    <tr key={row.key} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-3.5 px-5 font-sans font-bold text-cyan-300">{row.label}</td>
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
                      <td className="py-3.5 px-5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                            rowIsProfit
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {rowIsProfit ? 'PROFIT' : 'LOSS'}
                        </span>
                      </td>
                      <td
                        className={`py-3.5 px-5 text-right font-black ${
                          rowIsProfit ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {row.pnl < 0 ? '-' : ''}₹{Math.abs(row.pnl).toLocaleString('en-IN')}
                      </td>
                      {breakdownMode === 'PER_SITE' && (
                        <td className="py-3.5 px-4 text-right">
                          {row.canClearStale && row.siteKeyForClear ? (
                            <button
                              type="button"
                              onClick={() => void handleClearSiteExpenses(row.siteKeyForClear!)}
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                              title={`Clear stale expenses for ${row.siteKeyForClear}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Added Labour / Diesel / Other Expenses Table */}
      {summaryData.visibleExpenses.length > 0 && (
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
          <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-rose-400" />
              <span>Added Labour, Diesel & Other Expenses</span>
            </span>
            <span className="text-[11px] text-slate-400">{summaryData.visibleExpenses.length} Entry(ies)</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-3.5 px-5">Date</th>
                  <th className="py-3.5 px-5">Site</th>
                  <th className="py-3.5 px-5">Category</th>
                  <th className="py-3.5 px-5">Description</th>
                  <th className="py-3.5 px-5 text-right">Amount (₹)</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {summaryData.visibleExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-3.5 px-5 text-slate-300 font-bold">{formatDateDMY(exp.date)}</td>
                    <td className="py-3.5 px-5 text-cyan-300 font-bold">{exp.siteKey}</td>
                    <td className="py-3.5 px-5 text-amber-300">{CATEGORY_LABELS[exp.category]}</td>
                    <td className="py-3.5 px-5 font-sans font-bold text-white">{exp.title}</td>
                    <td className="py-3.5 px-5 text-right font-extrabold text-rose-400">
                      ₹{exp.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(exp)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
                  Labour payment, diesel, or other expense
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
                <label className="block text-slate-400 font-bold mb-1">Title / Description *</label>
                <input
                  type="text"
                  required
                  placeholder={
                    expCategory === 'LABOUR_PAYMENT'
                      ? 'e.g. Labour wages / operator payment'
                      : expCategory === 'DIESEL'
                        ? 'e.g. Diesel filling'
                        : 'e.g. Site / equipment expense'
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
