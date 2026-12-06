import React, { useState, useEffect, useMemo } from 'react';
import {
  Truck,
  Plus,
  Trash2,
  Edit2,
  Lock,
  Unlock,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';

export type RentalBillingMode = 'PER_TRIP' | 'ENGAGE' | 'DAILY' | 'MONTHLY';

export interface RentedVehicleLog {
  id: string;
  rentalNo: string;
  date: string;
  siteKey: string;
  vehicleNo: string;
  lenderPartyName: string;
  billingMode: RentalBillingMode;
  quantity: number;
  rate: number;
  totalAmount: number;
  notes?: string;
}

interface DefaultRentalRateRule {
  id: string;
  vehicleNo: string;
  lenderPartyName: string;
  billingMode: RentalBillingMode;
  defaultRate: number;
  locked: boolean;
}

const BILLING_MODE_LABELS: Record<RentalBillingMode, string> = {
  PER_TRIP: 'Per Trip',
  ENGAGE: 'Engage / Shift',
  DAILY: 'Daily',
  MONTHLY: 'Monthly',
};

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase() || 'BILGI';
};

const getActiveSiteKey = (): string => {
  const keys = [
    'concrete360_active_site',
    'concrete360_selected_site',
    'concrete360_current_site',
    'selected_site',
    'activeSite',
  ];
  for (const store of [localStorage, sessionStorage]) {
    for (const k of keys) {
      try {
        const raw = store.getItem(k);
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw);
          const cleaned = extractCleanSiteName(
            parsed?.name || parsed?.siteName || parsed?.site_name || parsed?.id || ''
          );
          if (cleaned) return cleaned;
        } catch {
          const cleaned = extractCleanSiteName(raw);
          if (cleaned) return cleaned;
        }
      } catch {}
    }
  }
  return 'BILGI';
};

const getLogsStorageKey = (siteKey: string) =>
  `concrete360_rented_vehicle_logs_${extractCleanSiteName(siteKey)}`;

const getRateRulesStorageKey = (siteKey: string) =>
  `concrete360_rented_vehicle_rates_${extractCleanSiteName(siteKey)}`;

const loadRentalLogs = (siteKey: string): RentedVehicleLog[] => {
  try {
    const raw = localStorage.getItem(getLogsStorageKey(siteKey));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {}
  return [];
};

const persistRentalLogs = (siteKey: string, list: RentedVehicleLog[]) => {
  cloudStorage.runWithoutCloudQueue(() => {
    try {
      localStorage.setItem(getLogsStorageKey(siteKey), JSON.stringify(list));
    } catch {}
  });
};

const loadRateRules = (siteKey: string): DefaultRentalRateRule[] => {
  try {
    const raw = localStorage.getItem(getRateRulesStorageKey(siteKey));
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {}
  return [
    {
      id: 'rule-default-trip',
      vehicleNo: '',
      lenderPartyName: '',
      billingMode: 'PER_TRIP',
      defaultRate: 1500,
      locked: true,
    },
    {
      id: 'rule-default-engage',
      vehicleNo: '',
      lenderPartyName: '',
      billingMode: 'ENGAGE',
      defaultRate: 6000,
      locked: true,
    },
  ];
};

const persistRateRules = (siteKey: string, rules: DefaultRentalRateRule[]) => {
  cloudStorage.runWithoutCloudQueue(() => {
    try {
      localStorage.setItem(getRateRulesStorageKey(siteKey), JSON.stringify(rules));
    } catch {}
  });
};

const formatDateDMY = (dateStr: string) => {
  if (!dateStr) return '';
  const m = String(dateStr).trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return `${m[3].padStart(2, '0')}-${m[2].padStart(2, '0')}-${m[1]}`;
  return dateStr;
};

export const RentedVehiclesPage: React.FC = () => {
  const [currentSiteKey, setCurrentSiteKey] = useState<string>(() => getActiveSiteKey());
  const [logs, setLogs] = useState<RentedVehicleLog[]>(() =>
    loadRentalLogs(getActiveSiteKey())
  );
  const [rateRules, setRateRules] = useState<DefaultRentalRateRule[]>(() =>
    loadRateRules(getActiveSiteKey())
  );

  // Filters
  const [modeFilter, setModeFilter] = useState<'ALL' | RentalBillingMode>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  // Log Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [vDate, setVDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [vehicleNo, setVehicleNo] = useState<string>('');
  const [lenderPartyName, setLenderPartyName] = useState<string>('');
  const [billingMode, setBillingMode] = useState<RentalBillingMode>('PER_TRIP');
  const [quantity, setQuantity] = useState<string>('1');
  const [rateInput, setRateInput] = useState<string>('1500');
  const [notes, setNotes] = useState<string>('');

  // Default Rate Rule Editor State (locked until edited)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [newRuleVehicleNo, setNewRuleVehicleNo] = useState<string>('');
  const [newRuleParty, setNewRuleParty] = useState<string>('');
  const [newRuleMode, setNewRuleMode] = useState<RentalBillingMode>('PER_TRIP');
  const [newRuleRate, setNewRuleRate] = useState<string>('1500');

  useEffect(() => {
    const syncSite = () => {
      const site = getActiveSiteKey();
      setCurrentSiteKey(site);
      setLogs(loadRentalLogs(site));
      setRateRules(loadRateRules(site));
    };

    window.addEventListener('concrete360_site_switched', syncSite);
    window.addEventListener('storage', syncSite);
    window.addEventListener('focus', syncSite);
    return () => {
      window.removeEventListener('concrete360_site_switched', syncSite);
      window.removeEventListener('storage', syncSite);
      window.removeEventListener('focus', syncSite);
    };
  }, []);

  const findDefaultRateFor = (
    vNo: string,
    party: string,
    mode: RentalBillingMode,
    rulesList: DefaultRentalRateRule[] = rateRules
  ): number => {
    const cleanV = vNo.trim().toUpperCase();
    const cleanP = party.trim().toUpperCase();

    if (cleanV) {
      const exactV = rulesList.find(
        (r) => r.vehicleNo.trim().toUpperCase() === cleanV && r.billingMode === mode
      );
      if (exactV && exactV.defaultRate > 0) return exactV.defaultRate;

      const anyModeV = rulesList.find((r) => r.vehicleNo.trim().toUpperCase() === cleanV);
      if (anyModeV && anyModeV.defaultRate > 0) return anyModeV.defaultRate;
    }

    if (cleanP) {
      const exactP = rulesList.find(
        (r) => !r.vehicleNo.trim() && r.lenderPartyName.trim().toUpperCase() === cleanP && r.billingMode === mode
      );
      if (exactP && exactP.defaultRate > 0) return exactP.defaultRate;
    }

    const modeRule = rulesList.find(
      (r) => !r.vehicleNo.trim() && !r.lenderPartyName.trim() && r.billingMode === mode
    );
    if (modeRule && modeRule.defaultRate > 0) return modeRule.defaultRate;

    return mode === 'PER_TRIP' ? 1500 : mode === 'ENGAGE' ? 6000 : mode === 'DAILY' ? 8000 : 180000;
  };

  const handleVehicleOrModeChange = (nextVNo: string, nextParty: string, nextMode: RentalBillingMode) => {
    setVehicleNo(nextVNo);
    setLenderPartyName(nextParty);
    setBillingMode(nextMode);
    const resolvedRate = findDefaultRateFor(nextVNo, nextParty, nextMode);
    setRateInput(String(resolvedRate));
  };

  const handleSaveOrUpdateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const numericRate = Math.max(0, Number(newRuleRate) || 0);
    if (numericRate <= 0) return;

    const cleanV = newRuleVehicleNo.trim().toUpperCase();
    const cleanP = newRuleParty.trim().toUpperCase();

    let nextRules: DefaultRentalRateRule[];
    if (editingRuleId) {
      nextRules = rateRules.map((r) =>
        r.id === editingRuleId
          ? {
              ...r,
              vehicleNo: cleanV,
              lenderPartyName: cleanP,
              billingMode: newRuleMode,
              defaultRate: numericRate,
              locked: true,
            }
          : r
      );
    } else {
      const created: DefaultRentalRateRule = {
        id: `rule-${Date.now()}`,
        vehicleNo: cleanV,
        lenderPartyName: cleanP,
        billingMode: newRuleMode,
        defaultRate: numericRate,
        locked: true,
      };
      nextRules = [created, ...rateRules];
    }

    setRateRules(nextRules);
    persistRateRules(currentSiteKey, nextRules);
    setEditingRuleId(null);
    setNewRuleVehicleNo('');
    setNewRuleParty('');
    setNewRuleMode('PER_TRIP');
    setNewRuleRate('1500');
  };

  const handleUnlockRuleForEdit = (rule: DefaultRentalRateRule) => {
    const unlocked = rateRules.map((r) =>
      r.id === rule.id ? { ...r, locked: false } : r
    );
    setRateRules(unlocked);
    persistRateRules(currentSiteKey, unlocked);
    setEditingRuleId(rule.id);
    setNewRuleVehicleNo(rule.vehicleNo);
    setNewRuleParty(rule.lenderPartyName);
    setNewRuleMode(rule.billingMode);
    setNewRuleRate(String(rule.defaultRate));
  };

  const handleDeleteRule = (ruleId: string) => {
    const nextRules = rateRules.filter((r) => r.id !== ruleId);
    setRateRules(nextRules);
    persistRateRules(currentSiteKey, nextRules);
    if (editingRuleId === ruleId) {
      setEditingRuleId(null);
    }
  };

  const openAddModal = () => {
    const defaultMode: RentalBillingMode = 'PER_TRIP';
    const defaultRate = findDefaultRateFor('', '', defaultMode);
    setEditingLogId(null);
    setVDate(new Date().toISOString().split('T')[0]);
    setVehicleNo('');
    setLenderPartyName('');
    setBillingMode(defaultMode);
    setQuantity('1');
    setRateInput(String(defaultRate));
    setNotes('');
    setIsModalOpen(true);
  };

  const openEditLogModal = (entry: RentedVehicleLog) => {
    setEditingLogId(entry.id);
    setVDate(entry.date || new Date().toISOString().split('T')[0]);
    setVehicleNo(entry.vehicleNo);
    setLenderPartyName(entry.lenderPartyName);
    setBillingMode(entry.billingMode);
    setQuantity(String(entry.quantity));
    setRateInput(String(entry.rate));
    setNotes(entry.notes || '');
    setIsModalOpen(true);
  };

  const computedTotal = useMemo(() => {
    const q = Math.max(0, Number(quantity) || 0);
    const r = Math.max(0, Number(rateInput) || 0);
    return Math.round(q * r);
  }, [quantity, rateInput]);

  const handleSaveLog = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanV = vehicleNo.trim().toUpperCase();
    const cleanParty = lenderPartyName.trim().toUpperCase();
    const q = Math.max(0, Number(quantity) || 0);
    const r = Math.max(0, Number(rateInput) || 0);
    if (!cleanV || !cleanParty || q <= 0 || r <= 0) return;

    const existing = editingLogId ? logs.find((l) => l.id === editingLogId) : undefined;
    const record: RentedVehicleLog = {
      id: editingLogId || `RNT-${Date.now()}`,
      rentalNo: existing?.rentalNo || `RNT-${Math.floor(1000 + Math.random() * 9000)}`,
      date: vDate,
      siteKey: currentSiteKey,
      vehicleNo: cleanV,
      lenderPartyName: cleanParty,
      billingMode,
      quantity: q,
      rate: r,
      totalAmount: Math.round(q * r),
      notes: notes.trim(),
    };

    const nextLogs = editingLogId
      ? logs.map((l) => (l.id === editingLogId ? record : l))
      : [record, ...logs];

    setLogs(nextLogs);
    persistRentalLogs(currentSiteKey, nextLogs);
    setIsModalOpen(false);
    setEditingLogId(null);
  };

  const handleDeleteLog = (id: string) => {
    const nextLogs = logs.filter((l) => l.id !== id);
    setLogs(nextLogs);
    persistRentalLogs(currentSiteKey, nextLogs);
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (modeFilter !== 'ALL' && l.billingMode !== modeFilter) return false;
      if (fromDate && l.date < fromDate) return false;
      if (toDate && l.date > toDate) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const hitV = l.vehicleNo.toLowerCase().includes(q);
        const hitP = l.lenderPartyName.toLowerCase().includes(q);
        if (!hitV && !hitP) return false;
      }
      return true;
    });
  }, [logs, modeFilter, fromDate, toDate, searchQuery]);

  const summary = useMemo(() => {
    const totalAmount = filteredLogs.reduce((s, l) => s + l.totalAmount, 0);
    const totalTrips = filteredLogs
      .filter((l) => l.billingMode === 'PER_TRIP')
      .reduce((s, l) => s + l.quantity, 0);
    const totalEngagements = filteredLogs
      .filter((l) => l.billingMode === 'ENGAGE')
      .reduce((s, l) => s + l.quantity, 0);
    const uniqueVehicles = new Set(filteredLogs.map((l) => l.vehicleNo)).size;
    return { totalAmount, totalTrips, totalEngagements, uniqueVehicles };
  }, [filteredLogs]);

  const handlePrint = () => {
    const win = window.open('', '_blank');
    if (!win) return;
    const rowsHtml = filteredLogs
      .map(
        (l, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td>${l.rentalNo}</td>
            <td>${formatDateDMY(l.date)}</td>
            <td><strong>${l.vehicleNo}</strong></td>
            <td><strong>${l.lenderPartyName}</strong></td>
            <td>${BILLING_MODE_LABELS[l.billingMode]}</td>
            <td class="right">${l.quantity}</td>
            <td class="right">₹${l.rate.toLocaleString('en-IN')}</td>
            <td class="right"><strong>₹${l.totalAmount.toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Rented Vehicles Ledger (${currentSiteKey})</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; }
            h1 { margin: 0; font-size: 16px; font-weight: 900; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            th { background: #0f172a; color: #fff; padding: 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            .right { text-align: right; }
          </style>
        </head>
        <body>
          <h1>RENTED / HIRED VEHICLES LEDGER (${currentSiteKey})</h1>
          <div>Total Rental Cost: ₹${summary.totalAmount.toLocaleString('en-IN')} • Trips: ${summary.totalTrips} • Engaged: ${summary.totalEngagements}</div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Ref #</th>
                <th>Date</th>
                <th>Vehicle No</th>
                <th>Lender Party</th>
                <th>Mode</th>
                <th class="right">Qty</th>
                <th class="right">Rate (₹)</th>
                <th class="right">Total (₹)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="9" style="text-align:center;padding:12px;">No entries found.</td></tr>'}</tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1.5">
            <Truck className="w-3.5 h-3.5" />
            <span>RENTED / HIRED VEHICLES ({currentSiteKey})</span>
          </span>
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">
            Rented & Third-Party Vehicles
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Track vehicles taken from other parties by Vehicle No, lender party name, and per-trip or engage default rates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-slate-200 font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-blue-600/25 cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            <span>+ Log Rented Vehicle</span>
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Rental Payable</span>
          <strong className="text-xl font-black text-rose-400 mt-1 block">
            ₹{summary.totalAmount.toLocaleString('en-IN')}
          </strong>
        </div>
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] text-slate-400 uppercase font-bold block">Per-Trip Units</span>
          <strong className="text-xl font-black text-cyan-300 mt-1 block">{summary.totalTrips}</strong>
        </div>
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] text-slate-400 uppercase font-bold block">Engaged Units</span>
          <strong className="text-xl font-black text-amber-300 mt-1 block">{summary.totalEngagements}</strong>
        </div>
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] text-slate-400 uppercase font-bold block">Rented Vehicles</span>
          <strong className="text-xl font-black text-emerald-400 mt-1 block">{summary.uniqueVehicles}</strong>
        </div>
      </div>

      {/* Default Rate Rules (Locked Until Edited) */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl space-y-4 font-mono">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#1b273d] pb-3">
          <div>
            <h3 className="text-sm font-black text-white uppercase tracking-wider font-sans">
              Default Rental Rates (Locked Until Edited)
            </h3>
            <p className="text-[11px] text-slate-400">
              Set a default rate per trip, engage, or specific Vehicle No / Lender Party. Rates remain locked until you click Edit.
            </p>
          </div>
          {editingRuleId && (
            <button
              type="button"
              onClick={() => {
                setEditingRuleId(null);
                setNewRuleVehicleNo('');
                setNewRuleParty('');
                setNewRuleMode('PER_TRIP');
                setNewRuleRate('1500');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#121c2d] text-slate-300 hover:text-white text-xs cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form onSubmit={handleSaveOrUpdateRule} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end text-xs">
          <div>
            <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
              Vehicle No (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. KA28..."
              value={newRuleVehicleNo}
              onChange={(e) => setNewRuleVehicleNo(e.target.value)}
              className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2.5 text-amber-300 font-bold uppercase outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
              Lender Party (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Party Name"
              value={newRuleParty}
              onChange={(e) => setNewRuleParty(e.target.value)}
              className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2.5 text-white font-bold uppercase outline-none focus:border-cyan-500"
            />
          </div>

          <div>
            <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
              Billing Type
            </label>
            <select
              value={newRuleMode}
              onChange={(e) => setNewRuleMode(e.target.value as RentalBillingMode)}
              className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2.5 text-cyan-300 font-bold outline-none cursor-pointer"
            >
              <option value="PER_TRIP">Per Trip</option>
              <option value="ENGAGE">Engage / Shift</option>
              <option value="DAILY">Daily</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">
              Default Rate (₹) *
            </label>
            <input
              type="number"
              min="1"
              step="any"
              required
              value={newRuleRate}
              onChange={(e) => setNewRuleRate(e.target.value)}
              className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2.5 text-emerald-400 font-bold outline-none focus:border-cyan-500"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs cursor-pointer transition flex items-center justify-center gap-1.5"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{editingRuleId ? 'Save & Lock Rate' : 'Set Rate & Lock'}</span>
          </button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
          {rateRules.map((rule) => (
            <div
              key={rule.id}
              className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-amber-300 font-black truncate">
                    {rule.vehicleNo || 'ALL VEHICLES'}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                    {BILLING_MODE_LABELS[rule.billingMode]}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {rule.lenderPartyName ? `Party: ${rule.lenderPartyName}` : 'Any Lender Party'}
                </div>
                <div className="text-sm font-black text-emerald-400 mt-1 flex items-center gap-1.5">
                  <span>₹{rule.defaultRate.toLocaleString('en-IN')}</span>
                  {rule.locked && (
                    <span className="text-[10px] font-normal text-amber-300 inline-flex items-center gap-0.5">
                      <Lock className="w-3 h-3" /> Locked
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleUnlockRuleForEdit(rule)}
                  className="p-1.5 rounded-lg bg-[#121c2d] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                  title="Unlock & Edit Default Rate"
                >
                  <Unlock className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteRule(rule.id)}
                  className="p-1.5 rounded-lg bg-[#121c2d] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                  title="Delete Rate Rule"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-wrap items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            placeholder="Search Vehicle No or Party..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none focus:border-cyan-500 text-xs"
          />

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as 'ALL' | RentalBillingMode)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none cursor-pointer text-xs"
          >
            <option value="ALL">All Modes</option>
            <option value="PER_TRIP">Per Trip</option>
            <option value="ENGAGE">Engage / Shift</option>
            <option value="DAILY">Daily</option>
            <option value="MONTHLY">Monthly</option>
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none text-xs"
          />

          {(searchQuery || modeFilter !== 'ALL' || fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setModeFilter('ALL');
                setFromDate('');
                setToDate('');
              }}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="text-slate-400">
          Showing <strong className="text-white">{filteredLogs.length}</strong> of {logs.length}
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-5">Ref #</th>
                <th className="py-4 px-5">Date</th>
                <th className="py-4 px-5">Vehicle No (V.NO)</th>
                <th className="py-4 px-5">Lender Party</th>
                <th className="py-4 px-5">Mode</th>
                <th className="py-4 px-5 text-right">Qty</th>
                <th className="py-4 px-5 text-right">Rate (₹)</th>
                <th className="py-4 px-5 text-right">Total (₹)</th>
                <th className="py-4 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-slate-500 font-sans">
                    No rented vehicle entries logged yet. Click “+ Log Rented Vehicle” to record a trip or engagement.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-3.5 px-5 text-cyan-300 font-bold">{l.rentalNo}</td>
                    <td className="py-3.5 px-5 text-slate-300">{formatDateDMY(l.date)}</td>
                    <td className="py-3.5 px-5 text-amber-300 font-black">{l.vehicleNo}</td>
                    <td className="py-3.5 px-5 font-sans font-bold text-white">{l.lenderPartyName}</td>
                    <td className="py-3.5 px-5 text-cyan-400">{BILLING_MODE_LABELS[l.billingMode]}</td>
                    <td className="py-3.5 px-5 text-right font-bold">{l.quantity}</td>
                    <td className="py-3.5 px-5 text-right">₹{l.rate.toLocaleString('en-IN')}</td>
                    <td className="py-3.5 px-5 text-right font-black text-emerald-400">
                      ₹{l.totalAmount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditLogModal(l)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                          title="Edit Entry"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(l.id)}
                          className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                          title="Delete Entry"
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

      {/* Add / Edit Rented Vehicle Modal */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-5 sm:p-8 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-7 py-5 border-b border-[#1e293b]">
              <div>
                <h3 className="text-white font-bold text-lg">
                  {editingLogId ? 'Edit Rented Vehicle Entry' : `Log Rented Vehicle (${currentSiteKey})`}
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  Vehicle No, lender party name, and per-trip / engage rate
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-xl bg-[#0b0f17] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLog} className="p-7 space-y-4 text-sm overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">Date *</label>
                  <input
                    type="date"
                    required
                    value={vDate}
                    onChange={(e) => setVDate(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                    Billing Basis (Per Trip / Engage) *
                  </label>
                  <select
                    value={billingMode}
                    onChange={(e) =>
                      handleVehicleOrModeChange(
                        vehicleNo,
                        lenderPartyName,
                        e.target.value as RentalBillingMode
                      )
                    }
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-bold outline-none focus:border-cyan-500"
                  >
                    <option value="PER_TRIP">Per Trip</option>
                    <option value="ENGAGE">Engage / Shift</option>
                    <option value="DAILY">Daily</option>
                    <option value="MONTHLY">Monthly</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                    Vehicle No (V.NO) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. KA28AB1234"
                    value={vehicleNo}
                    onChange={(e) =>
                      handleVehicleOrModeChange(e.target.value, lenderPartyName, billingMode)
                    }
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-amber-300 font-mono font-bold uppercase outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                    Lender / Party Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Party / owner name"
                    value={lenderPartyName}
                    onChange={(e) =>
                      handleVehicleOrModeChange(vehicleNo, e.target.value, billingMode)
                    }
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white font-bold outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                    {billingMode === 'PER_TRIP'
                      ? 'Number of Trips *'
                      : billingMode === 'ENGAGE'
                        ? 'Number of Engagements *'
                        : 'Quantity *'}
                  </label>
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-mono font-bold outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                    Rate ({BILLING_MODE_LABELS[billingMode]}) (₹) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-emerald-400 font-mono font-bold outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5 text-xs">Remarks</label>
                <input
                  type="text"
                  placeholder="Optional"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                />
              </div>

              <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#0b0f17] border border-[#2a374a] font-mono">
                <span className="text-slate-300 text-xs">Calculated Rental Total:</span>
                <strong className="text-emerald-400 text-base">
                  ₹{computedTotal.toLocaleString('en-IN')}
                </strong>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#1e293b]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 cursor-pointer transition flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{editingLogId ? 'Update Entry' : 'Save Rental Entry'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default RentedVehiclesPage;
