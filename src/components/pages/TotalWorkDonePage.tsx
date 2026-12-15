import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardCheck,
  Printer,
  Calendar,
  RotateCcw,
  Building2,
  Truck,
  IndianRupee,
  Layers,
  Search,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Wallet,
  X,
  Check,
  MapPin,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

type PaymentStatusType = 'CLEARED' | 'HALF_PAID' | 'PENDING';

interface PaymentRecord {
  paidAmount: number;
  status: PaymentStatusType;
  updatedAt?: string;
}

interface BillDispatchItem {
  id: string;
  siteKey: string;
  invoiceNo: string;
  date: string;
  siteName: string;
  siteLocation: string;
  clientName: string;
  vehicleNo: string;
  mixGrade: string;
  volumeM3: number;
  unitRate: number;
  discountType?: 'flat' | 'percentage';
  discountValue?: number;
  pumpType?: 'none' | 'static' | 'boom';
  pumpRate?: number;
  applyGst?: boolean;
  grandTotal: number;
  paidAmount: number;
  balanceAmount: number;
  paymentStatus: PaymentStatusType;
}

interface ClientLedgerAccount {
  ledgerKey: string;
  clientName: string;
  sites: string[];
  locations: string[];
  totalLoads: number;
  totalVolumeM3: number;
  totalBilledAmount: number;
  totalPaidAmount: number;
  totalBalanceAmount: number;
  extraPaidAmount: number;
  gradesUsed: string[];
  lastDispatchDate: string;
  bills: BillDispatchItem[];
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return '';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const parseLocationsList = (rawLoc: any, extraList?: any): string[] => {
  const collected: string[] = [];
  const addUnique = (val: any) => {
    const s = String(val || '').trim();
    if (!s) return;
    if (!collected.some((existing) => existing.toLowerCase() === s.toLowerCase())) {
      collected.push(s);
    }
  };

  if (typeof rawLoc === 'string' && rawLoc.trim()) {
    rawLoc.split(/\s*(?:\||,|;)\s*/).forEach(addUnique);
  }
  if (Array.isArray(extraList)) {
    extraList.forEach(addUnique);
  } else if (typeof extraList === 'string' && extraList.trim()) {
    extraList.split(/\s*(?:\||,|;)\s*/).forEach(addUnique);
  }
  return collected;
};

const formatDateDDMMYYYY = (dateStr: string) => {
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

const resolvePaymentState = (
  grandTotal: number,
  saved?: PaymentRecord
): { paidAmount: number; balanceAmount: number; paymentStatus: PaymentStatusType } => {
  const total = Math.max(0, Math.round(Number(grandTotal) || 0));
  if (!saved) {
    return { paidAmount: 0, balanceAmount: total, paymentStatus: 'PENDING' };
  }

  if (saved.status === 'CLEARED') {
    return { paidAmount: total, balanceAmount: 0, paymentStatus: 'CLEARED' };
  }

  const paid = Math.min(Math.max(0, Math.round(Number(saved.paidAmount) || 0)), total);
  const balance = Math.max(0, total - paid);

  if (paid <= 0) {
    return { paidAmount: 0, balanceAmount: total, paymentStatus: 'PENDING' };
  }
  if (balance <= 0) {
    return { paidAmount: total, balanceAmount: 0, paymentStatus: 'CLEARED' };
  }
  return {
    paidAmount: paid,
    balanceAmount: balance,
    paymentStatus: 'HALF_PAID',
  };
};

const computeBillBreakdown = (inv: any) => {
  const vol = Number(inv.volumeM3) || 0;
  const rate = Number(inv.unitRate) || 0;
  const concreteSub = vol * rate;
  const discVal = Number(inv.discountValue) || 0;
  const discAmt =
    inv.discountType === 'percentage'
      ? (concreteSub * Math.min(Math.max(discVal, 0), 100)) / 100
      : Math.min(Math.max(discVal, 0), concreteSub);
  const pumpCharge = inv.pumpType && inv.pumpType !== 'none' ? Number(inv.pumpRate) || 0 : 0;
  const taxable = Math.max(0, concreteSub - discAmt + pumpCharge);
  const gstEnabled = inv.applyGst !== false;
  const gstAmt = gstEnabled ? taxable * 0.18 : 0;
  const computedTotal = Math.round(taxable + gstAmt);

  const explicit =
    inv?.grandTotalINR !== undefined && inv?.grandTotalINR !== null
      ? Number(inv.grandTotalINR)
      : inv?.grandTotal !== undefined && inv?.grandTotal !== null
        ? Number(inv.grandTotal)
        : NaN;

  const total =
    Number.isFinite(explicit) && explicit >= 0 ? Math.round(explicit) : computedTotal;

  return {
    vol,
    rate,
    discAmt: Math.round(discAmt),
    pumpCharge: Math.round(pumpCharge),
    taxable: Math.round(taxable),
    gstAmt: Math.round(gstAmt),
    gstEnabled,
    total,
  };
};

export const TotalWorkDonePage: React.FC = () => {
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedLedgerKey, setSelectedLedgerKey] = useState<string>('ALL');
  const [selectedLocationFilter, setSelectedLocationFilter] = useState<string>('ALL');
  const [accountLocationChoice, setAccountLocationChoice] = useState<Record<string, string>>({});
  const [expandedAccountKey, setExpandedAccountKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Payment modal state
  const [editingBill, setEditingBill] = useState<BillDispatchItem | null>(null);
  const [draftPaid, setDraftPaid] = useState<string>('0');
  const [draftStatus, setDraftStatus] = useState<PaymentStatusType>('PENDING');

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => setRefreshTick((t) => t + 1);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_payments_updated', handleSync);
    window.addEventListener('concrete360_vouchers_updated', handleSync);
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_payments_updated', handleSync);
      window.removeEventListener('concrete360_vouchers_updated', handleSync);
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const ledgerData = useMemo(() => {
    const accountMap: Record<string, ClientLedgerAccount> = {};
    const allBills: BillDispatchItem[] = [];
    const seenBillKeys = new Set<string>();
    const receivedVoucherByKey: Record<string, number> = {};
    const allLocationsSet = new Set<string>();

    // Load registered site locations from Ongoing Sites & registry
    let locationsRegistry: Record<string, string[]> = {};
    let ongoingSitesList: any[] = [];
    try {
      const regRaw = localStorage.getItem('concrete360_site_locations_registry');
      if (regRaw) locationsRegistry = JSON.parse(regRaw) || {};
      const ongoingRaw =
        localStorage.getItem('concrete360_ongoing_sites') ||
        localStorage.getItem('concrete360_sites');
      if (ongoingRaw) {
        const parsed = JSON.parse(ongoingRaw);
        if (Array.isArray(parsed)) ongoingSitesList = parsed;
      }
    } catch {}

    const getRegisteredLocationsForSite = (siteKey: string, clientName: string): string[] => {
      const cleanSite = extractCleanSiteName(siteKey);
      const clientUpper = String(clientName || '').trim().toUpperCase();
      const gathered: string[] = [];
      const addLoc = (val: any) => {
        const s = String(val || '').trim();
        if (!s) return;
        if (!gathered.some((x) => x.toLowerCase() === s.toLowerCase())) {
          gathered.push(s);
        }
      };

      if (Array.isArray(locationsRegistry[cleanSite])) {
        locationsRegistry[cleanSite].forEach(addLoc);
      }
      ongoingSitesList.forEach((s: any) => {
        const sKey = extractCleanSiteName(s?.name || s?.siteName || s?.id);
        const sClient = String(s?.clientName || '').trim().toUpperCase();
        if (sKey === cleanSite || (clientUpper && sClient === clientUpper)) {
          parseLocationsList(s?.location, s?.locations).forEach(addLoc);
        }
      });
      return gathered;
    };

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('concrete360_site_invoices_')) {
          const siteKey = key.replace('concrete360_site_invoices_', '').trim().toUpperCase();
          const invoices = JSON.parse(localStorage.getItem(key) || '[]');

          let paymentMap: Record<string, PaymentRecord> = {};
          try {
            const payRaw = localStorage.getItem(`concrete360_site_payments_${siteKey}`);
            if (payRaw) paymentMap = JSON.parse(payRaw) || {};
          } catch {}

          if (Array.isArray(invoices)) {
            invoices.forEach((inv: any, idx: number) => {
              if (fromDate && inv.date && inv.date < fromDate) return;
              if (toDate && inv.date && inv.date > toDate) return;

              const calc = computeBillBreakdown(inv);
              const rawId = String(inv.id || '').trim();
              const dedupKey =
                rawId ||
                `${siteKey}|${String(inv.invoiceNo || inv.billNo || idx).trim()}|${String(
                  inv.date || ''
                ).trim()}|${calc.vol}|${calc.total}`;

              if (seenBillKeys.has(dedupKey)) return;
              seenBillKeys.add(dedupKey);

              const billId = rawId || dedupKey;
              const clientLabel = String(inv.clientName || siteKey).trim();
              const ledgerKey = clientLabel.toUpperCase();
              const grade = String(inv.mixGrade || 'M25').toUpperCase();
              const registeredLocs = getRegisteredLocationsForSite(siteKey, clientLabel);
              const resolvedSite = String(inv.projectSite || siteKey).trim();
              const resolvedLocation = String(
                inv.siteLocation || inv.siteAddress || registeredLocs[0] || resolvedSite
              ).trim();

              if (resolvedLocation) allLocationsSet.add(resolvedLocation);
              registeredLocs.forEach((l) => allLocationsSet.add(l));

              const pay = resolvePaymentState(calc.total, paymentMap[billId]);

              const billItem: BillDispatchItem = {
                id: billId,
                siteKey,
                invoiceNo: String(inv.invoiceNo || `INV-${idx + 1}`),
                date: String(inv.date || ''),
                siteName: resolvedSite,
                siteLocation: resolvedLocation,
                clientName: clientLabel,
                vehicleNo: String(inv.vehicleNo || 'N/A').trim(),
                mixGrade: grade,
                volumeM3: calc.vol,
                unitRate: calc.rate,
                discountType: inv.discountType,
                discountValue: Number(inv.discountValue) || 0,
                pumpType: inv.pumpType || 'none',
                pumpRate: Number(inv.pumpRate) || 0,
                applyGst: calc.gstEnabled,
                grandTotal: calc.total,
                paidAmount: pay.paidAmount,
                balanceAmount: pay.balanceAmount,
                paymentStatus: pay.paymentStatus,
              };

              allBills.push(billItem);

              if (!accountMap[ledgerKey]) {
                accountMap[ledgerKey] = {
                  ledgerKey,
                  clientName: clientLabel,
                  sites: [],
                  locations: [...registeredLocs],
                  totalLoads: 0,
                  totalVolumeM3: 0,
                  totalBilledAmount: 0,
                  totalPaidAmount: 0,
                  totalBalanceAmount: 0,
                  extraPaidAmount: 0,
                  gradesUsed: [],
                  lastDispatchDate: billItem.date,
                  bills: [],
                };
              }

              const acc = accountMap[ledgerKey];
              acc.totalLoads += 1;
              acc.totalVolumeM3 = Number((acc.totalVolumeM3 + calc.vol).toFixed(2));
              acc.totalBilledAmount += calc.total;
              acc.totalPaidAmount += pay.paidAmount;
              acc.bills.push(billItem);

              if (billItem.siteName && !acc.sites.includes(billItem.siteName)) {
                acc.sites.push(billItem.siteName);
              }
              if (
                billItem.siteLocation &&
                !acc.locations.some(
                  (l) => l.toLowerCase() === billItem.siteLocation.toLowerCase()
                )
              ) {
                acc.locations.push(billItem.siteLocation);
              }
              if (!acc.gradesUsed.includes(grade)) {
                acc.gradesUsed.push(grade);
              }
              if (billItem.date && billItem.date > acc.lastDispatchDate) {
                acc.lastDispatchDate = billItem.date;
              }
            });
          }
        }
      }

      // Include deduplicated RECEIVED vouchers logged in Voucher page
      const seenVoucherIds = new Set<string>();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith('concrete360_site_vouchers_')) continue;
        const siteKey = key.replace('concrete360_site_vouchers_', '').trim().toUpperCase();
        const vouchers = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(vouchers)) continue;

        vouchers.forEach((v: any, vIdx: number) => {
          if (v?.direction !== 'RECEIVED' || v?.category === 'RENTED_VEHICLE') return;
          if (fromDate && v.date && v.date < fromDate) return;
          if (toDate && v.date && v.date > toDate) return;

          const vId = String(v?.id || '').trim();
          const vKey =
            vId ||
            `${siteKey}|${v?.date || ''}|${v?.partyName || ''}|${v?.amount || 0}|${vIdx}`;
          if (seenVoucherIds.has(vKey)) return;
          seenVoucherIds.add(vKey);

          const lines =
            Array.isArray(v.allocations) && v.allocations.length > 0
              ? v.allocations
              : [{ partyName: v.partyName || siteKey, amount: Number(v.amount) || 0 }];

          lines.forEach((ln: any) => {
            const amt = Math.max(0, Math.round(Number(ln.amount) || 0));
            if (amt <= 0) return;
            const partyLabel = String(ln.partyName || v.partyName || siteKey).trim();
            const matchedKey = Object.keys(accountMap).find(
              (k) =>
                k === partyLabel.toUpperCase() ||
                accountMap[k].sites.some((s) => s.toUpperCase() === partyLabel.toUpperCase())
            );
            if (matchedKey) {
              receivedVoucherByKey[matchedKey] = (receivedVoucherByKey[matchedKey] || 0) + amt;
            }
          });
        });
      }
    } catch {}

    const allAccounts = Object.values(accountMap).map((acc) => {
      const voucherPaid = receivedVoucherByKey[acc.ledgerKey] || 0;
      const grossPaid = acc.totalPaidAmount + voucherPaid;
      const balanceDue = Math.max(0, acc.totalBilledAmount - grossPaid);
      const extraPaid = Math.max(0, grossPaid - acc.totalBilledAmount);

      return {
        ...acc,
        totalPaidAmount: grossPaid,
        totalBalanceAmount: balanceDue,
        extraPaidAmount: extraPaid,
        bills: [...acc.bills].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
      };
    });

    allAccounts.sort((a, b) => b.totalBilledAmount - a.totalBilledAmount);

    const q = searchQuery.trim().toLowerCase();
    const filteredAccounts = allAccounts.filter((acc) => {
      if (selectedLedgerKey !== 'ALL' && acc.ledgerKey !== selectedLedgerKey) return false;
      if (selectedLocationFilter !== 'ALL') {
        const targetLoc = selectedLocationFilter.toLowerCase();
        const matchesLoc =
          acc.locations.some((l) => l.toLowerCase() === targetLoc) ||
          acc.bills.some(
            (b) =>
              b.siteLocation.toLowerCase() === targetLoc ||
              b.siteName.toLowerCase() === targetLoc
          );
        if (!matchesLoc) return false;
      }
      if (!q) return true;
      const inAccount =
        acc.clientName.toLowerCase().includes(q) ||
        acc.sites.some((s) => s.toLowerCase().includes(q)) ||
        acc.locations.some((l) => l.toLowerCase().includes(q)) ||
        acc.gradesUsed.some((g) => g.toLowerCase().includes(q));
      const inBills = acc.bills.some(
        (b) =>
          b.invoiceNo.toLowerCase().includes(q) ||
          b.vehicleNo.toLowerCase().includes(q) ||
          b.siteName.toLowerCase().includes(q) ||
          b.siteLocation.toLowerCase().includes(q) ||
          b.mixGrade.toLowerCase().includes(q)
      );
      return inAccount || inBills;
    });

    const filteredBills = filteredAccounts.flatMap((acc) => acc.bills);
    const grandTotalVolumeM3 = Number(
      filteredAccounts.reduce((sum, a) => sum + a.totalVolumeM3, 0).toFixed(2)
    );
    const grandTotalLoads = filteredAccounts.reduce((sum, a) => sum + a.totalLoads, 0);
    const grandTotalAmount = Math.round(
      filteredAccounts.reduce((sum, a) => sum + a.totalBilledAmount, 0)
    );
    const grandTotalPaid = Math.round(
      filteredAccounts.reduce((sum, a) => sum + a.totalPaidAmount, 0)
    );
    const grandTotalBalance = Math.round(
      filteredAccounts.reduce((sum, a) => sum + a.totalBalanceAmount, 0)
    );
    const grandTotalExtraPaid = Math.round(
      filteredAccounts.reduce((sum, a) => sum + a.extraPaidAmount, 0)
    );

    return {
      allAccounts,
      allLocations: Array.from(allLocationsSet).sort(),
      filteredAccounts,
      filteredBills,
      grandTotalVolumeM3,
      grandTotalLoads,
      grandTotalAmount,
      grandTotalPaid,
      grandTotalBalance,
      grandTotalExtraPaid,
      totalAllBillsCount: allBills.length,
    };
  }, [fromDate, toDate, searchQuery, selectedLedgerKey, selectedLocationFilter, refreshTick]);

  const handleOpenBillPaymentModal = (e: React.MouseEvent, bill: BillDispatchItem) => {
    e.stopPropagation();
    setEditingBill(bill);
    setDraftStatus(bill.paymentStatus);
    setDraftPaid(String(bill.paidAmount));
  };

  const handleSaveBillPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBill) return;

    const total = Math.max(0, Math.round(editingBill.grandTotal));
    let paid = Math.min(Math.max(0, Math.round(Number(draftPaid) || 0)), total);
    let finalStatus: PaymentStatusType = draftStatus;

    if (draftStatus === 'CLEARED') {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (draftStatus === 'PENDING' && paid <= 0) {
      paid = 0;
      finalStatus = 'PENDING';
    } else if (paid >= total && total > 0) {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (paid > 0) {
      finalStatus = 'HALF_PAID';
    } else {
      paid = 0;
      finalStatus = 'PENDING';
    }

    try {
      const payKey = `concrete360_site_payments_${editingBill.siteKey}`;
      const existingRaw = localStorage.getItem(payKey);
      const existingMap: Record<string, PaymentRecord> = existingRaw ? JSON.parse(existingRaw) || {} : {};
      const updatedAt = new Date().toISOString();
      existingMap[editingBill.id] = {
        paidAmount: paid,
        status: finalStatus,
        updatedAt,
      };
      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(payKey, JSON.stringify(existingMap));
      });
      if (supabase) {
        const cleanSite = String(editingBill.siteKey || '').trim().toUpperCase();
        cloudStorage.markLocalWrite();
        void (supabase as any).from('site_payments').upsert({
          id: `${cleanSite}__${editingBill.id}`,
          site_name: cleanSite,
          bill_id: editingBill.id,
          paid_amount: paid,
          status: finalStatus,
          updated_at: updatedAt,
        }, { onConflict: 'id' });
      }
    } catch {}

    setEditingBill(null);
    setRefreshTick((t) => t + 1);
  };

  const handlePrintLedgerReport = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const sectionsHtml = ledgerData.filteredAccounts
      .map((acc, idx) => {
        const chosenLoc = accountLocationChoice[acc.ledgerKey] || 'ALL';
        const visibleBills =
          chosenLoc === 'ALL'
            ? acc.bills
            : acc.bills.filter(
                (b) =>
                  b.siteLocation.toLowerCase() === chosenLoc.toLowerCase() ||
                  b.siteName.toLowerCase() === chosenLoc.toLowerCase()
              );

        const billRows = visibleBills
          .map((b, bIdx) => {
            const calc = computeBillBreakdown(b);
            return `
              <tr>
                <td>${bIdx + 1}</td>
                <td>${formatDateDDMMYYYY(b.date)}</td>
                <td><strong>${b.invoiceNo}</strong></td>
                <td>${b.siteLocation || b.siteName}</td>
                <td>${b.vehicleNo}</td>
                <td>${b.mixGrade}</td>
                <td class="right">${b.volumeM3.toFixed(2)} m³</td>
                <td class="right">₹${calc.total.toLocaleString('en-IN')}</td>
                <td class="right">₹${b.paidAmount.toLocaleString('en-IN')}</td>
                <td class="right"><strong>₹${b.balanceAmount.toLocaleString('en-IN')}</strong></td>
              </tr>
            `;
          })
          .join('');

        const footerBalanceCell =
          acc.extraPaidAmount > 0
            ? `<strong class="extra-val">Extra Paid: +₹${Math.round(acc.extraPaidAmount).toLocaleString('en-IN')} Cr</strong>`
            : `<strong class="bal-val">Balance: ₹${Math.round(acc.totalBalanceAmount).toLocaleString('en-IN')}</strong>`;

        return `
          <div class="ledger-block">
            <div class="ledger-title">
              <span>${idx + 1}. Ledger Account: <strong>${acc.clientName}</strong> (${
          chosenLoc === 'ALL' ? acc.locations.join(', ') || acc.sites.join(', ') : chosenLoc
        })</span>
              <span>Bills: <strong>${visibleBills.length}</strong> | Qty: <strong>${acc.totalVolumeM3.toFixed(2)} m³</strong></span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Date</th>
                  <th>Bill / Inv No</th>
                  <th>Location / Site</th>
                  <th>Vehicle No</th>
                  <th>Grade</th>
                  <th class="right">Qty</th>
                  <th class="right">Bill Total</th>
                  <th class="right">Paid</th>
                  <th class="right">Balance</th>
                </tr>
              </thead>
              <tbody>
                ${billRows}
              </tbody>
              <tfoot>
                <tr class="ledger-footer-row">
                  <td colspan="6" class="right">
                    <strong>STATEMENT SUMMARY (${acc.clientName} — ${acc.totalLoads} Bills):</strong>
                  </td>
                  <td class="right"><strong>${acc.totalVolumeM3.toFixed(2)} m³</strong></td>
                  <td class="right"><strong>Billed: ₹${Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}</strong></td>
                  <td class="right"><strong class="paid-val">Paid: ₹${Math.round(acc.totalPaidAmount).toLocaleString('en-IN')}</strong></td>
                  <td class="right">${footerBalanceCell}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        `;
      })
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Client Ledger & Bills Statement - BILGI BUILDCON RMC</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; line-height: 1.35; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; }
            .header h1 { margin: 0; font-size: 17px; font-weight: 900; }
            .ledger-block { margin-bottom: 16px; page-break-inside: avoid; }
            .ledger-title { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 5px 8px; font-weight: 700; display: flex; justify-content: space-between; font-size: 10px; }
            table { width: 100%; border-collapse: collapse; margin-top: 4px; }
            th { background: #0f172a; color: #fff; padding: 5px 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            tr.ledger-footer-row td {
              background: #e2e8f0;
              border-top: 2px solid #0f172a;
              border-bottom: 2px solid #0f172a;
              font-size: 10px;
              padding: 7px 6px;
              color: #0f172a;
            }
            .paid-val { color: #047857; }
            .extra-val { color: #0369a1; }
            .bal-val { color: #b45309; }
            .right { text-align: right; }
            .grand-box { margin-top: 12px; border-top: 2px solid #0f172a; padding-top: 8px; display: flex; justify-content: flex-end; gap: 18px; font-weight: 800; font-size: 10.5px; flex-wrap: wrap; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>BILGI BUILDCON RMC</h1>
              <div style="font-size:9.5px;color:#475569;">Client Ledger Account & Work Done Bills Statement</div>
            </div>
            <div style="text-align:right;font-size:9.5px;">
              Printed: <strong>${formatDateDDMMYYYY(new Date().toISOString().split('T')[0])}</strong>
              ${searchQuery ? `<br/>Search: <strong>${searchQuery}</strong>` : ''}
              ${selectedLocationFilter !== 'ALL' ? `<br/>Location: <strong>${selectedLocationFilter}</strong>` : ''}
              ${fromDate || toDate ? `<br/>Period: ${fromDate ? formatDateDDMMYYYY(fromDate) : 'Start'} to ${toDate ? formatDateDDMMYYYY(toDate) : 'Present'}` : ''}
            </div>
          </div>

          ${sectionsHtml || '<div style="text-align:center;padding:20px;">No ledger records match the current filter.</div>'}

          <div class="grand-box">
            <span>Volume: ${ledgerData.grandTotalVolumeM3.toFixed(2)} m³</span>
            <span>Total Billed: ₹${ledgerData.grandTotalAmount.toLocaleString('en-IN')}</span>
            <span>Total Paid: ₹${ledgerData.grandTotalPaid.toLocaleString('en-IN')}</span>
            <span>Balance Due: ₹${ledgerData.grandTotalBalance.toLocaleString('en-IN')}</span>
            ${ledgerData.grandTotalExtraPaid > 0 ? `<span class="extra-val">Extra Paid (Credit): +₹${ledgerData.grandTotalExtraPaid.toLocaleString('en-IN')}</span>` : ''}
          </div>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
            BILGI BUILDCON RMC • CLIENT LEDGER & WORK DONE BILLS
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-emerald-400" />
            <span>Total Work Done & Client Ledger</span>
          </h2>
        </div>

        <button
          type="button"
          onClick={handlePrintLedgerReport}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center gap-2 cursor-pointer transition shrink-0"
        >
          <Printer className="w-4 h-4" />
          <span>Print Ledger & Bills</span>
        </button>
      </div>

      {/* Ledger Search, Account Picker, Location Dropdown & Date Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col lg:flex-row lg:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client, site, location, bill..."
              aria-label="Search ledger by client or site name"
              className="bg-transparent text-white outline-none placeholder-slate-500 text-xs w-full"
            />
          </div>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <BookOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <select
              value={selectedLedgerKey}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedLedgerKey(val);
                if (val !== 'ALL') setExpandedAccountKey(val);
              }}
              aria-label="Select client ledger account"
              className="bg-transparent text-white outline-none cursor-pointer text-xs"
            >
              <option value="ALL" className="bg-[#0b1322] text-white">All Client Ledgers</option>
              {ledgerData.allAccounts.map((acc) => (
                <option key={acc.ledgerKey} value={acc.ledgerKey} className="bg-[#0b1322] text-white">
                  {acc.clientName} ({acc.totalLoads} bills)
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-cyan-500/40 px-3 py-2 rounded-xl">
            <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-slate-400 text-[10px] font-bold uppercase">Location:</span>
            <select
              value={selectedLocationFilter}
              onChange={(e) => setSelectedLocationFilter(e.target.value)}
              aria-label="Filter by site location"
              className="bg-transparent text-cyan-200 font-bold outline-none cursor-pointer text-xs"
            >
              <option value="ALL" className="bg-[#0b1322] text-white">All Locations</option>
              {ledgerData.allLocations.map((loc) => (
                <option key={loc} value={loc} className="bg-[#0b1322] text-white">
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <Calendar className="w-3.5 h-3.5 text-cyan-400" />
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

          {(fromDate || toDate || searchQuery || selectedLedgerKey !== 'ALL' || selectedLocationFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setSearchQuery('');
                setSelectedLedgerKey('ALL');
                setSelectedLocationFilter('ALL');
              }}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 rounded-xl transition cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="text-slate-400 text-right">
          Ledger Accounts: <strong className="text-white">{ledgerData.filteredAccounts.length}</strong> • Bills:{' '}
          <strong className="text-emerald-400">{ledgerData.filteredBills.length}</strong>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            <span>TOTAL CONCRETE SUPPLIED</span>
          </span>
          <div className="text-2xl font-black text-white mt-2">
            {ledgerData.grandTotalVolumeM3.toFixed(2)} <span className="text-xs font-bold text-cyan-400">m³</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">{ledgerData.grandTotalLoads} bill(s) across {ledgerData.filteredAccounts.length} account(s)</p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" />
            <span>TOTAL BILLED AMOUNT</span>
          </span>
          <div className="text-2xl font-black text-white mt-2">
            ₹{ledgerData.grandTotalAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Gross billed value</p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
            <IndianRupee className="w-3.5 h-3.5" />
            <span>TOTAL AMOUNT PAID</span>
          </span>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            ₹{ledgerData.grandTotalPaid.toLocaleString('en-IN')}
          </div>
          {ledgerData.grandTotalExtraPaid > 0 ? (
            <p className="text-[11px] text-cyan-300 font-bold mt-1">
              Includes +₹{ledgerData.grandTotalExtraPaid.toLocaleString('en-IN')} extra paid credit
            </p>
          ) : (
            <p className="text-[11px] text-slate-400 mt-1">Cleared, voucher & advance received</p>
          )}
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5" />
            <span>BALANCE DUE</span>
          </span>
          <div className="text-2xl font-black text-amber-400 mt-2">
            ₹{ledgerData.grandTotalBalance.toLocaleString('en-IN')}
          </div>
          {ledgerData.grandTotalExtraPaid > 0 ? (
            <p className="text-[11px] text-cyan-300 font-bold mt-1">
              Extra Paid (Advance): +₹{ledgerData.grandTotalExtraPaid.toLocaleString('en-IN')}
            </p>
          ) : (
            <p className="text-[11px] text-slate-400 mt-1">Pending ledger balance</p>
          )}
        </div>
      </div>

      {/* Client Ledger Accounts Table with Expandable Bills & Location Dropdown */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Client Ledger Accounts & Bill Details (Click a row to view bills & switch location)
            </h3>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-5">Client / Ledger Name</th>
                <th className="py-4 px-5">Site(s) & Locations</th>
                <th className="py-4 px-5">Last Bill Date</th>
                <th className="py-4 px-5">Volume</th>
                <th className="py-4 px-5 text-right">Total Billed</th>
                <th className="py-4 px-5 text-right">Amount Paid</th>
                <th className="py-4 px-5 text-right">Balance Due / Extra Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {ledgerData.filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center text-slate-500 font-sans">
                    No client ledger records found matching your search or filter.
                  </td>
                </tr>
              ) : (
                ledgerData.filteredAccounts.map((acc) => {
                  const isExpanded = expandedAccountKey === acc.ledgerKey || ledgerData.filteredAccounts.length === 1;
                  const activeClientLoc = accountLocationChoice[acc.ledgerKey] || 'ALL';
                  const locationChoices = Array.from(
                    new Set([...acc.locations, ...acc.sites].filter(Boolean))
                  );
                  const visibleBills =
                    activeClientLoc === 'ALL'
                      ? acc.bills
                      : acc.bills.filter(
                          (b) =>
                            b.siteLocation.toLowerCase() === activeClientLoc.toLowerCase() ||
                            b.siteName.toLowerCase() === activeClientLoc.toLowerCase()
                        );

                  return (
                    <React.Fragment key={acc.ledgerKey}>
                      <tr
                        onClick={() =>
                          setExpandedAccountKey((prev) => (prev === acc.ledgerKey ? null : acc.ledgerKey))
                        }
                        className="hover:bg-[#0e1728] transition-colors cursor-pointer"
                      >
                        <td className="py-4 px-5 font-sans font-bold text-cyan-300">
                          <div className="inline-flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span>{acc.clientName}</span>
                          </div>
                        </td>
                        <td className="py-4 px-5 font-bold text-white">
                          <div>{acc.sites.join(', ')}</div>
                          {acc.locations.length > 0 && (
                            <div className="text-[10px] text-cyan-300 mt-0.5">
                              Locations: {acc.locations.join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-5 text-slate-400">{formatDateDDMMYYYY(acc.lastDispatchDate)}</td>
                        <td className="py-4 px-5 font-extrabold text-cyan-300">{acc.totalVolumeM3.toFixed(2)} m³</td>
                        <td className="py-4 px-5 text-right font-bold text-white">
                          ₹{Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}
                        </td>
                        <td className="py-4 px-5 text-right font-extrabold text-emerald-400">
                          ₹{Math.round(acc.totalPaidAmount).toLocaleString('en-IN')}
                        </td>
                        <td className="py-4 px-5 text-right font-extrabold">
                          {acc.extraPaidAmount > 0 ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-400/40 text-cyan-300 text-[11px] font-black">
                                Extra: +₹{Math.round(acc.extraPaidAmount).toLocaleString('en-IN')} Cr
                              </span>
                            </div>
                          ) : (
                            <span className="text-amber-400">
                              ₹{Math.round(acc.totalBalanceAmount).toLocaleString('en-IN')}
                            </span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#070d1a]">
                          <td colSpan={7} className="p-4 border-t border-[#1b273d]">
                            <div className="bg-[#0b1322] border border-[#1e2d44] rounded-2xl overflow-hidden">
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="px-4 py-3 bg-[#0e1728] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center gap-3">
                                  <span className="font-bold text-cyan-300 uppercase">
                                    Ledger Statement — {acc.clientName} ({visibleBills.length} of {acc.bills.length} Bill{acc.bills.length === 1 ? '' : 's'})
                                  </span>

                                  {locationChoices.length > 0 && (
                                    <div className="flex items-center gap-2 bg-[#070d1a] border border-cyan-500/40 px-3 py-1.5 rounded-xl">
                                      <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                                      <span className="text-[10px] font-bold uppercase text-slate-400">
                                        Location:
                                      </span>
                                      <select
                                        value={activeClientLoc}
                                        onChange={(e) =>
                                          setAccountLocationChoice((prev) => ({
                                            ...prev,
                                            [acc.ledgerKey]: e.target.value,
                                          }))
                                        }
                                        aria-label={`Select location for ${acc.clientName}`}
                                        className="bg-transparent text-cyan-200 font-bold outline-none cursor-pointer text-xs"
                                      >
                                        <option value="ALL" className="bg-[#0b1322] text-white">
                                          All Locations ({acc.bills.length})
                                        </option>
                                        {locationChoices.map((loc) => (
                                          <option key={loc} value={loc} className="bg-[#0b1322] text-white">
                                            {loc}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}
                                </div>

                                <span className="text-slate-400">
                                  Total Qty: <strong className="text-white">{acc.totalVolumeM3.toFixed(2)} m³</strong>
                                </span>
                              </div>

                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase text-slate-400 bg-[#070d1a]">
                                      <th className="py-2.5 px-4">Date</th>
                                      <th className="py-2.5 px-4">Bill / Invoice No</th>
                                      <th className="py-2.5 px-4">Location / Site</th>
                                      <th className="py-2.5 px-4">Vehicle / Grade</th>
                                      <th className="py-2.5 px-4 text-right">Volume</th>
                                      <th className="py-2.5 px-4 text-right">Bill Amount</th>
                                      <th className="py-2.5 px-4 text-right">Paid</th>
                                      <th className="py-2.5 px-4 text-right">Balance</th>
                                      <th className="py-2.5 px-4 text-right">Payment</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#121c2d]">
                                    {visibleBills.map((bill) => {
                                      const calc = computeBillBreakdown(bill);
                                      return (
                                        <tr key={bill.id} className="hover:bg-[#0e1728]/70">
                                          <td className="py-2.5 px-4 text-slate-300">{formatDateDDMMYYYY(bill.date)}</td>
                                          <td className="py-2.5 px-4 font-bold text-blue-300">{bill.invoiceNo}</td>
                                          <td className="py-2.5 px-4 text-slate-200">
                                            <div className="font-bold text-cyan-200">{bill.siteLocation || bill.siteName}</div>
                                            {bill.siteLocation && bill.siteName && bill.siteLocation !== bill.siteName && (
                                              <div className="text-[10px] text-slate-400">{bill.siteName}</div>
                                            )}
                                          </td>
                                          <td className="py-2.5 px-4 text-amber-400 font-bold">
                                            {bill.vehicleNo} <span className="text-cyan-300">({bill.mixGrade})</span>
                                          </td>
                                          <td className="py-2.5 px-4 text-right font-bold text-white">{bill.volumeM3.toFixed(2)} m³</td>
                                          <td className="py-2.5 px-4 text-right font-bold text-white">
                                            ₹{calc.total.toLocaleString('en-IN')}
                                          </td>
                                          <td className="py-2.5 px-4 text-right font-extrabold text-emerald-400">
                                            ₹{bill.paidAmount.toLocaleString('en-IN')}
                                          </td>
                                          <td className="py-2.5 px-4 text-right font-extrabold text-amber-400">
                                            ₹{bill.balanceAmount.toLocaleString('en-IN')}
                                          </td>
                                          <td className="py-2.5 px-4 text-right">
                                            <button
                                              type="button"
                                              onClick={(e) => handleOpenBillPaymentModal(e, bill)}
                                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition ${
                                                bill.paymentStatus === 'CLEARED'
                                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                                  : bill.paymentStatus === 'HALF_PAID'
                                                    ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30'
                                                    : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                              }`}
                                            >
                                              {bill.paymentStatus === 'CLEARED'
                                                ? 'Cleared'
                                                : bill.paymentStatus === 'HALF_PAID'
                                                  ? 'Half Paid'
                                                  : 'Update'}
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>

                              <div className="px-4 py-3.5 bg-[#0e1728] border-t-2 border-cyan-500/40 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                                <span className="text-[11px] font-black uppercase tracking-wider text-slate-200">
                                  Statement Summary ({acc.bills.length} Bills • {acc.totalVolumeM3.toFixed(2)} m³)
                                </span>

                                <div className="flex flex-wrap items-center gap-2.5">
                                  <div className="px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-400/40 text-blue-200">
                                    <span className="text-[10px] uppercase text-blue-300 mr-1.5">Billed:</span>
                                    <strong className="text-sm font-black text-white">
                                      ₹{Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}
                                    </strong>
                                  </div>

                                  <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                                    <span className="text-[10px] uppercase text-emerald-300 mr-1.5">Paid:</span>
                                    <strong className="text-sm font-black text-emerald-300">
                                      ₹{Math.round(acc.totalPaidAmount).toLocaleString('en-IN')}
                                    </strong>
                                  </div>

                                  {acc.extraPaidAmount > 0 ? (
                                    <div className="px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-200">
                                      <span className="text-[10px] uppercase text-cyan-300 mr-1.5">Extra Paid (Credit):</span>
                                      <strong className="text-sm font-black text-cyan-300">
                                        +₹{Math.round(acc.extraPaidAmount).toLocaleString('en-IN')}
                                      </strong>
                                    </div>
                                  ) : (
                                    <div
                                      className={`px-3 py-1.5 rounded-xl border ${
                                        Math.round(acc.totalBalanceAmount) > 0
                                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                          : 'bg-slate-800/80 border-slate-600/50 text-slate-200'
                                      }`}
                                    >
                                      <span className="text-[10px] uppercase text-amber-300 mr-1.5">Balance:</span>
                                      <strong className="text-sm font-black text-amber-300">
                                        ₹{Math.round(acc.totalBalanceAmount).toLocaleString('en-IN')}
                                      </strong>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bill Payment Modal */}
      {editingBill && (
        <div
          onClick={() => setEditingBill(null)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-white font-bold text-base">Bill Payment & Balance</h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {editingBill.invoiceNo} • {editingBill.siteLocation || editingBill.siteName} • Bill Total: ₹{editingBill.grandTotal.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingBill(null)}
                className="text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBillPayment} className="p-6 space-y-4 text-xs font-mono">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDraftStatus('CLEARED');
                    setDraftPaid(String(editingBill.grandTotal));
                  }}
                  className={`py-2 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftStatus === 'CLEARED'
                      ? 'bg-emerald-600/25 border-emerald-400 text-emerald-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Clear Full
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftStatus('HALF_PAID');
                    setDraftPaid(String(Math.round(editingBill.grandTotal / 2)));
                  }}
                  className={`py-2 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftStatus === 'HALF_PAID'
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Half Paid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftStatus('PENDING');
                    setDraftPaid('0');
                  }}
                  className={`py-2 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftStatus === 'PENDING'
                      ? 'bg-amber-600/25 border-amber-400 text-amber-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Pending
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Amount Paid / Advance (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={editingBill.grandTotal}
                  value={draftPaid}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftPaid(val);
                    const num = Math.max(0, Number(val) || 0);
                    if (num >= editingBill.grandTotal && editingBill.grandTotal > 0) {
                      setDraftStatus('CLEARED');
                    } else if (num > 0) {
                      setDraftStatus('HALF_PAID');
                    } else {
                      setDraftStatus('PENDING');
                    }
                  }}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-emerald-300 font-bold text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-[#0b1322] border border-[#1e293b] rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-slate-400">
                  <span>Bill Total:</span>
                  <span className="text-white font-bold">₹{editingBill.grandTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Amount Paid:</span>
                  <span className="font-bold">
                    ₹{Math.min(Math.max(0, Number(draftPaid) || 0), editingBill.grandTotal).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300 border-t border-[#1e293b] pt-1.5 font-bold">
                  <span>Balance Due:</span>
                  <span>
                    ₹{Math.max(
                      0,
                      editingBill.grandTotal -
                        Math.min(Math.max(0, Number(draftPaid) || 0), editingBill.grandTotal)
                    ).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBill(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TotalWorkDonePage;
