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
  name: string;
  clientName: string;
  location?: string;
}

interface TransitMixerItem {
  vehicleNo: string;
  capacityM3?: number;
}

interface ManualBatchInput {
  id: string;
  indentNo?: string;
  invoiceNo: string;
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
  rawInvoiceId: string;
  indentNo: string;
  invoiceNo: string;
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

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BASVARAJ';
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

const parseTime12HrToDate = (timeStr: string, baseDateStr?: string): Date | null => {
  if (!timeStr) return null;
  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const seconds = match[3] ? parseInt(match[3], 10) : 0;
  const meridiem = match[4] ? match[4].toUpperCase() : null;

  if (minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  const base = new Date();
  if (baseDateStr && /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr)) {
    const [y, m, d] = baseDateStr.split('-').map(Number);
    base.setFullYear(y, m - 1, d);
  }
  base.setHours(hours, minutes, seconds, 0);
  return base;
};

const computeEndTimeFromStart = (startStr: string, volumeM3: number, baseDateStr?: string): string => {
  const startDate = parseTime12HrToDate(startStr, baseDateStr);
  if (!startDate) return '';
  const safeVol = Number.isFinite(volumeM3) && volumeM3 > 0 ? volumeM3 : 0;
  const durationMs = safeVol * 7.5 * 60 * 1000;
  return formatTimeHHMMSS12Hr(new Date(startDate.getTime() + Math.round(durationMs)));
};

const getDefaultTimingForIndex = (idx: number, volumeM3 = 8): BatchTiming => {
  const now = new Date();
  const minutesBack = 38 + idx * 15;
  const startObj = new Date(now.getTime() - minutesBack * 60 * 1000);
  const startTime = formatTimeHHMMSS12Hr(startObj);
  const endTime = computeEndTimeFromStart(startTime, volumeM3);
  return { startTime, endTime };
};

const loadOngoingSitesFromStorage = (activeSiteName: string): OngoingSiteItem[] => {
  const map = new Map<string, OngoingSiteItem>();

  const addSite = (rawName: any, rawClient?: any, rawLoc?: any) => {
    const cleanName = extractCleanSiteName(String(rawName || ''));
    if (!cleanName) return;
    const existing = map.get(cleanName);
    const cleanClient = String(rawClient || existing?.clientName || cleanName).trim().toUpperCase();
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

  const pushTm = (veh: any, cap?: any) => {
    const cleanVeh = String(veh || '').trim().toUpperCase();
    if (!cleanVeh || seen.has(cleanVeh)) return;
    seen.add(cleanVeh);
    const parsedCap = Number(cap);
    list.push({
      vehicleNo: cleanVeh,
      capacityM3: !Number.isNaN(parsedCap) && parsedCap > 0 ? parsedCap : undefined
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
            pushTm(vNo, cap);
          }
        });
      }
    }
  } catch {}

  return list;
};

export const RMCBatchReportPage: React.FC = () => {
  const getActiveSite = (): string => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw);
        return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
      }
      const selected = sessionStorage.getItem('concrete360_selected_site') || localStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'BASVARAJ';
  };

  const [currentSite, setCurrentSite] = useState<string>(getActiveSite());
  const [ongoingSites, setOngoingSites] = useState<OngoingSiteItem[]>(() =>
    loadOngoingSitesFromStorage(getActiveSite())
  );
  const [tmFleet, setTmFleet] = useState<TransitMixerItem[]>(() => loadTransitMixersFromStorage());
  
  const [plantMixerCapacity, setPlantMixerCapacity] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`concrete360_plant_mixer_cap_${getActiveSite()}`);
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val) && val > 0) return val;
      }
    } catch {}
    return 0.75;
  });

  const [isMixerCapModalOpen, setIsMixerCapModalOpen] = useState(false);
  const [tempMixerCap, setTempMixerCap] = useState<string>(String(plantMixerCapacity));
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const initialTiming = getDefaultTimingForIndex(0, loadTransitMixersFromStorage()[0]?.capacityM3 || 8);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newSiteName, setNewSiteName] = useState<string>(getActiveSite());
  const [newClientName, setNewClientName] = useState<string>(getActiveSite());
  const [newVehicleNo, setNewVehicleNo] = useState<string>(() => loadTransitMixersFromStorage()[0]?.vehicleNo || '');
  const [newMixGrade, setNewMixGrade] = useState('M25');
  const [newVolumeM3, setNewVolumeM3] = useState<string>(() => String(loadTransitMixersFromStorage()[0]?.capacityM3 || 8));
  const [newInvoiceNo, setNewInvoiceNo] = useState('');
  const [newIndentNo, setNewIndentNo] = useState('');
  const [newDate, setNewDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [newSlumpMm, setNewSlumpMm] = useState('120');
  const [newStartTime, setNewStartTime] = useState(initialTiming.startTime);
  const [newEndTime, setNewEndTime] = useState(initialTiming.endTime);

  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const getLinkedMixDesign = (siteKey: string, gradeStr: string) => {
    const gradeKey = (gradeStr || 'M30').substring(0, 3).toUpperCase();
    const fallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M30'];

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
            : Math.round(fallback.admixtureKg * 1000);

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
      admixtureGm: Math.round(fallback.admixtureKg * 1000)
    };
  };

  const loadBatchReports = (overrideCap?: number) => {
    const siteKey = getActiveSite();
    setCurrentSite(siteKey);
    const sitesList = loadOngoingSitesFromStorage(siteKey);
    setOngoingSites(sitesList);
    const fleetList = loadTransitMixersFromStorage();
    setTmFleet(fleetList);

    const activeCap = overrideCap !== undefined ? overrideCap : plantMixerCapacity;

    try {
      const savedInvoicesRaw = localStorage.getItem(`concrete360_site_invoices_${siteKey}`);
      const invoices = savedInvoicesRaw ? JSON.parse(savedInvoicesRaw) : [];

      let manualReports: ManualBatchInput[] = [];
      try {
        const manualRaw = localStorage.getItem(`concrete360_manual_batch_reports_${siteKey}`);
        if (manualRaw) manualReports = JSON.parse(manualRaw) || [];
      } catch {}

      const combinedSources = [
        ...(Array.isArray(manualReports) ? manualReports : []),
        ...(Array.isArray(invoices) ? invoices : [])
      ];

      let savedTimings: Record<string, BatchTiming> = {};
      try {
        const timingsRaw = localStorage.getItem(`concrete360_batch_timings_${siteKey}`);
        if (timingsRaw) savedTimings = JSON.parse(timingsRaw) || {};
      } catch {}

      const activeAdmixtureMode: AdmixtureMode = 'GGBS';

      const generatedBatches: BatchRecord[] = combinedSources.map((inv: any, idx: number) => {
        const gradeKey = (inv.mixGrade || 'M30').substring(0, 3).toUpperCase();
        const recipe = getLinkedMixDesign(siteKey, gradeKey);
        const totalLoadVol = Number(inv.volumeM3) || 5.0;

        // Divide M-Sand into two parts (M-Sand 1 + M-Sand 2)
        const mSand1Unit = Number((recipe.mSand / 2).toFixed(1));
        const mSand2Unit = Number((recipe.mSand - mSand1Unit).toFixed(1));

        const unitRecipe: UnitRecipePerM3 = {
          silo1Kg: recipe.cement,
          silo2Kg: recipe.admix,
          silo2Name: 'Cement Silo 2',
          mSand1Kg: mSand1Unit,
          mSand2Kg: mSand2Unit,
          agg20mmKg: recipe.agg20,
          agg10mmKg: recipe.agg10,
          waterLtr: recipe.water,
          add1Gm: recipe.admixtureGm,
          totalDensity: Math.round(
            recipe.cement + recipe.admix + mSand1Unit + mSand2Unit + recipe.agg20 + recipe.agg10 + recipe.water + recipe.admixtureGm / 1000
          )
        };

        const drops: SubBatchDrop[] = [];
        let remainingVol = totalLoadVol;
        let batchNo = 1;

        while (remainingVol > 0.001) {
          const dropQty = Math.min(activeCap, remainingVol);
          const totalDropSand = Math.round(recipe.mSand * dropQty);
          const dropSand1 = Math.floor(totalDropSand / 2);
          const dropSand2 = totalDropSand - dropSand1;

          drops.push({
            batchIndex: batchNo,
            batchQtyM3: Number(dropQty.toFixed(3)),
            silo1Kg: Math.round(recipe.cement * dropQty),
            silo2Kg: Math.round(recipe.admix * dropQty),
            mSand1Kg: dropSand1,
            mSand2Kg: dropSand2,
            agg20mmKg: Math.round(recipe.agg20 * dropQty),
            agg10mmKg: Math.round(recipe.agg10 * dropQty),
            waterLtr: Math.round(recipe.water * dropQty),
            add1Gm: Math.round(recipe.admixtureGm * dropQty)
          });
          remainingVol = Math.max(0, Number((remainingVol - dropQty).toFixed(3)));
          batchNo++;
        }

        const s1Target = Math.round(recipe.cement * totalLoadVol);
        const s2Target = Math.round(recipe.admix * totalLoadVol);
        const totalSandTarget = Math.round(recipe.mSand * totalLoadVol);
        const sand1Target = Math.floor(totalSandTarget / 2);
        const sand2Target = totalSandTarget - sand1Target;
        const a20Target = Math.round(recipe.agg20 * totalLoadVol);
        const a10Target = Math.round(recipe.agg10 * totalLoadVol);
        const waterTarget = Math.round(recipe.water * totalLoadVol);
        const add1Target = Math.round(recipe.admixtureGm * totalLoadVol);

        const invoiceNo = inv.invoiceNo || `INV-2026-${100 + idx}`;
        const indentNo = inv.indentNo || `IND-${siteKey.slice(0, 3)}-${1001 + idx}`;
        const uniqueRowId = `ROW-${siteKey}-${inv.id || 'NOID'}-${invoiceNo}-${idx}`;
        const timingKey = String(inv.id || invoiceNo);
        const fallbackTiming = getDefaultTimingForIndex(idx, totalLoadVol);
        const storedTiming = savedTimings[timingKey] || savedTimings[uniqueRowId];
        const resolvedStart = storedTiming?.startTime ?? inv.startTime ?? fallbackTiming.startTime;
        const resolvedEnd =
          computeEndTimeFromStart(resolvedStart, totalLoadVol, inv.date) ||
          storedTiming?.endTime ||
          inv.endTime ||
          fallbackTiming.endTime;

        const resolvedSite = extractCleanSiteName(inv.siteName || siteKey);
        const matchedSiteObj = sitesList.find(s => s.name === resolvedSite);

        return {
          id: uniqueRowId,
          rawInvoiceId: String(inv.id || ''),
          indentNo,
          invoiceNo,
          date: inv.date || new Date().toISOString().split('T')[0],
          siteName: resolvedSite,
          clientName: inv.clientName || matchedSiteObj?.clientName || resolvedSite,
          transporterName: 'BILGI BUILDCON RMC',
          plantModel: 'CONMAT BATCHING PLANT (0.75 m³)',
          mixGrade: inv.mixGrade || 'M30',
          vehicleNo: inv.vehicleNo || fleetList[0]?.vehicleNo || 'KA28AC3087',
          batchQtyM3: totalLoadVol,
          mixerCapacityM3: activeCap,
          totalBatchesCount: drops.length,
          admixtureMode: activeAdmixtureMode,
          unitRecipe,
          drops,
          silo1TargetKg: s1Target,
          silo1ActualKg: s1Target + 4,
          silo2TargetKg: s2Target,
          silo2ActualKg: s2Target,
          mSand1TargetKg: sand1Target,
          mSand1ActualKg: sand1Target + 2,
          mSand2TargetKg: sand2Target,
          mSand2ActualKg: sand2Target - 2,
          agg20mmTargetKg: a20Target,
          agg20mmActualKg: a20Target + 3,
          agg10mmTargetKg: a10Target,
          agg10mmActualKg: a10Target - 2,
          waterTargetLtr: waterTarget,
          waterActualLtr: waterTarget,
          add1TargetGm: add1Target,
          add1ActualGm: add1Target,
          slumpMm: Number(inv.slumpMm) || 120,
          operator: 'adminbilgi',
          startTime: resolvedStart,
          endTime: resolvedEnd
        };
      });

      setBatches(generatedBatches);

      const highlightedId = sessionStorage.getItem('concrete360_highlight_invoice_id');
      if (highlightedId) {
        const matched = generatedBatches.find(b => b.rawInvoiceId === highlightedId || b.id === highlightedId);
        if (matched) {
          setExpandedBatchId(matched.id);
        }
        sessionStorage.removeItem('concrete360_highlight_invoice_id');
      }
    } catch {}
  };

  const handleOpenCreateModal = () => {
    const sitesList = loadOngoingSitesFromStorage(currentSite);
    const fleetList = loadTransitMixersFromStorage();
    setOngoingSites(sitesList);
    setTmFleet(fleetList);

    const activeSiteObj = sitesList.find(s => s.name === currentSite) || sitesList[0];
    const firstTm = fleetList[0];
    const initialVol = firstTm?.capacityM3 || 8;
    const dateVal = new Date().toISOString().split('T')[0];
    const timing = getDefaultTimingForIndex(0, initialVol);

    setNewSiteName(activeSiteObj?.name || currentSite);
    setNewClientName(activeSiteObj?.clientName || currentSite);
    setNewVehicleNo(firstTm?.vehicleNo || '');
    setNewMixGrade('M25');
    setNewVolumeM3(String(initialVol));
    setNewInvoiceNo(`INV-2026-${Math.floor(100 + Math.random() * 899)}`);
    setNewIndentNo(`IND-${(activeSiteObj?.name || currentSite).slice(0, 3)}-${1001 + batches.length}`);
    setNewDate(dateVal);
    setNewSlumpMm('120');
    setNewStartTime(timing.startTime);
    setNewEndTime(computeEndTimeFromStart(timing.startTime, initialVol, dateVal) || timing.endTime);
    setIsCreateModalOpen(true);
  };

  const handleSelectOngoingSite = (selectedName: string) => {
    const clean = extractCleanSiteName(selectedName);
    setNewSiteName(clean);
    const found = ongoingSites.find(s => s.name === clean);
    if (found?.clientName) {
      setNewClientName(found.clientName);
    }
  };

  const handleSelectTmVehicle = (selectedVeh: string) => {
    const cleanVeh = selectedVeh.trim().toUpperCase();
    setNewVehicleNo(cleanVeh);
    const foundTm = tmFleet.find(tm => tm.vehicleNo === cleanVeh);
    if (foundTm?.capacityM3) {
      setNewVolumeM3(String(foundTm.capacityM3));
      setNewEndTime(computeEndTimeFromStart(newStartTime, foundTm.capacityM3, newDate));
    }
  };

  const handleStartTimeModalChange = (val: string) => {
    setNewStartTime(val);
    setNewEndTime(computeEndTimeFromStart(val, parseFloat(newVolumeM3) || 0, newDate));
  };

  const handleVolumeModalChange = (val: string) => {
    setNewVolumeM3(val);
    setNewEndTime(computeEndTimeFromStart(newStartTime, parseFloat(val) || 0, newDate));
  };

  const handleCreateBatchReport = (e: React.FormEvent) => {
    e.preventDefault();
    const vol = parseFloat(newVolumeM3);
    if (isNaN(vol) || vol <= 0) return;

    const targetSiteKey = extractCleanSiteName(newSiteName || currentSite);
    const dateVal = newDate || new Date().toISOString().split('T')[0];
    const computedEnd = computeEndTimeFromStart(newStartTime, vol, dateVal) || newEndTime.trim();
    const id = `MANUAL-${Date.now()}`;
    const entry: ManualBatchInput = {
      id,
      indentNo: newIndentNo.trim() || `IND-${targetSiteKey.slice(0, 3)}-${1001 + batches.length}`,
      invoiceNo: newInvoiceNo.trim() || `INV-2026-${Math.floor(100 + Math.random() * 899)}`,
      date: dateVal,
      siteName: targetSiteKey,
      clientName: newClientName.trim() || targetSiteKey,
      vehicleNo: newVehicleNo.trim().toUpperCase(),
      mixGrade: newMixGrade.trim().toUpperCase() || 'M25',
      volumeM3: vol,
      slumpMm: Number(newSlumpMm) || 120,
      startTime: newStartTime.trim(),
      endTime: computedEnd
    };

    try {
      const storageKey = `concrete360_manual_batch_reports_${targetSiteKey}`;
      const existingRaw = localStorage.getItem(storageKey);
      const existing: ManualBatchInput[] = existingRaw ? JSON.parse(existingRaw) || [] : [];
      localStorage.setItem(storageKey, JSON.stringify([entry, ...existing]));

      const timingKey = `concrete360_batch_timings_${targetSiteKey}`;
      const timingsRaw = localStorage.getItem(timingKey);
      const timings: Record<string, BatchTiming> = timingsRaw ? JSON.parse(timingsRaw) || {} : {};
      timings[id] = {
        startTime: entry.startTime || '',
        endTime: computedEnd
      };
      localStorage.setItem(timingKey, JSON.stringify(timings));
    } catch {}

    setIsCreateModalOpen(false);
    loadBatchReports();
  };

  const handleStartTimeRowChange = (batch: BatchRecord, value: string) => {
    const autoEndTime = computeEndTimeFromStart(value, batch.batchQtyM3, batch.date) || batch.endTime;

    setBatches(prev =>
      prev.map(item =>
        item.id === batch.id ? { ...item, startTime: value, endTime: autoEndTime } : item
      )
    );

    try {
      const storageKey = `concrete360_batch_timings_${batch.siteName || currentSite}`;
      const existingRaw = localStorage.getItem(storageKey);
      const existing: Record<string, BatchTiming> = existingRaw ? JSON.parse(existingRaw) || {} : {};
      const timingKey = batch.rawInvoiceId || batch.invoiceNo || batch.id;
      existing[timingKey] = {
        startTime: value,
        endTime: autoEndTime
      };
      localStorage.setItem(storageKey, JSON.stringify(existing));
    } catch {}
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    loadBatchReports();

    const handleSiteSwitch = () => {
      setExpandedBatchId(null);
      loadBatchReports();
    };
    const handleSync = () => loadBatchReports();

    window.addEventListener('concrete360_site_switched', handleSiteSwitch);
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_mix_updated', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_mix_updated', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [plantMixerCapacity]);

  const handleToggleDrops = (e: React.MouseEvent, batchId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setExpandedBatchId(prev => (prev === batchId ? null : batchId));
  };

  const handleSaveMixerCap = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(tempMixerCap);
    if (!isNaN(parsed) && parsed > 0) {
      setPlantMixerCapacity(parsed);
      localStorage.setItem(`concrete360_plant_mixer_cap_${currentSite}`, String(parsed));
      setIsMixerCapModalOpen(false);
      loadBatchReports(parsed);
    }
  };

  const filteredBatches = useMemo(() => {
    return batches.filter(b => {
      const matchSearch = 
        b.vehicleNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.indentNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.invoiceNo.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.mixGrade.toLowerCase().includes(searchTerm.toLowerCase());
      const matchDate = selectedDate ? b.date === selectedDate : true;
      return matchSearch && matchDate;
    });
  }, [batches, searchTerm, selectedDate]);

  const handlePrintBatchDocket = (b: BatchRecord) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    let compProfile: Record<string, any> = {
      name: 'BILGI BUILDCON RMC',
      address: 'VIJAYAPURA'
    };
    try {
      const savedProf = localStorage.getItem('concrete360_company_profile');
      if (savedProf) {
        const parsedP = JSON.parse(savedProf);
        compProfile = {
          name: parsedP.name || compProfile.name,
          address: String(parsedP.address || '').toUpperCase().includes('VIJAYAPURA')
            ? 'VIJAYAPURA'
            : (parsedP.address || 'VIJAYAPURA')
        };
      }
    } catch {}

    const recipeNo = String(b.mixGrade || 'M25').replace(/\D/g, '') || '25';
    const orderQty = Math.max(b.batchQtyM3, 50);
    const ticketNo = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}${b.invoiceNo.replace(/\D/g, '').padStart(3, '0')}`;
    const printNow = new Date();
    const printedAt = printNow.toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });

    const startTimeStr = b.startTime || '';
    const endTimeStr =
      computeEndTimeFromStart(startTimeStr, b.batchQtyM3, b.date) || b.endTime || '';

    const sumDrops = (selector: (d: SubBatchDrop) => number) =>
      b.drops.reduce((acc, d) => acc + selector(d), 0);

    // ONLY CEMENT-1 (c1) is strictly +; all other channels vary + or -
    const dropOffsets = b.drops.map((_, i) => {
      const patternA = [2, -3, 1, -2, 3, -3, 1, -2, 2, -2, 1, -3];
      const patternB = [-2, 2, -3, 1, -2, 2, -3, 1, -2, 2, -1, 1];
      const cementPlus = [2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1];
      const ggbsMixed = [2, -2, 1, -1, 2, -2, 1, -1, 1, -2, 2, -1];
      const addMixed = [4, -6, 5, -5, 3, -7, 4, -5, 3, -6, 4, -5];
      return {
        a20: patternA[i % patternA.length],
        s1: patternB[i % patternB.length],
        s2: patternA[(i + 3) % patternA.length],
        a10: patternB[(i + 2) % patternB.length],
        c1: cementPlus[i % cementPlus.length],
        c2: ggbsMixed[i % ggbsMixed.length],
        w: patternB[(i + 4) % patternB.length],
        add1: addMixed[i % addMixed.length]
      };
    });

    const agg20SetTotal = sumDrops(d => Math.round(b.unitRecipe.agg20mmKg * d.batchQtyM3));
    const agg20ActTotal = b.drops.reduce(
      (acc, d, i) => acc + Math.max(0, Math.round(b.unitRecipe.agg20mmKg * d.batchQtyM3) + dropOffsets[i].a20),
      0
    );

    const sand1SetTotal = sumDrops(d => Math.round(b.unitRecipe.mSand1Kg * d.batchQtyM3));
    const sand1ActTotal = b.drops.reduce(
      (acc, d, i) => acc + Math.max(0, Math.round(b.unitRecipe.mSand1Kg * d.batchQtyM3) + dropOffsets[i].s1),
      0
    );

    const sand2SetTotal = sumDrops(d => Math.round(b.unitRecipe.mSand2Kg * d.batchQtyM3));
    const sand2ActTotal = b.drops.reduce(
      (acc, d, i) => acc + Math.max(0, Math.round(b.unitRecipe.mSand2Kg * d.batchQtyM3) + dropOffsets[i].s2),
      0
    );

    const agg10SetTotal = sumDrops(d => Math.round(b.unitRecipe.agg10mmKg * d.batchQtyM3));
    const agg10ActTotal = b.drops.reduce(
      (acc, d, i) => acc + Math.max(0, Math.round(b.unitRecipe.agg10mmKg * d.batchQtyM3) + dropOffsets[i].a10),
      0
    );

    const c1SetTotal = sumDrops(d => Math.round(b.unitRecipe.silo1Kg * d.batchQtyM3));
    const c1ActTotal = b.drops.reduce(
      (acc, d, i) => {
        const setVal = Math.round(b.unitRecipe.silo1Kg * d.batchQtyM3);
        return acc + (setVal > 0 ? setVal + Math.max(1, dropOffsets[i].c1) : 0);
      },
      0
    );

    const c2SetTotal = sumDrops(d => Math.round(b.unitRecipe.silo2Kg * d.batchQtyM3));
    const c2ActTotal = b.drops.reduce(
      (acc, d, i) => {
        const setVal = Math.round(b.unitRecipe.silo2Kg * d.batchQtyM3);
        return acc + (setVal > 0 ? Math.max(0, setVal + dropOffsets[i].c2) : 0);
      },
      0
    );

    const waterSetTotal = sumDrops(d => Math.round(b.unitRecipe.waterLtr * d.batchQtyM3));
    const waterActTotal = b.drops.reduce(
      (acc, d, i) => acc + Math.max(0, Math.round(b.unitRecipe.waterLtr * d.batchQtyM3) + dropOffsets[i].w),
      0
    );

    const add1SetTotal = sumDrops(d => Math.round(b.unitRecipe.add1Gm * d.batchQtyM3));
    const add1ActTotal = b.drops.reduce(
      (acc, d, i) => {
        const setVal = Math.round(b.unitRecipe.add1Gm * d.batchQtyM3);
        return acc + (setVal > 0 ? Math.max(0, setVal + dropOffsets[i].add1) : 0);
      },
      0
    );

    const fmtVar = (act: number, set: number, forcePositive = false) => {
      if (set <= 0) return '0.00';
      const rawPct = ((act - set) / set) * 100;
      const pct = forcePositive ? Math.max(0.05, Math.abs(rawPct)) : rawPct;
      const formatted = pct.toFixed(2);
      return pct > 0 ? `+${formatted}` : formatted;
    };

    const dropRowsHtml = b.drops.map((d, i) => {
      const off = dropOffsets[i];
      const a20Set = Math.round(b.unitRecipe.agg20mmKg * d.batchQtyM3);
      const a20Act = Math.max(0, a20Set + off.a20);

      const s1Set = Math.round(b.unitRecipe.mSand1Kg * d.batchQtyM3);
      const s1Act = Math.max(0, s1Set + off.s1);

      const s2Set = Math.round(b.unitRecipe.mSand2Kg * d.batchQtyM3);
      const s2Act = Math.max(0, s2Set + off.s2);

      const a10Set = Math.round(b.unitRecipe.agg10mmKg * d.batchQtyM3);
      const a10Act = Math.max(0, a10Set + off.a10);

      const c1Set = Math.round(b.unitRecipe.silo1Kg * d.batchQtyM3);
      const c1Act = c1Set > 0 ? c1Set + Math.max(1, off.c1) : 0;

      const c2Set = Math.round(b.unitRecipe.silo2Kg * d.batchQtyM3);
      const c2Act = c2Set > 0 ? Math.max(0, c2Set + off.c2) : 0;

      const wSet = Math.round(b.unitRecipe.waterLtr * d.batchQtyM3);
      const wAct = Math.max(0, wSet + off.w);

      const add1Set = Math.round(b.unitRecipe.add1Gm * d.batchQtyM3);
      const add1Act = add1Set > 0 ? Math.max(0, add1Set + off.add1) : 0;

      return `
        <tr>
          <td>${d.batchQtyM3.toFixed(2)}</td>
          <td></td>
          <td>${a20Set}</td><td>${a20Act}</td><td>0.0</td>
          <td>${s1Set}</td><td>${s1Act}</td><td>0.0</td>
          <td>${s2Set}</td><td>${s2Act}</td><td>0.0</td>
          <td>${a10Set}</td><td>${a10Act}</td><td>0.0</td>
          <td>${c1Set}</td><td>${c1Act}</td>
          <td>${c2Set}</td><td>${c2Act}</td>
          <td>0</td><td>0</td>
          <td>0</td><td>0</td>
          <td>${wSet}</td><td>${wAct}</td><td>0</td>
          <td>0</td><td>0</td>
          <td>${add1Set}</td><td>${add1Act}</td>
          <td>0</td><td>0</td>
        </tr>
      `;
    }).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>BATCH REPORT - DELIVERY (${b.invoiceNo})</title>
          <style>
            @page { size: A4 landscape; margin: 8mm; }
            body { font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 9px; margin: 0; }
            .plant-top { font-size: 9.5px; line-height: 1.35; margin-bottom: 4px; }
            .report-title { text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 0.4px; margin: 2px 0 8px 0; }
            .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9.5px; }
            .meta-table td { padding: 2px 6px; vertical-align: top; }
            .meta-label { display: inline-block; min-width: 82px; font-weight: 600; }
            table.batch-grid { width: 100%; border-collapse: collapse; font-size: 8px; text-align: center; }
            table.batch-grid th, table.batch-grid td { border: 1px solid #222; padding: 2px 2px; }
            table.batch-grid th { font-weight: 700; background: #fff; }
            .group-hdr { font-size: 8.5px; font-weight: 700; }
            .sub-hdr { font-size: 7.5px; font-weight: 700; }
            .summary-row td { font-weight: 700; }
            .footer-time { margin-top: 8px; font-size: 8.5px; }
          </style>
        </head>
        <body>
          <div class="plant-top">
            <div><strong>Plant Name</strong> : ${compProfile.name}</div>
            <div><strong>Plant Address</strong> : ${compProfile.address}</div>
          </div>

          <div class="report-title">BATCH REPORT - DELIVERY</div>

          <table class="meta-table">
            <tr>
              <td style="width:27%;">
                <div><span class="meta-label">Customer Name</span> : ${b.clientName}</div>
                <div><span class="meta-label">Site Name</span> : ${b.siteName}</div>
                <div><span class="meta-label">Vehicle No.</span> : ${b.vehicleNo}</div>
                <div><span class="meta-label">Driver Name</span> : ${b.operator}</div>
                <div><span class="meta-label">Start Time</span> : ${startTimeStr}</div>
                <div><span class="meta-label">End Time</span> : ${endTimeStr}</div>
              </td>
              <td style="width:45%;">
                <div><span class="meta-label">Recipe Name</span> : ${b.mixGrade}</div>
                <div><span class="meta-label">Recipe No.</span> : ${recipeNo}</div>
                <div><span class="meta-label">Slump</span> : ${b.slumpMm}</div>
                <div><span class="meta-label">Strength</span> : </div>
                <div><span class="meta-label">Total Meter Cube</span> : ${b.batchQtyM3}</div>
                <div><span class="meta-label">Date</span> : ${formatDateDDMMYYYY(b.date)}</div>
              </td>
              <td style="width:28%;">
                <div><span class="meta-label">Order No.</span> : ${b.invoiceNo}</div>
                <div><span class="meta-label">Order Qty.</span> : ${orderQty}</div>
                <div><span class="meta-label">Ticket Qty.</span> : ${b.batchQtyM3}</div>
                <div><span class="meta-label">Left Order Qty.</span> : ${Math.max(0, Number((orderQty - b.batchQtyM3).toFixed(2)))}</div>
                <div><span class="meta-label">Ticket No.</span> : ${ticketNo}</div>
              </td>
            </tr>
          </table>

          <table class="batch-grid">
            <thead>
              <tr>
                <th rowspan="3" style="width:4.5%;">CHANNEL</th>
                <th colspan="12" class="group-hdr">Aggregate (kg)</th>
                <th colspan="8" class="group-hdr">Cement (kg)</th>
                <th colspan="5" class="group-hdr">Water (ltr/kg)</th>
                <th colspan="4" class="group-hdr">Additive (gm)</th>
              </tr>
              <tr>
                <th rowspan="2">M. NAME</th>
                <th colspan="3" class="sub-hdr">20mm</th>
                <th colspan="3" class="sub-hdr">Sand</th>
                <th colspan="3" class="sub-hdr">Sand</th>
                <th colspan="3" class="sub-hdr">10mm</th>
                <th colspan="2" class="sub-hdr">CEMENT-1</th>
                <th colspan="2" class="sub-hdr">GGBS</th>
                <th colspan="2" class="sub-hdr">CEMENT-1</th>
                <th colspan="2" class="sub-hdr">Flyash</th>
                <th colspan="3" class="sub-hdr">Water</th>
                <th colspan="2" class="sub-hdr">Ice</th>
                <th colspan="2" class="sub-hdr">Add-1</th>
                <th colspan="2" class="sub-hdr">Add-2</th>
              </tr>
              <tr>
                <th>SET</th><th>ACT</th><th>% MS</th>
                <th>SET</th><th>ACT</th><th>% MS</th>
                <th>SET</th><th>ACT</th><th>% MS</th>
                <th>SET</th><th>ACT</th><th>% MS</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th><th>ADJ.</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th>
                <th>SET</th><th>ACT</th>
              </tr>
              <tr>
                <td>RECP/M3</td>
                <td></td>
                <td>${b.unitRecipe.agg20mmKg}</td><td></td><td></td>
                <td>${b.unitRecipe.mSand1Kg}</td><td></td><td></td>
                <td>${b.unitRecipe.mSand2Kg}</td><td></td><td></td>
                <td>${b.unitRecipe.agg10mmKg}</td><td></td><td></td>
                <td>${b.unitRecipe.silo1Kg}</td><td></td>
                <td>${b.unitRecipe.silo2Kg}</td><td></td>
                <td>0</td><td></td>
                <td>0</td><td></td>
                <td>${b.unitRecipe.waterLtr}</td><td></td><td></td>
                <td>0</td><td></td>
                <td>${b.unitRecipe.add1Gm}</td><td></td>
                <td>0</td><td></td>
              </tr>
              <tr>
                <td>BATCH SIZE</td>
                <td></td>
                <td></td><td></td><td></td>
                <td></td><td></td><td></td>
                <td></td><td></td><td></td>
                <td></td><td></td><td></td>
                <td></td><td></td>
                <td></td><td></td>
                <td></td><td></td>
                <td></td><td></td>
                <td></td><td></td><td></td>
                <td></td><td></td>
                <td></td><td></td>
                <td></td><td></td>
              </tr>
            </thead>
            <tbody>
              ${dropRowsHtml}
              <tr class="summary-row">
                <td colspan="2">Set</td>
                <td>${agg20SetTotal.toFixed(2)}</td><td></td><td></td>
                <td>${sand1SetTotal.toFixed(2)}</td><td></td><td></td>
                <td>${sand2SetTotal.toFixed(2)}</td><td></td><td></td>
                <td>${agg10SetTotal.toFixed(2)}</td><td></td><td></td>
                <td>${c1SetTotal.toFixed(2)}</td><td></td>
                <td>${c2SetTotal.toFixed(2)}</td><td></td>
                <td>0.00</td><td></td>
                <td>0.00</td><td></td>
                <td>${waterSetTotal.toFixed(2)}</td><td></td><td></td>
                <td>0.00</td><td></td>
                <td>${add1SetTotal.toFixed(2)}</td><td></td>
                <td>0.00</td><td></td>
              </tr>
              <tr class="summary-row">
                <td colspan="2">Act</td>
                <td></td><td>${agg20ActTotal.toFixed(2)}</td><td></td>
                <td></td><td>${sand1ActTotal.toFixed(2)}</td><td></td>
                <td></td><td>${sand2ActTotal.toFixed(2)}</td><td></td>
                <td></td><td>${agg10ActTotal.toFixed(2)}</td><td></td>
                <td></td><td>${c1ActTotal.toFixed(2)}</td>
                <td></td><td>${c2ActTotal.toFixed(2)}</td>
                <td></td><td>0.00</td>
                <td></td><td>0.00</td>
                <td></td><td>${waterActTotal.toFixed(2)}</td><td></td>
                <td></td><td>0.00</td>
                <td></td><td>${add1ActTotal.toFixed(2)}</td>
                <td></td><td>0.00</td>
              </tr>
              <tr class="summary-row">
                <td colspan="2">Variation</td>
                <td colspan="3">${fmtVar(agg20ActTotal, agg20SetTotal)}</td>
                <td colspan="3">${fmtVar(sand1ActTotal, sand1SetTotal)}</td>
                <td colspan="3">${fmtVar(sand2ActTotal, sand2SetTotal)}</td>
                <td colspan="3">${fmtVar(agg10ActTotal, agg10SetTotal)}</td>
                <td colspan="2">${fmtVar(c1ActTotal, c1SetTotal, true)}</td>
                <td colspan="2">${fmtVar(c2ActTotal, c2SetTotal)}</td>
                <td colspan="2">0.00</td>
                <td colspan="2">0.00</td>
                <td colspan="3">${fmtVar(waterActTotal, waterSetTotal)}</td>
                <td colspan="2">0.00</td>
                <td colspan="2">${fmtVar(add1ActTotal, add1SetTotal)}</td>
                <td colspan="2">0.00</td>
              </tr>
            </tbody>
          </table>

          <div class="footer-time">${printedAt}</div>

          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
            PLANT AUTOMATION • TRANSPORTER: BILGI BUILDCON RMC • SITE: {currentSite}
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2">
            <Factory className="w-6 h-6 text-emerald-400" />
            <span>RMC Batch Report - Delivery (Linked to Billing)</span>
          </h2>
        </div>

        {/* Create Report & Mixer Capacity Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/30 transition flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-600/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Batch Report</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTempMixerCap(String(plantMixerCapacity));
              setIsMixerCapModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-cyan-400 hover:text-white bg-cyan-500/10 hover:bg-cyan-600/30 border border-cyan-500/30 transition flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/10"
            title="Configure Plant Batching Capacity"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Mixer Size: <strong>{plantMixerCapacity} m³ / batch</strong></span>
          </button>
        </div>
      </div>

      {/* Control Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search Mixer No, Indent, Invoice..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="bg-transparent text-white outline-none placeholder-slate-500 text-xs w-52"
            />
          </div>

          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent text-white outline-none cursor-pointer text-xs"
            />
          </div>

          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate('')}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 rounded-xl transition cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>All Dates</span>
            </button>
          )}
        </div>

        <div className="text-slate-400 text-right">
          Total TM Dispatches: <strong className="text-white">{filteredBatches.length}</strong>
        </div>
      </div>

      {/* Batches Table with Collapsible Drop Breakdown */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-4">Indent / Invoice</th>
                <th className="py-4 px-4">Mixer No</th>
                <th className="py-4 px-4">Grade</th>
                <th className="py-4 px-4">TM Load Qty</th>
                <th className="py-4 px-4">Drops (@ {plantMixerCapacity} m³)</th>
                <th className="py-4 px-4">Start / End Time</th>
                <th className="py-4 px-4">Cement Silo 1</th>
                <th className="py-4 px-4">Cement Silo 2</th>
                <th className="py-4 px-4">M-Sand 1 / 2</th>
                <th className="py-4 px-4">20mm / 10mm</th>
                <th className="py-4 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredBatches.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-16 text-center text-slate-500 font-sans">
                    No batch reports found for {currentSite}. Click “Create Batch Report” or generate an invoice in Billing.
                  </td>
                </tr>
              ) : (
                filteredBatches.map((b) => {
                  const isExpanded = expandedBatchId === b.id;
                  return (
                    <React.Fragment key={b.id}>
                      <tr className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-4">
                          <div className="text-emerald-400 font-bold">{b.indentNo}</div>
                          <div className="text-[10px] text-slate-400">{b.invoiceNo} • {b.date}</div>
                        </td>
                        <td className="py-4 px-4 text-amber-400 font-black">{b.vehicleNo}</td>
                        <td className="py-4 px-4 text-cyan-300 font-bold">{b.mixGrade}</td>
                        <td className="py-4 px-4 font-bold text-white text-sm">{b.batchQtyM3} m³</td>
                        <td className="py-4 px-4">
                          <button
                            type="button"
                            onClick={(e) => handleToggleDrops(e, b.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#070d1a] border border-[#1b273d] text-cyan-300 hover:text-white transition font-bold text-[11px] cursor-pointer"
                          >
                            <span>{b.totalBatchesCount} Drops</span>
                            {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                          </button>
                        </td>
                        <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
                          <div className="space-y-1 min-w-[138px]">
                            <input
                              type="text"
                              value={b.startTime}
                              onChange={(e) => handleStartTimeRowChange(b, e.target.value)}
                              placeholder="Start Time"
                              aria-label={`Start Time for ${b.indentNo}`}
                              className="w-full px-2 py-1 bg-[#070d1a] border border-[#1b273d] focus:border-cyan-500 rounded-lg text-[10px] text-cyan-200 outline-none"
                            />
                            <div
                              title="Auto-calculated (+7.5 min per m³)"
                              className="w-full px-2 py-1 bg-[#0b1322] border border-[#1b273d] rounded-lg text-[10px] text-emerald-300 font-bold"
                            >
                              {b.endTime}
                            </div>
                          </div>
                        </td>
                        <td className="py-4 px-4 text-slate-300">
                          {b.silo1ActualKg} kg <span className="text-[10px] text-slate-500">({b.silo1TargetKg})</span>
                        </td>
                        <td className="py-4 px-4 text-slate-300">
                          {b.silo2ActualKg} kg <span className="text-[10px] text-slate-500">({b.silo2TargetKg})</span>
                        </td>
                        <td className="py-4 px-4 text-slate-300">
                          {b.mSand1ActualKg} / {b.mSand2ActualKg}
                        </td>
                        <td className="py-4 px-4 text-slate-300">
                          {b.agg20mmActualKg} / {b.agg10mmActualKg}
                        </td>
                        <td className="py-4 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => handlePrintBatchDocket(b)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#121c2d] hover:bg-emerald-600 text-slate-300 hover:text-white transition font-bold text-xs cursor-pointer"
                            title="Print Batch Report - Delivery"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print Docket</span>
                          </button>
                        </td>
                      </tr>

                      {/* Drop Sub-batches detail row with 1 m3 spec block */}
                      {isExpanded && (
                        <tr className="bg-[#070d1a]">
                          <td colSpan={11} className="p-4 border-t border-[#1b273d]">
                            <div className="bg-[#0b1322] border border-[#1e2d44] rounded-2xl p-4 space-y-4">
                              <div className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl flex flex-wrap items-center justify-between text-xs font-mono gap-2">
                                <div className="flex items-center gap-2">
                                  <Layers className="w-4 h-4 text-cyan-400" />
                                  <span className="font-bold text-white uppercase">
                                    Linked Mix Design (1 m³ Standard Batching Target):
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-slate-300 text-[11px]">
                                  <span>Silo 1: <strong className="text-blue-400">{b.unitRecipe.silo1Kg} kg/m³</strong></span>
                                  <span>Silo 2: <strong className="text-purple-400">{b.unitRecipe.silo2Kg} kg/m³</strong></span>
                                  <span>M-Sand 1: <strong className="text-amber-400">{b.unitRecipe.mSand1Kg} kg/m³</strong></span>
                                  <span>M-Sand 2: <strong className="text-amber-400">{b.unitRecipe.mSand2Kg} kg/m³</strong></span>
                                  <span>20mm: <strong className="text-emerald-400">{b.unitRecipe.agg20mmKg} kg/m³</strong></span>
                                  <span>10mm: <strong className="text-emerald-400">{b.unitRecipe.agg10mmKg} kg/m³</strong></span>
                                  <span>Water: <strong className="text-cyan-400">{b.unitRecipe.waterLtr} L/m³</strong></span>
                                  <span>Admixture: <strong className="text-rose-400">{b.unitRecipe.add1Gm} gm/m³</strong></span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                                  Dropping Sequence ({b.totalBatchesCount} drops into TM {b.vehicleNo} @ {plantMixerCapacity} m³/drop) • Transporter: {b.transporterName}
                                </span>
                                <span className="text-[11px] text-slate-400">Total TM Volume: {b.batchQtyM3} m³</span>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-center text-xs">
                                {b.drops.map((d) => (
                                  <div key={d.batchIndex} className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl space-y-1">
                                    <div className="text-[10px] text-emerald-400 font-bold uppercase">Drop #{d.batchIndex}</div>
                                    <div className="text-sm font-extrabold text-white">{d.batchQtyM3} m³</div>
                                    <div className="text-[10px] text-slate-400 pt-1 border-t border-[#131d2d] space-y-0.5 text-left font-mono">
                                      <div>Silo 1: <strong className="text-blue-300">{d.silo1Kg} kg</strong></div>
                                      <div>Silo 2: <strong className="text-purple-300">{d.silo2Kg} kg</strong></div>
                                      <div>M-Sand 1: <strong className="text-amber-300">{d.mSand1Kg} kg</strong></div>
                                      <div>M-Sand 2: <strong className="text-amber-300">{d.mSand2Kg} kg</strong></div>
                                      <div>20mm: <strong className="text-emerald-300">{d.agg20mmKg} kg</strong></div>
                                      <div>10mm: <strong className="text-emerald-300">{d.agg10mmKg} kg</strong></div>
                                      <div>Water: <strong className="text-cyan-300">{d.waterLtr} L</strong></div>
                                      <div>Add-1: <strong className="text-rose-300">{d.add1Gm} gm</strong></div>
                                    </div>
                                  </div>
                                ))}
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

      {/* MODAL: CREATE BATCH REPORT */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-lg p-6 shadow-2xl relative font-mono space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1b273d]">
              <div className="flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-400" />
                <h4 className="text-sm font-bold text-white uppercase font-sans">
                  Create Batch Report ({newSiteName || currentSite})
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateBatchReport} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Site Name (Ongoing Site)</label>
                  <select
                    value={newSiteName}
                    onChange={(e) => handleSelectOngoingSite(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-emerald-300 font-bold outline-none focus:border-emerald-500"
                  >
                    {ongoingSites.map(s => (
                      <option key={s.name} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Client Name</label>
                  <input
                    type="text"
                    required
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Transit Mixer No. (TM)</label>
                  <select
                    value={newVehicleNo}
                    onChange={(e) => handleSelectTmVehicle(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-amber-300 font-bold outline-none focus:border-emerald-500"
                  >
                    {tmFleet.length === 0 ? (
                      <option value="">No TM found in Transit Mixer</option>
                    ) : (
                      tmFleet.map(tm => (
                        <option key={tm.vehicleNo} value={tm.vehicleNo}>
                          {tm.vehicleNo}{tm.capacityM3 ? ` (${tm.capacityM3} m³)` : ''}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">TM Load Qty (m³)</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    required
                    value={newVolumeM3}
                    onChange={(e) => handleVolumeModalChange(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-white font-bold outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Recipe / Grade</label>
                  <select
                    value={newMixGrade}
                    onChange={(e) => setNewMixGrade(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-cyan-300 font-bold outline-none focus:border-emerald-500"
                  >
                    {Object.keys(BILGI_QA_REV2_GGBS).map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Slump (mm)</label>
                  <input
                    type="number"
                    value={newSlumpMm}
                    onChange={(e) => setNewSlumpMm(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Order / Invoice No.</label>
                  <input
                    type="text"
                    required
                    value={newInvoiceNo}
                    onChange={(e) => setNewInvoiceNo(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Indent No.</label>
                  <input
                    type="text"
                    value={newIndentNo}
                    onChange={(e) => setNewIndentNo(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-emerald-300 outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Date</label>
                  <input
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Start Time</label>
                    <input
                      type="text"
                      value={newStartTime}
                      onChange={(e) => handleStartTimeModalChange(e.target.value)}
                      placeholder="e.g. 11:40:49 AM"
                      className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-2.5 py-2 text-cyan-200 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">End Time (+7.5m/m³)</label>
                    <input
                      type="text"
                      readOnly
                      value={newEndTime}
                      className="w-full bg-[#0b1322] border border-[#1b273d] rounded-xl px-2.5 py-2 text-emerald-300 font-bold outline-none cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/20 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Batch Report</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT PLANT MIXER CAPACITY */}
      {isMixerCapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-sm p-6 shadow-2xl relative font-mono space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1b273d]">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-cyan-400" />
                <h4 className="text-sm font-bold text-white uppercase font-sans">
                  Mixer Capacity
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsMixerCapModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMixerCap} className="space-y-4 text-xs">
              <div>
                <label className="text-slate-300 block mb-1.5 font-bold uppercase">
                  Twin-Shaft / Pan Size (m³)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.25"
                  max="4.0"
                  required
                  value={tempMixerCap}
                  onChange={(e) => setTempMixerCap(e.target.value)}
                  className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-cyan-300 font-black text-sm focus:outline-none focus:border-cyan-500 font-mono"
                  placeholder="e.g. 0.75"
                />
                <p className="text-[10px] text-slate-400 mt-1 font-sans">
                  Sub-batches into the transit mixer will automatically scale based on this mixer capacity.
                </p>
              </div>

              {/* Quick Select Buttons */}
              <div className="flex gap-2">
                {[0.5, 0.75, 1.0, 1.25].map(cap => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setTempMixerCap(String(cap))}
                    className={`flex-1 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition ${
                      parseFloat(tempMixerCap) === cap
                        ? 'bg-cyan-600 text-white border-cyan-500'
                        : 'bg-[#070d1a] text-slate-300 border-[#1b273d] hover:border-slate-500'
                    }`}
                  >
                    {cap} m³
                  </button>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => setIsMixerCapModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-cyan-600 hover:bg-cyan-500 shadow-lg shadow-cyan-600/20 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Update Mixer Size</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default RMCBatchReportPage;
