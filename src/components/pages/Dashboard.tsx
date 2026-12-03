import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, 
  DollarSign, 
  Truck, 
  FileCheck2, 
  FlaskConical, 
  FileSpreadsheet, 
  ArrowUpRight,
  Database,
  TrendingUp,
  Receipt
} from 'lucide-react';
import { BILGI_QA_REV2_GGBS } from './MixDesignModule';

interface Props {
  onNavigate: (tabId: string) => void;
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'MBBILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const checkIsEmployeeRole = (): boolean => {
  try {
    const keys = [
      'concrete360_user_role',
      'concrete360_role',
      'concrete360_active_role',
      'concrete360_current_user',
      'concrete360_session',
      'concrete360_user'
    ];

    for (const key of keys) {
      const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        const roleStr = String(
          parsed?.role || parsed?.userRole || parsed?.accessRole || parsed || ''
        ).toUpperCase();
        if (roleStr.includes('EMPLOYEE')) return true;
        if (roleStr.includes('ADMIN')) return false;
      } catch {
        const roleStr = String(raw).toUpperCase();
        if (roleStr.includes('EMPLOYEE')) return true;
        if (roleStr.includes('ADMIN')) return false;
      }
    }
  } catch {}
  return false;
};

export const Dashboard: React.FC<Props> = ({ onNavigate }) => {
  const getActiveSiteKey = () => {
    try {
      const activeSiteRaw = localStorage.getItem('concrete360_active_site');
      if (activeSiteRaw) {
        try {
          const parsed = JSON.parse(activeSiteRaw);
          if (parsed.name || parsed.siteName || parsed.id) {
            return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
          }
        } catch {
          return extractCleanSiteName(activeSiteRaw);
        }
      }
      const selectedSite = sessionStorage.getItem('concrete360_selected_site');
      if (selectedSite) return extractCleanSiteName(selectedSite);
    } catch {}
    return 'MBBILGI';
  };

  const [isEmployee, setIsEmployee] = useState<boolean>(() => checkIsEmployeeRole());
  const [activeSiteTitle, setActiveSiteTitle] = useState<string>(getActiveSiteKey());
  const [activeScope, setActiveScope] = useState<string>('Scope: Commercial & Residential Concrete');

  // Overall (all-sites) financial & operational telemetry
  const [totalBilledRevenue, setTotalBilledRevenue] = useState<number>(0);
  const [totalExpenses, setTotalExpenses] = useState<number>(0);
  const [netProfit, setNetProfit] = useState<number>(0);
  const [profitMarginPct, setProfitMarginPct] = useState<number>(0);

  const [totalTripsCount, setTotalTripsCount] = useState<number>(0);
  const [tmTripsCount, setTmTripsCount] = useState<number>(0);
  const [haulageTripsCount, setHaulageTripsCount] = useState<number>(0);
  const [totalVolumeM3, setTotalVolumeM3] = useState<number>(0);
  const [activeMixersCount, setActiveMixersCount] = useState<number>(0);

  // Live Silo 1 (OPC 53 Cement) & Silo 2 (GGBS) Stock States
  const [silo1LeftKg, setSilo1LeftKg] = useState<number>(0);
  const [silo2LeftKg, setSilo2LeftKg] = useState<number>(0);
  const [silo1InwardKg, setSilo1InwardKg] = useState<number>(0);
  const [silo2InwardKg, setSilo2InwardKg] = useState<number>(0);

  const loadDashboardTelemetry = () => {
    setIsEmployee(checkIsEmployeeRole());
    const siteKey = getActiveSiteKey();
    setActiveSiteTitle(siteKey);

    try {
      // 1. Fetch Active Site Info & Scope
      const activeSiteRaw = localStorage.getItem('concrete360_active_site');
      if (activeSiteRaw) {
        try {
          const parsed = JSON.parse(activeSiteRaw);
          if (parsed.name || parsed.siteName) {
            setActiveSiteTitle(extractCleanSiteName(parsed.name || parsed.siteName));
          }
          if (parsed.scope || parsed.location) {
            setActiveScope(parsed.scope ? `Scope: ${parsed.scope}` : `Location: ${parsed.location}`);
          }
        } catch {}
      }

      // 2. Collect all site keys across invoices, haulage trips, and batch reports
      const allSiteKeys = new Set<string>([siteKey]);
      const invoicePrefix = 'concrete360_site_invoices_';
      const haulagePrefix = 'concrete360_site_haulage_trips_';
      const batchPrefix = 'concrete360_manual_batch_reports_';

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (key.startsWith(invoicePrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(invoicePrefix.length)));
        } else if (key.startsWith(haulagePrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(haulagePrefix.length)));
        } else if (key.startsWith(batchPrefix)) {
          allSiteKeys.add(extractCleanSiteName(key.slice(batchPrefix.length)));
        }
      }

      let overallRevenue = 0;
      let overallVolume = 0;
      let overallInvoiceTrips = 0;
      let overallHaulageTrips = 0;
      let overallHaulageCost = 0;
      let overallMaterialCost = 0;

      const defaultCostPerM3: Record<string, number> = {
        M10: 2450,
        M15: 2650,
        M20: 2850,
        M25: 3100,
        M30: 3350,
        M35: 3600,
        M40: 3900,
        M45: 4200,
        M50: 4550,
      };

      allSiteKeys.forEach((sKey) => {
        if (!sKey) return;

        // Invoices (Revenue & Volume & TM Load count)
        const invRaw = localStorage.getItem(`${invoicePrefix}${sKey}`);
        if (invRaw) {
          try {
            const arr = JSON.parse(invRaw);
            if (Array.isArray(arr)) {
              overallInvoiceTrips += arr.length;
              arr.forEach((inv: any) => {
                overallRevenue += Number(inv.grandTotalINR || inv.grandTotal) || 0;
                overallVolume += Number(inv.volumeM3) || 0;
              });
            }
          } catch {}
        }

        // Haulage & Rental Trips (Count & Expense)
        const haulRaw = localStorage.getItem(`${haulagePrefix}${sKey}`);
        if (haulRaw) {
          try {
            const arr = JSON.parse(haulRaw);
            if (Array.isArray(arr)) {
              overallHaulageTrips += arr.length;
              arr.forEach((trip: any) => {
                overallHaulageCost +=
                  Number(trip.totalAmount ?? trip.rentAmount ?? trip.rent) || 0;
              });
            }
          } catch {}
        }

        // Batching Material Cost from batch reports or invoiced volume
        let mixMap: Record<string, any> = {};
        try {
          mixMap = JSON.parse(localStorage.getItem(`concrete360_rmc_batch_mix_designs_${sKey}`) || '{}') || {};
        } catch {}

        const batchRaw = localStorage.getItem(`${batchPrefix}${sKey}`);
        let batchList: any[] = [];
        if (batchRaw) {
          try {
            const parsedB = JSON.parse(batchRaw);
            if (Array.isArray(parsedB)) batchList = parsedB;
          } catch {}
        }

        if (batchList.length > 0) {
          batchList.forEach((b: any) => {
            const vol = Number(b.volumeM3) || 0;
            const gKey = String(b.mixGrade || 'M25').substring(0, 3).toUpperCase();
            const customRate = Number(mixMap?.[gKey]?.costPerM3);
            const rate = !Number.isNaN(customRate) && customRate > 0
              ? customRate
              : (defaultCostPerM3[gKey] || 3100);
            overallMaterialCost += vol * rate;
          });
        } else if (invRaw) {
          try {
            const arr = JSON.parse(invRaw);
            if (Array.isArray(arr)) {
              arr.forEach((inv: any) => {
                const vol = Number(inv.volumeM3) || 0;
                const gKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
                const customRate = Number(mixMap?.[gKey]?.costPerM3);
                const rate = !Number.isNaN(customRate) && customRate > 0
                  ? customRate
                  : (defaultCostPerM3[gKey] || 3100);
                overallMaterialCost += vol * rate;
              });
            }
          } catch {}
        }
      });

      const roundedRev = Math.round(overallRevenue);
      const roundedExpenses = Math.round(overallHaulageCost + overallMaterialCost);
      const roundedProfit = roundedRev - roundedExpenses;
      const margin = roundedRev > 0 ? Number(((roundedProfit / roundedRev) * 100).toFixed(1)) : 0;

      // 3. Retrieve Active Transit Mixers
      const possibleMixerKeys = [
        `concrete360_transit_mixers_${siteKey}`,
        'concrete360_transit_mixers',
        `concrete360_transit_mixer_fleet_${siteKey}`
      ];
      let activeTrucks = 0;

      for (const k of possibleMixerKeys) {
        const raw = localStorage.getItem(k);
        if (raw) {
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr) && arr.length > 0) {
              activeTrucks = arr.filter((m: any) => m.status === 'Active on Site' || m.isActive !== false).length;
              break;
            }
          } catch {}
        }
      }

      // 4. Calculate Plant-Wide Silo 1 (OPC 53 Cement) & Silo 2 (GGBS) Remaining Stock
      const inwardEntries = JSON.parse(localStorage.getItem('concrete360_silo_inward_entries') || '[]');
      let totalInwardS1 = 0;
      let totalInwardS2 = 0;

      if (Array.isArray(inwardEntries)) {
        inwardEntries.forEach((entry: any) => {
          if (entry.silo === 'SILO_1_CEMENT') {
            totalInwardS1 += Number(entry.quantityKg) || 0;
          } else if (entry.silo === 'SILO_2_GGBS') {
            totalInwardS2 += Number(entry.quantityKg) || 0;
          }
        });
      }

      let totalUsedS1 = 0;
      let totalUsedS2 = 0;

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(invoicePrefix)) {
          const sKey = key.slice(invoicePrefix.length);
          const invList = JSON.parse(localStorage.getItem(key) || '[]');
          const customMixes = JSON.parse(localStorage.getItem(`concrete360_mixes_${sKey}_GGBS`) || '{}');

          if (Array.isArray(invList)) {
            invList.forEach((inv: any) => {
              const vol = Number(inv.volumeM3) || 0;
              const gradeKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
              const qaFallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'];
              const customMix = customMixes[gradeKey];

              const cementPerM3 = customMix ? Number(customMix.cementKg) : qaFallback.cementKg;
              const ggbsPerM3 = customMix ? Number(customMix.mineralAdmixtureKg) : qaFallback.mineralAdmixtureKg;

              totalUsedS1 += vol * cementPerM3;
              totalUsedS2 += vol * ggbsPerM3;
            });
          }
        }
      }

      setSilo1InwardKg(Math.round(totalInwardS1));
      setSilo2InwardKg(Math.round(totalInwardS2));
      setSilo1LeftKg(Math.round(totalInwardS1 - totalUsedS1));
      setSilo2LeftKg(Math.round(totalInwardS2 - totalUsedS2));

      setTotalBilledRevenue(roundedRev);
      setTotalExpenses(roundedExpenses);
      setNetProfit(roundedProfit);
      setProfitMarginPct(margin);
      setTmTripsCount(overallInvoiceTrips);
      setHaulageTripsCount(overallHaulageTrips);
      setTotalTripsCount(overallInvoiceTrips + overallHaulageTrips);
      setTotalVolumeM3(Number(overallVolume.toFixed(2)));
      setActiveMixersCount(activeTrucks || 1);

    } catch (e) {
      console.error('Failed to load dashboard telemetry', e);
    }
  };

  useEffect(() => {
    loadDashboardTelemetry();

    const handleSync = () => loadDashboardTelemetry();
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_transit_mixer_updated', handleSync);
    window.addEventListener('concrete360_trips_updated', handleSync);
    window.addEventListener('concrete360_measurement_updated', handleSync);
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_silo_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_transit_mixer_updated', handleSync);
      window.removeEventListener('concrete360_trips_updated', handleSync);
      window.removeEventListener('concrete360_measurement_updated', handleSync);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_silo_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const kpiGridCols = useMemo(
    () => (isEmployee ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6'),
    [isEmployee]
  );

  return (
    <div className="dashboard-page space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Card */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
              Active Building Site
            </span>
            <span className="px-2.5 py-1 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
              GGBS BLEND (20%)
            </span>
          </div>
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">{activeSiteTitle}</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            {isEmployee
              ? 'Real-time telemetry, structural material measurements, and haulage logistics.'
              : 'Overall multi-site revenue, expenses, and profit alongside live site telemetry.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => onNavigate('site-measurement-studio')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition cursor-pointer active:scale-95"
          >
            <FileCheck2 className="w-4 h-4" />
            <span>Site Measurements</span>
          </button>
          
          <button
            onClick={() => onNavigate('at-site-tests')}
            className="px-4 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-white font-bold rounded-xl text-xs flex items-center gap-2 transition cursor-pointer active:scale-95"
          >
            <FlaskConical className="w-4 h-4 text-cyan-400" />
            <span>At-Site Tests</span>
          </button>
        </div>
      </div>

      {/* Main KPI Stats Cards */}
      <div className={`grid ${kpiGridCols} gap-4`}>
        {/* Overall Billed Revenue (All Sites) - Hidden for EMPLOYEE */}
        {!isEmployee && (
          <div 
            onClick={() => onNavigate('billing')}
            className="bg-[#0b1322] border border-[#1b273d] hover:border-blue-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
                Overall Revenue
              </span>
              <DollarSign className="w-4 h-4 text-blue-400 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="text-2xl font-black text-blue-400 font-mono mt-2">
              ₹{totalBilledRevenue.toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-500 font-mono mt-1 block">
              All Sites Tax Invoice Total
            </span>
          </div>
        )}

        {/* Overall Expenses (All Sites) - Hidden for EMPLOYEE */}
        {!isEmployee && (
          <div 
            onClick={() => onNavigate('reports')}
            className="bg-[#0b1322] border border-[#1b273d] hover:border-rose-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
                Overall Expenses
              </span>
              <Receipt className="w-4 h-4 text-rose-400 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="text-2xl font-black text-rose-400 font-mono mt-2">
              ₹{totalExpenses.toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-500 font-mono mt-1 block">
              All Sites Haulage & Material Cost
            </span>
          </div>
        )}

        {/* Overall Profit (All Sites) - Hidden for EMPLOYEE */}
        {!isEmployee && (
          <div 
            onClick={() => onNavigate('reports')}
            className="bg-[#0b1322] border border-[#1b273d] hover:border-emerald-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
                Overall Profit
              </span>
              <TrendingUp className="w-4 h-4 text-emerald-400 group-hover:translate-x-0.5 transition" />
            </div>
            <div className={`text-2xl font-black font-mono mt-2 ${netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {netProfit < 0 ? '-' : ''}₹{Math.abs(netProfit).toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-500 font-mono mt-1 block">
              {profitMarginPct}% Overall Margin
            </span>
          </div>
        )}

        {/* Overall Haulage & TM Trips */}
        <div 
          onClick={() => onNavigate('trips')}
          className="bg-[#0b1322] border border-[#1b273d] hover:border-emerald-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
              Overall Trips
            </span>
            <Truck className="w-4 h-4 text-emerald-400 group-hover:translate-x-0.5 transition" />
          </div>
          <div className="text-2xl font-black text-emerald-400 font-mono mt-2">
            {totalTripsCount} Trips
          </div>
          <span className="text-[10px] text-slate-500 font-mono mt-1 block">
            {tmTripsCount} TM Loads + {haulageTripsCount} Haul Trips
          </span>
        </div>

        {/* Active Project Site */}
        <div 
          onClick={() => onNavigate('ongoing-site')}
          className="bg-[#0b1322] border border-[#1b273d] hover:border-purple-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
              Active Project Site
            </span>
            <Building2 className="w-4 h-4 text-purple-400 group-hover:translate-x-0.5 transition" />
          </div>
          <div className="text-2xl font-black text-white font-mono mt-2 truncate" title={activeSiteTitle}>
            {activeSiteTitle}
          </div>
          <span className="text-[10px] text-slate-500 font-mono mt-1 block truncate">
            {activeScope}
          </span>
        </div>

        {/* Plant Silo 1 (OPC 53) & Silo 2 (GGBS) Stock Left */}
        <div 
          onClick={() => onNavigate('silo_inventory')}
          className="bg-[#0b1322] border border-[#1b273d] hover:border-cyan-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group flex flex-col justify-between"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
              Plant Silo Stock Left
            </span>
            <Database className="w-4 h-4 text-cyan-400 group-hover:translate-x-0.5 transition" />
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-2 font-mono">
            <div>
              <span className="text-[9px] text-blue-400 font-bold uppercase block">Silo 1 (OPC 53)</span>
              <span className={`text-lg font-black block ${silo1LeftKg < 5000 && silo1InwardKg > 0 ? 'text-rose-400' : 'text-white'}`}>
                {(silo1LeftKg / 1000).toFixed(2)} <span className="text-[11px] font-bold">MT</span>
              </span>
            </div>
            <div className="border-l border-[#1b273d] pl-2.5">
              <span className="text-[9px] text-purple-400 font-bold uppercase block">Silo 2 (GGBS)</span>
              <span className={`text-lg font-black block ${silo2LeftKg < 3000 && silo2InwardKg > 0 ? 'text-rose-400' : 'text-cyan-300'}`}>
                {(silo2LeftKg / 1000).toFixed(2)} <span className="text-[11px] font-bold">MT</span>
              </span>
            </div>
          </div>

          <span className="text-[10px] text-slate-500 font-mono mt-1.5 block truncate">
            {silo1LeftKg.toLocaleString('en-IN')} kg • {silo2LeftKg.toLocaleString('en-IN')} kg
          </span>
        </div>
      </div>

      {/* Transit Mixer Trips, Delivery Telemetry & Reports Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Transit Mixer Fleet & Dispatch Status */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
                <Truck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Transit Mixer Activity & Trips
                </h3>
                <p className="text-[11px] text-slate-400">Overall dispatch volume ({activeSiteTitle} active)</p>
              </div>
            </div>
            <button
              onClick={() => onNavigate('transit-mixer')}
              className="text-[11px] text-amber-400 hover:text-amber-300 flex items-center gap-1 font-bold transition cursor-pointer"
            >
              <span>Manage Mixers</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 font-mono">
            <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl">
              <span className="text-[10px] text-slate-400 uppercase block font-bold">Overall Batch Dispatched</span>
              <strong className="text-lg text-white block mt-0.5">{totalVolumeM3.toFixed(2)} m³</strong>
            </div>
            <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl">
              <span className="text-[10px] text-slate-400 uppercase block font-bold">Active Mixers on Site</span>
              <strong className="text-lg text-emerald-400 block mt-0.5">{activeMixersCount} Ready</strong>
            </div>
          </div>

          <div className="flex items-center justify-between bg-[#070d1a] border border-[#1b273d] px-4 py-3 rounded-2xl text-xs font-mono">
            <span className="text-slate-400">Overall Billed Delivery Trips:</span>
            <strong className="text-amber-400">{tmTripsCount} Loads Logged</strong>
          </div>
        </div>

        {/* Overall Financial Ledger & Material Reports */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Overall Reports & Material Used
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isEmployee ? 'Material consumption & design mix sheets' : 'All-sites revenue, expenses & profit summary'}
                </p>
              </div>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 font-bold transition cursor-pointer"
            >
              <span>View Reports</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2 text-xs">
            {!isEmployee && (
              <>
                <div 
                  onClick={() => onNavigate('billing')}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] cursor-pointer transition"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="w-2 h-2 rounded-full bg-blue-400" />
                    <span className="text-slate-300 font-bold">Overall Customer Tax Invoiced</span>
                  </div>
                  <span className="text-blue-400 font-mono font-bold">₹{totalBilledRevenue.toLocaleString('en-IN')}</span>
                </div>

                <div 
                  onClick={() => onNavigate('reports')}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] cursor-pointer transition"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    <span className="text-slate-300 font-bold">Overall Expenses (Haulage & Material)</span>
                  </div>
                  <span className="text-rose-400 font-mono font-bold">₹{totalExpenses.toLocaleString('en-IN')}</span>
                </div>

                <div 
                  onClick={() => onNavigate('reports')}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] cursor-pointer transition"
                >
                  <div className="flex items-center gap-2 font-mono">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span className="text-slate-300 font-bold">Overall Net Profit ({profitMarginPct}%)</span>
                  </div>
                  <span className={`font-mono font-bold ${netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {netProfit < 0 ? '-' : ''}₹{Math.abs(netProfit).toLocaleString('en-IN')}
                  </span>
                </div>
              </>
            )}

            <div 
              onClick={() => onNavigate('mix-design')}
              className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] cursor-pointer transition"
            >
              <div className="flex items-center gap-2 font-mono">
                <span className="w-2 h-2 rounded-full bg-cyan-400" />
                <span className="text-slate-300 font-bold">Concrete Mix Designs (M10 - M50)</span>
              </div>
              <span className="text-cyan-400 font-mono text-[11px] font-bold">2400 kg/m³ Yield</span>
            </div>
          </div>

          {!isEmployee && (
            <div className="flex justify-end pt-1">
              <button
                onClick={() => onNavigate('billing')}
                className="px-4 py-2 bg-[#121c2d] hover:bg-[#19273f] border border-[#1b273d] text-slate-200 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                View Invoices
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
