import React, { useState, useEffect, useMemo } from 'react';
import {
  Calculator,
  Lock,
  Unlock,
  Plus,
  Trash2,
  RotateCcw,
  Printer,
  Check,
  Save,
  IndianRupee,
  RefreshCw,
  Layers
} from 'lucide-react';
import { BILGI_QA_REV2_GGBS, MixRecipe } from './MixDesignModule';
import { canCreateRecords, getSessionUser, isAdminUser } from '../../utils/accessControl';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

export interface MaterialRateItem {
  key: 'cementKg' | 'mineralAdmixtureKg' | 'waterLitres' | 'mSandKg' | 'agg20mmKg' | 'agg10mmKg' | 'admixtureKg';
  label: string;
  unitLabel: 'MT' | 'Litre' | 'kg';
  ratePerUnit: number; // ₹ per MT, ₹ per Litre, or ₹ per kg
}

export interface FixedExpenseItem {
  id: string;
  name: string;
  amountPerM3: number;
}

export interface RateCalculatorConfig {
  materialRates: MaterialRateItem[];
  materialRatesLocked: boolean;
  fixedExpenses: FixedExpenseItem[];
  fixedExpensesLocked: boolean;
  profitMode: 'PERCENT' | 'FLAT_INR';
  profitValue: number;
  gstPercent: number;
  binderLabel: 'GGBS' | 'Fly Ash';
  updatedAt?: string;
}

const RATE_CALC_STORAGE_KEY = 'concrete360_rate_calculator_config';

const DEFAULT_MATERIAL_RATES: MaterialRateItem[] = [
  { key: 'cementKg', label: 'OPC 53 Cement (Silo 1)', unitLabel: 'MT', ratePerUnit: 6800 },
  { key: 'mineralAdmixtureKg', label: 'GGBS / Fly Ash (Silo 2)', unitLabel: 'MT', ratePerUnit: 3800 },
  { key: 'waterLitres', label: 'Free Water (Potable)', unitLabel: 'Litre', ratePerUnit: 0.1 },
  { key: 'mSandKg', label: 'M-Sand (Fine Aggregate)', unitLabel: 'MT', ratePerUnit: 750 },
  { key: 'agg20mmKg', label: '20 mm Coarse Aggregate', unitLabel: 'MT', ratePerUnit: 700 },
  { key: 'agg10mmKg', label: '10 mm Coarse Aggregate', unitLabel: 'MT', ratePerUnit: 750 },
  { key: 'admixtureKg', label: 'Chemical Admixture (PCE)', unitLabel: 'kg', ratePerUnit: 95 }
];

const DEFAULT_FIXED_EXPENSES: FixedExpenseItem[] = [
  { id: 'exp-diesel', name: 'Diesel & Transit Mixer Delivery', amountPerM3: 350 },
  { id: 'exp-power', name: 'Batching Plant Power / Electricity', amountPerM3: 120 },
  { id: 'exp-labour', name: 'Staff & Operator Wages', amountPerM3: 180 },
  { id: 'exp-maint', name: 'Plant Maintenance & Wear', amountPerM3: 100 },
  { id: 'exp-other', name: 'QC Lab, Rent & Admin Overhead', amountPerM3: 50 }
];

const DEFAULT_CONFIG: RateCalculatorConfig = {
  materialRates: DEFAULT_MATERIAL_RATES,
  materialRatesLocked: false,
  fixedExpenses: DEFAULT_FIXED_EXPENSES,
  fixedExpensesLocked: false,
  profitMode: 'PERCENT',
  profitValue: 15,
  gstPercent: 18,
  binderLabel: 'GGBS'
};

const cleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) clean = clean.split('(')[0].trim();
  return clean.toUpperCase();
};

const getActiveSiteKey = (): string => {
  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      try {
        const parsed = JSON.parse(activeRaw);
        return cleanSiteName(parsed.name || parsed.siteName || parsed.id);
      } catch {
        return cleanSiteName(activeRaw);
      }
    }
    const selected =
      sessionStorage.getItem('concrete360_selected_site') ||
      localStorage.getItem('concrete360_selected_site');
    if (selected) return cleanSiteName(selected);
  } catch {}
  return 'BILGI';
};

const loadConfigFromStorage = (): RateCalculatorConfig => {
  try {
    const raw = localStorage.getItem(RATE_CALC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const mergedRates = DEFAULT_MATERIAL_RATES.map((def) => {
          const found = Array.isArray(parsed.materialRates)
            ? parsed.materialRates.find((r: any) => r?.key === def.key)
            : null;
          return found ? { ...def, ...found, ratePerUnit: Number(found.ratePerUnit) || 0 } : def;
        });
        return {
          materialRates: mergedRates,
          materialRatesLocked: Boolean(parsed.materialRatesLocked),
          fixedExpenses:
            Array.isArray(parsed.fixedExpenses) && parsed.fixedExpenses.length > 0
              ? parsed.fixedExpenses.map((e: any, idx: number) => ({
                  id: String(e.id || `exp-${idx}`),
                  name: String(e.name || 'Fixed Expense'),
                  amountPerM3: Math.max(0, Number(e.amountPerM3) || 0)
                }))
              : DEFAULT_FIXED_EXPENSES,
          fixedExpensesLocked: Boolean(parsed.fixedExpensesLocked),
          profitMode: parsed.profitMode === 'FLAT_INR' ? 'FLAT_INR' : 'PERCENT',
          profitValue: Number.isFinite(Number(parsed.profitValue)) ? Number(parsed.profitValue) : 15,
          gstPercent: Number.isFinite(Number(parsed.gstPercent)) ? Number(parsed.gstPercent) : 18,
          binderLabel: parsed.binderLabel === 'Fly Ash' ? 'Fly Ash' : 'GGBS',
          updatedAt: parsed.updatedAt
        };
      }
    }
  } catch {}
  return { ...DEFAULT_CONFIG };
};

const loadMixRecipeForSiteGrade = (siteKey: string, grade: string): MixRecipe => {
  const gKey = String(grade || 'M25').toUpperCase();
  const base = BILGI_QA_REV2_GGBS[gKey] || BILGI_QA_REV2_GGBS.M25;
  try {
    const raw = localStorage.getItem(`concrete360_mixes_${cleanSiteName(siteKey)}_GGBS`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.[gKey]) {
        return { ...base, ...parsed[gKey], grade: gKey };
      }
    }
  } catch {}
  return { ...base };
};

const getRatePerKgOrLitre = (item: MaterialRateItem): number => {
  if (item.unitLabel === 'MT') return (Number(item.ratePerUnit) || 0) / 1000;
  return Number(item.ratePerUnit) || 0;
};

const computeGradeBreakdown = (
  recipe: Pick<
    MixRecipe,
    'cementKg' | 'mineralAdmixtureKg' | 'waterLitres' | 'mSandKg' | 'agg20mmKg' | 'agg10mmKg' | 'admixtureKg'
  >,
  cfg: RateCalculatorConfig
) => {
  const lines = cfg.materialRates.map((mat) => {
    const qty = Number(recipe[mat.key]) || 0;
    const ratePerKg = getRatePerKgOrLitre(mat);
    const cost = qty * ratePerKg;
    return {
      ...mat,
      qty,
      ratePerKg,
      cost
    };
  });

  const materialCost = lines.reduce((sum, l) => sum + l.cost, 0);
  const fixedExpenseCost = cfg.fixedExpenses.reduce(
    (sum, e) => sum + (Number(e.amountPerM3) || 0),
    0
  );
  const totalBaseCost = materialCost + fixedExpenseCost;
  const profitAmount =
    cfg.profitMode === 'PERCENT'
      ? (totalBaseCost * (Number(cfg.profitValue) || 0)) / 100
      : Number(cfg.profitValue) || 0;
  const sellingRateExclGst = totalBaseCost + profitAmount;
  const gstAmount = (sellingRateExclGst * (Number(cfg.gstPercent) || 0)) / 100;
  const sellingRateInclGst = sellingRateExclGst + gstAmount;

  return {
    lines,
    materialCost,
    fixedExpenseCost,
    totalBaseCost,
    profitAmount,
    sellingRateExclGst,
    gstAmount,
    sellingRateInclGst
  };
};

export const RateCalculatorPage: React.FC = () => {
  const sessionUser = getSessionUser();
  const canEdit = canCreateRecords(sessionUser) || isAdminUser(sessionUser);

  const [siteKey, setSiteKey] = useState<string>(getActiveSiteKey);
  const [activeGrade, setActiveGrade] = useState<string>('M25');
  const [config, setConfig] = useState<RateCalculatorConfig>(loadConfigFromStorage);
  const [mixInputs, setMixInputs] = useState<
    Pick<
      MixRecipe,
      'cementKg' | 'mineralAdmixtureKg' | 'waterLitres' | 'mSandKg' | 'agg20mmKg' | 'agg10mmKg' | 'admixtureKg'
    >
  >(() => loadMixRecipeForSiteGrade(getActiveSiteKey(), 'M25'));

  const [newExpName, setNewExpName] = useState('');
  const [newExpAmt, setNewExpAmt] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud({ silent: true });
    const handleSync = () => {
      const nextSite = getActiveSiteKey();
      setSiteKey(nextSite);
      setConfig(loadConfigFromStorage());
    };
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const persistConfig = async (nextConfig: RateCalculatorConfig, toastText?: string) => {
    const withTs: RateCalculatorConfig = {
      ...nextConfig,
      updatedAt: new Date().toISOString()
    };
    setConfig(withTs);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(RATE_CALC_STORAGE_KEY, JSON.stringify(withTs));
      } catch {}
    });
    cloudStorage.markLocalWrite();

    if (supabase) {
      try {
        await (supabase as any)
          .from('app_data_store')
          .upsert(
            [
              {
                storage_key: RATE_CALC_STORAGE_KEY,
                data: withTs,
                updated_at: withTs.updatedAt
              }
            ],
            { onConflict: 'storage_key' }
          );
        cloudStorage.markLocalWrite();
      } catch (err) {
        console.warn('[RateCalculatorPage] Supabase save warning:', err);
      }
    }

    if (toastText) showToast(toastText);
  };

  const handleSelectGrade = (gradeCode: string) => {
    setActiveGrade(gradeCode);
    setMixInputs(loadMixRecipeForSiteGrade(siteKey, gradeCode));
  };

  const handleMaterialRateChange = (
    key: MaterialRateItem['key'],
    val: string
  ) => {
    if (config.materialRatesLocked) return;
    const num = parseFloat(val);
    const nextRates = config.materialRates.map((m) =>
      m.key === key ? { ...m, ratePerUnit: Number.isFinite(num) && num >= 0 ? num : 0 } : m
    );
    setConfig((prev) => ({ ...prev, materialRates: nextRates }));
  };

  const handleMaterialUnitChange = (
    key: MaterialRateItem['key'],
    nextUnit: MaterialRateItem['unitLabel']
  ) => {
    if (config.materialRatesLocked) return;
    const nextRates = config.materialRates.map((m) => {
      if (m.key !== key) return m;
      let converted = Number(m.ratePerUnit) || 0;
      if (m.unitLabel === 'MT' && nextUnit === 'kg') converted = Number((converted / 1000).toFixed(2));
      else if (m.unitLabel === 'kg' && nextUnit === 'MT') converted = Number((converted * 1000).toFixed(2));
      return { ...m, unitLabel: nextUnit, ratePerUnit: converted };
    });
    setConfig((prev) => ({ ...prev, materialRates: nextRates }));
  };

  const handleToggleLockMaterialRates = () => {
    if (!canEdit) return;
    const nextLocked = !config.materialRatesLocked;
    const nextCfg = { ...config, materialRatesLocked: nextLocked };
    void persistConfig(
      nextCfg,
      nextLocked
        ? 'Fixed material rates locked & saved to cloud.'
        : 'Material rates unlocked — you can edit any rate now.'
    );
  };

  const handlePullLatestSiloRates = () => {
    if (config.materialRatesLocked) {
      showToast('Unlock Material Rates first to update Silo Cement & GGBS rates.');
      return;
    }
    try {
      const raw = localStorage.getItem('concrete360_silo_inward_entries');
      const entries = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(entries) || entries.length === 0) {
        showToast('No Silo Stock purchase entries found.');
        return;
      }

      let cementRatePerMt: number | null = null;
      let ggbsRatePerMt: number | null = null;
      for (const e of entries) {
        const isAdd = e?.entryType !== 'DEDUCT' && Number(e?.quantityKg) > 0;
        const rateKg = Number(e?.ratePerKg) || 0;
        if (!isAdd || rateKg <= 0) continue;
        if (e.silo === 'SILO_1_CEMENT' && cementRatePerMt === null) {
          cementRatePerMt = Math.round(rateKg * 1000);
        }
        if (e.silo === 'SILO_2_GGBS' && ggbsRatePerMt === null) {
          ggbsRatePerMt = Math.round(rateKg * 1000);
        }
      }

      const nextRates = config.materialRates.map((m) => {
        if (m.key === 'cementKg' && cementRatePerMt !== null) {
          return {
            ...m,
            ratePerUnit: m.unitLabel === 'MT' ? cementRatePerMt : Number((cementRatePerMt / 1000).toFixed(2))
          };
        }
        if (m.key === 'mineralAdmixtureKg' && ggbsRatePerMt !== null) {
          return {
            ...m,
            ratePerUnit: m.unitLabel === 'MT' ? ggbsRatePerMt : Number((ggbsRatePerMt / 1000).toFixed(2))
          };
        }
        return m;
      });
      setConfig((prev) => ({ ...prev, materialRates: nextRates }));
      showToast('Pulled latest Cement & GGBS rates from Silo 1 & 2 Stock.');
    } catch {
      showToast('Could not read Silo rates.');
    }
  };

  const handleExpenseChange = (id: string, field: 'name' | 'amountPerM3', val: string) => {
    if (config.fixedExpensesLocked) return;
    const nextExp = config.fixedExpenses.map((e) => {
      if (e.id !== id) return e;
      if (field === 'name') return { ...e, name: val };
      const num = parseFloat(val);
      return { ...e, amountPerM3: Number.isFinite(num) && num >= 0 ? num : 0 };
    });
    setConfig((prev) => ({ ...prev, fixedExpenses: nextExp }));
  };

  const handleAddFixedExpense = () => {
    if (config.fixedExpensesLocked) return;
    const name = newExpName.trim();
    const amt = parseFloat(newExpAmt);
    if (!name || !Number.isFinite(amt) || amt < 0) return;
    const nextExp = [
      ...config.fixedExpenses,
      { id: `exp-${Date.now()}`, name, amountPerM3: amt }
    ];
    setNewExpName('');
    setNewExpAmt('');
    setConfig((prev) => ({ ...prev, fixedExpenses: nextExp }));
  };

  const handleRemoveFixedExpense = (id: string) => {
    if (config.fixedExpensesLocked) return;
    const nextExp = config.fixedExpenses.filter((e) => e.id !== id);
    setConfig((prev) => ({ ...prev, fixedExpenses: nextExp }));
  };

  const handleToggleLockFixedExpenses = () => {
    if (!canEdit) return;
    const nextLocked = !config.fixedExpensesLocked;
    const nextCfg = { ...config, fixedExpensesLocked: nextLocked };
    void persistConfig(
      nextCfg,
      nextLocked
        ? 'Fixed expenses locked & saved to cloud.'
        : 'Fixed expenses unlocked — you can edit or add items now.'
    );
  };

  const handleSaveAllConfig = () => {
    if (!canEdit) return;
    void persistConfig(config, 'All fixed material rates, expenses & profit settings saved to cloud.');
  };

  const handleResetDefaults = () => {
    if (!window.confirm('Reset material rates and fixed expenses to default presets?')) return;
    void persistConfig(DEFAULT_CONFIG, 'Reset rate calculator to defaults.');
  };

  const currentBreakdown = useMemo(
    () => computeGradeBreakdown(mixInputs, config),
    [mixInputs, config]
  );

  const allGradesSummary = useMemo(() => {
    return Object.keys(BILGI_QA_REV2_GGBS).map((g) => {
      const recipe = g === activeGrade ? mixInputs : loadMixRecipeForSiteGrade(siteKey, g);
      return {
        grade: g,
        ...computeGradeBreakdown(recipe, config)
      };
    });
  }, [siteKey, activeGrade, mixInputs, config]);

  const handlePrintRateSheet = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const matRows = currentBreakdown.lines
      .map(
        (l) => `
          <tr>
            <td><strong>${l.label}</strong></td>
            <td class="right">${l.qty.toFixed(2)} ${l.key === 'waterLitres' ? 'L' : 'kg'}</td>
            <td class="right">₹${l.ratePerUnit.toLocaleString('en-IN')} / ${l.unitLabel}</td>
            <td class="right">₹${l.ratePerKg.toFixed(2)}</td>
            <td class="right"><strong>₹${l.cost.toFixed(2)}</strong></td>
          </tr>
        `
      )
      .join('');

    const expRows = config.fixedExpenses
      .map(
        (e) => `
          <tr>
            <td>${e.name}</td>
            <td class="right"><strong>₹${e.amountPerM3.toFixed(2)}</strong></td>
          </tr>
        `
      )
      .join('');

    const gradeRows = allGradesSummary
      .map(
        (g) => `
          <tr>
            <td><strong>${g.grade}</strong></td>
            <td class="right">₹${Math.round(g.materialCost).toLocaleString('en-IN')}</td>
            <td class="right">₹${Math.round(g.fixedExpenseCost).toLocaleString('en-IN')}</td>
            <td class="right">₹${Math.round(g.totalBaseCost).toLocaleString('en-IN')}</td>
            <td class="right">₹${Math.round(g.profitAmount).toLocaleString('en-IN')}</td>
            <td class="right"><strong>₹${Math.round(g.sellingRateExclGst).toLocaleString('en-IN')}</strong></td>
            <td class="right"><strong>₹${Math.round(g.sellingRateInclGst).toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>1 m³ Concrete Rate Card - ${activeGrade}</title>
          <style>
            @page { size: A4; margin: 13mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10.5px; line-height: 1.4; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end; }
            h1 { margin: 0; font-size: 16px; font-weight: 900; }
            h2 { font-size: 11px; text-transform: uppercase; margin: 14px 0 6px; border-left: 3px solid #0f172a; padding-left: 6px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
            th { background: #0f172a; color: #fff; padding: 6px 8px; text-align: left; font-size: 9px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 8px; font-size: 10px; }
            .total-row td { background: #e2e8f0; font-weight: bold; }
            .right { text-align: right; }
            .summary-box { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
            .s-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; background: #f8fafc; }
            .s-lbl { font-size: 8.5px; text-transform: uppercase; color: #64748b; font-weight: bold; }
            .s-val { font-size: 13px; font-weight: 900; margin-top: 2px; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>1 m³ CONCRETE RATE CALCULATION SHEET (${activeGrade})</h1>
              <div style="font-size:9.5px;color:#475569;">Site: ${siteKey} • Material Cost + Fixed Expenses + Profit</div>
            </div>
            <div style="text-align:right;font-size:9.5px;">Date: ${new Date().toLocaleDateString('en-GB')}</div>
          </div>

          <div class="summary-box">
            <div class="s-card">
              <div class="s-lbl">Material Cost (1 m³)</div>
              <div class="s-val">₹${Math.round(currentBreakdown.materialCost).toLocaleString('en-IN')}</div>
            </div>
            <div class="s-card">
              <div class="s-lbl">Fixed Expenses</div>
              <div class="s-val">₹${Math.round(currentBreakdown.fixedExpenseCost).toLocaleString('en-IN')}</div>
            </div>
            <div class="s-card">
              <div class="s-lbl">Profit (${config.profitMode === 'PERCENT' ? `${config.profitValue}%` : 'Flat'})</div>
              <div class="s-val">₹${Math.round(currentBreakdown.profitAmount).toLocaleString('en-IN')}</div>
            </div>
            <div class="s-card" style="background:#dcfce7;border-color:#16a34a;">
              <div class="s-lbl" style="color:#166534;">Selling Rate (Excl. GST)</div>
              <div class="s-val" style="color:#14532d;">₹${Math.round(currentBreakdown.sellingRateExclGst).toLocaleString('en-IN')} / m³</div>
            </div>
          </div>

          <h2>1. Material Cost Breakdown (${activeGrade})</h2>
          <table>
            <thead>
              <tr>
                <th>Material</th>
                <th class="right">1 m³ Qty</th>
                <th class="right">Fixed Rate</th>
                <th class="right">Rate / kg (L)</th>
                <th class="right">Cost (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${matRows}
              <tr class="total-row">
                <td colspan="4">Total Raw Material Cost (1 m³)</td>
                <td class="right">₹${currentBreakdown.materialCost.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>

          <h2>2. Fixed Plant &amp; Delivery Expenses (1 m³)</h2>
          <table>
            <thead>
              <tr><th>Expense Head</th><th class="right">Amount (₹ / m³)</th></tr>
            </thead>
            <tbody>
              ${expRows}
              <tr class="total-row">
                <td>Total Fixed Expenses (1 m³)</td>
                <td class="right">₹${currentBreakdown.fixedExpenseCost.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>

          <h2>3. All Grades 1 m³ Rate Summary (M10 – M50)</h2>
          <table>
            <thead>
              <tr>
                <th>Grade</th>
                <th class="right">Material Cost</th>
                <th class="right">Fixed Exp.</th>
                <th class="right">Total Cost</th>
                <th class="right">Profit</th>
                <th class="right">Rate (Excl. GST)</th>
                <th class="right">Rate (+${config.gstPercent}% GST)</th>
              </tr>
            </thead>
            <tbody>${gradeRows}</tbody>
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
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Calculator className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                SITE: {siteKey} • 1 M³ COSTING &amp; SELLING RATE
              </span>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-0.5 rounded-full">
                Material + Fixed Expenses + Profit
              </span>
            </div>
            <h2 className="text-xl font-black text-white mt-1.5">
              1 m³ Concrete Rate Calculator
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Set &amp; lock fixed material rates and plant overheads (or unlock to edit anytime), choose profit margin, and calculate exact 1 m³ selling rates.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePrintRateSheet}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-cyan-300 hover:text-white bg-cyan-500/10 hover:bg-cyan-600/30 border border-cyan-500/30 transition flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Rate Sheet</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-amber-300 hover:text-white bg-amber-500/10 hover:bg-amber-600/30 border border-amber-500/30 transition flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          {canEdit && (
            <button
              type="button"
              onClick={handleSaveAllConfig}
              className="px-4 py-2 rounded-xl text-xs font-mono font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/25 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Rates</span>
            </button>
          )}
        </div>
      </div>

      {toastMsg && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-2xl text-xs font-mono flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Live 1 m³ Cost & Selling Rate Result KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            1. Material Cost ({activeGrade})
          </span>
          <div className="text-xl font-black text-blue-400 mt-1.5">
            ₹{Math.round(currentBreakdown.materialCost).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Per 1 m³ raw materials
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            2. Fixed Expenses
          </span>
          <div className="text-xl font-black text-amber-300 mt-1.5">
            ₹{Math.round(currentBreakdown.fixedExpenseCost).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Plant, diesel, wages &amp; overhead
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            3. Total Cost Price
          </span>
          <div className="text-xl font-black text-white mt-1.5">
            ₹{Math.round(currentBreakdown.totalBaseCost).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Break-even 1 m³ cost
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] font-bold uppercase text-slate-400 block">
            4. Profit ({config.profitMode === 'PERCENT' ? `${config.profitValue}%` : 'Fixed'})
          </span>
          <div className="text-xl font-black text-purple-300 mt-1.5">
            +₹{Math.round(currentBreakdown.profitAmount).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            Net margin per m³
          </span>
        </div>

        <div className="bg-emerald-950/30 border border-emerald-500/40 p-4 rounded-2xl shadow-xl">
          <span className="text-[10px] font-bold uppercase text-emerald-300 block">
            Final Rate / 1 m³
          </span>
          <div className="text-2xl font-black text-emerald-400 mt-1">
            ₹{Math.round(currentBreakdown.sellingRateExclGst).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-cyan-300 font-bold block mt-0.5">
            Incl. {config.gstPercent}% GST: ₹{Math.round(currentBreakdown.sellingRateInclGst).toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Grade Tabs M10 to M50 */}
      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 font-mono">
        {Object.keys(BILGI_QA_REV2_GGBS).map((gKey) => {
          const active = activeGrade === gKey;
          const summary = allGradesSummary.find((s) => s.grade === gKey);
          return (
            <button
              key={gKey}
              type="button"
              onClick={() => handleSelectGrade(gKey)}
              className={`p-3 rounded-2xl border text-left transition cursor-pointer ${
                active
                  ? 'bg-blue-600 border-blue-400 text-white shadow-lg shadow-blue-600/25 font-bold'
                  : 'bg-[#0b1322] border-[#1b273d] text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="text-base font-black">{gKey}</div>
              <div className={`text-[10px] mt-0.5 ${active ? 'text-emerald-200' : 'text-emerald-400'}`}>
                ₹{Math.round(summary?.sellingRateExclGst || 0).toLocaleString('en-IN')}/m³
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Split: Fixed Material Rates Table + Fixed Expenses & Profit Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Material Qty & Set Fixed Material Rate Table */}
        <div className="xl:col-span-7 bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl">
          <div className="px-5 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-white uppercase tracking-wide flex items-center gap-2">
                <Layers className="w-4 h-4 text-cyan-400" />
                <span>Material Quantities ({activeGrade}) &amp; Fixed Material Rates</span>
              </h3>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                Lock fixed material rates once or click Edit anytime to update prices
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!config.materialRatesLocked && (
                <button
                  type="button"
                  onClick={handlePullLatestSiloRates}
                  className="px-2.5 py-1.5 rounded-xl bg-[#121c2d] hover:bg-[#1a2842] border border-[#243450] text-cyan-300 text-[11px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition"
                  title="Pull Cement & GGBS rates from Silo 1 & 2 Stock"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Pull Silo Rates</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleLockMaterialRates}
                className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                  config.materialRatesLocked
                    ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40'
                    : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                }`}
              >
                {config.materialRatesLocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Edit Material Rates</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Set Fixed Rates &amp; Lock</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse font-mono">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-3 px-4">Material</th>
                  <th className="py-3 px-3">1 m³ Qty</th>
                  <th className="py-3 px-3">Fixed Rate</th>
                  <th className="py-3 px-3">Unit</th>
                  <th className="py-3 px-4 text-right">Cost / m³</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {currentBreakdown.lines.map((line) => (
                  <tr key={line.key} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-2.5 px-4 font-sans">
                      <strong className="text-white block">{line.label}</strong>
                      <span className="text-[10px] font-mono text-slate-400">
                        ₹{line.ratePerKg.toFixed(2)} / {line.key === 'waterLitres' ? 'L' : 'kg'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={mixInputs[line.key]}
                        onChange={(e) => {
                          const num = parseFloat(e.target.value);
                          setMixInputs((prev) => ({
                            ...prev,
                            [line.key]: Number.isFinite(num) && num >= 0 ? num : 0
                          }));
                        }}
                        className="w-20 px-2.5 py-1.5 bg-[#070d1a] border border-[#243450] rounded-lg text-cyan-300 font-bold outline-none focus:border-cyan-500 text-right"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={config.materialRatesLocked}
                        value={line.ratePerUnit}
                        onChange={(e) => handleMaterialRateChange(line.key, e.target.value)}
                        className={`w-24 px-2.5 py-1.5 border rounded-lg font-bold outline-none text-right ${
                          config.materialRatesLocked
                            ? 'bg-[#121824] border-amber-500/30 text-amber-300 cursor-not-allowed'
                            : 'bg-[#070d1a] border-[#243450] text-white focus:border-cyan-500'
                        }`}
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={config.materialRatesLocked || line.key === 'waterLitres' || line.key === 'admixtureKg'}
                        value={line.unitLabel}
                        onChange={(e) =>
                          handleMaterialUnitChange(line.key, e.target.value as MaterialRateItem['unitLabel'])
                        }
                        className="px-2 py-1.5 bg-[#070d1a] border border-[#243450] rounded-lg text-slate-300 text-[11px] font-bold outline-none disabled:opacity-60"
                      >
                        {line.key === 'waterLitres' ? (
                          <option value="Litre">₹ / L</option>
                        ) : line.key === 'admixtureKg' ? (
                          <option value="kg">₹ / kg</option>
                        ) : (
                          <>
                            <option value="MT">₹ / MT</option>
                            <option value="kg">₹ / kg</option>
                          </>
                        )}
                      </select>
                    </td>
                    <td className="py-2.5 px-4 text-right font-bold text-blue-300 whitespace-nowrap">
                      ₹{line.cost.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#070d1a] border-t border-[#1b273d] font-bold">
                  <td colSpan={4} className="py-3 px-4 font-sans text-white text-xs uppercase">
                    Total Raw Material Cost (1 m³ {activeGrade})
                  </td>
                  <td className="py-3 px-4 text-right text-blue-400 text-sm font-black">
                    ₹{currentBreakdown.materialCost.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Right: Fixed Expenses + Profit Margin Controls */}
        <div className="xl:col-span-5 space-y-5">
          {/* Fixed Expenses Card */}
          <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wide">
                  Fixed Expenses (₹ / 1 m³)
                </h3>
                <p className="text-[11px] font-mono text-slate-400">
                  Total: <strong className="text-amber-300">₹{currentBreakdown.fixedExpenseCost.toFixed(2)} / m³</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleLockFixedExpenses}
                className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer transition ${
                  config.fixedExpensesLocked
                    ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40'
                    : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                }`}
              >
                {config.fixedExpensesLocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Edit Expenses</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>Set Fixed &amp; Lock</span>
                  </>
                )}
              </button>
            </div>

            <div className="p-4 space-y-2.5 font-mono text-xs">
              {config.fixedExpenses.map((exp) => (
                <div key={exp.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={config.fixedExpensesLocked}
                    value={exp.name}
                    onChange={(e) => handleExpenseChange(exp.id, 'name', e.target.value)}
                    className={`flex-1 px-3 py-2 border rounded-xl text-xs font-sans outline-none ${
                      config.fixedExpensesLocked
                        ? 'bg-[#121824] border-amber-500/20 text-slate-300 cursor-not-allowed'
                        : 'bg-[#070d1a] border-[#243450] text-white focus:border-cyan-500'
                    }`}
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    disabled={config.fixedExpensesLocked}
                    value={exp.amountPerM3}
                    onChange={(e) => handleExpenseChange(exp.id, 'amountPerM3', e.target.value)}
                    className={`w-24 px-2.5 py-2 border rounded-xl text-right font-bold outline-none ${
                      config.fixedExpensesLocked
                        ? 'bg-[#121824] border-amber-500/30 text-amber-300 cursor-not-allowed'
                        : 'bg-[#070d1a] border-[#243450] text-amber-300 focus:border-cyan-500'
                    }`}
                  />
                  {!config.fixedExpensesLocked && config.fixedExpenses.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveFixedExpense(exp.id)}
                      className="p-2 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer"
                      title="Remove expense line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}

              {!config.fixedExpensesLocked && (
                <div className="pt-2 border-t border-[#1b273d] flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Add custom fixed expense..."
                    value={newExpName}
                    onChange={(e) => setNewExpName(e.target.value)}
                    className="flex-1 px-3 py-2 bg-[#070d1a] border border-[#243450] rounded-xl text-white font-sans text-xs outline-none focus:border-cyan-500"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="₹ / m³"
                    value={newExpAmt}
                    onChange={(e) => setNewExpAmt(e.target.value)}
                    className="w-24 px-2.5 py-2 bg-[#070d1a] border border-[#243450] rounded-xl text-right text-white font-bold outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddFixedExpense}
                    className="p-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    title="Add Fixed Expense"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Profit & GST Card */}
          <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl space-y-4 shadow-2xl font-mono text-xs">
            <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
              <span className="text-sm font-black font-sans text-white uppercase flex items-center gap-2">
                <IndianRupee className="w-4 h-4 text-emerald-400" />
                <span>Profit Margin &amp; Tax</span>
              </span>
              <div className="inline-flex bg-[#070d1a] border border-[#1b273d] rounded-xl p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, profitMode: 'PERCENT' }))}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                    config.profitMode === 'PERCENT' ? 'bg-purple-600 text-white' : 'text-slate-400'
                  }`}
                >
                  Profit %
                </button>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, profitMode: 'FLAT_INR' }))}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                    config.profitMode === 'FLAT_INR' ? 'bg-purple-600 text-white' : 'text-slate-400'
                  }`}
                >
                  Fixed ₹ / m³
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  {config.profitMode === 'PERCENT' ? 'Profit Margin (%)' : 'Fixed Profit (₹ / m³)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={config.profitValue}
                  onChange={(e) => {
                    const num = parseFloat(e.target.value);
                    setConfig((prev) => ({
                      ...prev,
                      profitValue: Number.isFinite(num) && num >= 0 ? num : 0
                    }));
                  }}
                  className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#243450] rounded-xl text-purple-300 font-black text-sm outline-none focus:border-purple-500"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                  GST Rate (%)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={config.gstPercent}
                  onChange={(e) => {
                    const num = parseFloat(e.target.value);
                    setConfig((prev) => ({
                      ...prev,
                      gstPercent: Number.isFinite(num) && num >= 0 ? num : 0
                    }));
                  }}
                  className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#243450] rounded-xl text-cyan-300 font-black text-sm outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-4 space-y-1.5">
              <div className="flex justify-between text-slate-300">
                <span>Raw Material + Fixed Expenses:</span>
                <strong>₹{Math.round(currentBreakdown.totalBaseCost).toLocaleString('en-IN')} / m³</strong>
              </div>
              <div className="flex justify-between text-purple-300">
                <span>+ Profit ({config.profitMode === 'PERCENT' ? `${config.profitValue}%` : `Flat`}):</span>
                <strong>₹{Math.round(currentBreakdown.profitAmount).toLocaleString('en-IN')} / m³</strong>
              </div>
              <div className="flex justify-between text-emerald-400 text-sm font-black pt-1.5 border-t border-[#1b273d]">
                <span>1 m³ Rate (Excl. GST):</span>
                <span>₹{Math.round(currentBreakdown.sellingRateExclGst).toLocaleString('en-IN')} / m³</span>
              </div>
              <div className="flex justify-between text-cyan-300 text-xs font-bold">
                <span>1 m³ Rate (Incl. {config.gstPercent}% GST):</span>
                <span>₹{Math.round(currentBreakdown.sellingRateInclGst).toLocaleString('en-IN')} / m³</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* All Grades Summary Table (M10 to M50) */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-xl font-mono">
        <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            All Grades 1 m³ Rate Card (Using Fixed Material Rates + Fixed Expenses + Profit)
          </span>
          <span className="text-[11px] text-slate-400">
            M10 to M50
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Grade</th>
                <th className="py-3.5 px-4 text-right">Material Cost</th>
                <th className="py-3.5 px-4 text-right">Fixed Expenses</th>
                <th className="py-3.5 px-4 text-right">Total Cost</th>
                <th className="py-3.5 px-4 text-right">Profit</th>
                <th className="py-3.5 px-5 text-right text-emerald-300">Rate (Excl. GST)</th>
                <th className="py-3.5 px-5 text-right text-cyan-300">Rate (+{config.gstPercent}% GST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {allGradesSummary.map((row) => (
                <tr
                  key={row.grade}
                  onClick={() => handleSelectGrade(row.grade)}
                  className={`cursor-pointer transition-colors ${
                    activeGrade === row.grade ? 'bg-blue-600/15' : 'hover:bg-[#0e1728]'
                  }`}
                >
                  <td className="py-3 px-5">
                    <span className="px-2.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                      {row.grade}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right text-blue-300">
                    ₹{Math.round(row.materialCost).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right text-amber-300">
                    ₹{Math.round(row.fixedExpenseCost).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-white">
                    ₹{Math.round(row.totalBaseCost).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 text-right text-purple-300">
                    +₹{Math.round(row.profitAmount).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-5 text-right font-black text-emerald-400">
                    ₹{Math.round(row.sellingRateExclGst).toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-5 text-right font-bold text-cyan-300">
                    ₹{Math.round(row.sellingRateInclGst).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default RateCalculatorPage;
