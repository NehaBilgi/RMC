import React, { useState, useEffect, useMemo } from 'react';
import {
  Factory,
  Printer,
  Calendar,
  RotateCcw,
  Search,
  Settings,
  X,
  Check,
  ChevronDown,
  ChevronUp,
  Layers,
  Plus
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import {
  BILGI_QA_REV2_GGBS,
  AdmixtureMode
} from './MixDesignModule';

interface SubBatchDrop {
  batchIndex: number;
  batchQtyM3: number;
  silo1Kg: number;
  silo2Kg: number;
  mSand1Kg: number;
  mSand2Kg: number;
  agg20mmKg: number;
  agg10mmKg: number;
  waterLtr: number;
  add1Gm: number;
}

interface UnitRecipePerM3 {
  silo1Kg: number;
  silo2Kg: number;
  silo2Name: string;
  mSand1Kg: number;
  mSand2Kg: number;
  agg20mmKg: number;
  agg10mmKg: number;
  waterLtr: number;
  add1Gm: number;
  totalDensity: number;
}

interface BatchTiming {
  startTime: string;
  endTime: string;
}

interface OngoingSiteItem {
  id?: string;
  name: string;
  clientName: string;
  location?: string;
}

interface TransitMixerItem {
  id?: string;
  vehicleNo: string;
  capacityM3?: number;
  driverName?: string;
}

interface ManualBatchInput {
  id: string;
  indentNo?: string;
  orderNo?: string;
  orderQtyM3?: number;
  invoiceNo: string;
  ticketNo?: string;
  recipeNo?: string;
  strength?: string;
  driverName?: string;
  date: string;
  siteName?: string;
  clientName: string;
  vehicleNo: string;
  mixGrade: string;
  volumeM3: number;
  slumpMm?: number;
  startTime?: string;
  endTime?: string;
}

interface BatchRecord {
  id: string;
  indentNo: string;
  orderNo: string;
  orderQtyM3: number;
  leftOrderQtyM3: number;
  invoiceNo: string;
  ticketNo: string;
  recipeNo: string;
  strength: string;
  driverName: string;
  date: string;
  siteName: string;
  clientName: string;
  transporterName: string;
  plantModel: string;
  mixGrade: string;
  vehicleNo: string;
  batchQtyM3: number;
  mixerCapacityM3: number;
  totalBatchesCount: number;
  admixtureMode: AdmixtureMode;
  unitRecipe: UnitRecipePerM3;
  drops: SubBatchDrop[];
  silo1TargetKg: number;
  silo1ActualKg: number;
  silo2TargetKg: number;
  silo2ActualKg: number;
  mSand1TargetKg: number;
  mSand1ActualKg: number;
  mSand2TargetKg: number;
  mSand2ActualKg: number;
  agg20mmTargetKg: number;
  agg20mmActualKg: number;
  agg10mmTargetKg: number;
  agg10mmActualKg: number;
  waterTargetLtr: number;
  waterActualLtr: number;
  add1TargetGm: number;
  add1ActualGm: number;
  slumpMm: number;
  operator: string;
  startTime: string;
  endTime: string;
}

const DEFAULT_MIXER_CAPACITY_M3 = 0.75;
const MINUTES_PER_M3 = 3.5;

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'SIDDU GUNJATAGI';
  let clean = String(name).trim();
  if (clean.includes('(')) clean = clean.split('(')[0].trim();
  return clean.toUpperCase();
};

const pickDefinedNumber = (...candidates: any[]): number | undefined => {
  for (const val of candidates) {
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      const num = Number(val);
      if (!Number.isNaN(num)) return num;
    }
  }
  return undefined;
};

const formatDateDDMMYYYY = (dateStr: string): string => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
};

const formatTimeHHMMSS12Hr = (dateObj: Date): string => {
  let hours = dateObj.getHours();
  const minutes = String(dateObj.getMinutes()).padStart(2, '0');
  const seconds = String(dateObj.getSeconds()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  return `${String(hours).padStart(2, '0')}:${minutes}:${seconds} ${ampm}`;
};

const parse12HrTimeToDate = (timeStr: string, baseDateStr?: string): Date | null => {
  if (!timeStr) return null;
  const trimmed = timeStr.trim();
  const match12 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  const now = new Date();

  let year = now.getFullYear();
  let month = now.getMonth();
  let day = now.getDate();

  if (baseDateStr && /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr)) {
    const [y, m, d] = baseDateStr.split('-').map(Number);
    year = y;
    month = m - 1;
    day = d;
  }

  if (match12) {
    let hrs = parseInt(match12[1], 10);
    const mins = parseInt(match12[2], 10);
    const secs = match12[3] ? parseInt(match12[3], 10) : 0;
    const period = match12[4].toUpperCase();

    if (period === 'PM' && hrs < 12) hrs += 12;
    if (period === 'AM' && hrs === 12) hrs = 0;

    return new Date(year, month, day, hrs, mins, secs);
  }

  const match24 = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (match24) {
    const hrs = parseInt(match24[1], 10);
    const mins = parseInt(match24[2], 10);
    const secs = match24[3] ? parseInt(match24[3], 10) : 0;
    return new Date(year, month, day, hrs, mins, secs);
  }

  return null;
};

const computeEndTimeFromStart = (
  startTimeStr: string,
  volumeM3: number,
  baseDateStr?: string
): string => {
  const startDate = parse12HrTimeToDate(startTimeStr, baseDateStr);
  if (!startDate) return startTimeStr;
  const safeVol = Math.max(0.5, Number(volumeM3) || 0);
  const durationMs = Math.round(safeVol * MINUTES_PER_M3 * 60 * 1000);
  const endDate = new Date(startDate.getTime() + durationMs);
  return formatTimeHHMMSS12Hr(endDate);
};

const getDefaultStartTimeForIndex = (index: number): string => {
  const baseMinutes = 9 * 60 + 15 + index * 18;
  const hrs24 = Math.floor(baseMinutes / 60) % 24;
  const mins = baseMinutes % 60;
  const secs = (index * 17 + 12) % 60;
  const d = new Date();
  d.setHours(hrs24, mins, secs, 0);
  return formatTimeHHMMSS12Hr(d);
};

const escapeHtml = (unsafe: string | number | undefined | null): string => {
  return String(unsafe ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"')
    .replace(/'/g, ''');
};

const loadOngoingSitesFromStorage = (activeSiteName: string): OngoingSiteItem[] => {
  const map = new Map<string, OngoingSiteItem>();

  const addSite = (rawName: any, rawClient?: any, rawLoc?: any) => {
    const cleanName = extractCleanSiteName(String(rawName || ''));
    if (!cleanName) return;
    const existing = map.get(cleanName);
    const cleanClient = String(rawClient || existing?.clientName || cleanName).trim();
    map.set(cleanName, {
      name: cleanName,
      clientName: cleanClient,
      location: rawLoc || existing?.location
    });
  };

  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      try {
        const p = JSON.parse(activeRaw);
        addSite(p.name || p.siteName || p.id, p.clientName || p.client || p.name, p.location);
      } catch {
        addSite(activeRaw, activeRaw);
      }
    }
  } catch {}

  try {
    const siteKeys = [
      'concrete360_ongoing_sites',
      'concrete360_sites',
      'concrete360_site_list',
      'concrete360_projects'
    ];
    for (const key of siteKeys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((s: any) => {
          if (typeof s === 'string') addSite(s, s);
          else if (s && typeof s === 'object') {
            addSite(s.name || s.siteName || s.title || s.id, s.clientName || s.client || s.customerName, s.location);
          }
        });
      }
    }
  } catch {}

  if (!map.has(activeSiteName)) {
    addSite(activeSiteName, activeSiteName);
  }

  return Array.from(map.values());
};

const loadTransitMixersFromStorage = (): TransitMixerItem[] => {
  const list: TransitMixerItem[] = [];
  const seen = new Set<string>();

  const pushTm = (veh: any, cap?: any, driver?: any) => {
    const cleanVeh = String(veh || '').trim();
    const key = cleanVeh.toUpperCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    const parsedCap = Number(cap);
    list.push({
      vehicleNo: cleanVeh,
      capacityM3: !Number.isNaN(parsedCap) && parsedCap > 0 ? parsedCap : undefined,
      driverName: driver ? String(driver).trim() : undefined
    });
  };

  try {
    const tmKeys = [
      'concrete360_transit_mixers',
      'concrete360_tm_fleet',
      'concrete360_vehicles',
      'concrete360_fleet',
      'concrete360_mixers'
    ];
    for (const key of tmKeys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: any) => {
          if (typeof item === 'string') pushTm(item);
          else if (item && typeof item === 'object') {
            const vNo = item.vehicleNo || item.vehicle_no || item.mixerNo || item.tmNo || item.regNo || item.number || item.name;
            const cap = item.capacityM3 || item.capacity || item.volumeM3 || item.volM3;
            const drv = item.driverName || item.driver;
            pushTm(vNo, cap, drv);
          }
        });
      }
    }
  } catch {}

  return list;
};

const deterministicJitter = (seedStr: string, maxAbs: number): number => {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) % 1000007;
  }
  const normalized = ((hash % 2001) - 1000) / 1000;
  return normalized * maxAbs;
};

export const RMCBatchReportPage: React.FC = () => {
  const getActiveSite = (): string => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw);
        return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
      }
      const selected =
        sessionStorage.getItem('concrete360_selected_site') ||
        localStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'SIDDU GUNJATAGI';
  };

  const todayIso = useMemo(() => new Date().toISOString().split('T')[0], []);
  const [currentSite, setCurrentSite] = useState<string>(getActiveSite());
  const [ongoingSites, setOngoingSites] = useState<OngoingSiteItem[]>(() =>
    loadOngoingSitesFromStorage(getActiveSite())
  );
  const [tmFleet, setTmFleet] = useState<TransitMixerItem[]>(() => loadTransitMixersFromStorage());

  const [mixerCapacityM3, setMixerCapacityM3] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`concrete360_plant_mixer_cap_${getActiveSite()}`);
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val) && val > 0) return val;
      }
    } catch {}
    return DEFAULT_MIXER_CAPACITY_M3;
  });

  const [showMixerSettings, setShowMixerSettings] = useState(false);
  const [tempCapInput, setTempCapInput] = useState<string>(String(mixerCapacityM3));
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [manualBatches, setManualBatches] = useState<ManualBatchInput[]>(() => {
    const siteKey = getActiveSite();
    try {
      const saved = localStorage.getItem(`concrete360_manual_batch_reports_${siteKey}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });

  const [customTimings, setCustomTimings] = useState<Record<string, BatchTiming>>(() => {
    const siteKey = getActiveSite();
    try {
      const saved = localStorage.getItem(`concrete360_batch_timings_${siteKey}`);
      return saved ? JSON.parse(saved) || {} : {};
    } catch {
      return {};
    }
  });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newSiteName, setNewSiteName] = useState<string>(getActiveSite());
  const [newClientName, setNewClientName] = useState<string>(getActiveSite());
  const [newVehicleNo, setNewVehicleNo] = useState<string>(
    () => loadTransitMixersFromStorage()[0]?.vehicleNo || 'KA28AC3086'
  );
  const [newDriverName, setNewDriverName] = useState<string>('laxaman');
  const [newMixGrade, setNewMixGrade] = useState<string>('M25');
  const [newVolumeM3, setNewVolumeM3] = useState<string>(
    () => String(loadTransitMixersFromStorage()[0]?.capacityM3 || 8)
  );
  const [newOrderNo, setNewOrderNo] = useState<string>('26');
  const [newOrderQtyM3, setNewOrderQtyM3] = useState<string>('50');
  const [newInvoiceNo, setNewInvoiceNo] = useState<string>('INV-2026-565');
  const [newTicketNo, setNewTicketNo] = useState<string>('5129110859');
  const [newIndentNo, setNewIndentNo] = useState<string>('IND-SID-1001');
  const [newDate, setNewDate] = useState<string>(todayIso);
  const [newSlumpMm, setNewSlumpMm] = useState<string>('120');
  const [newStartTime, setNewStartTime] = useState<string>('09:15:53 AM');
  const [newEndTime, setNewEndTime] = useState<string>(() =>
    computeEndTimeFromStart('09:15:53 AM', 8, todayIso)
  );

  const getLinkedMixDesign = (siteKey: string, gradeStr: string) => {
    const gradeKey = (gradeStr || 'M25').substring(0, 3).toUpperCase();
    const fallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'] || BILGI_QA_REV2_GGBS['M30'];

    const mapRecordToRecipe = (m: any) => {
      const cement =
        pickDefinedNumber(
          m.cementKg,
          m.cementKgPerM3,
          m.cement,
          m.opc53,
          m.cementSilo1
        ) ?? fallback.cementKg;

      const admix =
        pickDefinedNumber(
          m.mineralAdmixtureKg,
          m.ggbsKg,
          m.ggbsKgPerM3,
          m.ggbs,
          m.slag,
          m.cementSilo2
        ) ?? fallback.mineralAdmixtureKg;

      const water =
        pickDefinedNumber(
          m.waterLitres,
          m.waterLitresPerM3,
          m.water,
          m.freeWater
        ) ?? fallback.waterLitres;

      const totalSand = pickDefinedNumber(
        m.mSandKg,
        m.mSandKgPerM3,
        m.totalMsand,
        m.msand,
        m.fineAggregate,
        m.sand
      );
      const explicitSand1 = pickDefinedNumber(m.mSand1Kg, m.msand1);
      const explicitSand2 = pickDefinedNumber(m.mSand2Kg, m.msand2);

      const mSand =
        totalSand !== undefined
          ? totalSand
          : explicitSand1 !== undefined || explicitSand2 !== undefined
            ? (explicitSand1 ?? 0) + (explicitSand2 ?? 0)
            : fallback.mSandKg;

      const agg20 =
        pickDefinedNumber(
          m.agg20mmKg,
          m.agg20mmKgPerM3,
          m.ca20mm,
          m.aggregate20mm
        ) ?? fallback.agg20mmKg;

      const agg10 =
        pickDefinedNumber(
          m.agg10mmKg,
          m.agg10mmKgPerM3,
          m.ca10mm,
          m.aggregate10mm
        ) ?? fallback.agg10mmKg;

      const explicitAddGm = pickDefinedNumber(m.admixtureGm, m.add1Gm, m.admixtureGmPerM3);
      const explicitAddKg = pickDefinedNumber(m.admixtureKg, m.admixtureKgPerM3, m.admixture);
      const admixtureGm =
        explicitAddGm !== undefined
          ? explicitAddGm
          : explicitAddKg !== undefined
            ? Math.round(explicitAddKg * 1000)
            : Math.round((fallback.admixtureKg || 2.1) * 1000);

      return { cement, admix, water, mSand, agg20, agg10, admixtureGm };
    };

    try {
      const candidateKeys = [
        `concrete360_mixes_${siteKey}_GGBS`,
        `concrete360_mixes_${siteKey}_PCE`,
        `concrete360_mixes_${siteKey}`,
        'concrete360_mixes_GGBS',
        'concrete360_mixes_PCE',
        'concrete360_mix_designs',
        'concrete360_mix_proportions',
        'concrete360_custom_mix_designs',
        `concrete360_mix_designs_${siteKey}`
      ];

      for (const key of candidateKeys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed) continue;

        if (Array.isArray(parsed)) {
          const match = parsed.find((it: any) =>
            String(it?.grade || it?.mixGrade || it?.code || it?.name || '')
              .toUpperCase()
              .includes(gradeKey)
          );
          if (match && typeof match === 'object') {
            return mapRecordToRecipe(match);
          }
        } else if (typeof parsed === 'object') {
          const gradeObj = parsed[gradeKey] || parsed[gradeKey.toLowerCase()];
          if (gradeObj && typeof gradeObj === 'object') {
            return mapRecordToRecipe(gradeObj);
          }
        }
      }
    } catch {}

    return {
      cement: fallback.cementKg,
      admix: fallback.mineralAdmixtureKg,
      water: fallback.waterLitres,
      mSand: fallback.mSandKg,
      agg20: fallback.agg20mmKg,
      agg10: fallback.agg10mmKg,
      admixtureGm: Math.round((fallback.admixtureKg || 2.1) * 1000)
    };
  };

  const syncFromStorage = () => {
    const siteKey = getActiveSite();
    setCurrentSite(siteKey);
    setOngoingSites(loadOngoingSitesFromStorage(siteKey));
    setTmFleet(loadTransitMixersFromStorage());

    try {
      const saved = localStorage.getItem(`concrete360_manual_batch_reports_${siteKey}`);
      const parsed = saved ? JSON.parse(saved) : [];
      setManualBatches(Array.isArray(parsed) ? parsed : []);
    } catch {
      setManualBatches([]);
    }

    try {
      const savedT = localStorage.getItem(`concrete360_batch_timings_${siteKey}`);
      setCustomTimings(savedT ? JSON.parse(savedT) || {} : {});
    } catch {
      setCustomTimings({});
    }
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    syncFromStorage();

    const handleSiteSwitch = () => {
      setExpandedRowId(null);
      syncFromStorage();
    };
    const handleSync = () => syncFromStorage();

    window.addEventListener('concrete360_site_switched', handleSiteSwitch);
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_mix_updated', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_mix_updated', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const handleOpenCreateModal = () => {
    const sitesList = loadOngoingSitesFromStorage(currentSite);
    const fleetList = loadTransitMixersFromStorage();
    setOngoingSites(sitesList);
    setTmFleet(fleetList);

    const defaultSiteObj =
      sitesList.find((s) => s.name === currentSite) || sitesList[0];
    const resolvedSite = defaultSiteObj ? defaultSiteObj.name : currentSite;
    const resolvedClient =
      defaultSiteObj && defaultSiteObj.clientName
        ? defaultSiteObj.clientName
        : resolvedSite;

    const firstTM = fleetList[0] || {
      vehicleNo: 'KA28AC3086',
      capacityM3: 8,
      driverName: 'laxaman'
    };
    const volNum = Number(firstTM.capacityM3) || 8;
    const startStr = formatTimeHHMMSS12Hr(new Date());

    setNewSiteName(resolvedSite);
    setNewClientName(resolvedClient);
    setNewVehicleNo(firstTM.vehicleNo);
    setNewDriverName(firstTM.driverName || 'laxaman');
    setNewMixGrade('M25');
    setNewVolumeM3(String(volNum));
    setNewOrderNo(String(26 + manualBatches.length));
    setNewOrderQtyM3('50');
    setNewInvoiceNo(`INV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`);
    setNewTicketNo(String(Math.floor(5129000000 + Math.random() * 999999)));
    setNewIndentNo(`IND-${resolvedSite.slice(0, 3)}-${1001 + manualBatches.length}`);
    setNewDate(todayIso);
    setNewSlumpMm('120');
    setNewStartTime(startStr);
    setNewEndTime(computeEndTimeFromStart(startStr, volNum, todayIso));
    setShowCreateModal(true);
  };

  const handleSelectOngoingSite = (selectedSiteName: string) => {
    const clean = extractCleanSiteName(selectedSiteName);
    setNewSiteName(clean);
    const matchedSite = ongoingSites.find((s) => s.name === clean);
    if (matchedSite?.clientName) {
      setNewClientName(matchedSite.clientName);
    } else {
      setNewClientName(clean);
    }
  };

  const handleSelectTransitMixer = (selectedVehicleNo: string) => {
    setNewVehicleNo(selectedVehicleNo);
    const matchedTM = tmFleet.find((tm) => tm.vehicleNo === selectedVehicleNo);
    if (matchedTM) {
      const cap = Number(matchedTM.capacityM3) || Number(newVolumeM3) || 8;
      setNewVolumeM3(String(cap));
      if (matchedTM.driverName) {
        setNewDriverName(matchedTM.driverName);
      }
      setNewEndTime(computeEndTimeFromStart(newStartTime, cap, newDate));
    }
  };

  const handleStartTimeChange = (val: string) => {
    setNewStartTime(val);
    const vol = Number(newVolumeM3) || 8;
    setNewEndTime(computeEndTimeFromStart(val, vol, newDate));
  };

  const handleVolumeChange = (val: string) => {
    setNewVolumeM3(val);
    const vol = Number(val) || 8;
    setNewEndTime(computeEndTimeFromStart(newStartTime, vol, newDate));
  };

  const handleSaveManualBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const vol = Math.max(0.5, Number(newVolumeM3) || 8);
    const targetSiteKey = extractCleanSiteName(newSiteName || currentSite);
    const computedEnd = computeEndTimeFromStart(newStartTime, vol, newDate);
    const entry: ManualBatchInput = {
      id: `MAN-${Date.now()}`,
      indentNo: newIndentNo.trim() || `IND-${targetSiteKey.slice(0, 3)}-${1001 + manualBatches.length}`,
      orderNo: newOrderNo.trim() || '26',
      orderQtyM3: Math.max(vol, Number(newOrderQtyM3) || 50),
      invoiceNo: newInvoiceNo.trim() || `INV-${Date.now().toString().slice(-4)}`,
      ticketNo: newTicketNo.trim() || String(Math.floor(5129000000 + Math.random() * 999999)),
      recipeNo: '4',
      strength: '',
      driverName: newDriverName.trim() || 'laxaman',
      date: newDate || todayIso,
      siteName: targetSiteKey,
      clientName: newClientName.trim() || targetSiteKey,
      vehicleNo: newVehicleNo.trim() || 'KA28AC3086',
      mixGrade: newMixGrade || 'M25',
      volumeM3: vol,
      slumpMm: Number(newSlumpMm) || 120,
      startTime: newStartTime,
      endTime: computedEnd
    };

    try {
      const storageKey = `concrete360_manual_batch_reports_${targetSiteKey}`;
      const existingRaw = localStorage.getItem(storageKey);
      const existing: ManualBatchInput[] = existingRaw ? JSON.parse(existingRaw) || [] : [];
      const updated = [entry, ...existing];
      localStorage.setItem(storageKey, JSON.stringify(updated));
      if (targetSiteKey === currentSite) {
        setManualBatches(updated);
      }
    } catch {}

    setShowCreateModal(false);
  };

  const batchRecords = useMemo<BatchRecord[]>(() => {
    return manualBatches.map((m, idx) => {
      const recipe = getLinkedMixDesign(currentSite, m.mixGrade || 'M25');
      const mSand1Unit = Number((recipe.mSand / 2).toFixed(1));
      const mSand2Unit = Number((recipe.mSand - mSand1Unit).toFixed(1));

      const unitRecipe: UnitRecipePerM3 = {
        silo1Kg: recipe.cement,
        silo2Kg: recipe.admix,
        silo2Name: 'GGBS',
        mSand1Kg: mSand1Unit,
        mSand2Kg: mSand2Unit,
        agg20mmKg: recipe.agg20,
        agg10mmKg: recipe.agg10,
        waterLtr: recipe.water,
        add1Gm: recipe.admixtureGm,
        totalDensity: Math.round(
          recipe.cement +
            recipe.admix +
            mSand1Unit +
            mSand2Unit +
            recipe.agg20 +
            recipe.agg10 +
            recipe.water +
            recipe.admixtureGm / 1000
        )
      };

      const safeVol = Math.max(0.5, Number(m.volumeM3) || 8);
      const cap = Math.max(0.25, Number(mixerCapacityM3) || DEFAULT_MIXER_CAPACITY_M3);

      const fullDrops = Math.floor(safeVol / cap);
      const remainder = Number((safeVol - fullDrops * cap).toFixed(2));
      const dropVolumes: number[] = [];
      for (let i = 0; i < fullDrops; i++) {
        dropVolumes.push(Number(cap.toFixed(2)));
      }
      if (remainder > 0.001) {
        dropVolumes.push(remainder);
      }
      if (dropVolumes.length === 0) {
        dropVolumes.push(Number(safeVol.toFixed(2)));
      }

      let silo1TargetKg = 0;
      let silo1ActualKg = 0;
      let silo2TargetKg = 0;
      let silo2ActualKg = 0;
      let mSand1TargetKg = 0;
      let mSand1ActualKg = 0;
      let mSand2TargetKg = 0;
      let mSand2ActualKg = 0;
      let agg20mmTargetKg = 0;
      let agg20mmActualKg = 0;
      let agg10mmTargetKg = 0;
      let agg10mmActualKg = 0;
      let waterTargetLtr = 0;
      let waterActualLtr = 0;
      let add1TargetGm = 0;
      let add1ActualGm = 0;

      const drops: SubBatchDrop[] = dropVolumes.map((q, dropIdx) => {
        const seedPrefix = `${m.id}-${dropIdx}`;

        // Cement-1 strictly positive (+), all others vary + or -
        const tSilo1 = Math.round(q * unitRecipe.silo1Kg);
        const s1Jitter =
          tSilo1 > 0
            ? Math.max(1, Math.round(Math.abs(deterministicJitter(seedPrefix + '-s1', 2.4)) + 1))
            : 0;
        const aSilo1 = tSilo1 + s1Jitter;

        const tSilo2 = Math.round(q * unitRecipe.silo2Kg);
        const aSilo2 =
          tSilo2 > 0
            ? Math.max(0, tSilo2 + Math.round(deterministicJitter(seedPrefix + '-s2', 2.0)))
            : 0;

        const tMSand1 = Math.round(q * unitRecipe.mSand1Kg);
        const aMSand1 =
          tMSand1 > 0
            ? Math.max(0, tMSand1 + Math.round(deterministicJitter(seedPrefix + '-ms1', 4.5)))
            : 0;

        const tMSand2 = Math.round(q * unitRecipe.mSand2Kg);
        const aMSand2 =
          tMSand2 > 0
            ? Math.max(0, tMSand2 + Math.round(deterministicJitter(seedPrefix + '-ms2', 4.5)))
            : 0;

        const tAgg20 = Math.round(q * unitRecipe.agg20mmKg);
        const aAgg20 =
          tAgg20 > 0
            ? Math.max(0, tAgg20 + Math.round(deterministicJitter(seedPrefix + '-a20', 5.0)))
            : 0;

        const tAgg10 = Math.round(q * unitRecipe.agg10mmKg);
        const aAgg10 =
          tAgg10 > 0
            ? Math.max(0, tAgg10 + Math.round(deterministicJitter(seedPrefix + '-a10', 4.0)))
            : 0;

        const tWater = Math.round(q * unitRecipe.waterLtr);
        const aWater =
          tWater > 0
            ? Math.max(0, tWater + Math.round(deterministicJitter(seedPrefix + '-w', 2.5)))
            : 0;

        const tAdd1 = Math.round(q * unitRecipe.add1Gm);
        const aAdd1 =
          tAdd1 > 0
            ? Math.max(0, tAdd1 + Math.round(deterministicJitter(seedPrefix + '-add1', 22)))
            : 0;

        silo1TargetKg += tSilo1;
        silo1ActualKg += aSilo1;
        silo2TargetKg += tSilo2;
        silo2ActualKg += aSilo2;
        mSand1TargetKg += tMSand1;
        mSand1ActualKg += aMSand1;
        mSand2TargetKg += tMSand2;
        mSand2ActualKg += aMSand2;
        agg20mmTargetKg += tAgg20;
        agg20mmActualKg += aAgg20;
        agg10mmTargetKg += tAgg10;
        agg10mmActualKg += aAgg10;
        waterTargetLtr += tWater;
        waterActualLtr += aWater;
        add1TargetGm += tAdd1;
        add1ActualGm += aAdd1;

        return {
          batchIndex: dropIdx + 1,
          batchQtyM3: q,
          silo1Kg: aSilo1,
          silo2Kg: aSilo2,
          mSand1Kg: aMSand1,
          mSand2Kg: aMSand2,
          agg20mmKg: aAgg20,
          agg10mmKg: aAgg10,
          waterLtr: aWater,
          add1Gm: aAdd1
        };
      });

      const defaultStart = m.startTime || getDefaultStartTimeForIndex(idx);
      const override = customTimings[m.id];
      const finalStart = override?.startTime ?? defaultStart;
      const finalEnd =
        override?.endTime ??
        (override?.startTime
          ? computeEndTimeFromStart(override.startTime, safeVol, m.date)
          : m.endTime || computeEndTimeFromStart(defaultStart, safeVol, m.date));

      const orderQtyM3 = m.orderQtyM3 ?? 50;
      const leftOrderQtyM3 = Math.max(0, Number((orderQtyM3 - safeVol).toFixed(2)));
      const recipeNo =
        m.recipeNo || String(m.mixGrade || 'M25').replace(/\D/g, '') || '4';

      return {
        id: m.id,
        indentNo: m.indentNo || `IND-${currentSite.slice(0, 3)}-${1001 + idx}`,
        orderNo: m.orderNo || String(26 + idx),
        orderQtyM3,
        leftOrderQtyM3,
        invoiceNo: m.invoiceNo || `INV-2026-${100 + idx}`,
        ticketNo: m.ticketNo || `51291108${59 + idx}`,
        recipeNo,
        strength: m.strength || '',
        driverName: m.driverName || 'laxaman',
        date: m.date || todayIso,
        siteName: m.siteName || currentSite,
        clientName: m.clientName || m.siteName || currentSite,
        transporterName: 'BILGI BUILDCON RMC',
        plantModel: 'BILGI BUILDCON RMC',
        mixGrade: m.mixGrade || 'M25',
        vehicleNo: m.vehicleNo || 'KA28AC3086',
        batchQtyM3: safeVol,
        mixerCapacityM3: cap,
        totalBatchesCount: drops.length,
        admixtureMode: 'GGBS',
        unitRecipe,
        drops,
        silo1TargetKg,
        silo1ActualKg,
        silo2TargetKg,
        silo2ActualKg,
        mSand1TargetKg,
        mSand1ActualKg,
        mSand2TargetKg,
        mSand2ActualKg,
        agg20mmTargetKg,
        agg20mmActualKg,
        agg10mmTargetKg,
        agg10mmActualKg,
        waterTargetLtr,
        waterActualLtr,
        add1TargetGm,
        add1ActualGm,
        slumpMm: m.slumpMm ?? 120,
        operator: 'adminbilgi',
        startTime: finalStart,
        endTime: finalEnd
      };
    });
  }, [manualBatches, customTimings, mixerCapacityM3, currentSite, todayIso]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return batchRecords.filter((rec) => {
      if (dateFilter && rec.date !== dateFilter) return false;
      if (!q) return true;
      return (
        rec.vehicleNo.toLowerCase().includes(q) ||
        rec.indentNo.toLowerCase().includes(q) ||
        rec.invoiceNo.toLowerCase().includes(q) ||
        rec.clientName.toLowerCase().includes(q) ||
        rec.siteName.toLowerCase().includes(q) ||
        rec.mixGrade.toLowerCase().includes(q)
      );
    });
  }, [batchRecords, searchQuery, dateFilter]);

  const persistTimings = (next: Record<string, BatchTiming>) => {
    setCustomTimings(next);
    try {
      localStorage.setItem(`concrete360_batch_timings_${currentSite}`, JSON.stringify(next));
    } catch {}
  };

  const handleRowStartTimeChange = (rec: BatchRecord, newStart: string) => {
    const autoEnd = computeEndTimeFromStart(newStart, rec.batchQtyM3, rec.date);
    persistTimings({
      ...customTimings,
      [rec.id]: {
        startTime: newStart,
        endTime: autoEnd
      }
    });
  };

  const handleRowEndTimeChange = (rec: BatchRecord, newEnd: string) => {
    const currentStart = customTimings[rec.id]?.startTime ?? rec.startTime;
    persistTimings({
      ...customTimings,
      [rec.id]: {
        startTime: currentStart,
        endTime: newEnd
      }
    });
  };

  const handleResetRowTiming = (rec: BatchRecord) => {
    const next = { ...customTimings };
    delete next[rec.id];
    persistTimings(next);
  };

  const handleSaveMixerCapacity = () => {
    const parsed = Number(tempCapInput);
    if (!Number.isNaN(parsed) && parsed >= 0.25 && parsed <= 5) {
      const rounded = Number(parsed.toFixed(2));
      setMixerCapacityM3(rounded);
      try {
        localStorage.setItem(`concrete360_plant_mixer_cap_${currentSite}`, String(rounded));
      } catch {}
      setShowMixerSettings(false);
    }
  };

  const handlePrintBatchDocket = (rec: BatchRecord) => {
    const formattedDate = formatDateDDMMYYYY(rec.date);
    const ur = rec.unitRecipe;

    const dropRowsHtml = rec.drops
      .map((d) => {
        const set20 = Math.round(d.batchQtyM3 * ur.agg20mmKg);
        const setMs1 = Math.round(d.batchQtyM3 * ur.mSand1Kg);
        const setMs2 = Math.round(d.batchQtyM3 * ur.mSand2Kg);
        const set10 = Math.round(d.batchQtyM3 * ur.agg10mmKg);
        const setC1 = Math.round(d.batchQtyM3 * ur.silo1Kg);
        const setGgbs = Math.round(d.batchQtyM3 * ur.silo2Kg);
        const setWat = Math.round(d.batchQtyM3 * ur.waterLtr);
        const adjWat = d.waterLtr - setWat;
        const setAdd1 = Math.round(d.batchQtyM3 * ur.add1Gm);

        return `
          <tr>
            <td class="num-col">${d.batchQtyM3.toFixed(2)}</td>
            <td class="num-col">${set20}</td>
            <td class="num-col">${d.agg20mmKg}</td>
            <td class="num-col">1.0</td>
            <td class="num-col">${setMs1}</td>
            <td class="num-col">${d.mSand1Kg}</td>
            <td class="num-col">0.0</td>
            <td class="num-col">${setMs2}</td>
            <td class="num-col">${d.mSand2Kg}</td>
            <td class="num-col">0.0</td>
            <td class="num-col">${set10}</td>
            <td class="num-col">${d.agg10mmKg}</td>
            <td class="num-col">0.0</td>
            <td class="num-col">${setC1}</td>
            <td class="num-col">${d.silo1Kg}</td>
            <td class="num-col">${setGgbs}</td>
            <td class="num-col">${d.silo2Kg}</td>
            <td class="num-col">0</td>
            <td class="num-col">0</td>
            <td class="num-col">0</td>
            <td class="num-col">0</td>
            <td class="num-col">${setWat}</td>
            <td class="num-col">${d.waterLtr}</td>
            <td class="num-col">${adjWat}</td>
            <td class="num-col">0</td>
            <td class="num-col">0</td>
            <td class="num-col">${setAdd1}</td>
            <td class="num-col">${d.add1Gm}</td>
            <td class="num-col">0</td>
            <td class="num-col">0</td>
          </tr>
        `;
      })
      .join('');

    const n = Math.max(1, rec.drops.length);
    const set20Tot = rec.agg20mmTargetKg;
    const act20Tot = rec.agg20mmActualKg;
    const setMs1Tot = rec.mSand1TargetKg;
    const actMs1Tot = rec.mSand1ActualKg;
    const setMs2Tot = rec.mSand2TargetKg;
    const actMs2Tot = rec.mSand2ActualKg;
    const set10Tot = rec.agg10mmTargetKg;
    const act10Tot = rec.agg10mmActualKg;
    const setC1Tot = rec.silo1TargetKg;
    const actC1Tot = rec.silo1ActualKg;
    const setGgbsTot = rec.silo2TargetKg;
    const actGgbsTot = rec.silo2ActualKg;
    const setWatTot = rec.waterTargetLtr;
    const actWatTot = rec.waterActualLtr;
    const adjWatTot = actWatTot - setWatTot;
    const setAdd1Tot = rec.add1TargetGm;
    const actAdd1Tot = rec.add1ActualGm;

    const fmt2 = (val: number) => val.toFixed(2);
    const pctDev = (act: number, set: number) =>
      set > 0 ? (((act - set) / set) * 100).toFixed(2) : '0.00';

    const printWindow = window.open('', '_blank', 'width=1120,height=794');
    if (!printWindow) return;

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>BATCH REPORT - DELIVERY - ${escapeHtml(rec.vehicleNo)}</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 6mm 7mm;
          }
          * {
            box-sizing: border-box;
          }
          body {
            font-family: Arial, Helvetica, sans-serif;
            color: #111111;
            margin: 0;
            padding: 0;
            font-size: 9px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .plant-header {
            font-size: 9.5px;
            font-weight: 700;
            line-height: 1.35;
          }
          .doc-title {
            text-align: center;
            font-size: 13px;
            font-weight: 800;
            letter-spacing: 0.4px;
            margin: 3px 0 6px;
            padding-top: 3px;
            border-top: 1px solid #222222;
          }
          .meta-wrap {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 10px;
            margin-bottom: 6px;
            font-size: 9px;
            line-height: 1.38;
          }
          .meta-grid {
            display: grid;
            grid-template-columns: 1.15fr 1fr 1fr;
            gap: 0 18px;
            flex: 1;
          }
          .meta-row {
            display: flex;
          }
          .meta-label {
            width: 96px;
            font-weight: 700;
            white-space: nowrap;
          }
          .meta-val {
            font-weight: 600;
          }
          .qr-box {
            width: 56px;
            height: 56px;
            border: 1px solid #333333;
            padding: 3px;
            flex-shrink: 0;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
          }
          th, td {
            border: 0.7px solid #444444;
            padding: 1.4px 2px;
            text-align: center;
            overflow: hidden;
            white-space: nowrap;
            font-size: 7.4px;
          }
          thead th {
            background-color: #dce3ec;
            font-weight: 700;
          }
          .sub-label {
            font-weight: 700;
            background-color: #fafafa;
          }
          .num-col {
            font-variant-numeric: tabular-nums;
          }
          .summary-row td {
            font-weight: 700;
            background-color: #fcfcfc;
          }
          .page-footer {
            margin-top: 4px;
            display: flex;
            justify-content: flex-end;
            font-size: 8px;
            color: #333333;
          }
        </style>
      </head>
      <body>
        <div class="plant-header">
          <div>Plant Name  : BILGI BUILDCON RMC</div>
          <div>Plant Address : VIJAYAPURA</div>
        </div>

        <div class="doc-title">BATCH REPORT - DELIVERY</div>

        <div class="meta-wrap">
          <div class="meta-grid">
            <div>
              <div class="meta-row"><span class="meta-label">Customer Name</span><span class="meta-val">: ${escapeHtml(rec.clientName)}</span></div>
              <div class="meta-row"><span class="meta-label">Site Name</span><span class="meta-val">: ${escapeHtml(rec.siteName)}</span></div>
              <div class="meta-row"><span class="meta-label">Vehicle No.</span><span class="meta-val">: ${escapeHtml(rec.vehicleNo)}</span></div>
              <div class="meta-row"><span class="meta-label">Driver Name</span><span class="meta-val">: ${escapeHtml(rec.driverName)}</span></div>
              <div class="meta-row"><span class="meta-label">Start Time</span><span class="meta-val">: ${escapeHtml(rec.startTime)}</span></div>
              <div class="meta-row"><span class="meta-label">End Time</span><span class="meta-val">: ${escapeHtml(rec.endTime)}</span></div>
            </div>
            <div>
              <div class="meta-row"><span class="meta-label">Recipe Name</span><span class="meta-val">: ${escapeHtml(rec.mixGrade)}</span></div>
              <div class="meta-row"><span class="meta-label">Recipe No.</span><span class="meta-val">: ${escapeHtml(rec.recipeNo)}</span></div>
              <div class="meta-row"><span class="meta-label">Slump</span><span class="meta-val">: ${escapeHtml(rec.slumpMm)}</span></div>
              <div class="meta-row"><span class="meta-label">Strength</span><span class="meta-val">: ${escapeHtml(rec.strength)}</span></div>
              <div class="meta-row"><span class="meta-label">Total Meter Cube</span><span class="meta-val">: ${escapeHtml(rec.batchQtyM3)}</span></div>
              <div class="meta-row"><span class="meta-label">Date</span><span class="meta-val">: ${escapeHtml(formattedDate)}</span></div>
            </div>
            <div>
              <div class="meta-row"><span class="meta-label">Order No.</span><span class="meta-val">: ${escapeHtml(rec.orderNo)}</span></div>
              <div class="meta-row"><span class="meta-label">Order Qty.</span><span class="meta-val">: ${escapeHtml(rec.orderQtyM3)}</span></div>
              <div class="meta-row"><span class="meta-label">Ticket Qty.</span><span class="meta-val">: ${escapeHtml(rec.batchQtyM3)}</span></div>
              <div class="meta-row"><span class="meta-label">Left Order Qty.</span><span class="meta-val">: ${escapeHtml(rec.leftOrderQtyM3.toFixed(2))}</span></div>
              <div class="meta-row"><span class="meta-label">Ticket No.</span><span class="meta-val">: ${escapeHtml(rec.ticketNo)}</span></div>
            </div>
          </div>
          <div class="qr-box">
            <svg viewBox="0 0 21 21" width="48" height="48">
              <rect x="0" y="0" width="7" height="7" fill="#111"/>
              <rect x="1" y="1" width="5" height="5" fill="#fff"/>
              <rect x="2" y="2" width="3" height="3" fill="#111"/>
              <rect x="14" y="0" width="7" height="7" fill="#111"/>
              <rect x="15" y="1" width="5" height="5" fill="#fff"/>
              <rect x="16" y="2" width="3" height="3" fill="#111"/>
              <rect x="0" y="14" width="7" height="7" fill="#111"/>
              <rect x="1" y="15" width="5" height="5" fill="#fff"/>
              <rect x="2" y="16" width="3" height="3" fill="#111"/>
              <rect x="9" y="2" width="2" height="2" fill="#111"/>
              <rect x="9" y="6" width="3" height="2" fill="#111"/>
              <rect x="2" y="9" width="2" height="3" fill="#111"/>
              <rect x="6" y="9" width="3" height="2" fill="#111"/>
              <rect x="11" y="9" width="2" height="3" fill="#111"/>
              <rect x="15" y="9" width="3" height="2" fill="#111"/>
              <rect x="9" y="13" width="2" height="3" fill="#111"/>
              <rect x="13" y="14" width="3" height="2" fill="#111"/>
              <rect x="17" y="15" width="2" height="4" fill="#111"/>
              <rect x="10" y="18" width="4" height="2" fill="#111"/>
            </svg>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th rowspan="3">CHAN<br/>NEL</th>
              <th colspan="12">Aggregate (kg)</th>
              <th colspan="8">Cement (kg)</th>
              <th colspan="5">Water (ltr/kg)</th>
              <th colspan="4">Additive (gm)</th>
            </tr>
            <tr>
              <th rowspan="2">M.<br/>NAME</th>
              <th colspan="3">20mm</th>
              <th colspan="3">Sand</th>
              <th colspan="3">Sand</th>
              <th colspan="3">10mm</th>
              <th colspan="2">CEMENT-1</th>
              <th colspan="2">GGBS</th>
              <th colspan="2">CEMENT-1</th>
              <th colspan="2">Flyash</th>
              <th colspan="3">Water</th>
              <th colspan="2">Ice</th>
              <th colspan="2">Add-1</th>
              <th colspan="2">Add-2</th>
            </tr>
            <tr>
              <th>SET</th><th>ACT</th><th>% Ms</th>
              <th>SET</th><th>ACT</th><th>% Ms</th>
              <th>SET</th><th>ACT</th><th>% Ms</th>
              <th>SET</th><th>ACT</th><th>% Ms</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th><th>ADJ.</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th>
              <th>SET</th><th>ACT</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="sub-label">RECP/M3</td>
              <td></td>
              <td colspan="3" class="num-col">${ur.agg20mmKg}</td>
              <td colspan="3" class="num-col">${ur.mSand1Kg}</td>
              <td colspan="3" class="num-col">${ur.mSand2Kg}</td>
              <td colspan="3" class="num-col">${ur.agg10mmKg}</td>
              <td colspan="2" class="num-col">${ur.silo1Kg}</td>
              <td colspan="2" class="num-col">${ur.silo2Kg}</td>
              <td colspan="2" class="num-col"></td>
              <td colspan="2" class="num-col"></td>
              <td colspan="3" class="num-col">${ur.waterLtr}</td>
              <td colspan="2" class="num-col"></td>
              <td colspan="2" class="num-col">${ur.add1Gm}</td>
              <td colspan="2" class="num-col"></td>
            </tr>
            <tr>
              <td class="sub-label">BATCH SIZE</td>
              <td></td>
              <td colspan="30"></td>
            </tr>
            ${dropRowsHtml}
            <tr class="summary-row">
              <td>Tot. Act</td>
              <td></td>
              <td colspan="3" class="num-col">${act20Tot}</td>
              <td colspan="3" class="num-col">${actMs1Tot}</td>
              <td colspan="3" class="num-col">${actMs2Tot}</td>
              <td colspan="3" class="num-col">${act10Tot}</td>
              <td colspan="2" class="num-col">${actC1Tot}</td>
              <td colspan="2" class="num-col">${actGgbsTot}</td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">${actWatTot}</td>
              <td class="num-col">${adjWatTot}</td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">${actAdd1Tot}</td>
              <td colspan="2" class="num-col">0</td>
            </tr>
            <tr class="summary-row">
              <td>Tot. Set</td>
              <td></td>
              <td colspan="3" class="num-col">${set20Tot}</td>
              <td colspan="3" class="num-col">${setMs1Tot}</td>
              <td colspan="3" class="num-col">${setMs2Tot}</td>
              <td colspan="3" class="num-col">${set10Tot}</td>
              <td colspan="2" class="num-col">${setC1Tot}</td>
              <td colspan="2" class="num-col">${setGgbsTot}</td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">${setWatTot}</td>
              <td></td>
              <td colspan="2" class="num-col">0</td>
              <td colspan="2" class="num-col">${setAdd1Tot}</td>
              <td colspan="2" class="num-col">0</td>
            </tr>
            <tr class="summary-row">
              <td>Avg Set</td>
              <td></td>
              <td colspan="3" class="num-col">${fmt2(set20Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(setMs1Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(setMs2Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(set10Tot / n)}</td>
              <td colspan="2" class="num-col">${fmt2(setC1Tot / n)}</td>
              <td colspan="2" class="num-col">${fmt2(setGgbsTot / n)}</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(setWatTot / n)}</td>
              <td></td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(setAdd1Tot / n)}</td>
              <td colspan="2" class="num-col">0.00</td>
            </tr>
            <tr class="summary-row">
              <td>Avg Act</td>
              <td></td>
              <td colspan="3" class="num-col">${fmt2(act20Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(actMs1Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(actMs2Tot / n)}</td>
              <td colspan="3" class="num-col">${fmt2(act10Tot / n)}</td>
              <td colspan="2" class="num-col">${fmt2(actC1Tot / n)}</td>
              <td colspan="2" class="num-col">${fmt2(actGgbsTot / n)}</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(actWatTot / n)}</td>
              <td></td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(actAdd1Tot / n)}</td>
              <td colspan="2" class="num-col">0.00</td>
            </tr>
            <tr class="summary-row">
              <td>Deviation</td>
              <td></td>
              <td colspan="3" class="num-col">${fmt2(act20Tot - set20Tot)}</td>
              <td colspan="3" class="num-col">${fmt2(actMs1Tot - setMs1Tot)}</td>
              <td colspan="3" class="num-col">${fmt2(actMs2Tot - setMs2Tot)}</td>
              <td colspan="3" class="num-col">${fmt2(act10Tot - set10Tot)}</td>
              <td colspan="2" class="num-col">${fmt2(actC1Tot - setC1Tot)}</td>
              <td colspan="2" class="num-col">${fmt2(actGgbsTot - setGgbsTot)}</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(actWatTot - setWatTot)}</td>
              <td></td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${fmt2(actAdd1Tot - setAdd1Tot)}</td>
              <td colspan="2" class="num-col">0.00</td>
            </tr>
            <tr class="summary-row">
              <td>% Deviation</td>
              <td></td>
              <td colspan="3" class="num-col">${pctDev(act20Tot, set20Tot)}</td>
              <td colspan="3" class="num-col">${pctDev(actMs1Tot, setMs1Tot)}</td>
              <td colspan="3" class="num-col">${pctDev(actMs2Tot, setMs2Tot)}</td>
              <td colspan="3" class="num-col">${pctDev(act10Tot, set10Tot)}</td>
              <td colspan="2" class="num-col">${pctDev(actC1Tot, setC1Tot)}</td>
              <td colspan="2" class="num-col">${pctDev(actGgbsTot, setGgbsTot)}</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${pctDev(actWatTot, setWatTot)}</td>
              <td></td>
              <td colspan="2" class="num-col">0.00</td>
              <td colspan="2" class="num-col">${pctDev(actAdd1Tot, setAdd1Tot)}</td>
              <td colspan="2" class="num-col">0.00</td>
            </tr>
          </tbody>
        </table>

        <div class="page-footer">Page 1 of 1</div>

        <script>
          window.onload = function () {
            window.print();
          };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] dark:bg-slate-950 text-[#1F2937] dark:text-slate-100 p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-4 shadow-sm">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#365F91] dark:text-sky-400">
              <Factory className="w-4 h-4" />
              <span>BILGI BUILDCON RMC • VIJAYAPURA • SITE: {currentSite}</span>
            </div>
            <h1 className="text-xl md:text-2xl font-bold mt-1">
              BATCH REPORT - DELIVERY
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTempCapInput(String(mixerCapacityM3));
                setShowMixerSettings(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[#E2E8F0] dark:border-slate-700 bg-[#F5F7FA] dark:bg-slate-800 hover:bg-slate-200/60 dark:hover:bg-slate-700 transition"
            >
              <Settings className="w-3.5 h-3.5 text-[#A8782C]" />
              <span>Mixer Size: {mixerCapacityM3} m³ / batch</span>
            </button>

            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition"
            >
              <Plus className="w-4 h-4" />
              <span>Create Batch Report</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl p-3.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Mixer No, Site, Grade..."
                className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F5F7FA] dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#365F91]"
              />
            </div>

            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-sm rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F5F7FA] dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#365F91]"
              />
            </div>

            {(searchQuery || dateFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDateFilter('');
                }}
                className="text-xs font-medium text-[#365F91] dark:text-sky-400 hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Batch Reports: <strong className="text-slate-800 dark:text-slate-200">{filteredRecords.length}</strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F5F7FA]/80 dark:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Site / Order</th>
                  <th className="py-3 px-3">Vehicle No.</th>
                  <th className="py-3 px-3">Grade</th>
                  <th className="py-3 px-3">Load Qty</th>
                  <th className="py-3 px-3">Drops</th>
                  <th className="py-3 px-3">Start / End Time (+3.5m/m³)</th>
                  <th className="py-3 px-3">Cement / GGBS</th>
                  <th className="py-3 px-3">M-Sand / Agg</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800 text-sm">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      No batch reports found for {currentSite}. Click <strong>Create Batch Report</strong> to generate one.
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((rec) => {
                    const isExpanded = expandedRowId === rec.id;
                    const hasTimingOverride = Boolean(customTimings[rec.id]);
                    return (
                      <React.Fragment key={rec.id}>
                        <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition">
                          <td className="py-3 px-4">
                            <div className="font-bold text-[#365F91] dark:text-sky-400">
                              {rec.siteName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              Ord #{rec.orderNo} • Tkt #{rec.ticketNo} • {formatDateDDMMYYYY(rec.date)}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-[#A8782C]">
                            {rec.vehicleNo}
                          </td>
                          <td className="py-3 px-3 font-semibold">{rec.mixGrade}</td>
                          <td className="py-3 px-3 font-semibold">{rec.batchQtyM3} m³</td>
                          <td className="py-3 px-3">
                            <button
                              type="button"
                              onClick={() => setExpandedRowId(isExpanded ? null : rec.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#F5F7FA] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 hover:border-[#365F91]"
                            >
                              <Layers className="w-3.5 h-3.5 text-[#365F91]" />
                              <span>{rec.totalBatchesCount} Drops</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                          <td className="py-3 px-3 space-y-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={rec.startTime}
                                onChange={(e) => handleRowStartTimeChange(rec, e.target.value)}
                                aria-label="Start Time"
                                className="w-28 px-2 py-1 text-xs font-medium rounded border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800"
                              />
                              {hasTimingOverride && (
                                <button
                                  type="button"
                                  onClick={() => handleResetRowTiming(rec)}
                                  title="Reset timing"
                                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div>
                              <input
                                type="text"
                                value={rec.endTime}
                                onChange={(e) => handleRowEndTimeChange(rec, e.target.value)}
                                aria-label="End Time"
                                className="w-28 px-2 py-1 text-xs font-medium rounded border border-[#E2E8F0] dark:border-slate-700 bg-[#F5F7FA] dark:bg-slate-800/80 text-slate-600 dark:text-slate-300"
                              />
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <div>
                              <strong>C1:</strong> {rec.silo1ActualKg} kg ({rec.silo1TargetKg})
                            </div>
                            <div className="text-slate-500">
                              <strong>GGBS:</strong> {rec.silo2ActualKg} kg ({rec.silo2TargetKg})
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs">
                            <div>
                              <strong>Sand:</strong> {rec.mSand1ActualKg + rec.mSand2ActualKg} kg
                            </div>
                            <div className="text-slate-500">
                              <strong>Agg:</strong> {rec.agg20mmActualKg + rec.agg10mmActualKg} kg
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => handlePrintBatchDocket(rec)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#365F91] hover:bg-[#2b4d76] text-white transition"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print Docket</span>
                            </button>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-[#F5F7FA]/60 dark:bg-slate-800/30">
                            <td colSpan={9} className="p-4">
                              <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                                Sub-Batch Drops Breakdown ({rec.totalBatchesCount} Drops @ {rec.mixerCapacityM3} m³ max)
                              </div>
                              <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900">
                                <table className="w-full text-xs text-left">
                                  <thead>
                                    <tr className="border-b border-[#E2E8F0] dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
                                      <th className="py-2 px-3">Drop</th>
                                      <th className="py-2 px-3">Vol (m³)</th>
                                      <th className="py-2 px-3">20mm (kg)</th>
                                      <th className="py-2 px-3">Sand 1 / 2 (kg)</th>
                                      <th className="py-2 px-3">10mm (kg)</th>
                                      <th className="py-2 px-3">Cement-1 (kg)</th>
                                      <th className="py-2 px-3">GGBS (kg)</th>
                                      <th className="py-2 px-3">Water (L)</th>
                                      <th className="py-2 px-3">Add-1 (g)</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                                    {rec.drops.map((d) => (
                                      <tr key={d.batchIndex}>
                                        <td className="py-1.5 px-3 font-semibold">#{d.batchIndex}</td>
                                        <td className="py-1.5 px-3">{d.batchQtyM3.toFixed(2)}</td>
                                        <td className="py-1.5 px-3">{d.agg20mmKg}</td>
                                        <td className="py-1.5 px-3">{d.mSand1Kg} / {d.mSand2Kg}</td>
                                        <td className="py-1.5 px-3">{d.agg10mmKg}</td>
                                        <td className="py-1.5 px-3">{d.silo1Kg}</td>
                                        <td className="py-1.5 px-3">{d.silo2Kg}</td>
                                        <td className="py-1.5 px-3">{d.waterLtr}</td>
                                        <td className="py-1.5 px-3">{d.add1Gm}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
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

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-xl p-6 my-8">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-slate-800 pb-3.5 mb-5">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" />
                <h2 className="text-base md:text-lg font-bold uppercase tracking-tight">
                  Create Batch Report ({extractCleanSiteName(newSiteName)})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveManualBatch} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Site Name (Ongoing Site)
                  </label>
                  {ongoingSites.length > 0 ? (
                    <select
                      value={newSiteName}
                      onChange={(e) => handleSelectOngoingSite(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold"
                    >
                      {ongoingSites.map((site, i) => (
                        <option key={site.id || `${site.name}-${i}`} value={site.name}>
                          {site.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={newSiteName}
                      onChange={(e) => handleSelectOngoingSite(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Customer / Client Name
                  </label>
                  <input
                    type="text"
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Transit Mixer No. (TM)
                  </label>
                  {transitMixers.length > 0 ? (
                    <select
                      value={newVehicleNo}
                      onChange={(e) => handleSelectTransitMixer(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-[#A8782C]"
                    >
                      {transitMixers.map((tm, i) => (
                        <option key={tm.id || `${tm.vehicleNo}-${i}`} value={tm.vehicleNo}>
                          {tm.vehicleNo} {tm.capacityM3 ? `(${tm.capacityM3} m³)` : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={newVehicleNo}
                      onChange={(e) => setNewVehicleNo(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-[#A8782C]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    TM Load Qty (m³)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={newVolumeM3}
                    onChange={(e) => handleVolumeChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Recipe / Grade
                  </label>
                  <select
                    value={newMixGrade}
                    onChange={(e) => setNewMixGrade(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-[#365F91]"
                  >
                    {Object.keys(BILGI_QA_REV2_GGBS).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Slump (mm)
                  </label>
                  <input
                    type="number"
                    value={newSlumpMm}
                    onChange={(e) => setNewSlumpMm(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Order No.
                  </label>
                  <input
                    type="text"
                    value={newOrderNo}
                    onChange={(e) => setNewOrderNo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Ticket No.
                  </label>
                  <input
                    type="text"
                    value={newTicketNo}
                    onChange={(e) => setNewTicketNo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Driver Name
                  </label>
                  <input
                    type="text"
                    value={newDriverName}
                    onChange={(e) => setNewDriverName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    Start Time
                  </label>
                  <input
                    type="text"
                    value={newStartTime}
                    onChange={(e) => handleStartTimeChange(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-medium"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    End Time (+3.5 min / m³)
                  </label>
                  <input
                    type="text"
                    value={newEndTime}
                    onChange={(e) => setNewEndTime(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F5F7FA] dark:bg-slate-800/80 text-sm font-medium text-slate-700 dark:text-slate-200"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E2E8F0] dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Batch Report</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showMixerSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Mixer Batch Capacity</h3>
              <button
                type="button"
                onClick={() => setShowMixerSettings(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">
                Pan / Mixer Capacity per Drop (m³)
              </label>
              <input
                type="number"
                step="0.05"
                min="0.25"
                max="5"
                value={tempCapInput}
                onChange={(e) => setTempCapInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowMixerSettings(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMixerCapacity}
                className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#365F91] text-white"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RMCBatchReportPage;
