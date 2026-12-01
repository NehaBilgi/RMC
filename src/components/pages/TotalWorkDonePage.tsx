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
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';

interface BillDispatchItem {
  id: string;
  invoiceNo: string;
  date: string;
  siteName: string;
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
}

interface ClientLedgerAccount {
  ledgerKey: string;
  clientName: string;
  sites: string[];
  totalLoads: number;
  totalVolumeM3: number;
  totalBilledAmount: number;
  gradesUsed: string[];
  lastDispatchDate: string;
  bills: BillDispatchItem[];
}

const formatDateDDMMYYYY = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateStr;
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
  const total = inv.grandTotal !== undefined && inv.grandTotal !== null
    ? Number(inv.grandTotal) || 0
    : Math.round(taxable + gstAmt);

  return {
    vol,
    rate,
    discAmt: Math.round(discAmt),
    pumpCharge: Math.round(pumpCharge),
    taxable: Math.round(taxable),
    gstAmt: Math.round(gstAmt),
    gstEnabled,
    total: Math.round(total),
  };
};

export const TotalWorkDonePage: React.FC = () => {
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedLedgerKey, setSelectedLedgerKey] = useState<string>('ALL');
  const [expandedAccountKey, setExpandedAccountKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => setRefreshTick((t) => t + 1);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const ledgerData = useMemo(() => {
    const accountMap: Record<string, ClientLedgerAccount> = {};
    const allBills: BillDispatchItem[] = [];

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('concrete360_site_invoices_')) {
          const siteKey = key.replace('concrete360_site_invoices_', '').trim().toUpperCase();
          const invoices = JSON.parse(localStorage.getItem(key) || '[]');

          if (Array.isArray(invoices)) {
            invoices.forEach((inv: any, idx: number) => {
              if (fromDate && inv.date && inv.date < fromDate) return;
              if (toDate && inv.date && inv.date > toDate) return;

              const clientLabel = String(inv.clientName || siteKey).trim();
              const ledgerKey = clientLabel.toUpperCase();
              const grade = String(inv.mixGrade || 'M25').toUpperCase();
              const calc = computeBillBreakdown(inv);

              const billItem: BillDispatchItem = {
                id: String(inv.id || `${siteKey}-${idx}`),
                invoiceNo: String(inv.invoiceNo || `INV-${idx + 1}`),
                date: String(inv.date || ''),
                siteName: String(inv.projectSite || siteKey).trim(),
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
              };

              allBills.push(billItem);

              if (!accountMap[ledgerKey]) {
                accountMap[ledgerKey] = {
                  ledgerKey,
                  clientName: clientLabel,
                  sites: [],
                  totalLoads: 0,
                  totalVolumeM3: 0,
                  totalBilledAmount: 0,
                  gradesUsed: [],
                  lastDispatchDate: billItem.date,
                  bills: [],
                };
              }

              const acc = accountMap[ledgerKey];
              acc.totalLoads += 1;
              acc.totalVolumeM3 = Number((acc.totalVolumeM3 + calc.vol).toFixed(2));
              acc.totalBilledAmount += calc.total;
              acc.bills.push(billItem);

              if (billItem.siteName && !acc.sites.includes(billItem.siteName)) {
                acc.sites.push(billItem.siteName);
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
    } catch {}

    const allAccounts = Object.values(accountMap).map((acc) => ({
      ...acc,
      bills: [...acc.bills].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    }));

    allAccounts.sort((a, b) => b.totalBilledAmount - a.totalBilledAmount);

    const q = searchQuery.trim().toLowerCase();
    const filteredAccounts = allAccounts.filter((acc) => {
      if (selectedLedgerKey !== 'ALL' && acc.ledgerKey !== selectedLedgerKey) return false;
      if (!q) return true;
      const inAccount =
        acc.clientName.toLowerCase().includes(q) ||
        acc.sites.some((s) => s.toLowerCase().includes(q)) ||
        acc.gradesUsed.some((g) => g.toLowerCase().includes(q));
      const inBills = acc.bills.some(
        (b) =>
          b.invoiceNo.toLowerCase().includes(q) ||
          b.vehicleNo.toLowerCase().includes(q) ||
          b.siteName.toLowerCase().includes(q) ||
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

    return {
      allAccounts,
      filteredAccounts,
      filteredBills,
      grandTotalVolumeM3,
      grandTotalLoads,
      grandTotalAmount,
      totalAllBillsCount: allBills.length,
    };
  }, [fromDate, toDate, searchQuery, selectedLedgerKey, refreshTick]);

  const handlePrintLedgerReport = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const sectionsHtml = ledgerData.filteredAccounts
      .map((acc, idx) => {
        const billRows = acc.bills
          .map((b, bIdx) => {
            const calc = computeBillBreakdown(b);
            return `
              <tr>
                <td>${bIdx + 1}</td>
                <td>${formatDateDDMMYYYY(b.date)}</td>
                <td><strong>${b.invoiceNo}</strong></td>
                <td>${b.siteName}</td>
                <td>${b.vehicleNo}</td>
                <td>${b.mixGrade}</td>
                <td class="right">${b.volumeM3.toFixed(2)} m³</td>
                <td class="right">₹${b.unitRate.toLocaleString('en-IN')}</td>
                <td class="right">${calc.gstEnabled ? `₹${calc.gstAmt.toLocaleString('en-IN')}` : 'No GST'}</td>
                <td class="right"><strong>₹${calc.total.toLocaleString('en-IN')}</strong></td>
              </tr>
            `;
          })
          .join('');

        return `
          <div class="ledger-block">
            <div class="ledger-title">
              <span>${idx + 1}. Ledger Account: <strong>${acc.clientName}</strong> (${acc.sites.join(', ')})</span>
              <span>Loads: <strong>${acc.totalLoads}</strong> | Vol: <strong>${acc.totalVolumeM3.toFixed(2)} m³</strong> | Total: <strong>₹${Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}</strong></span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Date</th>
                  <th>Bill / Inv No</th>
                  <th>Site</th>
                  <th>Vehicle No</th>
                  <th>Grade</th>
                  <th class="right">Qty</th>
                  <th class="right">Rate</th>
                  <th class="right">GST</th>
                  <th class="right">Bill Total</th>
                </tr>
              </thead>
              <tbody>
                ${billRows}
              </tbody>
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
            .ledger-block { margin-bottom: 14px; }
            .ledger-title { background: #f1f5f9; border: 1px solid #cbd5e1; padding: 5px 8px; font-weight: 700; display: flex; justify-content: space-between; font-size: 10px; }
            table { width: 100%; border-collapse: collapse; margin-top: 4px; }
            th { background: #0f172a; color: #fff; padding: 5px 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            .right { text-align: right; }
            .grand-box { margin-top: 12px; border-top: 2px solid #0f172a; padding-top: 8px; display: flex; justify-content: flex-end; gap: 20px; font-weight: 800; font-size: 11px; }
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
              ${fromDate || toDate ? `<br/>Period: ${fromDate ? formatDateDDMMYYYY(fromDate) : 'Start'} to ${toDate ? formatDateDDMMYYYY(toDate) : 'Present'}` : ''}
            </div>
          </div>

          ${sectionsHtml || '<div style="text-align:center;padding:20px;">No ledger records match the current filter.</div>'}

          <div class="grand-box">
            <span>Accounts: ${ledgerData.filteredAccounts.length}</span>
            <span>Bills: ${ledgerData.grandTotalLoads}</span>
            <span>Volume: ${ledgerData.grandTotalVolumeM3.toFixed(2)} m³</span>
            <span>Grand Total: ₹${ledgerData.grandTotalAmount.toLocaleString('en-IN')}</span>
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

      {/* Ledger Search, Account Picker & Date Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col lg:flex-row lg:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl min-w-[230px]">
            <Search className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client, site, bill no, vehicle..."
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

          {(fromDate || toDate || searchQuery || selectedLedgerKey !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
                setSearchQuery('');
                setSelectedLedgerKey('ALL');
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            <span>TOTAL CONCRETE SUPPLIED</span>
          </span>
          <div className="text-3xl font-black text-white mt-2">
            {ledgerData.grandTotalVolumeM3.toFixed(2)} <span className="text-sm font-bold text-cyan-400">m³</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Across {ledgerData.filteredAccounts.length} ledger account(s)</p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" />
            <span>TOTAL BILLS / TM TRIPS</span>
          </span>
          <div className="text-3xl font-black text-amber-400 mt-2">
            {ledgerData.grandTotalLoads} <span className="text-sm font-bold text-slate-300">Bills</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Recorded RMC invoices</p>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
            <IndianRupee className="w-3.5 h-3.5" />
            <span>TOTAL LEDGER BILLED VALUE</span>
          </span>
          <div className="text-3xl font-black text-emerald-400 mt-2">
            ₹{ledgerData.grandTotalAmount.toLocaleString('en-IN')}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Gross billed receivable value</p>
        </div>
      </div>

      {/* Client Ledger Accounts Table with Expandable Bills */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Client Ledger Accounts & Bill Details (Click a row to view bills)
            </h3>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-6">Client / Ledger Name</th>
                <th className="py-4 px-6">Site(s)</th>
                <th className="py-4 px-6">Grades</th>
                <th className="py-4 px-6">Last Bill Date</th>
                <th className="py-4 px-6">Bills</th>
                <th className="py-4 px-6">Volume</th>
                <th className="py-4 px-6 text-right">Ledger Total (₹)</th>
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
                  return (
                    <React.Fragment key={acc.ledgerKey}>
                      <tr
                        onClick={() =>
                          setExpandedAccountKey((prev) => (prev === acc.ledgerKey ? null : acc.ledgerKey))
                        }
                        className="hover:bg-[#0e1728] transition-colors cursor-pointer"
                      >
                        <td className="py-4 px-6 font-sans font-bold text-cyan-300">
                          <div className="inline-flex items-center gap-2">
                            {isExpanded ? (
                              <ChevronUp className="w-4 h-4 text-cyan-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <span>{acc.clientName}</span>
                          </div>
                        </td>
                        <td className="py-4 px-6 font-bold text-white">{acc.sites.join(', ')}</td>
                        <td className="py-4 px-6 text-slate-300">{acc.gradesUsed.join(', ')}</td>
                        <td className="py-4 px-6 text-slate-400">{formatDateDDMMYYYY(acc.lastDispatchDate)}</td>
                        <td className="py-4 px-6 font-bold text-amber-400">{acc.totalLoads}</td>
                        <td className="py-4 px-6 font-extrabold text-cyan-300">{acc.totalVolumeM3.toFixed(2)} m³</td>
                        <td className="py-4 px-6 text-right font-extrabold text-emerald-400">
                          ₹{Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#070d1a]">
                          <td colSpan={7} className="p-4 border-t border-[#1b273d]">
                            <div className="bg-[#0b1322] border border-[#1e2d44] rounded-2xl overflow-hidden">
                              <div className="px-4 py-2.5 bg-[#0e1728] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span className="font-bold text-cyan-300 uppercase">
                                  Ledger Statement — {acc.clientName} ({acc.bills.length} Bill{acc.bills.length === 1 ? '' : 's'})
                                </span>
                                <span className="text-slate-400">
                                  Total Qty: <strong className="text-white">{acc.totalVolumeM3.toFixed(2)} m³</strong> • Total Billed:{' '}
                                  <strong className="text-emerald-400">₹{Math.round(acc.totalBilledAmount).toLocaleString('en-IN')}</strong>
                                </span>
                              </div>
                              <div className="overflow-x-auto">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase text-slate-400 bg-[#070d1a]">
                                      <th className="py-2.5 px-4">Date</th>
                                      <th className="py-2.5 px-4">Bill / Invoice No</th>
                                      <th className="py-2.5 px-4">Site</th>
                                      <th className="py-2.5 px-4">Vehicle No</th>
                                      <th className="py-2.5 px-4">Grade</th>
                                      <th className="py-2.5 px-4 text-right">Volume</th>
                                      <th className="py-2.5 px-4 text-right">Rate (₹/m³)</th>
                                      <th className="py-2.5 px-4 text-right">GST</th>
                                      <th className="py-2.5 px-4 text-right">Bill Amount</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#121c2d]">
                                    {acc.bills.map((bill) => {
                                      const calc = computeBillBreakdown(bill);
                                      return (
                                        <tr key={bill.id} className="hover:bg-[#0e1728]/70">
                                          <td className="py-2.5 px-4 text-slate-300">{formatDateDDMMYYYY(bill.date)}</td>
                                          <td className="py-2.5 px-4 font-bold text-blue-300">{bill.invoiceNo}</td>
                                          <td className="py-2.5 px-4 text-slate-200">{bill.siteName}</td>
                                          <td className="py-2.5 px-4 font-bold text-amber-400">{bill.vehicleNo}</td>
                                          <td className="py-2.5 px-4 text-cyan-300 font-bold">{bill.mixGrade}</td>
                                          <td className="py-2.5 px-4 text-right font-bold text-white">{bill.volumeM3.toFixed(2)} m³</td>
                                          <td className="py-2.5 px-4 text-right text-slate-300">₹{bill.unitRate.toLocaleString('en-IN')}</td>
                                          <td className="py-2.5 px-4 text-right text-slate-400">
                                            {calc.gstEnabled ? `₹${calc.gstAmt.toLocaleString('en-IN')}` : 'No GST'}
                                          </td>
                                          <td className="py-2.5 px-4 text-right font-extrabold text-emerald-400">
                                            ₹{calc.total.toLocaleString('en-IN')}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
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
    </div>
  );
};

export default TotalWorkDonePage;
