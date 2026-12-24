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
  Calendar,
  X,
  MapPin,
  Check,
  AlertTriangle,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { BILGI_QA_REV2_GGBS } from './MixDesignModule';
import { cloudStorage } from '../../services/cloudStorage';
import {
  CubeTestAlertItem,
  CUBE_ALERTS_EVENT,
  computeAllSitesCubeAlerts,
  readCheckedCubeAlerts,
  persistCheckedCubeAlert,
  formatDateDDMMYYYY,
  saveCubeTestPrefill
} from '../../utils/cubeSchedule';

interface Props {
  onNavigate: (tabId: string) => void;
}

const getTodayLocalIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const normalizeDateIso = (raw?: string): string => {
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
  return '';
};

const formatDateDMY = (isoStr: string): string => {
  const norm = normalizeDateIso(isoStr);
  if (!norm) return isoStr;
  const [y, m, d] = norm.split('-');
  return `${d}-${m}-${y}`;
};

interface DailyTripRow {
  id: string;
  siteName: string;
  siteLocation: string;
  date: string;
  invoiceNo: string;
  vehicleNo: string;
  mixGrade: string;
  volumeM3: number;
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
  const [totalBilledRevenue, setTotalBilledRevenue] = useState<number>(0);
  const [totalTripsCount, setTotalTripsCount] = useState<number>(0);
  const [tmTripsCount, setTmTripsCount] = useState<number>(0);
  const [allInvoiceTrips, setAllInvoiceTrips] = useState<DailyTripRow[]>([]);
  const [isTripsModalOpen, setIsTripsModalOpen] = useState<boolean>(false);
  const [tripModalDate, setTripModalDate] = useState<string>(() => getTodayLocalIso());
  const [tripModalScope, setTripModalScope] = useState<'ALL_SITES' | 'ACTIVE_SITE'>('ALL_SITES');
  const [totalVolumeM3, setTotalVolumeM3] = useState<number>(0);
  const [activeMixersCount, setActiveMixersCount] = useState<number>(0);

  // Shared 7-Day & 28-Day Cube Testing Alerts (3 cubes per site+date)
  const [cubeAlerts, setCubeAlerts] = useState<CubeTestAlertItem[]>(() =>
    computeAllSitesCubeAlerts(readCheckedCubeAlerts())
  );
  const [cubeAlertFilter, setCubeAlertFilter] = useState<'ALL' | '7D' | '28D'>('ALL');
  const [isCubePanelExpanded, setIsCubePanelExpanded] = useState<boolean>(true);

  // Live Silo 1 (OPC 53 Cement) & Silo 2 (GGBS) Stock States
  const [silo1LeftKg, setSilo1LeftKg] = useState<number>(0);
  const [silo2LeftKg, setSilo2LeftKg] = useState<number>(0);
  const [silo1InwardKg, setSilo1InwardKg] = useState<number>(0);
  const [silo2InwardKg, setSilo2InwardKg] = useState<number>(0);

  // Load site-scoped dashboard telemetry & plant-wide silo stock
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

      // 2. Compute Billed Revenue, Volume & TM Trips ONLY from customer invoices for active site
      const siteInvoiceRaw = localStorage.getItem(`concrete360_site_invoices_${siteKey}`);
      let invoiceRev = 0;
      let invoiceVol = 0;
      let invoiceTrips = 0;

      if (siteInvoiceRaw) {
        try {
          const arr = JSON.parse(siteInvoiceRaw);
          if (Array.isArray(arr)) {
            invoiceTrips = arr.length;
            arr.forEach((inv: any) => {
              invoiceRev += Number(inv.grandTotalINR || inv.grandTotal) || 0;
              invoiceVol += Number(inv.volumeM3) || 0;
            });
          }
        } catch {}
      }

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
      // Match SiloInventoryPage exact calculation (ADD vs DEDUCT + all site invoice consumption)
      const inwardEntries = JSON.parse(localStorage.getItem('concrete360_silo_inward_entries') || '[]');
      let totalInwardS1 = 0;
      let totalInwardS2 = 0;

      if (Array.isArray(inwardEntries)) {
        inwardEntries.forEach((entry: any) => {
          const isDeduct = entry?.entryType === 'DEDUCT' || Number(entry?.quantityKg) < 0;
          const absQty = Math.abs(Number(entry?.quantityKg) || 0);
          const signedQty = isDeduct ? -absQty : absQty;
          if (entry?.silo === 'SILO_1_CEMENT') {
            totalInwardS1 += signedQty;
          } else {
            totalInwardS2 += signedQty;
          }
        });
      }

      let totalUsedS1 = 0;
      let totalUsedS2 = 0;
      const collectedAllTrips: DailyTripRow[] = [];
      const seenTripKeys = new Set<string>();

      // Build registered site whitelist when available so deleted/orphan keys aren't counted in daily trips
      const registeredSites = new Set<string>();
      try {
        const regRaw =
          localStorage.getItem('concrete360_ongoing_sites') ||
          localStorage.getItem('concrete360_sites');
        if (regRaw) {
          const regArr = JSON.parse(regRaw);
          if (Array.isArray(regArr)) {
            regArr.forEach((rs: any) => {
              const cleanRs = extractCleanSiteName(rs?.name || rs?.siteName || rs?.id);
              if (cleanRs && cleanRs !== 'DIRECT_PARTY') registeredSites.add(cleanRs);
            });
          }
        }
      } catch {}

      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('concrete360_site_invoices_')) {
          const rawSiteKey = key.replace('concrete360_site_invoices_', '');
          const sKey = extractCleanSiteName(rawSiteKey);
          const invList = JSON.parse(localStorage.getItem(key) || '[]');
          const customMixes = JSON.parse(
            localStorage.getItem(`concrete360_mixes_${rawSiteKey}_GGBS`) ||
              localStorage.getItem(`concrete360_mixes_${sKey}_GGBS`) ||
              '{}'
          );
          const includeInTrips = registeredSites.size === 0 || registeredSites.has(sKey);

          if (Array.isArray(invList)) {
            invList.forEach((inv: any, idx: number) => {
              const vol = Number(inv.volumeM3) || 0;
              const gradeKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
              const qaFallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'];
              const customMix = customMixes[gradeKey];

              const cementPerM3 = customMix ? Number(customMix.cementKg) : qaFallback.cementKg;
              const ggbsPerM3 = customMix ? Number(customMix.mineralAdmixtureKg) : qaFallback.mineralAdmixtureKg;

              totalUsedS1 += vol * cementPerM3;
              totalUsedS2 += vol * ggbsPerM3;

              if (includeInTrips) {
                const dedupTripKey =
                  String(inv.id || '').trim() ||
                  `${sKey}|${String(inv.invoiceNo || idx)}|${normalizeDateIso(inv.date)}|${vol}`;
                if (!seenTripKeys.has(dedupTripKey)) {
                  seenTripKeys.add(dedupTripKey);
                  collectedAllTrips.push({
                    id: String(inv.id || dedupTripKey),
                    siteName: sKey,
                    siteLocation: String(inv.siteLocation || inv.siteAddress || '').trim(),
                    date: normalizeDateIso(inv.date || inv.tripDate),
                    invoiceNo: String(inv.invoiceNo || inv.id || `INV-${idx + 1}`),
                    vehicleNo: String(inv.vehicleNo || 'N/A'),
                    mixGrade: String(inv.mixGrade || 'M25'),
                    volumeM3: vol,
                  });
                }
              }
            });
          }
        }
      }

      setAllInvoiceTrips(collectedAllTrips);

      setSilo1InwardKg(Math.round(totalInwardS1));
      setSilo2InwardKg(Math.round(totalInwardS2));
      setSilo1LeftKg(Math.round(totalInwardS1 - totalUsedS1));
      setSilo2LeftKg(Math.round(totalInwardS2 - totalUsedS2));

      setTotalBilledRevenue(invoiceRev);
      setTmTripsCount(invoiceTrips);
      setTotalTripsCount(invoiceTrips);
      setTotalVolumeM3(invoiceVol);
      setActiveMixersCount(activeTrucks || 1);
      setCubeAlerts(computeAllSitesCubeAlerts(readCheckedCubeAlerts()));

    } catch (e) {
      console.error('Failed to load dashboard telemetry', e);
    }
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud({ silent: true });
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
    window.addEventListener('concrete360_site_tests_updated', handleSync);
    window.addEventListener(CUBE_ALERTS_EVENT, handleSync);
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
      window.removeEventListener('concrete360_site_tests_updated', handleSync);
      window.removeEventListener(CUBE_ALERTS_EVENT, handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const cube7Count = useMemo(
    () => cubeAlerts.filter((a) => a.ageDays === 7).length,
    [cubeAlerts]
  );
  const cube28Count = useMemo(
    () => cubeAlerts.filter((a) => a.ageDays === 28).length,
    [cubeAlerts]
  );
  const filteredCubeAlerts = useMemo(() => {
    if (cubeAlertFilter === '7D') return cubeAlerts.filter((a) => a.ageDays === 7);
    if (cubeAlertFilter === '28D') return cubeAlerts.filter((a) => a.ageDays === 28);
    return cubeAlerts;
  }, [cubeAlerts, cubeAlertFilter]);

  const handleMarkCubeAlertChecked = (alertKey: string) => {
    cloudStorage.markLocalWrite();
    const nextChecked = persistCheckedCubeAlert(alertKey);
    setCubeAlerts(computeAllSitesCubeAlerts(nextChecked));
  };

  const handleOpenCubeAlertTest = (alert: CubeTestAlertItem) => {
    saveCubeTestPrefill({
      siteName: alert.siteName,
      siteLocation: alert.siteLocation,
      castingDate: alert.billDate,
      testDate: alert.dueDate,
      mixGrade: alert.primaryGrade,
      ageDays: alert.ageDays,
      cubesCount: 3,
      alertKey: alert.alertKey
    });
    onNavigate('at-site-tests');
  };

  const kpiGridCols = useMemo(
    () => (isEmployee ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'),
    [isEmployee]
  );

  const todayIso = getTodayLocalIso();
  const todayStats = useMemo(() => {
    const todayRows = allInvoiceTrips.filter((t) => t.date === todayIso);
    const todaySiteRows = todayRows.filter((t) => t.siteName === activeSiteTitle);
    const allVol = todayRows.reduce((s, t) => s + t.volumeM3, 0);
    const siteVol = todaySiteRows.reduce((s, t) => s + t.volumeM3, 0);
    return {
      allCount: todayRows.length,
      allVolumeM3: allVol,
      siteCount: todaySiteRows.length,
      siteVolumeM3: siteVol,
    };
  }, [allInvoiceTrips, todayIso, activeSiteTitle]);

  const modalDayBreakdown = useMemo(() => {
    const targetIso = normalizeDateIso(tripModalDate) || todayIso;
    const rowsForDay = allInvoiceTrips.filter((t) => {
      if (t.date !== targetIso) return false;
      if (tripModalScope === 'ACTIVE_SITE' && t.siteName !== activeSiteTitle) return false;
      return true;
    });

    const siteGroupMap = new Map<
      string,
      { siteName: string; siteLocation: string; trips: number; volumeM3: number }
    >();

    rowsForDay.forEach((r) => {
      const grpKey = r.siteLocation ? `${r.siteName}__${r.siteLocation.toLowerCase()}` : r.siteName;
      const prev = siteGroupMap.get(grpKey) || {
        siteName: r.siteName,
        siteLocation: r.siteLocation,
        trips: 0,
        volumeM3: 0,
      };
      prev.trips += 1;
      prev.volumeM3 += r.volumeM3;
      siteGroupMap.set(grpKey, prev);
    });

    return {
      targetIso,
      rows: rowsForDay,
      totalTrips: rowsForDay.length,
      totalVolumeM3: rowsForDay.reduce((s, r) => s + r.volumeM3, 0),
      bySite: Array.from(siteGroupMap.values()).sort((a, b) => b.trips - a.trips),
    };
  }, [allInvoiceTrips, tripModalDate, tripModalScope, todayIso, activeSiteTitle]);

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
              : 'Real-time telemetry, structural material measurements, haulage logistics, and billed tax invoices.'}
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
        {/* Total Billed Revenue (Invoices Only) - Hidden for EMPLOYEE */}
        {!isEmployee && (
          <div 
            onClick={() => onNavigate('billing')}
            className="bg-[#0b1322] border border-[#1b273d] hover:border-blue-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
                Total Billed Revenue
              </span>
              <DollarSign className="w-4 h-4 text-blue-400 group-hover:translate-x-0.5 transition" />
            </div>
            <div className="text-2xl font-black text-blue-400 font-mono mt-2">
              ₹{totalBilledRevenue.toLocaleString('en-IN')}
            </div>
            <span className="text-[10px] text-slate-500 font-mono mt-1 block">
              Pure Customer Tax Invoice Total
            </span>
          </div>
        )}

        {/* Total TM Trips */}
        <div 
          onClick={() => {
            setTripModalDate(getTodayLocalIso());
            setIsTripsModalOpen(true);
          }}
          className="bg-[#0b1322] border border-[#1b273d] hover:border-emerald-500/50 p-5 rounded-2xl shadow-xl cursor-pointer transition group"
          title="Click to view today's and date-wise TM trips across all sites"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 font-mono uppercase font-bold tracking-wider">
              Total TM Trips
            </span>
            <Truck className="w-4 h-4 text-emerald-400 group-hover:translate-x-0.5 transition" />
          </div>
          <div className="text-2xl font-black text-emerald-400 font-mono mt-2">
            {totalTripsCount} Trips
          </div>
          <span className="text-[10px] text-slate-500 font-mono mt-1 block">
            {tmTripsCount} TM Loads • Active Site
          </span>
          <span className="text-[10px] text-cyan-400 font-mono font-bold mt-1 block">
            Today ({formatDateDMY(todayIso)}): {todayStats.allCount} Trips All Sites ({todayStats.siteCount} This Site)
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

      {/* Clean Cube Testing Alerts Section (7-Day & 28-Day Only • 3 Cubes per Site Date) */}
      {cubeAlerts.length > 0 && (
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-xl">
          <div className="px-5 py-3.5 border-b border-[#1b273d] bg-[#070d1a]/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-black text-white tracking-tight">
                    Cube Testing Due
                  </h2>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[10px] font-bold">
                    {cubeAlerts.length} Due
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 font-mono">
                  7-Day &amp; 28-Day Schedule • 3 Cubes per Site Date
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 bg-[#121c2d] border border-[#1b273d] p-1 rounded-xl font-mono text-[11px]">
                <button
                  type="button"
                  onClick={() => setCubeAlertFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                    cubeAlertFilter === 'ALL'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  All ({cubeAlerts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCubeAlertFilter('7D')}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                    cubeAlertFilter === '7D'
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  7-Day ({cube7Count})
                </button>
                <button
                  type="button"
                  onClick={() => setCubeAlertFilter('28D')}
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                    cubeAlertFilter === '28D'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  28-Day ({cube28Count})
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('at-site-tests')}
                className="px-3 py-1.5 rounded-xl bg-[#121c2d] hover:bg-[#19273f] border border-[#1b273d] text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
              >
                <span>Open At-Site Tests</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-cyan-400" />
              </button>

              <button
                type="button"
                onClick={() => setIsCubePanelExpanded((prev) => !prev)}
                className="p-1.5 rounded-xl bg-[#121c2d] hover:bg-[#19273f] border border-[#1b273d] text-slate-300 cursor-pointer transition"
                title={isCubePanelExpanded ? 'Collapse list' : 'Expand list'}
              >
                {isCubePanelExpanded ? (
                  <ChevronUp className="w-4 h-4 text-cyan-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-cyan-400" />
                )}
              </button>
            </div>
          </div>

          {isCubePanelExpanded && (
            <div className="max-h-[300px] overflow-y-auto overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-[#070d1a] border-b border-[#1b273d] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-2.5 px-5">Schedule</th>
                    <th className="py-2.5 px-4">Site &amp; Location</th>
                    <th className="py-2.5 px-4">Cast Date &rarr; Due</th>
                    <th className="py-2.5 px-4">Grade</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#121c2d]">
                  {filteredCubeAlerts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500 text-xs">
                        No {cubeAlertFilter === '7D' ? '7-Day' : '28-Day'} cube tests due right now.
                      </td>
                    </tr>
                  ) : (
                    filteredCubeAlerts.map((alert) => (
                      <tr key={alert.alertKey} className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-2.5 px-5 whitespace-nowrap font-mono">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                                alert.ageDays === 7
                                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {alert.ageDays}-DAY
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/20">
                              3 Cubes
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-white uppercase leading-tight">
                            {alert.siteName}
                          </div>
                          {alert.siteLocation && (
                            <div className="text-[11px] font-mono text-cyan-300 leading-tight mt-0.5">
                              {alert.siteLocation}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono">
                          <button
                            type="button"
                            onClick={() => handleOpenCubeAlertTest(alert)}
                            className="text-left hover:underline cursor-pointer group"
                            title="Click to open 3-Cube Test Sheet pre-filled for this site date"
                          >
                            <span className="text-slate-200 font-bold group-hover:text-cyan-300">
                              {formatDateDDMMYYYY(alert.billDate)}
                            </span>
                            <span className="text-slate-500 mx-1.5">&rarr;</span>
                            <span className="text-amber-300 font-bold">
                              {formatDateDDMMYYYY(alert.dueDate)}
                            </span>
                          </button>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono">
                          <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-300 border border-blue-500/20 font-bold text-[11px]">
                            {alert.mixGrade}
                          </span>
                        </td>
                        <td className="py-2.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenCubeAlertTest(alert)}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 font-mono text-[11px] font-bold cursor-pointer transition"
                              title="Open At-Site Tests with 3 cubes pre-filled"
                            >
                              Record 3 Cubes
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMarkCubeAlertChecked(alert.alertKey)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition active:scale-95"
                              title="Mark checked"
                            >
                              <Check className="w-3 h-3" />
                              <span>Checked</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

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
                <p className="text-[11px] text-slate-400">Logistics dispatch docket status for {activeSiteTitle}</p>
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
              <span className="text-[10px] text-slate-400 uppercase block font-bold">Total Batch Dispatched</span>
              <strong className="text-lg text-white block mt-0.5">{totalVolumeM3.toFixed(2)} m³</strong>
            </div>
            <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl">
              <span className="text-[10px] text-slate-400 uppercase block font-bold">Active Mixers on Site</span>
              <strong className="text-lg text-emerald-400 block mt-0.5">{activeMixersCount} Ready</strong>
            </div>
          </div>

          <div
            onClick={() => {
              setTripModalDate(getTodayLocalIso());
              setIsTripsModalOpen(true);
            }}
            className="flex items-center justify-between bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] px-4 py-3 rounded-2xl text-xs font-mono cursor-pointer transition"
          >
            <div>
              <span className="text-slate-400 block">Billed Delivery Trips (Click for Today):</span>
              <span className="text-[10px] text-cyan-400 font-bold">
                Today All Sites: {todayStats.allCount} Trips ({todayStats.allVolumeM3.toFixed(2)} m³)
              </span>
            </div>
            <strong className="text-amber-400">{tmTripsCount} Loads Logged</strong>
          </div>
        </div>

        {/* Site Financial Ledger & Material Reports */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between border-b border-[#1b273d] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
                <FileSpreadsheet className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                  Site Reports & Material Used
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isEmployee ? 'Material consumption & design mix sheets' : 'Ledger accounting & design mix sheets'}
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
              <div 
                onClick={() => onNavigate('billing')}
                className="flex items-center justify-between p-3 rounded-xl bg-[#070d1a] hover:bg-[#0e1728] border border-[#1b273d] cursor-pointer transition"
              >
                <div className="flex items-center gap-2 font-mono">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="text-slate-300 font-bold">Total Customer Tax Invoiced</span>
                </div>
                <span className="text-emerald-400 font-mono font-bold">₹{totalBilledRevenue.toLocaleString('en-IN')}</span>
              </div>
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

      {/* Daily TM Trips Modal (Triggered when clicking Total TM Trips card) */}
      {isTripsModalOpen && (
        <div
          onClick={() => setIsTripsModalOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 sm:p-6 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-white font-bold text-base">
                    Daily TM Trips Done ({formatDateDMY(modalDayBreakdown.targetIso)})
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {modalDayBreakdown.totalTrips} Trip(s) • {modalDayBreakdown.totalVolumeM3.toFixed(2)} m³ Dispatched
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTripsModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-xl bg-[#0b0f17] cursor-pointer transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto text-xs font-mono">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0b0f17] border border-[#1e293b] p-3.5 rounded-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar className="w-4 h-4 text-cyan-400" />
                  <span className="text-slate-300 font-bold">Date:</span>
                  <input
                    type="date"
                    value={modalDayBreakdown.targetIso}
                    onChange={(e) => setTripModalDate(e.target.value)}
                    className="bg-[#121824] border border-[#2a374a] rounded-xl px-3 py-1.5 text-white outline-none focus:border-cyan-500"
                  />
                  {modalDayBreakdown.targetIso !== todayIso && (
                    <button
                      type="button"
                      onClick={() => setTripModalDate(todayIso)}
                      className="px-2.5 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-bold cursor-pointer"
                    >
                      Today
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 bg-[#121824] border border-[#2a374a] p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setTripModalScope('ALL_SITES')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition ${
                      tripModalScope === 'ALL_SITES'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    All Sites
                  </button>
                  <button
                    type="button"
                    onClick={() => setTripModalScope('ACTIVE_SITE')}
                    className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition ${
                      tripModalScope === 'ACTIVE_SITE'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {activeSiteTitle}
                  </button>
                </div>
              </div>

              {modalDayBreakdown.bySite.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {modalDayBreakdown.bySite.map((grp, idx) => (
                    <div
                      key={`${grp.siteName}-${grp.siteLocation}-${idx}`}
                      className="px-3 py-2 rounded-xl bg-[#0b0f17] border border-emerald-500/30 flex items-center gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="text-white font-bold">
                        {grp.siteName}
                        {grp.siteLocation ? ` (${grp.siteLocation})` : ''}:
                      </span>
                      <span className="text-emerald-400 font-black">
                        {grp.trips} Trip{grp.trips === 1 ? '' : 's'}
                      </span>
                      <span className="text-slate-400">({grp.volumeM3.toFixed(2)} m³)</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="border border-[#1e293b] rounded-2xl overflow-hidden bg-[#0b0f17]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1e293b] text-[10px] uppercase text-slate-400 bg-[#070d1a]">
                      <th className="py-2.5 px-4">#</th>
                      <th className="py-2.5 px-4">Site / Location</th>
                      <th className="py-2.5 px-4">Invoice #</th>
                      <th className="py-2.5 px-4">Vehicle (TM)</th>
                      <th className="py-2.5 px-4">Grade</th>
                      <th className="py-2.5 px-4 text-right">Volume</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#121c2d] text-slate-200">
                    {modalDayBreakdown.rows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500 font-sans">
                          No TM trips logged on {formatDateDMY(modalDayBreakdown.targetIso)}.
                        </td>
                      </tr>
                    ) : (
                      modalDayBreakdown.rows.map((r, idx) => (
                        <tr key={`${r.id}-${idx}`} className="hover:bg-[#121824]">
                          <td className="py-2.5 px-4 text-slate-400">{idx + 1}</td>
                          <td className="py-2.5 px-4">
                            <span className="font-bold text-white">{r.siteName}</span>
                            {r.siteLocation && (
                              <span className="block text-[10px] text-cyan-300">{r.siteLocation}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-cyan-300 font-bold">{r.invoiceNo}</td>
                          <td className="py-2.5 px-4 text-amber-300 font-bold">{r.vehicleNo}</td>
                          <td className="py-2.5 px-4">{r.mixGrade}</td>
                          <td className="py-2.5 px-4 text-right font-bold text-emerald-400">
                            {r.volumeM3.toFixed(2)} m³
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#1e293b] bg-[#0b0f17] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setIsTripsModalOpen(false);
                  onNavigate('trips');
                }}
                className="px-4 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-blue-300 text-xs font-bold cursor-pointer transition flex items-center gap-1.5"
              >
                <span>Open Material Haulage Trips</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsTripsModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-[#121824] hover:bg-[#1a2232] border border-[#2a374a] text-slate-200 text-xs font-bold cursor-pointer transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
