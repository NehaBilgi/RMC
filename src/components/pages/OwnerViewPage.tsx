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
  Wrench,
  Layers,
  CalendarRange,
  Fuel,
  Users,
  Package,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';
import { BILGI_QA_REV2_GGBS, resolveSiteMixForDate } from './MixDesignModule';
import {
  computeSiteGrossHaulageSummary,
} from './MaterialHaulageTripsModule';

export type ExpenseCategoryType =
  | 'LABOUR_PAYMENT'
  | 'DIESEL'
  | 'HAULAGE_MATERIAL'
  | 'MAINTENANCE'
  | 'OTHER';

export type PnlBreakdownMode = 'MONTH_WISE' | 'YEAR_WISE';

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
  sale: number;
  cleared: number;
  pending: number;
  cementAmount: number;
  ggbsAmount: number;
  materialAmount: number;
  expenses: number;
  pnl: number;
}

const CATEGORY_LABELS: Record<ExpenseCategoryType, string> = {
  LABOUR_PAYMENT: 'Labour Payment',
  DIESEL: 'Diesel',
  HAULAGE_MATERIAL: 'Other Expense (Material)',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other Expense',
};

const BREAKDOWN_LABELS: Record<PnlBreakdownMode, string> = {
  MONTH_WISE: 'Month-Wise',
  YEAR_WISE: 'Year-Wise',
};

const DEFAULT_CEMENT_RATE_PER_KG = 6.8;
const DEFAULT_GGBS_RATE_PER_KG = 4.2;

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const normalizeIsoDate = (raw?: string): string => {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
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

const parseDateParts = (
  dateStr?: string
): { year: number; month: number; day: number; ms: number } | null => {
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
    label: `Year ${parts.year}`,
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
  const cleanSite = extractCleanSiteName(siteKey);
  let cementRate = DEFAULT_CEMENT_RATE_PER_KG;
  let ggbsRate = DEFAULT_GGBS_RATE_PER_KG;

  try {
    const catalogKeys = [
      `concrete360_raw_materials_${cleanSite}`,
    ];
    for (const k of catalogKeys) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed?.items || parsed?.materials || [];
      if (Array.isArray(list)) {
        list.forEach((m: any) => {
          if (m?.status === 'Deleted') return;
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

const getRegisteredSiteKeys = (): Set<string> => {
  const keys = new Set<string>();
  try {
    const ongoingRaw =
      localStorage.getItem('concrete360_ongoing_sites') ||
      localStorage.getItem('concrete360_sites');
    if (ongoingRaw) {
      const list = JSON.parse(ongoingRaw);
      if (Array.isArray(list)) {
        list.forEach((s: any) => {
          const clean = extractCleanSiteName(s?.name || s?.siteName || s?.id);
          if (clean && clean !== 'DIRECT_PARTY') keys.add(clean);
        });
      }
    }
  } catch {}
  return keys;
};

const getLocationsForOwnerSite = (siteKey: string): string[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const collected: string[] = [];
  const addLoc = (val: any) => {
    const raw = String(val || '').trim();
    if (!raw) return;
    raw.split(/\s*(?:\||,|;)\s*/).forEach((p) => {
      const c = p.trim();
      if (c && !collected.some((x) => x.toLowerCase() === c.toLowerCase())) {
        collected.push(c);
      }
    });
  };
  try {
    const regRaw = localStorage.getItem('concrete360_site_locations_registry');
    if (regRaw) {
      const regMap = JSON.parse(regRaw) || {};
      if (Array.isArray(regMap[cleanSite])) regMap[cleanSite].forEach(addLoc);
    }
    const ongoingRaw =
      localStorage.getItem('concrete360_ongoing_sites') || localStorage.getItem('concrete360_sites');
    if (ongoingRaw) {
      const list = JSON.parse(ongoingRaw);
      if (Array.isArray(list)) {
        list.forEach((s: any) => {
          const sName = extractCleanSiteName(s?.name || s?.siteName || s?.id);
          if (sName === cleanSite) {
            addLoc(s?.location);
            if (Array.isArray(s?.locations)) s.locations.forEach(addLoc);
          }
        });
      }
    }
    const invRaw = localStorage.getItem(`concrete360_site_invoices_${cleanSite}`);
    if (invRaw) {
      const invs = JSON.parse(invRaw);
      if (Array.isArray(invs)) {
        invs.forEach((inv: any) => addLoc(inv?.siteLocation || inv?.siteAddress));
      }
    }
  } catch {}
  return collected;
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
    return 'BILGI';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [scopeMode, setScopeMode] = useState<'ALL_SITES' | 'ACTIVE_SITE'>('ALL_SITES');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [breakdownMode, setBreakdownMode] = useState<PnlBreakdownMode>('MONTH_WISE');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Edit Expense Modal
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
    window.addEventListener('concrete360_owner_expenses_updated', handleSync);
    window.addEventListener('concrete360_vouchers_updated', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_trips_updated', handleSync);
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_mix_updated', handleSync);
    window.addEventListener('concrete360_silo_updated', handleSync);
    window.addEventListener('concrete360_payments_updated', handleSync);
    window.addEventListener('concrete360_material_categories_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_owner_expenses_updated', handleSync);
      window.removeEventListener('concrete360_vouchers_updated', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_trips_updated', handleSync);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_mix_updated', handleSync);
      window.removeEventListener('concrete360_silo_updated', handleSync);
      window.removeEventListener('concrete360_payments_updated', handleSync);
      window.removeEventListener('concrete360_material_categories_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const readExpensesForSite = (siteKey: string): OwnerExpenseItem[] => {
    const cleanSite = extractCleanSiteName(siteKey);
    try {
      const raw = localStorage.getItem(`concrete360_owner_expenses_${cleanSite}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.map((item: any, idx: number) => ({
          id: String(item.id || `EXP-${cleanSite}-${idx}`),
          date: String(item.date || ''),
          siteKey: extractCleanSiteName(item.siteKey || cleanSite),
          category: (item.category as ExpenseCategoryType) || 'OTHER',
          title: String(
            item.title || CATEGORY_LABELS[(item.category as ExpenseCategoryType) || 'OTHER']
          ),
          amount: Math.max(0, Number(item.amount) || 0),
          paymentMode: item.paymentMode || 'UPI',
          notes: item.notes ? String(item.notes) : '',
        }));
      }
    } catch {}
    return [];
  };

  const readVoucherExpensesForSite = (siteKey: string): OwnerExpenseItem[] => {
    const cleanSite = extractCleanSiteName(siteKey);
    try {
      const raw = localStorage.getItem(`concrete360_site_vouchers_${cleanSite}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];

      return parsed
        .filter((v: any) => v?.direction === 'GIVEN' && v?.category !== 'RENTED_VEHICLE')
        .map((v: any, idx: number) => {
          const vCat = String(v?.category || 'OTHER_EXPENSE');
          const mappedCat: ExpenseCategoryType =
            vCat === 'STAFF_LABOUR'
              ? 'LABOUR_PAYMENT'
              : vCat === 'DIESEL'
                ? 'DIESEL'
                : vCat === 'HAULAGE_MATERIAL'
                  ? 'HAULAGE_MATERIAL'
                  : 'OTHER';

          return {
            id: String(v?.id || `VCH-EXP-${cleanSite}-${idx}`),
            date: String(v?.date || ''),
            siteKey: extractCleanSiteName(v?.siteKey || cleanSite),
            category: mappedCat,
            title: String(v?.partyName || CATEGORY_LABELS[mappedCat]),
            amount: Math.max(0, Number(v?.amount) || 0),
            paymentMode: 'UPI' as const,
            notes: v?.notes ? String(v.notes) : '',
          };
        });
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

  const activeSiteLocations = useMemo(
    () => getLocationsForOwnerSite(currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const activeLocFilter =
    scopeMode === 'ACTIVE_SITE' &&
    locationFilter !== 'ALL' &&
    activeSiteLocations.some((l) => l.toLowerCase() === locationFilter.toLowerCase())
      ? locationFilter
      : 'ALL';

  const summaryData = useMemo(() => {
    const registeredSites = getRegisteredSiteKeys();
    const allSiteKeys = new Set<string>(registeredSites.size > 0 ? Array.from(registeredSites) : [currentSiteKey]);
    const invoicePrefix = 'concrete360_site_invoices_';
    const expensePrefix = 'concrete360_owner_expenses_';
    const voucherPrefix = 'concrete360_site_vouchers_';
    const haulagePrefix = 'concrete360_site_haulage_trips_';

    if (registeredSites.size === 0) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key) continue;
          if (key.startsWith(invoicePrefix)) {
            allSiteKeys.add(extractCleanSiteName(key.slice(invoicePrefix.length)));
          } else if (key.startsWith(expensePrefix)) {
            allSiteKeys.add(extractCleanSiteName(key.slice(expensePrefix.length)));
          } else if (key.startsWith(voucherPrefix)) {
            allSiteKeys.add(extractCleanSiteName(key.slice(voucherPrefix.length)));
          } else if (key.startsWith(haulagePrefix)) {
            allSiteKeys.add(extractCleanSiteName(key.slice(haulagePrefix.length)));
          }
        }
      } catch {}
    }

    const targetSites =
      scopeMode === 'ALL_SITES'
        ? Array.from(allSiteKeys).filter((k) => Boolean(k) && k !== 'DIRECT_PARTY')
        : [currentSiteKey];

    let totalSaleAmount = 0;
    let totalClearedAmount = 0;
    let totalPendingAmount = 0;
    let materialHaulageTotal = 0;
    let materialHaulageBrass = 0;
    let totalCementKg = 0;
    let totalGgbsKg = 0;
    let cementAmount = 0;
    let ggbsAmount = 0;
    const allManualExpenses: OwnerExpenseItem[] = [];
    const seenInvoiceIds = new Set<string>();

    const timeBuckets = new Map<string, PnlBreakdownRow & { sortKey: number }>();

    const addToTimeBucket = (
      dateStr: string | undefined,
      delta: {
        sale?: number;
        cleared?: number;
        pending?: number;
        cementAmount?: number;
        ggbsAmount?: number;
        materialAmount?: number;
        expenses?: number;
      }
    ) => {
      const bucket =
        breakdownMode === 'MONTH_WISE' ? getMonthBucket(dateStr) : getYearBucket(dateStr);

      const existing = timeBuckets.get(bucket.key) || {
        key: bucket.key,
        label: bucket.label,
        sortKey: bucket.sortKey,
        sale: 0,
        cleared: 0,
        pending: 0,
        cementAmount: 0,
        ggbsAmount: 0,
        materialAmount: 0,
        expenses: 0,
        pnl: 0,
      };

      existing.sale += Math.round(delta.sale || 0);
      existing.cleared += Math.round(delta.cleared || 0);
      existing.pending += Math.round(delta.pending || 0);
      existing.cementAmount += Math.round(delta.cementAmount || 0);
      existing.ggbsAmount += Math.round(delta.ggbsAmount || 0);
      existing.materialAmount += Math.round(delta.materialAmount || 0);
      existing.expenses += Math.round(delta.expenses || 0);
      existing.pnl = existing.sale - existing.expenses;

      timeBuckets.set(bucket.key, existing);
    };

    targetSites.forEach((sKey) => {
      const cleanSite = extractCleanSiteName(sKey);
      const { cementRate, ggbsRate } = resolveCementAndGgbsRates(cleanSite);

      let paymentMap: Record<string, PaymentRecord> = {};
      try {
        const pRaw = localStorage.getItem(`concrete360_site_payments_${cleanSite}`);
        if (pRaw) paymentMap = JSON.parse(pRaw) || {};
      } catch {}

      let sSale = 0;
      let sCleared = 0;
      let sPending = 0;
      let sCementKg = 0;
      let sGgbsKg = 0;

      try {
        const invRaw = localStorage.getItem(`${invoicePrefix}${cleanSite}`);
        const invList = invRaw ? JSON.parse(invRaw) : [];
        if (Array.isArray(invList)) {
          invList.forEach((inv: any, idx: number) => {
            if (!isWithinDateFilter(inv.date, fromDate, toDate)) return;
            if (activeLocFilter !== 'ALL') {
              const invLoc = String(inv.siteLocation || inv.siteAddress || '').trim().toLowerCase();
              if (invLoc !== activeLocFilter.trim().toLowerCase()) return;
            }

            const total = Number(inv.grandTotalINR || inv.grandTotal) || 0;
            const rawId = String(inv.id || '').trim();
            const dedupKey =
              rawId ||
              `${cleanSite}|${String(inv.invoiceNo || idx).trim()}|${String(inv.date || '').trim()}|${total}`;
            if (seenInvoiceIds.has(dedupKey)) return;
            seenInvoiceIds.add(dedupKey);

            const pay = resolveInvoicePayment(total, paymentMap[rawId || dedupKey]);
            sSale += total;
            sCleared += pay.paidAmount;
            sPending += pay.pendingAmount;

            const vol = Number(inv.volumeM3) || 0;
            const gradeKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
            const qaFallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'];
            const mixForDate = resolveSiteMixForDate(
              cleanSite,
              gradeKey,
              normalizeIsoDate(inv.date)
            );

            const cementPerM3 = Number(mixForDate?.cementKg ?? qaFallback.cementKg);
            const ggbsPerM3 = Number(
              mixForDate?.mineralAdmixtureKg ?? qaFallback.mineralAdmixtureKg
            );

            const invCementKg =
              vol * (Number.isFinite(cementPerM3) ? cementPerM3 : qaFallback.cementKg);
            const invGgbsKg =
              vol * (Number.isFinite(ggbsPerM3) ? ggbsPerM3 : qaFallback.mineralAdmixtureKg);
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

      // Count RECEIVED client vouchers toward Cleared Amount for this site (and location if filtered)
      try {
        const vRaw = localStorage.getItem(`${voucherPrefix}${cleanSite}`);
        const vList = vRaw ? JSON.parse(vRaw) : [];
        if (Array.isArray(vList)) {
          let voucherCredit = 0;
          vList.forEach((v: any) => {
            if (v?.direction !== 'RECEIVED' || v?.category === 'RENTED_VEHICLE') return;
            if (!isWithinDateFilter(v?.date, fromDate, toDate)) return;
            const lines =
              Array.isArray(v.allocations) && v.allocations.length > 0
                ? v.allocations
                : [{ partyName: v.partyName || cleanSite, siteLocation: v.siteLocation, amount: Number(v.amount) || 0 }];
            lines.forEach((ln: any) => {
              const amt = Math.max(0, Number(ln.amount) || 0);
              if (amt <= 0) return;
              if (activeLocFilter !== 'ALL') {
                const lnLoc = String(ln.siteLocation || v.siteLocation || '').trim().toLowerCase();
                if (lnLoc && lnLoc !== activeLocFilter.trim().toLowerCase()) return;
              }
              voucherCredit += amt;
            });
          });
          if (voucherCredit > 0) {
            const extraCleared = Math.min(sPending, voucherCredit);
            sCleared += extraCleared;
            sPending = Math.max(0, sPending - extraCleared);
          }
        }
      } catch {}

      // 1. Material Haulage Trips (Exact Gross Haulage Total matching Material Haulage Trips module)
      const siteGrossHaulage = computeSiteGrossHaulageSummary(
        cleanSite,
        fromDate,
        toDate,
        scopeMode === 'ACTIVE_SITE' ? activeLocFilter : 'ALL'
      );
      materialHaulageTotal += siteGrossHaulage.amount;
      materialHaulageBrass = Number((materialHaulageBrass + siteGrossHaulage.brass).toFixed(2));
      siteGrossHaulage.rows.forEach((mRow) => {
        addToTimeBucket(mRow.tripDate, {
          materialAmount: mRow.amount,
          expenses: mRow.amount,
        });
      });

      // 2. Labour Payment, Diesel & Other Expenses (from Vouchers + Owner Expenses)
      // Labour payment is a company-wide expense, never charged to a particular site
      const manualList = readExpensesForSite(cleanSite);
      const voucherExpList = readVoucherExpensesForSite(cleanSite);
      const existingIds = new Set(manualList.map((e) => e.id));
      const siteExpenses = [
        ...manualList,
        ...voucherExpList.filter(
          (ve) => !existingIds.has(ve.id) && !existingIds.has(`VCH-EXP-${ve.id}`)
        ),
      ].filter(
        (exp) =>
          isWithinDateFilter(exp.date, fromDate, toDate) &&
          (scopeMode === 'ALL_SITES' || exp.category !== 'LABOUR_PAYMENT')
      );

      allManualExpenses.push(...siteExpenses);

      siteExpenses.forEach((exp) => {
        addToTimeBucket(exp.date, {
          expenses: exp.amount,
        });
      });

      const sCementAmt = Math.round(sCementKg * cementRate);
      const sGgbsAmt = Math.round(sGgbsKg * ggbsRate);

      totalSaleAmount += Math.round(sSale);
      totalClearedAmount += Math.round(sCleared);
      totalPendingAmount += Math.round(sPending);
      totalCementKg += sCementKg;
      totalGgbsKg += sGgbsKg;
      cementAmount += sCementAmt;
      ggbsAmount += sGgbsAmt;
    });

    // In Company / All Sites view, also include company-wide expenses saved under 'COMPANY' (e.g. Staff / Labour Payments)
    if (scopeMode === 'ALL_SITES') {
      const companyManual = readExpensesForSite('COMPANY');
      const companyVoucherExp = readVoucherExpensesForSite('COMPANY');
      const seenExpenseIds = new Set(allManualExpenses.map((e) => e.id));
      [...companyManual, ...companyVoucherExp].forEach((exp) => {
        const rawVId = exp.id.startsWith('VCH-EXP-') ? exp.id.replace('VCH-EXP-', '') : exp.id;
        if (
          seenExpenseIds.has(exp.id) ||
          seenExpenseIds.has(rawVId) ||
          seenExpenseIds.has(`VCH-EXP-${rawVId}`)
        ) {
          return;
        }
        if (!isWithinDateFilter(exp.date, fromDate, toDate)) return;
        seenExpenseIds.add(exp.id);
        allManualExpenses.push(exp);
        addToTimeBucket(exp.date, {
          expenses: exp.amount,
        });
      });
    }

    const labourTotal = allManualExpenses
      .filter((e) => e.category === 'LABOUR_PAYMENT')
      .reduce((sum, e) => sum + e.amount, 0);
    const dieselTotal = allManualExpenses
      .filter((e) => e.category === 'DIESEL')
      .reduce((sum, e) => sum + e.amount, 0);
    const otherExpensesTotal = allManualExpenses
      .filter(
        (e) =>
          e.category === 'HAULAGE_MATERIAL' ||
          e.category === 'MAINTENANCE' ||
          e.category === 'OTHER'
      )
      .reduce((sum, e) => sum + e.amount, 0);

    const materialTotal = Math.round(materialHaulageTotal);

    // Total Expenses = Cement used + GGBS + Material (Haulage Trips) + Labour Payment + Diesel + Other Expenses
    const totalExpenses = Math.round(
      cementAmount +
        ggbsAmount +
        materialTotal +
        labourTotal +
        dieselTotal +
        otherExpensesTotal
    );

    const saleRounded = Math.round(totalSaleAmount);
    const clearedRounded = Math.round(totalClearedAmount);
    const pendingRounded = Math.round(totalPendingAmount);
    const netProfit = saleRounded - totalExpenses;
    const profitMarginPct =
      saleRounded > 0 ? Number(((netProfit / saleRounded) * 100).toFixed(1)) : 0;

    const visibleRows: PnlBreakdownRow[] = Array.from(timeBuckets.values())
      .sort((a, b) => b.sortKey - a.sortKey)
      .map(({ sortKey: _sk, ...rest }) => rest);

    const visibleExpenses = [...allManualExpenses].sort(
      (a, b) => parseComparableDate(b.date) - parseComparableDate(a.date)
    );

    return {
      totalSaleAmount: saleRounded,
      totalClearedAmount: clearedRounded,
      totalPendingAmount: pendingRounded,
      totalExpenses,
      materialTotal,
      materialBrass: Number(materialHaulageBrass.toFixed(2)),
      labourTotal: Math.round(labourTotal),
      dieselTotal: Math.round(dieselTotal),
      otherExpensesTotal: Math.round(otherExpensesTotal),
      cementKg: Math.round(totalCementKg),
      ggbsKg: Math.round(totalGgbsKg),
      cementAmount,
      ggbsAmount,
      netProfit,
      profitMarginPct,
      visibleRows,
      visibleExpenses,
    };
  }, [currentSiteKey, scopeMode, activeLocFilter, breakdownMode, fromDate, toDate, refreshTick]);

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

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = Number(expAmount);
    if (!numericAmt || numericAmt <= 0) return;

    const targetSite = expCategory === 'LABOUR_PAYMENT' ? 'COMPANY' : currentSiteKey;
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

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        await (supabase as any).from('owner_expenses').upsert({
          id: record.id,
          site_name: extractCleanSiteName(targetSite),
          date: record.date,
          category: record.category,
          title: record.title,
          amount: record.amount,
          payment_mode: record.paymentMode,
          notes: record.notes || '',
          source_voucher_id: record.id.startsWith('VCH-EXP-') ? record.id.replace('VCH-EXP-', '') : '',
          raw_data: record,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      } catch (err) {
        console.warn('[OwnerView] owner_expenses upsert error:', err);
      }
    }
  };

  const handleDeleteExpense = async (item: OwnerExpenseItem) => {
    if (!window.confirm(`Delete "${item.title}" (₹${item.amount.toLocaleString('en-IN')})?`)) {
      return;
    }
    const targetSite = extractCleanSiteName(item.siteKey || currentSiteKey);
    const currentList = readExpensesForSite(targetSite);
    const nextList = currentList.filter((row) => row.id !== item.id);
    writeExpensesForSite(targetSite, nextList);

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        await (supabase as any).from('owner_expenses').delete().eq('id', item.id);
      } catch (err) {
        console.warn('[OwnerView] owner_expenses delete error:', err);
      }
    }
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
            <td class="right">₹${r.materialAmount.toLocaleString('en-IN')}</td>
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
                <th class="right">Material</th>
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
      {/* Top Banner Card */}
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
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">
            Owner Profit & Loss Dashboard
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Total sales, cleared and pending payments, cement, GGBS, material, labour, diesel & other expenses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

      {/* Main 4 KPI Cards */}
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
            Cement, GGBS, Material, Labour & Diesel
          </span>
        </div>
      </div>

      {/* Expense Component Breakdown Cards: Cement Used, GGBS, Material, Labour Payment, Diesel, Other Expenses */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Cement Used
            </span>
            <Layers className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-black text-cyan-300 mt-2">
            ₹{summaryData.cementAmount.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            {(summaryData.cementKg / 1000).toFixed(2)} MT Cement Cost
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              GGBS
            </span>
            <Layers className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-2xl font-black text-purple-300 mt-2">
            ₹{summaryData.ggbsAmount.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            {(summaryData.ggbsKg / 1000).toFixed(2)} MT GGBS Cost
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Material (Haulage Trips)
            </span>
            <Package className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            ₹{summaryData.materialTotal.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            {summaryData.materialBrass.toFixed(2)} Brass from Material Haulage Trips
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Labour Payment
            </span>
            <Users className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-black text-blue-400 mt-2">
            ₹{summaryData.labourTotal.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            {scopeMode === 'ALL_SITES'
              ? 'Company-wide Staff & Labour Wages (All Sites)'
              : `Company expense (not charged to ${currentSiteKey})`}
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Diesel
            </span>
            <Fuel className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-400 mt-2">
            ₹{summaryData.dieselTotal.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Fuel Expenses
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Other Expenses
            </span>
            <Wrench className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            ₹{summaryData.otherExpensesTotal.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Maintenance & Site Expenses
          </span>
        </div>
      </div>

      {/* Month-Wise & Year-Wise Profit / Loss Boxes */}
      <div className="space-y-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] px-4 py-3 rounded-2xl shadow-xl text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase font-bold text-slate-400 mr-1 inline-flex items-center gap-1">
              <CalendarRange className="w-3.5 h-3.5 text-cyan-400" />
              <span>P&L Boxes:</span>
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
            <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setScopeMode('ALL_SITES');
                  setLocationFilter('ALL');
                }}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                  scopeMode === 'ALL_SITES'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Sites
              </button>
              <button
                type="button"
                onClick={() => {
                  setScopeMode('ACTIVE_SITE');
                  setLocationFilter('ALL');
                }}
                className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                  scopeMode === 'ACTIVE_SITE'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {currentSiteKey}
              </button>
            </div>

            {scopeMode === 'ACTIVE_SITE' && activeSiteLocations.length > 0 && (
              <select
                value={activeLocFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                aria-label="Filter owner view by site location"
                className="bg-[#070d1a] border border-cyan-500/40 text-cyan-200 font-bold text-xs px-3 py-1.5 rounded-xl outline-none cursor-pointer"
              >
                <option value="ALL">All Locations ({currentSiteKey})</option>
                {activeSiteLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            )}

            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="px-3 py-1.5 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3 text-cyan-400" />
                <span>All Dates</span>
              </button>
            )}
          </div>
        </div>

        {summaryData.visibleRows.length === 0 ? (
          <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-10 text-center text-slate-500 font-sans text-xs">
            No {BREAKDOWN_LABELS[breakdownMode].toLowerCase()} Profit & Loss records found.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {summaryData.visibleRows.map((row) => {
              const rowIsProfit = row.pnl >= 0;
              return (
                <div
                  key={row.key}
                  className={`rounded-2xl p-5 border shadow-xl flex flex-col justify-between space-y-3 bg-[#0b1322] transition ${
                    rowIsProfit
                      ? 'border-[#1b273d] hover:border-emerald-500/40'
                      : 'border-rose-500/30 hover:border-rose-500/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        {BREAKDOWN_LABELS[breakdownMode]}
                      </span>
                      <h4 className="text-sm font-black text-cyan-300 font-sans truncate mt-0.5">
                        {row.label}
                      </h4>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${
                        rowIsProfit
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {rowIsProfit ? 'PROFIT' : 'LOSS'}
                    </span>
                  </div>

                  <div>
                    <div
                      className={`text-xl font-black ${
                        rowIsProfit ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {row.pnl < 0 ? '-' : ''}₹{Math.abs(row.pnl).toLocaleString('en-IN')}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1 space-y-0.5">
                      <div>
                        Sale:{' '}
                        <strong className="text-white">₹{row.sale.toLocaleString('en-IN')}</strong> •
                        Exp:{' '}
                        <strong className="text-rose-400">
                          ₹{row.expenses.toLocaleString('en-IN')}
                        </strong>
                      </div>
                      <div>
                        Cleared:{' '}
                        <strong className="text-emerald-400">
                          ₹{row.cleared.toLocaleString('en-IN')}
                        </strong>{' '}
                        • Pend:{' '}
                        <strong className="text-amber-400">
                          ₹{row.pending.toLocaleString('en-IN')}
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#1b273d] flex items-center justify-between text-[10px] text-slate-400">
                    <span>Cem: ₹{row.cementAmount.toLocaleString('en-IN')}</span>
                    <span>GGBS: ₹{row.ggbsAmount.toLocaleString('en-IN')}</span>
                    <span>Mat: ₹{row.materialAmount.toLocaleString('en-IN')}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Date Filter Strip */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-wrap items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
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
              setFromDate('');
              setToDate('');
            }}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>All Dates</span>
          </button>
        </div>

        <div className="text-slate-400">
          Showing <strong className="text-white">{summaryData.visibleRows.length}</strong> period(s)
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
                  <th className="py-3.5 px-5">Description</th>
                  <th className="py-3.5 px-5 text-right">Amount (₹)</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {summaryData.visibleExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-3.5 px-5 text-slate-300 font-bold">
                      {formatDateDMY(exp.date)}
                    </td>
                    <td className="py-3.5 px-5 text-cyan-300 font-bold">
                      {exp.category === 'LABOUR_PAYMENT' || exp.siteKey === 'COMPANY'
                        ? 'Company Expense'
                        : exp.siteKey}
                    </td>
                    <td className="py-3.5 px-5 text-amber-300">
                      {CATEGORY_LABELS[exp.category]}
                    </td>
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

      {/* Edit Expense Modal */}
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
                <h3 className="text-white font-bold text-base">Edit Expense</h3>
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
                  Update Expense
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
