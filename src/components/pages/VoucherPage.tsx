import React, { useState, useEffect, useMemo } from 'react';
import {
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Trash2,
  Edit2,
  RotateCcw,
  Printer,
  X,
  Users,
  Fuel,
  Wallet,
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import type { ExpenseCategoryType, OwnerExpenseItem } from './OwnerViewPage';

export type VoucherDirectionType = 'RECEIVED' | 'GIVEN';
export type VoucherCategoryType =
  | 'CLIENT_PAYMENT'
  | 'STAFF_LABOUR'
  | 'DIESEL'
  | 'HAULAGE_MATERIAL'
  | 'OTHER_EXPENSE';

export type VoucherPaymentMode = 'UPI' | 'CASH' | 'BANK' | 'CHEQUE';

export interface VoucherSiteAllocation {
  id: string;
  partyName: string;
  amount: number;
}

export interface VoucherEntry {
  id: string;
  voucherNo: string;
  date: string;
  siteKey: string;
  direction: VoucherDirectionType;
  category: VoucherCategoryType;
  partyName: string;
  allocations?: VoucherSiteAllocation[];
  amount: number;
  paymentMode: VoucherPaymentMode;
  referenceNo?: string;
  notes?: string;
  linkedExpenseId?: string;
}

interface WorkDoneClientOption {
  clientName: string;
  siteKey: string;
  totalBilled: number;
  amountPaid: number;
  balanceDue: number;
}

interface ReceivedLineDraft {
  id: string;
  partyName: string;
  amount: string;
}

const VOUCHER_CATEGORY_LABELS: Record<VoucherCategoryType, string> = {
  CLIENT_PAYMENT: 'Payment Received (Client)',
  STAFF_LABOUR: 'Staff / Labour Payment',
  DIESEL: 'Diesel',
  HAULAGE_MATERIAL: 'Haulage / Material',
  OTHER_EXPENSE: 'Other Expense',
};

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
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

const parseComparableDate = (dateStr?: string): number => {
  if (!dateStr) return 0;
  const clean = String(dateStr).trim();
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])).getTime();
  }
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1])).getTime();
  }
  const parsed = Date.parse(clean);
  return Number.isNaN(parsed) ? 0 : parsed;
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

const mapVoucherCategoryToOwnerExpense = (cat: VoucherCategoryType): ExpenseCategoryType => {
  if (cat === 'STAFF_LABOUR') return 'LABOUR_PAYMENT';
  if (cat === 'DIESEL') return 'DIESEL';
  if (cat === 'HAULAGE_MATERIAL') return 'HAULAGE_MATERIAL';
  return 'OTHER';
};

const getAllVoucherSiteKeys = (fallbackSiteKey: string): string[] => {
  const voucherPrefix = 'concrete360_site_vouchers_';
  const invoicePrefix = 'concrete360_site_invoices_';
  const siteSet = new Set<string>([extractCleanSiteName(fallbackSiteKey)]);

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(voucherPrefix)) {
        siteSet.add(extractCleanSiteName(key.slice(voucherPrefix.length)));
      } else if (key.startsWith(invoicePrefix)) {
        siteSet.add(extractCleanSiteName(key.slice(invoicePrefix.length)));
      }
    }
  } catch {}

  return Array.from(siteSet).filter(Boolean);
};

const loadWorkDoneClients = (fallbackSiteKey: string): WorkDoneClientOption[] => {
  const siteKeys = getAllVoucherSiteKeys(fallbackSiteKey);
  const map = new Map<string, WorkDoneClientOption>();

  siteKeys.forEach((sKey) => {
    if (!sKey) return;
    let paymentMap: Record<string, { paidAmount?: number; status?: string }> = {};
    try {
      const pRaw = localStorage.getItem(`concrete360_site_payments_${sKey}`);
      if (pRaw) paymentMap = JSON.parse(pRaw) || {};
    } catch {}

    let invList: any[] = [];
    try {
      const raw = localStorage.getItem(`concrete360_site_invoices_${sKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) invList = parsed;
    } catch {}

    invList.forEach((inv: any) => {
      const cName = String(inv.clientName || sKey).trim().toUpperCase();
      const total = Math.max(0, Number(inv.grandTotalINR || inv.grandTotal) || 0);
      const savedPay = paymentMap[inv.id];
      const paid =
        savedPay?.status === 'CLEARED'
          ? total
          : Math.min(Math.max(0, Number(savedPay?.paidAmount) || 0), total);
      const due = Math.max(0, total - paid);

      const existing = map.get(cName) || {
        clientName: cName,
        siteKey: sKey,
        totalBilled: 0,
        amountPaid: 0,
        balanceDue: 0,
      };

      existing.totalBilled += total;
      existing.amountPaid += paid;
      existing.balanceDue += due;
      map.set(cName, existing);
    });
  });

  // Hide sites/clients where both balance due and amount paid are zero
  return Array.from(map.values())
    .filter((c) => c.balanceDue > 0 || c.amountPaid > 0)
    .sort((a, b) => b.balanceDue - a.balanceDue || b.amountPaid - a.amountPaid);
};

export const VoucherPage: React.FC = () => {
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
      const selected =
        sessionStorage.getItem('concrete360_selected_site') ||
        localStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'BILGI';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [directionFilter, setDirectionFilter] = useState<'ALL' | VoucherDirectionType>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | VoucherCategoryType>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Create / Edit Voucher Modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [editingVoucherSiteKey, setEditingVoucherSiteKey] = useState<string | null>(null);
  const [vDirection, setVDirection] = useState<VoucherDirectionType>('RECEIVED');
  const [vCategory, setVCategory] = useState<VoucherCategoryType>('CLIENT_PAYMENT');
  const [vDate, setVDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [vPartyName, setVPartyName] = useState<string>('');
  const [vAmount, setVAmount] = useState<string>('');
  const [receivedRows, setReceivedRows] = useState<ReceivedLineDraft[]>([
    { id: 'ROW-1', partyName: '', amount: '' },
  ]);
  const [vMode, setVMode] = useState<VoucherPaymentMode>('UPI');
  const [vRefNo, setVRefNo] = useState<string>('');
  const [vNotes, setVNotes] = useState<string>('');

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => {
      setCurrentSiteKey(getActiveSiteKey());
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const workDoneClients = useMemo(
    () => loadWorkDoneClients(currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const resolveSiteKeyForParty = (partyName: string, fallbackSiteKey: string): string => {
    const cleanParty = extractCleanSiteName(partyName);
    const matched = workDoneClients.find(
      (c) => c.clientName.toUpperCase() === cleanParty
    );
    if (matched?.siteKey) {
      return extractCleanSiteName(matched.siteKey);
    }
    return cleanParty || extractCleanSiteName(fallbackSiteKey);
  };

  const getSuggestedAmountForClient = (name: string): string => {
    const clean = name.trim().toLowerCase();
    if (!clean) return '';
    const found = workDoneClients.find((c) => c.clientName.toLowerCase() === clean);
    if (!found) return '';
    const suggested = found.balanceDue > 0 ? found.balanceDue : found.amountPaid;
    return suggested > 0 ? String(Math.round(suggested)) : '';
  };

  const handleReceivedRowNameChange = (rowId: string, typedName: string) => {
    setReceivedRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const suggested = getSuggestedAmountForClient(typedName);
        return {
          ...r,
          partyName: typedName,
          amount: suggested || r.amount,
        };
      })
    );
  };

  const handleReceivedRowPickClient = (rowId: string, chosenClient: string) => {
    if (!chosenClient) return;
    setReceivedRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const suggested = getSuggestedAmountForClient(chosenClient);
        return {
          ...r,
          partyName: chosenClient,
          amount: suggested || r.amount,
        };
      })
    );
  };

  const handleAddReceivedSiteRow = () => {
    setReceivedRows((prev) => [
      ...prev,
      {
        id: `ROW-${Date.now()}-${prev.length + 1}`,
        partyName: '',
        amount: '',
      },
    ]);
  };

  const handleRemoveReceivedSiteRow = (rowId: string) => {
    setReceivedRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const computedReceivedTotal = useMemo(
    () =>
      receivedRows.reduce((sum, r) => {
        const n = Number(r.amount);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    [receivedRows]
  );

  const readVouchersForSite = (siteKey: string): VoucherEntry[] => {
    const cleanSite = extractCleanSiteName(siteKey);
    try {
      const raw = localStorage.getItem(`concrete360_site_vouchers_${cleanSite}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        return parsed.map((item: any, idx: number) => ({
          id: String(item.id || `VCH-${cleanSite}-${idx}`),
          voucherNo: String(item.voucherNo || `VCH-${1001 + idx}`),
          date: String(item.date || ''),
          siteKey: extractCleanSiteName(item.siteKey || cleanSite),
          direction: item.direction === 'GIVEN' ? 'GIVEN' : 'RECEIVED',
          category:
            (item.category as VoucherCategoryType) ||
            (item.direction === 'GIVEN' ? 'OTHER_EXPENSE' : 'CLIENT_PAYMENT'),
          partyName: String(item.partyName || ''),
          allocations: Array.isArray(item.allocations) ? item.allocations : undefined,
          amount: Math.max(0, Number(item.amount) || 0),
          paymentMode: (item.paymentMode as VoucherPaymentMode) || 'UPI',
          referenceNo: item.referenceNo ? String(item.referenceNo) : '',
          notes: item.notes ? String(item.notes) : '',
          linkedExpenseId: item.linkedExpenseId ? String(item.linkedExpenseId) : undefined,
        }));
      }
    } catch {}
    return [];
  };

  const writeVouchersForSite = (siteKey: string, list: VoucherEntry[]) => {
    const cleanSite = extractCleanSiteName(siteKey);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_site_vouchers_${cleanSite}`, JSON.stringify(list));
      } catch {}
    });
    setRefreshTick((t) => t + 1);
  };

  const syncGivenVoucherToOwnerExpense = (voucher: VoucherEntry, removeOnly = false) => {
    const cleanSite = extractCleanSiteName(voucher.siteKey || currentSiteKey);
    const expKey = `concrete360_owner_expenses_${cleanSite}`;
    try {
      const raw = localStorage.getItem(expKey);
      const list: OwnerExpenseItem[] = raw ? JSON.parse(raw) || [] : [];
      const targetId = voucher.linkedExpenseId || `VCH-EXP-${voucher.id}`;
      const filtered = list.filter((e) => e.id !== targetId);

      if (removeOnly || voucher.direction !== 'GIVEN') {
        cloudStorage.runWithoutCloudQueue(() => {
          localStorage.setItem(expKey, JSON.stringify(filtered));
        });
        return;
      }

      const ownerEntry: OwnerExpenseItem = {
        id: targetId,
        date: voucher.date,
        siteKey: cleanSite,
        category: mapVoucherCategoryToOwnerExpense(voucher.category),
        title: voucher.partyName || VOUCHER_CATEGORY_LABELS[voucher.category],
        amount: Math.round(voucher.amount),
        paymentMode: voucher.paymentMode === 'CHEQUE' ? 'BANK' : voucher.paymentMode,
        notes: voucher.notes || voucher.referenceNo || `Voucher ${voucher.voucherNo}`,
      };

      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(expKey, JSON.stringify([ownerEntry, ...filtered]));
      });
    } catch {}
  };

  const openVoucherModal = (
    direction: VoucherDirectionType,
    presetCategory?: VoucherCategoryType
  ) => {
    setEditingVoucherId(null);
    setEditingVoucherSiteKey(null);
    setVDirection(direction);
    setVCategory(
      presetCategory || (direction === 'RECEIVED' ? 'CLIENT_PAYMENT' : 'STAFF_LABOUR')
    );
    setVDate(new Date().toISOString().split('T')[0]);
    setVMode('UPI');
    setVRefNo('');
    setVNotes('');

    if (direction === 'RECEIVED') {
      const clients = loadWorkDoneClients(currentSiteKey);
      const preferred =
        clients.find((c) => c.siteKey === extractCleanSiteName(currentSiteKey)) || clients[0];
      const initialName = preferred ? preferred.clientName : '';
      const initialAmt = preferred
        ? String(Math.round(preferred.balanceDue > 0 ? preferred.balanceDue : preferred.amountPaid))
        : '';
      setReceivedRows([{ id: `ROW-${Date.now()}`, partyName: initialName, amount: initialAmt }]);
      setVPartyName(initialName);
      setVAmount(initialAmt);
    } else {
      setVPartyName('');
      setVAmount('');
    }

    setIsModalOpen(true);
  };

  const openEditVoucherModal = (entry: VoucherEntry) => {
    setEditingVoucherId(entry.id);
    setEditingVoucherSiteKey(extractCleanSiteName(entry.siteKey || currentSiteKey));
    setVDirection(entry.direction);
    setVCategory(entry.category);
    setVDate(entry.date || new Date().toISOString().split('T')[0]);
    setVPartyName(entry.partyName);
    setVAmount(String(entry.amount));
    if (entry.allocations && entry.allocations.length > 0) {
      setReceivedRows(
        entry.allocations.map((a, idx) => ({
          id: a.id || `ROW-${idx}`,
          partyName: a.partyName,
          amount: String(a.amount),
        }))
      );
    } else {
      setReceivedRows([
        {
          id: `ROW-${Date.now()}`,
          partyName: entry.partyName,
          amount: String(entry.amount),
        },
      ]);
    }
    setVMode(entry.paymentMode || 'UPI');
    setVRefNo(entry.referenceNo || '');
    setVNotes(entry.notes || '');
    setIsModalOpen(true);
  };

  const handleSaveVoucher = (e: React.FormEvent) => {
    e.preventDefault();

    if (vDirection === 'RECEIVED') {
      const validLines = receivedRows
        .map((r) => ({
          id: r.id,
          partyName: r.partyName.trim().toUpperCase(),
          amount: Math.max(0, Number(r.amount) || 0),
        }))
        .filter((r) => r.partyName && r.amount > 0);

      if (validLines.length === 0) return;

      const existingItem =
        editingVoucherId && editingVoucherSiteKey
          ? readVouchersForSite(editingVoucherSiteKey).find((row) => row.id === editingVoucherId)
          : undefined;

      if (editingVoucherId && editingVoucherSiteKey) {
        const oldList = readVouchersForSite(editingVoucherSiteKey).filter(
          (row) => row.id !== editingVoucherId
        );
        writeVouchersForSite(editingVoucherSiteKey, oldList);
      }

      const groupedBySite = new Map<
        string,
        Array<{ id: string; partyName: string; amount: number }>
      >();
      validLines.forEach((ln) => {
        const sKey = resolveSiteKeyForParty(ln.partyName, currentSiteKey);
        const arr = groupedBySite.get(sKey) || [];
        arr.push(ln);
        groupedBySite.set(sKey, arr);
      });

      let groupIdx = 0;
      groupedBySite.forEach((lines, sKey) => {
        const siteList = readVouchersForSite(sKey);
        const totalForSite = lines.reduce((sum, l) => sum + l.amount, 0);
        const namesForSite = lines.map((l) => l.partyName).join(' + ');
        const voucherId =
          editingVoucherId && groupIdx === 0
            ? editingVoucherId
            : `VCH-${Date.now()}-${groupIdx}`;
        groupIdx += 1;

        const record: VoucherEntry = {
          id: voucherId,
          voucherNo:
            existingItem?.voucherNo ||
            `RCV-${Math.floor(1000 + Math.random() * 9000)}`,
          date: vDate,
          siteKey: sKey,
          direction: 'RECEIVED',
          category: 'CLIENT_PAYMENT',
          partyName: namesForSite,
          allocations: lines.map((l) => ({
            id: l.id,
            partyName: l.partyName,
            amount: Math.round(l.amount),
          })),
          amount: Math.round(totalForSite),
          paymentMode: vMode,
          referenceNo: vRefNo.trim(),
          notes: vNotes.trim(),
        };

        writeVouchersForSite(sKey, [record, ...siteList]);
      });

      setIsModalOpen(false);
      setEditingVoucherId(null);
      setEditingVoucherSiteKey(null);
      return;
    }

    const numericAmt = Number(vAmount);
    if (!numericAmt || numericAmt <= 0) return;

    const targetSite = extractCleanSiteName(editingVoucherSiteKey || currentSiteKey);
    const currentList = readVouchersForSite(targetSite);
    const existingItem = editingVoucherId
      ? currentList.find((row) => row.id === editingVoucherId)
      : undefined;

    const voucherId = editingVoucherId || `VCH-${Date.now()}`;
    const record: VoucherEntry = {
      id: voucherId,
      voucherNo:
        existingItem?.voucherNo ||
        `PAY-${Math.floor(1000 + Math.random() * 9000)}`,
      date: vDate,
      siteKey: targetSite,
      direction: 'GIVEN',
      category: vCategory,
      partyName: vPartyName.trim() || VOUCHER_CATEGORY_LABELS[vCategory],
      amount: Math.round(numericAmt),
      paymentMode: vMode,
      referenceNo: vRefNo.trim(),
      notes: vNotes.trim(),
      linkedExpenseId: existingItem?.linkedExpenseId || `VCH-EXP-${voucherId}`,
    };

    const nextList = editingVoucherId
      ? currentList.map((row) => (row.id === editingVoucherId ? record : row))
      : [record, ...currentList];

    writeVouchersForSite(targetSite, nextList);
    syncGivenVoucherToOwnerExpense(record, false);

    setIsModalOpen(false);
    setEditingVoucherId(null);
    setEditingVoucherSiteKey(null);
  };

  const handleDeleteVoucher = (entry: VoucherEntry) => {
    if (
      !window.confirm(
        `Delete voucher ${entry.voucherNo} (${entry.partyName} • ₹${entry.amount.toLocaleString('en-IN')})?`
      )
    ) {
      return;
    }
    const targetSite = extractCleanSiteName(entry.siteKey || currentSiteKey);
    const currentList = readVouchersForSite(targetSite);
    const nextList = currentList.filter((row) => row.id !== entry.id);
    writeVouchersForSite(targetSite, nextList);

    if (entry.direction === 'GIVEN') {
      syncGivenVoucherToOwnerExpense(entry, true);
    }
  };

  // Always aggregate across ALL sites
  const voucherSummary = useMemo(() => {
    const allSites = getAllVoucherSiteKeys(currentSiteKey);
    const collected: VoucherEntry[] = [];

    allSites.forEach((sKey) => {
      const siteEntries = readVouchersForSite(sKey).filter((v) =>
        isWithinDateFilter(v.date, fromDate, toDate)
      );
      collected.push(...siteEntries);
    });

    const totalReceived = collected
      .filter((v) => v.direction === 'RECEIVED')
      .reduce((sum, v) => sum + v.amount, 0);

    const givenList = collected.filter((v) => v.direction === 'GIVEN');
    const totalGiven = givenList.reduce((sum, v) => sum + v.amount, 0);
    const staffGiven = givenList
      .filter((v) => v.category === 'STAFF_LABOUR')
      .reduce((sum, v) => sum + v.amount, 0);
    const dieselGiven = givenList
      .filter((v) => v.category === 'DIESEL')
      .reduce((sum, v) => sum + v.amount, 0);
    const otherGiven = givenList
      .filter((v) => v.category !== 'STAFF_LABOUR' && v.category !== 'DIESEL')
      .reduce((sum, v) => sum + v.amount, 0);

    const filteredRows = collected
      .filter((v) => {
        if (directionFilter !== 'ALL' && v.direction !== directionFilter) return false;
        if (categoryFilter !== 'ALL' && v.category !== categoryFilter) return false;
        return true;
      })
      .sort((a, b) => parseComparableDate(b.date) - parseComparableDate(a.date));

    return {
      totalReceived: Math.round(totalReceived),
      totalGiven: Math.round(totalGiven),
      staffGiven: Math.round(staffGiven),
      dieselGiven: Math.round(dieselGiven),
      otherGiven: Math.round(otherGiven),
      netBalance: Math.round(totalReceived - totalGiven),
      filteredRows,
    };
  }, [currentSiteKey, directionFilter, categoryFilter, fromDate, toDate, refreshTick]);

  const handlePrintVouchers = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const rowsHtml = voucherSummary.filteredRows
      .map(
        (v, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${v.voucherNo}</strong></td>
            <td>${formatDateDMY(v.date)}</td>
            <td>${v.siteKey}</td>
            <td>${v.direction === 'RECEIVED' ? 'Payment Received' : 'Payment Given'}</td>
            <td>${VOUCHER_CATEGORY_LABELS[v.category]}</td>
            <td><strong>${v.partyName}</strong>${v.notes ? `<br/><span style="color:#64748b;font-size:8.5px;">${v.notes}</span>` : ''}</td>
            <td>${v.paymentMode}</td>
            <td class="right"><strong>₹${v.amount.toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Voucher Register (All Sites) - BILGI BUILDCON RMC</title>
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
          <h1>BILGI BUILDCON RMC — PAYMENT VOUCHER REGISTER (ALL SITES)</h1>
          <div>Received: ₹${voucherSummary.totalReceived.toLocaleString('en-IN')} | Given: ₹${voucherSummary.totalGiven.toLocaleString('en-IN')} (Staff: ₹${voucherSummary.staffGiven.toLocaleString('en-IN')}, Diesel: ₹${voucherSummary.dieselGiven.toLocaleString('en-IN')}, Other: ₹${voucherSummary.otherGiven.toLocaleString('en-IN')}) | Net: ₹${voucherSummary.netBalance.toLocaleString('en-IN')}</div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Voucher No</th>
                <th>Date</th>
                <th>Site</th>
                <th>Type</th>
                <th>Category</th>
                <th>Party / Details</th>
                <th>Mode</th>
                <th class="right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:12px;">No vouchers found.</td></tr>'}</tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Card */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <Receipt className="w-3 h-3" />
              <span>All Sites Vouchers</span>
            </span>
          </div>
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">Payment Vouchers</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            All sites payments received and payments given to staff, diesel, or other expenses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openVoucherModal('RECEIVED', 'CLIENT_PAYMENT')}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 transition cursor-pointer"
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>+ Payment Received</span>
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal('GIVEN', 'STAFF_LABOUR')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-blue-600/25 transition cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>+ Pay Staff</span>
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal('GIVEN', 'DIESEL')}
            className="px-4 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Fuel className="w-4 h-4 text-amber-400" />
            <span>+ Diesel / Expense</span>
          </button>

          <button
            type="button"
            onClick={handlePrintVouchers}
            className="px-3.5 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-slate-200 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Main 3 KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Payment Received
            </span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            ₹{voucherSummary.totalReceived.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            All Sites Receipts Logged
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Payment Given
            </span>
            <ArrowUpRight className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            ₹{voucherSummary.totalGiven.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block truncate">
            Staff: ₹{voucherSummary.staffGiven.toLocaleString('en-IN')} • Diesel: ₹{voucherSummary.dieselGiven.toLocaleString('en-IN')} • Other: ₹{voucherSummary.otherGiven.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Net Voucher Balance
            </span>
            <Wallet className="w-4 h-4 text-cyan-400" />
          </div>
          <div
            className={`text-2xl font-black mt-2 ${
              voucherSummary.netBalance >= 0 ? 'text-cyan-300' : 'text-rose-400'
            }`}
          >
            {voucherSummary.netBalance < 0 ? '-' : ''}₹{Math.abs(voucherSummary.netBalance).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Received minus Given (All Sites)
          </span>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-wrap items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
            {(['ALL', 'RECEIVED', 'GIVEN'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirectionFilter(dir)}
                className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                  directionFilter === dir
                    ? 'bg-cyan-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {dir === 'ALL' ? 'All' : dir === 'RECEIVED' ? 'Received' : 'Given'}
              </button>
            ))}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | VoucherCategoryType)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none cursor-pointer text-xs"
          >
            <option value="ALL">All Categories</option>
            <option value="CLIENT_PAYMENT">Payment Received (Client)</option>
            <option value="STAFF_LABOUR">Staff / Labour Payment</option>
            <option value="DIESEL">Diesel</option>
            <option value="HAULAGE_MATERIAL">Haulage / Material</option>
            <option value="OTHER_EXPENSE">Other Expense</option>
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

          {(fromDate || toDate || directionFilter !== 'ALL' || categoryFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setDirectionFilter('ALL');
                setCategoryFilter('ALL');
              }}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="text-slate-400">
          All Sites • Showing <strong className="text-white">{voucherSummary.filteredRows.length}</strong> voucher(s)
        </div>
      </div>

      {/* Vouchers Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            All Sites Voucher Log (Payments Received & Given)
          </span>
          <span className="text-[11px] text-slate-400">
            {voucherSummary.filteredRows.length} Entry(ies)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Voucher #</th>
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-5">Site</th>
                <th className="py-3.5 px-5">Type</th>
                <th className="py-3.5 px-5">Category</th>
                <th className="py-3.5 px-5">Party / Details</th>
                <th className="py-3.5 px-5">Mode</th>
                <th className="py-3.5 px-5 text-right">Amount (₹)</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {voucherSummary.filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500 font-sans">
                    No vouchers logged yet. Click “+ Payment Received”, “+ Pay Staff”, or “+ Diesel / Expense” to log one.
                  </td>
                </tr>
              ) : (
                voucherSummary.filteredRows.map((v) => {
                  const isReceived = v.direction === 'RECEIVED';
                  return (
                    <tr key={v.id} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-3.5 px-5 font-bold text-cyan-300">{v.voucherNo}</td>
                      <td className="py-3.5 px-5 text-slate-300">{formatDateDMY(v.date)}</td>
                      <td className="py-3.5 px-5 text-slate-300 font-bold">{v.siteKey}</td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                            isReceived
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {isReceived ? 'RECEIVED' : 'GIVEN'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-amber-300">{VOUCHER_CATEGORY_LABELS[v.category]}</td>
                      <td className="py-3.5 px-5 font-sans">
                        <div className="font-bold text-white">{v.partyName}</div>
                        {v.allocations && v.allocations.length > 1 && (
                          <div className="text-[11px] text-cyan-300 font-mono">
                            {v.allocations
                              .map((a) => `${a.partyName}: ₹${a.amount.toLocaleString('en-IN')}`)
                              .join(' • ')}
                          </div>
                        )}
                        {(v.referenceNo || v.notes) && (
                          <div className="text-[11px] text-slate-400">
                            {[v.referenceNo, v.notes].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-slate-400">{v.paymentMode}</td>
                      <td
                        className={`py-3.5 px-5 text-right font-black ${
                          isReceived ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isReceived ? '+' : '-'}₹{v.amount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditVoucherModal(v)}
                            className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                            title="Edit Voucher"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVoucher(v)}
                            className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                            title="Delete Voucher"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Voucher Modal */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div>
                <h3 className="text-white font-bold text-base">
                  {editingVoucherId ? 'Edit Voucher' : `New Voucher (${currentSiteKey})`}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  Payment received or given (staff, diesel, other)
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

            <form onSubmit={handleSaveVoucher} className="p-6 space-y-4 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setVDirection('RECEIVED');
                    setVCategory('CLIENT_PAYMENT');
                  }}
                  className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                    vDirection === 'RECEIVED'
                      ? 'bg-emerald-600/20 border-emerald-400 text-emerald-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Payment Received
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVDirection('GIVEN');
                    if (vCategory === 'CLIENT_PAYMENT') setVCategory('STAFF_LABOUR');
                  }}
                  className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                    vDirection === 'GIVEN'
                      ? 'bg-rose-600/20 border-rose-400 text-rose-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Payment Given
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={vDate}
                    onChange={(e) => setVDate(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 font-bold mb-1">Category *</label>
                  {vDirection === 'RECEIVED' ? (
                    <input
                      type="text"
                      readOnly
                      value="Payment Received (Client)"
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-emerald-300 font-bold outline-none"
                    />
                  ) : (
                    <select
                      value={vCategory}
                      onChange={(e) => setVCategory(e.target.value as VoucherCategoryType)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-amber-300 font-bold outline-none focus:border-cyan-500"
                    >
                      <option value="STAFF_LABOUR">Staff / Labour Payment</option>
                      <option value="DIESEL">Diesel</option>
                      <option value="HAULAGE_MATERIAL">Haulage / Material</option>
                      <option value="OTHER_EXPENSE">Other Expense</option>
                    </select>
                  )}
                </div>
              </div>

              {vDirection === 'RECEIVED' ? (
                <div className="space-y-3 bg-[#0b0f17]/70 border border-[#1e293b] rounded-2xl p-3.5">
                  <div className="flex items-center justify-between">
                    <label className="text-slate-300 font-bold">
                      Received From (Client / Party) & Amount *
                    </label>
                    <button
                      type="button"
                      onClick={handleAddReceivedSiteRow}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 font-bold text-[11px] flex items-center gap-1 cursor-pointer transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Site & Amount</span>
                    </button>
                  </div>

                  {receivedRows.map((row, index) => {
                    const q = row.partyName.trim().toLowerCase();
                    const suggestions = q
                      ? workDoneClients.filter((c) => c.clientName.toLowerCase().includes(q))
                      : workDoneClients;

                    return (
                      <div
                        key={row.id}
                        className="bg-[#121824] border border-[#2a374a] rounded-xl p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase text-cyan-400 font-bold">
                            Site #{index + 1}
                          </span>
                          {receivedRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveReceivedSiteRow(row.id)}
                              className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                              title="Remove site row"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="sm:col-span-2">
                            <input
                              type="text"
                              required
                              placeholder="Type site / client name to find..."
                              value={row.partyName}
                              onChange={(e) => handleReceivedRowNameChange(row.id, e.target.value)}
                              className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                            />
                            {suggestions.length > 0 && (
                              <select
                                value={
                                  workDoneClients.some(
                                    (c) => c.clientName.toLowerCase() === row.partyName.trim().toLowerCase()
                                  )
                                    ? row.partyName
                                    : ''
                                }
                                onChange={(e) => handleReceivedRowPickClient(row.id, e.target.value)}
                                className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-2.5 py-1.5 text-cyan-300 font-mono text-[10px] font-bold outline-none focus:border-cyan-500 mt-1.5"
                              >
                                <option value="">
                                  {q ? `Matching sites (${suggestions.length})...` : 'Pick active site from Total Work Done...'}
                                </option>
                                {suggestions.map((c) => (
                                  <option key={c.clientName} value={c.clientName}>
                                    {c.clientName} — Due: ₹{Math.round(c.balanceDue).toLocaleString('en-IN')} (Paid: ₹{Math.round(c.amountPaid).toLocaleString('en-IN')})
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          <div>
                            <label className="block text-[10px] text-slate-400 font-bold mb-1">
                              Amount (₹) *
                            </label>
                            <input
                              type="number"
                              min="1"
                              step="any"
                              required
                              placeholder="0"
                              value={row.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setReceivedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, amount: val } : r))
                                );
                              }}
                              className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-emerald-400 font-mono font-bold outline-none focus:border-cyan-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#0b0f17] border border-[#2a374a] font-mono">
                    <span className="text-slate-400 text-[11px]">Total Received Amount:</span>
                    <strong className="text-emerald-400 text-sm">
                      ₹{Math.round(computedReceivedTotal).toLocaleString('en-IN')}
                    </strong>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-slate-400 font-bold mb-1">
                      {vCategory === 'STAFF_LABOUR'
                        ? 'Staff / Worker Name *'
                        : vCategory === 'DIESEL'
                          ? 'Pump / Vehicle / Diesel Details *'
                          : 'Payee / Expense Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={
                        vCategory === 'STAFF_LABOUR'
                          ? 'e.g. Staff salary / labour wages'
                          : vCategory === 'DIESEL'
                            ? 'e.g. TM / pump diesel filling'
                            : 'e.g. Site / material expense'
                      }
                      value={vPartyName}
                      onChange={(e) => setVPartyName(e.target.value)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3.5 py-2 text-white outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-400 font-bold mb-1">Amount (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      placeholder="0"
                      value={vAmount}
                      onChange={(e) => setVAmount(e.target.value)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3.5 py-2 text-rose-400 font-mono font-bold outline-none focus:border-cyan-500"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-slate-400 font-bold mb-1">Payment Mode</label>
                <select
                  value={vMode}
                  onChange={(e) => setVMode(e.target.value as VoucherPaymentMode)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                >
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Reference / Bill No</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={vRefNo}
                    onChange={(e) => setVRefNo(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 font-bold mb-1">Remarks</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={vNotes}
                    onChange={(e) => setVNotes(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-500"
                  />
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
                  className={`px-5 py-2 rounded-xl text-white font-bold cursor-pointer transition flex items-center gap-1.5 ${
                    vDirection === 'RECEIVED'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{editingVoucherId ? 'Update Voucher' : 'Save Voucher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VoucherPage;
