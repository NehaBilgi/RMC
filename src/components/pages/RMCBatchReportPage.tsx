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
  Plus,
  Pencil,
  Trash2,
  Sliders,
  ArrowUpRight,
  FileText,
  MapPin
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

type AdmixtureMode = 'GGBS' | 'PCE';

interface BatchMixRecipe {
  cementKg: number;
  mineralAdmixtureKg: number;
  mSandKg: number;
  agg20mmKg: number;
  agg10mmKg: number;
  waterLitres: number;
  admixtureGm: number;
}

const DEFAULT_BATCH_MIX_DESIGNS: Record<string, BatchMixRecipe> = {
  M10: {
    cementKg: 210,
    mineralAdmixtureKg: 0,
    mSandKg: 920,
    agg20mmKg: 680,
    agg10mmKg: 420,
    waterLitres: 175,
    admixtureGm: 1050
  },
  M15: {
    cementKg: 240,
    mineralAdmixtureKg: 0,
    mSandKg: 890,
    agg20mmKg: 670,
    agg10mmKg: 430,
    waterLitres: 170,
    admixtureGm: 1200
  },
  M20: {
    cementKg: 290,
    mineralAdmixtureKg: 30,
    mSandKg: 860,
    agg20mmKg: 660,
    agg10mmKg: 440,
    waterLitres: 165,
    admixtureGm: 1600
  },
  M25: {
    cementKg: 350,
    mineralAdmixtureKg: 0,
    mSandKg: 900,
    agg20mmKg: 680,
    agg10mmKg: 450,
    waterLitres: 150,
    admixtureGm: 2100
  },
  M30: {
    cementKg: 340,
    mineralAdmixtureKg: 60,
    mSandKg: 820,
    agg20mmKg: 665,
    agg10mmKg: 445,
    waterLitres: 155,
    admixtureGm: 2200
  },
  M35: {
    cementKg: 365,
    mineralAdmixtureKg: 70,
    mSandKg: 795,
    agg20mmKg: 670,
    agg10mmKg: 450,
    waterLitres: 150,
    admixtureGm: 2500
  },
  M40: {
    cementKg: 390,
    mineralAdmixtureKg: 80,
    mSandKg: 770,
    agg20mmKg: 675,
    agg10mmKg: 455,
    waterLitres: 148,
    admixtureGm: 2800
  },
  M45: {
    cementKg: 410,
    mineralAdmixtureKg: 90,
    mSandKg: 745,
    agg20mmKg: 680,
    agg10mmKg: 460,
    waterLitres: 145,
    admixtureGm: 3100
  },
  M50: {
    cementKg: 430,
    mineralAdmixtureKg: 100,
    mSandKg: 720,
    agg20mmKg: 685,
    agg10mmKg: 465,
    waterLitres: 142,
    admixtureGm: 3400
  }
};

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

interface RealisticDropRow {
  batchSize: string;
  a20Set: number;
  a20Act: number;
  ms20: string;
  s1Set: number;
  s1Act: number;
  msS1: string;
  s2Set: number;
  s2Act: number;
  msS2: string;
  a10Set: number;
  a10Act: number;
  ms10: string;
  c1Set: number;
  c1Act: number;
  c2Set: number;
  c2Act: number;
  wSet: number;
  wAct: number;
  adj: number;
  add1Set: number;
  add1Act: number;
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
  locations?: string[];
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
  siteLocation?: string;
  clientName: string;
  vehicleNo: string;
  mixGrade: string;
  volumeM3: number;
  totalOrderQtyM3?: number;
  slumpMm?: number;
  startTime?: string;
  endTime?: string;
}

interface BatchRecord {
  id: string;
  sourceId: string;
  indentNo: string;
  invoiceNo: string;
  date: string;
  siteName: string;
  siteLocation: string;
  clientName: string;
  transporterName: string;
  plantModel: string;
  mixGrade: string;
  vehicleNo: string;
  batchQtyM3: number;
  totalOrderQtyM3: number;
  mixerCapacityM3: number;
  totalBatchesCount: number;
  admixtureMode: AdmixtureMode;
  unitRecipe: UnitRecipePerM3;
  drops: SubBatchDrop[];
  realisticRows: RealisticDropRow[];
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

interface RMCBatchReportPageProps {
  onNavigateToBilling?: (invoiceData?: any) => void;
}

const MANUAL_REPORTS_PREFIX = 'concrete360_manual_batch_reports_';
const MANUAL_REPORTS_BACKUP_PREFIX = 'concrete360_manual_batch_reports_backup_';
const GLOBAL_BATCH_MIX_DESIGNS_KEY = 'concrete360_rmc_batch_mix_designs_GLOBAL';
const GLOBAL_MIXER_CAP_KEY = 'concrete360_plant_mixer_cap_GLOBAL';

// Seeded PRNG (FNV-1a hash + Mulberry32) so every batch report gets unique, realistic plant variations
const hashReportSeed = (seedText: string): number => {
  let h = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const createSeededRng = (seedText: string) => {
  let state = hashReportSeed(seedText) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const buildRealisticDropRows = (
  seedKey: string,
  drops: SubBatchDrop[],
  unitRecipe: UnitRecipePerM3
): RealisticDropRow[] => {
  const rng = createSeededRng(seedKey);
  const randInt = (min: number, max: number) =>
    Math.floor(rng() * (max - min + 1)) + min;

  // Report-level moisture & water-adjustment profile (varies realistically per ticket/day)
  const ms20Val = [0.5, 1.0, 1.0, 1.5, 2.0][randInt(0, 4)].toFixed(1);
  const msSand1Val = [0.0, 1.0, 1.5, 2.0, 2.5][randInt(0, 4)].toFixed(1);
  const msSand2Val = [0.0, 0.5, 1.0, 1.5, 2.0][randInt(0, 4)].toFixed(1);
  const ms10Val = [0.0, 0.5, 1.0][randInt(0, 2)].toFixed(1);

  const initialWaterAdj = [0, 0, 5, 10][randInt(0, 3)];
  const steadyWaterAdj = [0, 5, 5, 10, 15][randInt(0, 4)];
  const adjSwitchDrop = randInt(1, 3);

  // Subtle report-level load-cell bias so different reports don't share identical averages
  const agg20Bias = randInt(-3, 4);
  const sand1Bias = randInt(-2, 2);
  const sand2Bias = randInt(-2, 2);
  const agg10Bias = randInt(-2, 2);

  // Positive screw-conveyor pulse pool for Cement-1 & GGBS (0 to +3 kg)
  const cementPulsePool = [0, 0, 1, 1, 2, 2, 3];
  const ggbsPulsePool = [0, 0, 1, 1, 2];

  return drops.map((d, i) => {
    const scale = Math.max(0.25, d.batchQtyM3 / 0.75);

    const a20Set = Math.round(unitRecipe.agg20mmKg * d.batchQtyM3);
    const a20Delta = Math.round((randInt(-14, 16) + agg20Bias) * scale);
    const a20Act = a20Set > 0 ? Math.max(0, a20Set + a20Delta) : 0;

    const s1Set = Math.round(unitRecipe.mSand1Kg * d.batchQtyM3);
    const s1Delta = Math.round((randInt(-7, 8) + sand1Bias) * scale);
    const s1Act = s1Set > 0 ? Math.max(0, s1Set + s1Delta) : 0;

    const s2Set = Math.round(unitRecipe.mSand2Kg * d.batchQtyM3);
    const s2Delta = Math.round((randInt(-7, 8) + sand2Bias) * scale);
    const s2Act = s2Set > 0 ? Math.max(0, s2Set + s2Delta) : 0;

    const a10Set = Math.round(unitRecipe.agg10mmKg * d.batchQtyM3);
    const a10Delta = Math.round((randInt(-8, 9) + agg10Bias) * scale);
    const a10Act = a10Set > 0 ? Math.max(0, a10Set + a10Delta) : 0;

    // Cement & GGBS always pulse in + (0 to +3 kg per drop)
    const c1Set = Math.round(unitRecipe.silo1Kg * d.batchQtyM3);
    const c1Pulse = c1Set > 0 ? cementPulsePool[randInt(0, cementPulsePool.length - 1)] : 0;
    const c1Act = c1Set > 0 ? c1Set + c1Pulse : 0;

    const c2Set = Math.round(unitRecipe.silo2Kg * d.batchQtyM3);
    const c2Pulse = c2Set > 0 ? ggbsPulsePool[randInt(0, ggbsPulsePool.length - 1)] : 0;
    const c2Act = c2Set > 0 ? c2Set + c2Pulse : 0;

    // Water flow-meter variation (±3 L) & operator water trim (ADJ.)
    const wSet = Math.round(unitRecipe.waterLtr * d.batchQtyM3);
    const wDelta = wSet > 0 ? randInt(-3, 3) : 0;
    const wAct = wSet > 0 ? Math.max(0, wSet + wDelta) : 0;
    const adj = i < adjSwitchDrop ? initialWaterAdj : steadyWaterAdj;

    // Chemical admixture dosing variation (±65 gm scaled to batch size)
    const add1Set = Math.round(unitRecipe.add1Gm * d.batchQtyM3);
    const add1Delta = add1Set > 0 ? Math.round(randInt(-65, 68) * scale) : 0;
    const add1Act = add1Set > 0 ? Math.max(0, add1Set + add1Delta) : 0;

    return {
      batchSize: d.batchQtyM3.toFixed(2),
      a20Set,
      a20Act,
      ms20: ms20Val,
      s1Set,
      s1Act,
      msS1: msSand1Val,
      s2Set,
      s2Act,
      msS2: msSand2Val,
      a10Set,
      a10Act,
      ms10: ms10Val,
      c1Set,
      c1Act,
      c2Set,
      c2Act,
      wSet,
      wAct,
      adj,
      add1Set,
      add1Act
    };
  });
};

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BASVARAJ';
  let clean = String(name).trim();
  if (clean.includes('(')) clean = clean.split('(')[0].trim();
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

const resolveSiteLocationsList = (
  siteKey: string,
  clientName?: string,
  fallbackLoc?: string
): string[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const collected: string[] = [];
  const addLoc = (val: any) => {
    const s = String(val || '').trim();
    if (!s) return;
    if (!collected.some((existing) => existing.toLowerCase() === s.toLowerCase())) {
      collected.push(s);
    }
  };

  if (fallbackLoc) addLoc(fallbackLoc);

  try {
    const regRaw = localStorage.getItem('concrete360_site_locations_registry');
    if (regRaw) {
      const regMap = JSON.parse(regRaw) || {};
      if (Array.isArray(regMap[cleanSite])) {
        regMap[cleanSite].forEach(addLoc);
      }
    }
  } catch {}

  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      const parsedActive = JSON.parse(activeRaw);
      if (extractCleanSiteName(parsedActive?.name || parsedActive?.id) === cleanSite) {
        parseLocationsList(parsedActive?.location, parsedActive?.locations).forEach(addLoc);
      }
    }
  } catch {}

  try {
    const ongoingRaw =
      localStorage.getItem('concrete360_ongoing_sites') ||
      localStorage.getItem('concrete360_sites');
    if (ongoingRaw) {
      const list = JSON.parse(ongoingRaw);
      if (Array.isArray(list)) {
        const clientUpper = String(clientName || '').trim().toUpperCase();
        list.forEach((s: any) => {
          const sKey = extractCleanSiteName(s?.name || s?.siteName || s?.id);
          const sClient = String(s?.clientName || '').trim().toUpperCase();
          if (sKey === cleanSite || (clientUpper && sClient === clientUpper)) {
            parseLocationsList(s?.location, s?.locations).forEach(addLoc);
          }
        });
      }
    }
  } catch {}

  return collected;
};

const saveManualBatchReports = (siteKey: string, list: ManualBatchInput[]) => {
  const cleanKey = extractCleanSiteName(siteKey);
  const serialized = JSON.stringify(list);
  localStorage.setItem(`${MANUAL_REPORTS_PREFIX}${cleanKey}`, serialized);
  localStorage.setItem(`${MANUAL_REPORTS_BACKUP_PREFIX}${cleanKey}`, serialized);
};

const readManualBatchReports = (siteKey: string): ManualBatchInput[] => {
  const cleanKey = extractCleanSiteName(siteKey);
  const primaryRaw = localStorage.getItem(`${MANUAL_REPORTS_PREFIX}${cleanKey}`);
  const backupRaw = localStorage.getItem(`${MANUAL_REPORTS_BACKUP_PREFIX}${cleanKey}`);

  let primary: ManualBatchInput[] = [];
  let backup: ManualBatchInput[] = [];

  try {
    if (primaryRaw) primary = JSON.parse(primaryRaw) || [];
  } catch {}
  try {
    if (backupRaw) backup = JSON.parse(backupRaw) || [];
  } catch {}

  if (!Array.isArray(primary)) primary = [];
  if (!Array.isArray(backup)) backup = [];

  if (backup.length > primary.length) {
    const mergedMap = new Map<string, ManualBatchInput>();
    [...primary, ...backup].forEach((item) => {
      if (item?.id) mergedMap.set(String(item.id), item);
    });
    const restored = Array.from(mergedMap.values());
    localStorage.setItem(`${MANUAL_REPORTS_PREFIX}${cleanKey}`, JSON.stringify(restored));
    return restored;
  }

  return primary;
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
  const durationMs = safeVol * 2.5 * 60 * 1000;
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

  const addSite = (rawName: any, rawClient?: any, rawLoc?: any, rawLocs?: any) => {
    const cleanName = extractCleanSiteName(String(rawName || ''));
    if (!cleanName) return;
    const existing = map.get(cleanName);
    const cleanClient = String(rawClient || existing?.clientName || cleanName).trim().toUpperCase();
    const locs = resolveSiteLocationsList(cleanName, cleanClient, rawLoc || existing?.location);
    parseLocationsList(rawLoc, rawLocs).forEach((l) => {
      if (!locs.some((x) => x.toLowerCase() === l.toLowerCase())) locs.push(l);
    });
    map.set(cleanName, {
      name: cleanName,
      clientName: cleanClient,
      location: locs[0] || rawLoc || existing?.location,
      locations: locs
    });
  };

  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      try {
        const p = JSON.parse(activeRaw);
        addSite(p.name || p.siteName || p.id, p.clientName || p.client || p.name, p.location, p.locations);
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
            addSite(
              s.name || s.siteName || s.title || s.id,
              s.clientName || s.client || s.customerName,
              s.location,
              s.locations
            );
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

const loadGlobalMixerCap = (fallbackSiteKey?: string): number => {
  try {
    const globalRaw = localStorage.getItem(GLOBAL_MIXER_CAP_KEY);
    if (globalRaw) {
      const val = parseFloat(globalRaw);
      if (!Number.isNaN(val) && val > 0) return val;
    }
    if (fallbackSiteKey) {
      const siteRaw = localStorage.getItem(`concrete360_plant_mixer_cap_${extractCleanSiteName(fallbackSiteKey)}`);
      if (siteRaw) {
        const val = parseFloat(siteRaw);
        if (!Number.isNaN(val) && val > 0) {
          localStorage.setItem(GLOBAL_MIXER_CAP_KEY, String(val));
          return val;
        }
      }
    }
  } catch {}
  return 0.75;
};

const loadOwnMixDesigns = (siteKey?: string): Record<string, BatchMixRecipe> => {
  const merged: Record<string, BatchMixRecipe> = Object.fromEntries(
    Object.entries(DEFAULT_BATCH_MIX_DESIGNS).map(([grade, rec]) => [grade, { ...rec }])
  );

  const applyMap = (raw: string | null) => {
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        Object.keys(parsed).forEach((g) => {
          const upperGrade = g.toUpperCase();
          const item = parsed[g];
          if (item && typeof item === 'object') {
            merged[upperGrade] = {
              cementKg: pickDefinedNumber(item.cementKg) ?? merged[upperGrade]?.cementKg ?? 300,
              mineralAdmixtureKg:
                pickDefinedNumber(item.mineralAdmixtureKg) ?? merged[upperGrade]?.mineralAdmixtureKg ?? 0,
              mSandKg: pickDefinedNumber(item.mSandKg) ?? merged[upperGrade]?.mSandKg ?? 850,
              agg20mmKg: pickDefinedNumber(item.agg20mmKg) ?? merged[upperGrade]?.agg20mmKg ?? 670,
              agg10mmKg: pickDefinedNumber(item.agg10mmKg) ?? merged[upperGrade]?.agg10mmKg ?? 440,
              waterLitres: pickDefinedNumber(item.waterLitres) ?? merged[upperGrade]?.waterLitres ?? 160,
              admixtureGm: pickDefinedNumber(item.admixtureGm) ?? merged[upperGrade]?.admixtureGm ?? 1800
            };
          }
        });
        return true;
      }
    } catch {}
    return false;
  };

  try {
    const hasGlobal = applyMap(localStorage.getItem(GLOBAL_BATCH_MIX_DESIGNS_KEY));
    if (!hasGlobal && siteKey) {
      const hasSite = applyMap(
        localStorage.getItem(`concrete360_rmc_batch_mix_designs_${extractCleanSiteName(siteKey)}`)
      );
      if (hasSite) {
        localStorage.setItem(GLOBAL_BATCH_MIX_DESIGNS_KEY, JSON.stringify(merged));
      }
    }
  } catch {}

  return merged;
};

const getSavedOrderQtyForSite = (siteKey: string, fallbackLoadVol = 8): number => {
  try {
    const raw = localStorage.getItem(`concrete360_batch_order_qty_${siteKey}`);
    if (raw) {
      const num = Number(raw);
      if (!Number.isNaN(num) && num > 0) return num;
    }

    const measurementsRaw = localStorage.getItem(`concrete360_advanced_measurements_${siteKey}`);
    if (measurementsRaw) {
      const items = JSON.parse(measurementsRaw);
      if (Array.isArray(items) && items.length > 0) {
        const netSum = items.reduce((sum: number, it: any) => sum + (Number(it.volumeM3) || 0), 0);
        if (netSum > 0) return Number(netSum.toFixed(2));
      }
    }
  } catch {}
  return Math.max(fallbackLoadVol, 50);
};

const getCreatedVolumeForSite = (siteKey: string, excludeSourceId?: string | null): number => {
  try {
    const list: ManualBatchInput[] = readManualBatchReports(siteKey);
    if (!Array.isArray(list)) return 0;
    const sum = list.reduce((acc, item) => {
      if (excludeSourceId && String(item.id) === String(excludeSourceId)) return acc;
      return acc + (Number(item.volumeM3) || 0);
    }, 0);
    return Number(sum.toFixed(2));
  } catch {}
  return 0;
};

const getMovedBatchIdsForSite = (siteKey: string): Set<string> => {
  const moved = new Set<string>();
  try {
    const movedRaw = localStorage.getItem(`concrete360_moved_batch_bills_${siteKey}`);
    if (movedRaw) {
      const arr = JSON.parse(movedRaw);
      if (Array.isArray(arr)) {
        arr.forEach((id: any) => {
          if (id) moved.add(String(id));
        });
      }
    }

    const invRaw = localStorage.getItem(`concrete360_site_invoices_${siteKey}`);
    if (invRaw) {
      const invs = JSON.parse(invRaw);
      if (Array.isArray(invs)) {
        invs.forEach((inv: any) => {
          if (inv?.sourceBatchId) moved.add(String(inv.sourceBatchId));
          if (typeof inv?.id === 'string' && inv.id.startsWith('INV-BATCH-')) {
            moved.add(inv.id.replace('INV-BATCH-', ''));
          }
        });
      }
    }
  } catch {}
  return moved;
};

const markBatchesAsMovedToBill = (siteKey: string, sourceIds: string[]) => {
  try {
    const current = getMovedBatchIdsForSite(siteKey);
    sourceIds.forEach(id => {
      if (id) current.add(String(id));
    });
    localStorage.setItem(`concrete360_moved_batch_bills_${siteKey}`, JSON.stringify(Array.from(current)));
  } catch {}
};

const getRateForGrade = (gradeStr: string): number => {
  const code = (gradeStr || 'M25').substring(0, 3).toUpperCase();
  const gradeRates: Record<string, number> = {
    M10: 3600,
    M15: 3900,
    M20: 4200,
    M25: 4500,
    M30: 4800,
    M35: 5200,
    M40: 5600,
    M45: 6000,
    M50: 6500
  };

  try {
    const keys = ['concrete360_material_categories', 'pave_material_categories', 'concrete360_mix_designs'];
    for (const k of keys) {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const found = parsed.find((m: any) =>
            String(m.grade || m.name || m.code || '').toUpperCase().includes(code)
          );
          const r = Number(found?.rate || found?.unitRate || found?.price);
          if (!Number.isNaN(r) && r > 0) return r;
        }
      }
    }
  } catch {}

  return gradeRates[code] || 4500;
};

export const RMCBatchReportPage: React.FC<RMCBatchReportPageProps> = ({ onNavigateToBilling }) => {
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
  const [ownMixDesigns, setOwnMixDesigns] = useState<Record<string, BatchMixRecipe>>(() =>
    loadOwnMixDesigns(getActiveSite())
  );
  const [movedBatchIds, setMovedBatchIds] = useState<Set<string>>(() =>
    getMovedBatchIdsForSite(getActiveSite())
  );

  const [isMixModalOpen, setIsMixModalOpen] = useState(false);
  const [editingMixGrade, setEditingMixGrade] = useState<string>('M25');
  const [mixDraft, setMixDraft] = useState<BatchMixRecipe>(() => ({
    ...loadOwnMixDesigns(getActiveSite())['M25']
  }));

  const [plantMixerCapacity, setPlantMixerCapacity] = useState<number>(() =>
    loadGlobalMixerCap(getActiveSite())
  );

  const [isMixerCapModalOpen, setIsMixerCapModalOpen] = useState(false);
  const [tempMixerCap, setTempMixerCap] = useState<string>(String(plantMixerCapacity));
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const initialTiming = getDefaultTimingForIndex(0, loadTransitMixersFromStorage()[0]?.capacityM3 || 8);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingBatch, setEditingBatch] = useState<{ sourceId: string; siteKey: string } | null>(null);
  const [newSiteName, setNewSiteName] = useState<string>(getActiveSite());
  const [newSiteLocation, setNewSiteLocation] = useState<string>(() =>
    resolveSiteLocationsList(getActiveSite())[0] || ''
  );
  const [newClientName, setNewClientName] = useState<string>(getActiveSite());
  const [newVehicleNo, setNewVehicleNo] = useState<string>(() => loadTransitMixersFromStorage()[0]?.vehicleNo || '');
  const [newMixGrade, setNewMixGrade] = useState('M25');
  const [newVolumeM3, setNewVolumeM3] = useState<string>(() => String(loadTransitMixersFromStorage()[0]?.capacityM3 || 8));
  const [newTotalOrderQtyM3, setNewTotalOrderQtyM3] = useState<string>(() =>
    String(getSavedOrderQtyForSite(getActiveSite(), loadTransitMixersFromStorage()[0]?.capacityM3 || 8))
  );
  const [newInvoiceNo, setNewInvoiceNo] = useState('');
  const [newIndentNo, setNewIndentNo] = useState('');
  const [newDate, setNewDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [newSlumpMm, setNewSlumpMm] = useState('120');
  const [newStartTime, setNewStartTime] = useState(initialTiming.startTime);
  const [newEndTime, setNewEndTime] = useState(initialTiming.endTime);

  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [movingBatchId, setMovingBatchId] = useState<string | null>(null);

  const modalLocationOptions = useMemo(() => {
    const cleanSite = extractCleanSiteName(newSiteName || currentSite);
    return resolveSiteLocationsList(cleanSite, newClientName, newSiteLocation);
  }, [newSiteName, newClientName, newSiteLocation, currentSite, ongoingSites]);

  const getOwnMixRecipe = (mixMap: Record<string, BatchMixRecipe>, gradeStr: string) => {
    const gradeKey = (gradeStr || 'M25').substring(0, 3).toUpperCase();
    const fallback = mixMap[gradeKey] || mixMap['M25'] || DEFAULT_BATCH_MIX_DESIGNS['M25'];

    return {
      cement: fallback.cementKg,
      admix: fallback.mineralAdmixtureKg,
      water: fallback.waterLitres,
      mSand: fallback.mSandKg,
      agg20: fallback.agg20mmKg,
      agg10: fallback.agg10mmKg,
      admixtureGm: fallback.admixtureGm
    };
  };

  const openMixDesignModal = (gradeToSelect?: string) => {
    const currentMap = loadOwnMixDesigns(currentSite);
    setOwnMixDesigns(currentMap);
    const targetGrade = (gradeToSelect || newMixGrade || 'M25').toUpperCase();
    const resolvedGrade = currentMap[targetGrade] ? targetGrade : 'M25';
    setEditingMixGrade(resolvedGrade);
    setMixDraft({ ...currentMap[resolvedGrade] });
    setIsMixModalOpen(true);
  };

  const handleSelectMixGradeInModal = (grade: string) => {
    const upper = grade.toUpperCase();
    setEditingMixGrade(upper);
    setMixDraft({
      ...(ownMixDesigns[upper] || DEFAULT_BATCH_MIX_DESIGNS[upper] || DEFAULT_BATCH_MIX_DESIGNS['M25'])
    });
  };

  const handleSaveOwnMixDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSite = extractCleanSiteName(currentSite);
    const cleanGrade = editingMixGrade.trim().toUpperCase();
    const savedRecipe: BatchMixRecipe = {
      cementKg: Math.max(0, Number(mixDraft.cementKg) || 0),
      mineralAdmixtureKg: Math.max(0, Number(mixDraft.mineralAdmixtureKg) || 0),
      mSandKg: Math.max(0, Number(mixDraft.mSandKg) || 0),
      agg20mmKg: Math.max(0, Number(mixDraft.agg20mmKg) || 0),
      agg10mmKg: Math.max(0, Number(mixDraft.agg10mmKg) || 0),
      waterLitres: Math.max(0, Number(mixDraft.waterLitres) || 0),
      admixtureGm: Math.max(0, Number(mixDraft.admixtureGm) || 0)
    };
    const updatedMap: Record<string, BatchMixRecipe> = {
      ...ownMixDesigns,
      [cleanGrade]: savedRecipe
    };

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(GLOBAL_BATCH_MIX_DESIGNS_KEY, JSON.stringify(updatedMap));
        localStorage.setItem(`concrete360_rmc_batch_mix_designs_${cleanSite}`, JSON.stringify(updatedMap));
      } catch {}
    });

    setOwnMixDesigns(updatedMap);
    setIsMixModalOpen(false);
    loadBatchReports(plantMixerCapacity, updatedMap, cleanSite);

    if (supabase) {
      try {
        await (supabase as any).from('batch_mix_designs').upsert(
          {
            id: `GLOBAL_${cleanGrade}`,
            site_name: 'GLOBAL',
            grade: cleanGrade,
            cement_kg: savedRecipe.cementKg,
            mineral_admixture_kg: savedRecipe.mineralAdmixtureKg,
            m_sand_kg: savedRecipe.mSandKg,
            agg_20mm_kg: savedRecipe.agg20mmKg,
            agg_10mm_kg: savedRecipe.agg10mmKg,
            water_litres: savedRecipe.waterLitres,
            admixture_gm: savedRecipe.admixtureGm,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );
        await cloudStorage.pullFromCloud();
      } catch {}
    }
  };

  const loadBatchReports = (
    overrideCap?: number,
    overrideMixMap?: Record<string, BatchMixRecipe>,
    overrideSiteKey?: string
  ) => {
    const siteKey = overrideSiteKey ? extractCleanSiteName(overrideSiteKey) : getActiveSite();
    setCurrentSite(siteKey);
    const sitesList = loadOngoingSitesFromStorage(siteKey);
    setOngoingSites(sitesList);
    const fleetList = loadTransitMixersFromStorage();
    setTmFleet(fleetList);
    const mixMap = overrideMixMap || loadOwnMixDesigns(siteKey);
    setOwnMixDesigns(mixMap);
    setMovedBatchIds(getMovedBatchIdsForSite(siteKey));

    const activeCap = overrideCap !== undefined ? overrideCap : loadGlobalMixerCap(siteKey);
    if (activeCap !== plantMixerCapacity) {
      setPlantMixerCapacity(activeCap);
    }

    try {
      const manualReports = readManualBatchReports(siteKey);
      const sources = Array.isArray(manualReports) ? manualReports : [];

      let savedTimings: Record<string, BatchTiming> = {};
      try {
        const timingsRaw = localStorage.getItem(`concrete360_batch_timings_${siteKey}`);
        if (timingsRaw) savedTimings = JSON.parse(timingsRaw) || {};
      } catch {}

      const activeAdmixtureMode: AdmixtureMode = 'GGBS';

      const generatedBatches: BatchRecord[] = sources.map((inv: any, idx: number) => {
        const gradeKey = (inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
        const recipe = getOwnMixRecipe(mixMap, gradeKey);
        const totalLoadVol = Number(inv.volumeM3) || 5.0;
        const resolvedOrderQty =
          pickDefinedNumber(inv.totalOrderQtyM3, inv.total_order_qty_m3, inv.orderQtyM3) ??
          getSavedOrderQtyForSite(siteKey, totalLoadVol);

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

        const invoiceNo = inv.invoiceNo || `INV-2026-${100 + idx}`;
        const indentNo = inv.indentNo || `IND-${siteKey.slice(0, 3)}-${1001 + idx}`;
        const sourceId = String(inv.id || `IDX-${idx}`);
        const uniqueRowId = `ROW-${siteKey}-${sourceId}-${invoiceNo}-${idx}`;
        const vehicleNo = inv.vehicleNo || fleetList[0]?.vehicleNo || 'KA28AC3087';
        const batchDate = inv.date || new Date().toISOString().split('T')[0];

        // Generate per-report realistic load-cell values with positive cement pulse variations
        const reportSeed = `${siteKey}|${sourceId}|${invoiceNo}|${indentNo}|${batchDate}|${vehicleNo}|${totalLoadVol}|${gradeKey}`;
        const realisticRows = buildRealisticDropRows(reportSeed, drops, unitRecipe);

        const sumCol = (fn: (r: RealisticDropRow) => number) =>
          realisticRows.reduce((acc, r) => acc + fn(r), 0);

        const s1Target = sumCol(r => r.c1Set);
        const s1Actual = sumCol(r => r.c1Act);
        const s2Target = sumCol(r => r.c2Set);
        const s2Actual = sumCol(r => r.c2Act);
        const sand1Target = sumCol(r => r.s1Set);
        const sand1Actual = sumCol(r => r.s1Act);
        const sand2Target = sumCol(r => r.s2Set);
        const sand2Actual = sumCol(r => r.s2Act);
        const a20Target = sumCol(r => r.a20Set);
        const a20Actual = sumCol(r => r.a20Act);
        const a10Target = sumCol(r => r.a10Set);
        const a10Actual = sumCol(r => r.a10Act);
        const waterTarget = sumCol(r => r.wSet);
        const waterActual = sumCol(r => r.wAct);
        const add1Target = sumCol(r => r.add1Set);
        const add1Actual = sumCol(r => r.add1Act);

        const timingKey = String(inv.id || invoiceNo);
        const fallbackTiming = getDefaultTimingForIndex(idx, totalLoadVol);
        const storedTiming = savedTimings[timingKey] || savedTimings[uniqueRowId];
        const resolvedStart = storedTiming?.startTime ?? inv.startTime ?? fallbackTiming.startTime;
        const resolvedEnd =
          computeEndTimeFromStart(resolvedStart, totalLoadVol, batchDate) ||
          storedTiming?.endTime ||
          inv.endTime ||
          fallbackTiming.endTime;

        const resolvedSite = extractCleanSiteName(inv.siteName || siteKey);
        const matchedSiteObj = sitesList.find(s => s.name === resolvedSite);
        const resolvedLoc =
          String(inv.siteLocation || '').trim() ||
          resolveSiteLocationsList(resolvedSite, inv.clientName || matchedSiteObj?.clientName)[0] ||
          matchedSiteObj?.location ||
          '';

        return {
          id: uniqueRowId,
          sourceId,
          indentNo,
          invoiceNo,
          date: batchDate,
          siteName: resolvedSite,
          siteLocation: resolvedLoc,
          clientName: inv.clientName || matchedSiteObj?.clientName || resolvedSite,
          transporterName: 'BILGI BUILDCON RMC',
          plantModel: 'CONMAT BATCHING PLANT (0.75 m³)',
          mixGrade: inv.mixGrade || 'M25',
          vehicleNo,
          batchQtyM3: totalLoadVol,
          totalOrderQtyM3: resolvedOrderQty,
          mixerCapacityM3: activeCap,
          totalBatchesCount: drops.length,
          admixtureMode: activeAdmixtureMode,
          unitRecipe,
          drops,
          realisticRows,
          silo1TargetKg: s1Target,
          silo1ActualKg: s1Actual,
          silo2TargetKg: s2Target,
          silo2ActualKg: s2Actual,
          mSand1TargetKg: sand1Target,
          mSand1ActualKg: sand1Actual,
          mSand2TargetKg: sand2Target,
          mSand2ActualKg: sand2Actual,
          agg20mmTargetKg: a20Target,
          agg20mmActualKg: a20Actual,
          agg10mmTargetKg: a10Target,
          agg10mmActualKg: a10Actual,
          waterTargetLtr: waterTarget,
          waterActualLtr: waterActual,
          add1TargetGm: add1Target,
          add1ActualGm: add1Actual,
          slumpMm: Number(inv.slumpMm) || 120,
          operator: 'adminbilgi',
          startTime: resolvedStart,
          endTime: resolvedEnd
        };
      });

      setBatches(generatedBatches);
    } catch {}
  };

  const handleOpenCreateModal = () => {
    const sitesList = loadOngoingSitesFromStorage(currentSite);
    const fleetList = loadTransitMixersFromStorage();
    setOngoingSites(sitesList);
    setTmFleet(fleetList);

    const activeSiteObj = sitesList.find(s => s.name === currentSite) || sitesList[0];
    const targetSite = activeSiteObj?.name || currentSite;
    const resolvedClient = activeSiteObj?.clientName || targetSite;
    const siteLocs = resolveSiteLocationsList(targetSite, resolvedClient, activeSiteObj?.location);
    const firstTm = fleetList[0];
    const initialVol = firstTm?.capacityM3 || 8;
    const initialOrderQty = getSavedOrderQtyForSite(targetSite, initialVol);
    const dateVal = new Date().toISOString().split('T')[0];
    const timing = getDefaultTimingForIndex(0, initialVol);

    setEditingBatch(null);
    setNewSiteName(targetSite);
    setNewSiteLocation(siteLocs[0] || '');
    setNewClientName(resolvedClient);
    setNewVehicleNo(firstTm?.vehicleNo || '');
    setNewMixGrade('M25');
    setNewVolumeM3(String(initialVol));
    setNewTotalOrderQtyM3(String(initialOrderQty));
    setNewInvoiceNo(`INV-2026-${Math.floor(100 + Math.random() * 899)}`);
    setNewIndentNo(`IND-${targetSite.slice(0, 3)}-${1001 + batches.length}`);
    setNewDate(dateVal);
    setNewSlumpMm('120');
    setNewStartTime(timing.startTime);
    setNewEndTime(computeEndTimeFromStart(timing.startTime, initialVol, dateVal) || timing.endTime);
    setIsCreateModalOpen(true);
  };

  const handleEditBatchReport = (b: BatchRecord) => {
    const sitesList = loadOngoingSitesFromStorage(b.siteName || currentSite);
    const fleetList = loadTransitMixersFromStorage();
    setOngoingSites(sitesList);
    setTmFleet(fleetList);

    const cleanSite = extractCleanSiteName(b.siteName || currentSite);
    const siteLocs = resolveSiteLocationsList(cleanSite, b.clientName, b.siteLocation);
    const endVal = computeEndTimeFromStart(b.startTime, b.batchQtyM3, b.date) || b.endTime;

    setEditingBatch({ sourceId: b.sourceId, siteKey: cleanSite });
    setNewSiteName(cleanSite);
    setNewSiteLocation(b.siteLocation || siteLocs[0] || '');
    setNewClientName(b.clientName);
    setNewVehicleNo(b.vehicleNo);
    setNewMixGrade(b.mixGrade);
    setNewVolumeM3(String(b.batchQtyM3));
    setNewTotalOrderQtyM3(String(b.totalOrderQtyM3 ?? getSavedOrderQtyForSite(cleanSite, b.batchQtyM3)));
    setNewInvoiceNo(b.invoiceNo);
    setNewIndentNo(b.indentNo);
    setNewDate(b.date);
    setNewSlumpMm(String(b.slumpMm));
    setNewStartTime(b.startTime);
    setNewEndTime(endVal);
    setIsCreateModalOpen(true);
  };

  const handleDeleteBatchReport = async (b: BatchRecord) => {
    if (!window.confirm(`Delete batch report ${b.indentNo} (${b.invoiceNo})?`)) return;

    const targetSiteKey = extractCleanSiteName(b.siteName || currentSite);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        const existing: ManualBatchInput[] = readManualBatchReports(targetSiteKey);
        const updated = existing.filter(item => {
          const matchesId = item.id && String(item.id) === b.sourceId;
          const matchesInvoice = item.invoiceNo === b.invoiceNo && item.date === b.date;
          return !(matchesId || matchesInvoice);
        });
        saveManualBatchReports(targetSiteKey, updated);

        const timingKey = `concrete360_batch_timings_${targetSiteKey}`;
        const timingsRaw = localStorage.getItem(timingKey);
        if (timingsRaw) {
          const timings: Record<string, BatchTiming> = JSON.parse(timingsRaw) || {};
          delete timings[b.sourceId];
          delete timings[b.invoiceNo];
          delete timings[b.id];
          localStorage.setItem(timingKey, JSON.stringify(timings));
        }
      } catch {}
    });

    if (expandedBatchId === b.id) {
      setExpandedBatchId(null);
    }
    loadBatchReports(undefined, undefined, targetSiteKey);

    if (supabase && b.sourceId) {
      try {
        await (supabase as any).from('batch_reports').delete().eq('id', b.sourceId);
        await cloudStorage.pullFromCloud();
      } catch {}
    }
  };

  const buildInvoiceFromBatch = (b: BatchRecord) => {
    const targetSiteKey = extractCleanSiteName(b.siteName || currentSite);
    const unitRate = getRateForGrade(b.mixGrade);
    const concreteSubtotal = Number((b.batchQtyM3 * unitRate).toFixed(2));
    const gstAmount = Number((concreteSubtotal * 0.18).toFixed(2));
    const grandTotal = Math.round(concreteSubtotal + gstAmount);
    const resolvedLoc =
      b.siteLocation ||
      resolveSiteLocationsList(targetSiteKey, b.clientName)[0] ||
      'Vijayapura';

    return {
      id: `INV-BATCH-${b.sourceId}`,
      invoiceNo: b.invoiceNo || `INV-2026-${Math.floor(100 + Math.random() * 899)}`,
      indentNo: b.indentNo,
      clientName: b.clientName || targetSiteKey,
      clientAddress: resolvedLoc,
      clientGstin: '',
      paymentTerms: 'Advance',
      projectSite: targetSiteKey,
      siteAddress: resolvedLoc,
      siteLocation: resolvedLoc,
      hsnCode: '38245010 (Ready-Mix Concrete)',
      mixGrade: b.mixGrade,
      vehicleNo: b.vehicleNo,
      volumeM3: b.batchQtyM3,
      unitRate,
      discountType: 'flat' as const,
      discountValue: 0,
      pumpType: 'none' as const,
      pumpRate: 0,
      applyGst: true,
      grandTotal,
      date: b.date || new Date().toISOString().split('T')[0],
      sourceBatchId: b.sourceId
    };
  };

  const navigateToBillingView = (payload?: any) => {
    if (onNavigateToBilling) {
      onNavigateToBilling(payload);
    }
    try {
      if (payload) {
        localStorage.setItem('concrete360_move_to_bill_payload', JSON.stringify(payload));
        sessionStorage.setItem('concrete360_move_to_bill_payload', JSON.stringify(payload));
      }
      localStorage.setItem('concrete360_active_tab', 'billing');
      sessionStorage.setItem('concrete360_active_tab', 'billing');
      window.dispatchEvent(new CustomEvent('concrete360_navigate_tab', { detail: 'billing' }));
      window.dispatchEvent(new CustomEvent('concrete360_move_to_bill', { detail: payload }));
    } catch {}
  };

  const handleMoveToBill = async (b: BatchRecord) => {
    const targetSiteKey = extractCleanSiteName(b.siteName || currentSite);
    const invoiceEntry = buildInvoiceFromBatch(b);
    setMovingBatchId(b.id);

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        const invKey = `concrete360_site_invoices_${targetSiteKey}`;
        const existingRaw = localStorage.getItem(invKey);
        const existing = existingRaw ? JSON.parse(existingRaw) : [];
        const list = Array.isArray(existing) ? existing : [];

        const existingIdx = list.findIndex(
          (item: any) => item.id === invoiceEntry.id || item.sourceBatchId === b.sourceId
        );
        const nextInvoices =
          existingIdx >= 0
            ? list.map((item: any, idx: number) => (idx === existingIdx ? { ...item, ...invoiceEntry } : item))
            : [invoiceEntry, ...list];

        localStorage.setItem(invKey, JSON.stringify(nextInvoices));
      } catch {}
    });

    markBatchesAsMovedToBill(targetSiteKey, [b.sourceId]);
    setMovedBatchIds(getMovedBatchIdsForSite(targetSiteKey));
    window.dispatchEvent(new CustomEvent('concrete360_invoices_updated', { detail: { siteKey: targetSiteKey } }));

    if (supabase) {
      try {
        const basic = Number((invoiceEntry.volumeM3 * invoiceEntry.unitRate).toFixed(2));
        const taxTotal = Number((basic * 0.18).toFixed(2));
        await (supabase as any).from('invoices').upsert(
          {
            id: invoiceEntry.id,
            site_name: targetSiteKey,
            invoice_no: invoiceEntry.invoiceNo,
            date: invoiceEntry.date,
            customer_name: invoiceEntry.clientName,
            customer_gst: '',
            mix_grade: invoiceEntry.mixGrade,
            volume_m3: invoiceEntry.volumeM3,
            rate_per_m3: invoiceEntry.unitRate,
            basic_amount: basic,
            cgst_amount: Number((basic * 0.09).toFixed(2)),
            sgst_amount: Number((basic * 0.09).toFixed(2)),
            total_tax: taxTotal,
            total_amount: invoiceEntry.grandTotal,
            vehicle_no: invoiceEntry.vehicleNo,
            payment_mode: 'PENDING',
            payment_status: 'UNPAID',
            raw_data: invoiceEntry,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );
        await cloudStorage.pullFromCloud();
      } catch {}
    }

    setMovingBatchId(null);
    navigateToBillingView(invoiceEntry);
  };

  const handleMoveAllToBill = async () => {
    if (unbilledBatches.length === 0) return;
    const targetSiteKey = extractCleanSiteName(currentSite);
    const newEntries = unbilledBatches.map(b => buildInvoiceFromBatch(b));

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        const invKey = `concrete360_site_invoices_${targetSiteKey}`;
        const existingRaw = localStorage.getItem(invKey);
        const existing = existingRaw ? JSON.parse(existingRaw) : [];
        const list = Array.isArray(existing) ? existing : [];

        const mergedMap = new Map<string, any>();
        [...newEntries, ...list].forEach((item: any) => {
          const key = item.sourceBatchId || item.id;
          if (!mergedMap.has(key)) mergedMap.set(key, item);
        });

        localStorage.setItem(invKey, JSON.stringify(Array.from(mergedMap.values())));
      } catch {}
    });

    markBatchesAsMovedToBill(
      targetSiteKey,
      unbilledBatches.map(b => b.sourceId)
    );
    setMovedBatchIds(getMovedBatchIdsForSite(targetSiteKey));
    window.dispatchEvent(new CustomEvent('concrete360_invoices_updated', { detail: { siteKey: targetSiteKey } }));

    if (supabase) {
      try {
        const rows = newEntries.map(inv => {
          const basic = Number((inv.volumeM3 * inv.unitRate).toFixed(2));
          const taxTotal = Number((basic * 0.18).toFixed(2));
          return {
            id: inv.id,
            site_name: targetSiteKey,
            invoice_no: inv.invoiceNo,
            date: inv.date,
            customer_name: inv.clientName,
            customer_gst: '',
            mix_grade: inv.mixGrade,
            volume_m3: inv.volumeM3,
            rate_per_m3: inv.unitRate,
            basic_amount: basic,
            cgst_amount: Number((basic * 0.09).toFixed(2)),
            sgst_amount: Number((basic * 0.09).toFixed(2)),
            total_tax: taxTotal,
            total_amount: inv.grandTotal,
            vehicle_no: inv.vehicleNo,
            payment_mode: 'PENDING',
            payment_status: 'UNPAID',
            raw_data: inv,
            updated_at: new Date().toISOString()
          };
        });
        await (supabase as any).from('invoices').upsert(rows, { onConflict: 'id' });
        await cloudStorage.pullFromCloud();
      } catch {}
    }

    navigateToBillingView(newEntries[0]);
  };

  const handleSelectOngoingSite = (selectedName: string) => {
    const clean = extractCleanSiteName(selectedName);
    setNewSiteName(clean);
    const found = ongoingSites.find(s => s.name === clean);
    const resolvedClient = found?.clientName || clean;
    if (found?.clientName) {
      setNewClientName(found.clientName);
    }
    const siteLocs = resolveSiteLocationsList(clean, resolvedClient, found?.location);
    setNewSiteLocation(siteLocs[0] || '');
    setNewTotalOrderQtyM3(String(getSavedOrderQtyForSite(clean, parseFloat(newVolumeM3) || 8)));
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

  const handleCreateBatchReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const vol = parseFloat(newVolumeM3);
    if (isNaN(vol) || vol <= 0) return;

    const targetSiteKey = extractCleanSiteName(newSiteName || currentSite);
    const parsedOrderQty = parseFloat(newTotalOrderQtyM3);
    const orderQtyVal = !Number.isNaN(parsedOrderQty) && parsedOrderQty > 0 ? parsedOrderQty : vol;

    try {
      localStorage.setItem(`concrete360_batch_order_qty_${targetSiteKey}`, String(orderQtyVal));
    } catch {}

    const dateVal = newDate || new Date().toISOString().split('T')[0];
    const computedEnd = computeEndTimeFromStart(newStartTime, vol, dateVal) || newEndTime.trim();
    const id = editingBatch ? editingBatch.sourceId : `MANUAL-${Date.now()}`;
    const resolvedLocation =
      newSiteLocation.trim() ||
      resolveSiteLocationsList(targetSiteKey, newClientName)[0] ||
      '';

    const entry: ManualBatchInput = {
      id,
      indentNo: newIndentNo.trim() || `IND-${targetSiteKey.slice(0, 3)}-${1001 + batches.length}`,
      invoiceNo: newInvoiceNo.trim() || `INV-2026-${Math.floor(100 + Math.random() * 899)}`,
      date: dateVal,
      siteName: targetSiteKey,
      siteLocation: resolvedLocation,
      clientName: newClientName.trim() || targetSiteKey,
      vehicleNo: newVehicleNo.trim().toUpperCase(),
      mixGrade: newMixGrade.trim().toUpperCase() || 'M25',
      volumeM3: vol,
      totalOrderQtyM3: orderQtyVal,
      slumpMm: Number(newSlumpMm) || 120,
      startTime: newStartTime.trim(),
      endTime: computedEnd
    };

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        const existing: ManualBatchInput[] = readManualBatchReports(targetSiteKey);

        if (editingBatch) {
          const nextList = existing.map(item => (String(item.id) === editingBatch.sourceId ? entry : item));
          saveManualBatchReports(targetSiteKey, nextList);
          if (editingBatch.siteKey !== targetSiteKey) {
            const oldList: ManualBatchInput[] = readManualBatchReports(editingBatch.siteKey);
            saveManualBatchReports(
              editingBatch.siteKey,
              oldList.filter(item => String(item.id) !== editingBatch.sourceId)
            );
          }
        } else {
          saveManualBatchReports(targetSiteKey, [entry, ...existing]);
        }
      } catch {}
    });

    try {
      const timingKey = `concrete360_batch_timings_${targetSiteKey}`;
      const timingsRaw = localStorage.getItem(timingKey);
      const timings: Record<string, BatchTiming> = timingsRaw ? JSON.parse(timingsRaw) || {} : {};
      timings[id] = {
        startTime: entry.startTime || '',
        endTime: computedEnd
      };
      timings[entry.invoiceNo] = {
        startTime: entry.startTime || '',
        endTime: computedEnd
      };
      localStorage.setItem(timingKey, JSON.stringify(timings));
    } catch {}

    if (targetSiteKey !== currentSite) {
      try {
        localStorage.setItem('concrete360_selected_site', targetSiteKey);
        sessionStorage.setItem('concrete360_selected_site', targetSiteKey);
        const activeRaw = localStorage.getItem('concrete360_active_site');
        if (activeRaw) {
          const parsed = JSON.parse(activeRaw);
          localStorage.setItem(
            'concrete360_active_site',
            JSON.stringify({
              ...parsed,
              name: targetSiteKey,
              siteName: targetSiteKey,
              location: resolvedLocation || parsed.location
            })
          );
        }
      } catch {}
    }

    setEditingBatch(null);
    setIsCreateModalOpen(false);
    loadBatchReports(undefined, undefined, targetSiteKey);

    if (supabase) {
      try {
        await (supabase as any).from('batch_reports').upsert({
          id: entry.id,
          site_name: targetSiteKey,
          indent_no: entry.indentNo || '',
          invoice_no: entry.invoiceNo,
          date: entry.date,
          client_name: entry.clientName,
          vehicle_no: entry.vehicleNo,
          mix_grade: entry.mixGrade,
          volume_m3: entry.volumeM3,
          total_order_qty_m3: entry.totalOrderQtyM3,
          slump_mm: entry.slumpMm || 120,
          start_time: entry.startTime || '',
          end_time: entry.endTime || '',
          raw_data: entry,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
        await cloudStorage.pullFromCloud();
      } catch {}
    }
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
      const timingKey = batch.invoiceNo || batch.id;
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
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_batch_reports_updated', handleSync);
    window.addEventListener('concrete360_batch_mix_designs_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_batch_reports_updated', handleSync);
      window.removeEventListener('concrete360_batch_mix_designs_updated', handleSync);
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
      cloudStorage.runWithoutCloudQueue(() => {
        try {
          localStorage.setItem(GLOBAL_MIXER_CAP_KEY, String(parsed));
          localStorage.setItem(`concrete360_plant_mixer_cap_${currentSite}`, String(parsed));
        } catch {}
      });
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
        b.mixGrade.toLowerCase().includes(searchTerm.toLowerCase()) ||
        b.siteLocation.toLowerCase().includes(searchTerm.toLowerCase());
      const matchDate = selectedDate ? b.date === selectedDate : true;
      return matchSearch && matchDate;
    });
  }, [batches, searchTerm, selectedDate]);

  const unbilledBatches = useMemo(
    () => filteredBatches.filter(b => !movedBatchIds.has(String(b.sourceId))),
    [filteredBatches, movedBatchIds]
  );

  const unbilledVolumeM3 = useMemo(() => {
    const sum = unbilledBatches.reduce((acc, b) => acc + (Number(b.batchQtyM3) || 0), 0);
    return Number(sum.toFixed(2));
  }, [unbilledBatches]);

  const totalCreatedM3 = useMemo(() => {
    const sum = batches.reduce((acc, b) => acc + (Number(b.batchQtyM3) || 0), 0);
    return Number(sum.toFixed(2));
  }, [batches]);

  const siteTotalOrderQtyM3 = useMemo(() => {
    if (batches.length > 0 && batches[0].totalOrderQtyM3 > 0) {
      return batches[0].totalOrderQtyM3;
    }
    return getSavedOrderQtyForSite(currentSite, 8);
  }, [batches, currentSite]);

  const remainingSiteOrderM3 = useMemo(() => {
    return Math.max(0, Number((siteTotalOrderQtyM3 - totalCreatedM3).toFixed(2)));
  }, [siteTotalOrderQtyM3, totalCreatedM3]);

  const modalAlreadyCreatedM3 = useMemo(() => {
    const targetSiteKey = extractCleanSiteName(newSiteName || currentSite);
    return getCreatedVolumeForSite(targetSiteKey, editingBatch?.sourceId || null);
  }, [newSiteName, currentSite, editingBatch, batches]);

  const modalCumulativeAfterLoadM3 = useMemo(() => {
    const load = parseFloat(newVolumeM3) || 0;
    return Number((modalAlreadyCreatedM3 + Math.max(0, load)).toFixed(2));
  }, [modalAlreadyCreatedM3, newVolumeM3]);

  const modalRemainingOrderM3 = useMemo(() => {
    const order = parseFloat(newTotalOrderQtyM3) || 0;
    return Math.max(0, Number((order - modalCumulativeAfterLoadM3).toFixed(2)));
  }, [newTotalOrderQtyM3, modalCumulativeAfterLoadM3]);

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
    const orderQty = b.totalOrderQtyM3 || Math.max(b.batchQtyM3, 50);
    const cumulativeCreated = getCreatedVolumeForSite(extractCleanSiteName(b.siteName || currentSite)) || b.batchQtyM3;
    const leftOrderQty = Math.max(0, Number((orderQty - cumulativeCreated).toFixed(2)));
    const ticketNo = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}${b.invoiceNo.replace(/\D/g, '').padStart(3, '0')}`;

    const startTimeStr = b.startTime || '';
    const endTimeStr =
      computeEndTimeFromStart(startTimeStr, b.batchQtyM3, b.date) || b.endTime || '';

    const rowsData =
      b.realisticRows && b.realisticRows.length > 0
        ? b.realisticRows
        : buildRealisticDropRows(
            `${b.siteName}|${b.sourceId}|${b.invoiceNo}|${b.indentNo}|${b.date}|${b.vehicleNo}|${b.batchQtyM3}`,
            b.drops,
            b.unitRecipe
          );

    const dropCount = Math.max(rowsData.length, 1);

    const sumBy = (fn: (r: RealisticDropRow) => number) =>
      rowsData.reduce((acc, r) => acc + fn(r), 0);

    const a20TotSet = sumBy(r => r.a20Set);
    const a20TotAct = sumBy(r => r.a20Act);
    const s1TotSet = sumBy(r => r.s1Set);
    const s1TotAct = sumBy(r => r.s1Act);
    const s2TotSet = sumBy(r => r.s2Set);
    const s2TotAct = sumBy(r => r.s2Act);
    const a10TotSet = sumBy(r => r.a10Set);
    const a10TotAct = sumBy(r => r.a10Act);
    const c1TotSet = sumBy(r => r.c1Set);
    const c1TotAct = sumBy(r => r.c1Act);
    const c2TotSet = sumBy(r => r.c2Set);
    const c2TotAct = sumBy(r => r.c2Act);
    const wTotSet = sumBy(r => r.wSet);
    const wTotAct = sumBy(r => r.wAct);
    const adjTot = sumBy(r => r.adj);
    const add1TotSet = sumBy(r => r.add1Set);
    const add1TotAct = sumBy(r => r.add1Act);

    const avg = (tot: number) => (tot / dropCount).toFixed(2);
    const dev = (act: number, set: number) => (act - set).toFixed(2);
    const pctDev = (act: number, set: number) =>
      set > 0 ? (((act - set) / set) * 100).toFixed(2) : '0.00';

    const dropRowsHtml = rowsData.map(r => `
      <tr>
        <td class="batch-size-cell">${r.batchSize}</td>
        <td class="num">${r.a20Set}</td>
        <td class="num">${r.a20Act}</td>
        <td class="num">${r.ms20}</td>
        <td class="num">${r.s1Set}</td>
        <td class="num">${r.s1Act}</td>
        <td class="num">${r.msS1}</td>
        <td class="num">${r.s2Set}</td>
        <td class="num">${r.s2Act}</td>
        <td class="num">${r.msS2}</td>
        <td class="num">${r.a10Set}</td>
        <td class="num">${r.a10Act}</td>
        <td class="num">${r.ms10}</td>
        <td class="num">${r.c1Set}</td>
        <td class="num">${r.c1Act}</td>
        <td class="num">${r.c2Set}</td>
        <td class="num">${r.c2Act}</td>
        <td class="num">0</td>
        <td class="num">0</td>
        <td class="num">0</td>
        <td class="num">0</td>
        <td class="num">${r.wSet}</td>
        <td class="num">${r.wAct}</td>
        <td class="num">${r.adj}</td>
        <td class="num">0</td>
        <td class="num">0</td>
        <td class="num">${r.add1Set}</td>
        <td class="num">${r.add1Act}</td>
        <td class="num">0</td>
        <td class="num">0</td>
      </tr>
    `).join('');

    const recpAgg20 = b.unitRecipe.agg20mmKg;
    const recpSand1 = b.unitRecipe.mSand1Kg;
    const recpSand2 = b.unitRecipe.mSand2Kg;
    const recpAgg10 = b.unitRecipe.agg10mmKg;
    const recpC1 = b.unitRecipe.silo1Kg;
    const recpC2 = b.unitRecipe.silo2Kg;
    const recpWater = b.unitRecipe.waterLtr;
    const recpAdd1 = b.unitRecipe.add1Gm;

    const siteDisplayLabel =
      b.siteLocation && b.siteLocation.toUpperCase() !== b.siteName.toUpperCase()
        ? `${b.siteName} (${b.siteLocation})`
        : b.siteName;

    printWindow.document.write(`
      <html>
        <head>
          <title>BATCH REPORT - DELIVERY (${b.invoiceNo})</title>
          <style>
            @page { size: A4 landscape; margin: 6mm 7mm; }
            * { box-sizing: border-box; }
            body {
              font-family: Arial, Helvetica, sans-serif;
              color: #000;
              font-size: 9px;
              margin: 0;
              padding: 0;
            }
            .plant-header {
              font-size: 9.5px;
              line-height: 1.35;
              padding-bottom: 5px;
              border-bottom: 1.5px solid #222;
            }
            .plant-row {
              display: flex;
              gap: 6px;
              font-weight: 700;
            }
            .plant-lbl {
              display: inline-block;
              width: 92px;
            }
            .report-title {
              text-align: center;
              font-size: 13.5px;
              font-weight: 800;
              letter-spacing: 0.3px;
              padding: 6px 0;
              border-bottom: 1.5px solid #222;
              margin-bottom: 6px;
            }
            .meta-wrapper {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              gap: 10px;
              margin-bottom: 7px;
              font-size: 9.5px;
              line-height: 1.42;
            }
            .meta-col {
              flex: 1;
            }
            .meta-line {
              display: flex;
            }
            .meta-key {
              width: 108px;
              font-weight: 700;
            }
            .meta-val {
              font-weight: 700;
            }
            .qr-box {
              width: 68px;
              height: 68px;
              border: 1.5px solid #333;
              padding: 4px;
              display: grid;
              grid-template-columns: repeat(9, 1fr);
              grid-template-rows: repeat(9, 1fr);
              gap: 0;
              flex-shrink: 0;
              background: #fff;
            }
            .qr-cell {
              background: #fff;
            }
            .qr-on {
              background: #111;
            }
            table.batch-grid {
              width: 100%;
              border-collapse: collapse;
              font-size: 8px;
              table-layout: fixed;
            }
            table.batch-grid th,
            table.batch-grid td {
              border: 1px solid #333;
              padding: 1.5px 2px;
              white-space: nowrap;
            }
            .chan-col {
              width: 5.4%;
            }
            .shaded {
              background-color: #d9dee6;
              font-weight: 700;
            }
            .group-title {
              text-align: center;
              font-size: 9px;
              font-weight: 700;
            }
            .mat-title {
              text-align: center;
              font-size: 8.5px;
              font-weight: 700;
            }
            .sub-col {
              text-align: center;
              font-size: 7.4px;
              font-weight: 700;
              line-height: 1.1;
            }
            .recp-val {
              text-align: center;
              font-weight: 700;
              font-variant-numeric: tabular-nums;
            }
            .batch-size-cell {
              text-align: center;
              font-weight: 600;
              font-variant-numeric: tabular-nums;
            }
            .num {
              text-align: right;
              font-variant-numeric: tabular-nums;
            }
            .lbl-left {
              text-align: left;
              font-weight: 700;
              font-size: 7.4px;
              padding-left: 2.5px !important;
              padding-right: 1px !important;
            }
            .summary-row td {
              font-weight: 700;
            }
          </style>
        </head>
        <body>
          <div class="plant-header">
            <div class="plant-row"><span class="plant-lbl">Plant Name</span><span>: ${compProfile.name}</span></div>
            <div class="plant-row"><span class="plant-lbl">Plant Address</span><span>: ${compProfile.address}</span></div>
          </div>

          <div class="report-title">BATCH REPORT - DELIVERY</div>

          <div class="meta-wrapper">
            <div class="meta-col">
              <div class="meta-line"><span class="meta-key">Customer Name</span><span class="meta-val">: ${b.clientName}</span></div>
              <div class="meta-line"><span class="meta-key">Site Name</span><span class="meta-val">: ${siteDisplayLabel}</span></div>
              <div class="meta-line"><span class="meta-key">Vehicle No.</span><span class="meta-val">: ${b.vehicleNo}</span></div>
              <div class="meta-line"><span class="meta-key">Driver Name</span><span class="meta-val">: ${b.operator}</span></div>
              <div class="meta-line"><span class="meta-key">Start Time</span><span class="meta-val">: ${startTimeStr}</span></div>
              <div class="meta-line"><span class="meta-key">End Time</span><span class="meta-val">: ${endTimeStr}</span></div>
            </div>

            <div class="meta-col">
              <div class="meta-line"><span class="meta-key">Recipe Name</span><span class="meta-val">: ${b.mixGrade}</span></div>
              <div class="meta-line"><span class="meta-key">Recipe No.</span><span class="meta-val">: ${recipeNo}</span></div>
              <div class="meta-line"><span class="meta-key">Slump</span><span class="meta-val">: ${b.slumpMm}</span></div>
              <div class="meta-line"><span class="meta-key">Strength</span><span class="meta-val">: </span></div>
              <div class="meta-line"><span class="meta-key">Total Meter Cube</span><span class="meta-val">: ${b.batchQtyM3}</span></div>
              <div class="meta-line"><span class="meta-key">Date</span><span class="meta-val">: ${formatDateDDMMYYYY(b.date)}</span></div>
            </div>

            <div class="meta-col">
              <div class="meta-line"><span class="meta-key">Order No.</span><span class="meta-val">: ${b.invoiceNo}</span></div>
              <div class="meta-line"><span class="meta-key">Order Qty.</span><span class="meta-val">: ${orderQty}</span></div>
              <div class="meta-line"><span class="meta-key">Ticket Qty.</span><span class="meta-val">: ${b.batchQtyM3}</span></div>
              <div class="meta-line"><span class="meta-key">Total Created</span><span class="meta-val">: ${cumulativeCreated}</span></div>
              <div class="meta-line"><span class="meta-key">Left Order Qty.</span><span class="meta-val">: ${leftOrderQty}</span></div>
              <div class="meta-line"><span class="meta-key">Ticket No.</span><span class="meta-val">: ${ticketNo}</span></div>
            </div>

            <div class="qr-box" aria-hidden="true">
              ${Array.from({ length: 81 }, (_, idx) => {
                const r = Math.floor(idx / 9);
                const c = idx % 9;
                const inTopLeft = r < 3 && c < 3;
                const inTopRight = r < 3 && c > 5;
                const inBottomLeft = r > 5 && c < 3;
                const isFinder = inTopLeft || inTopRight || inBottomLeft;
                const localR = inBottomLeft ? r - 6 : r;
                const localC = inTopRight ? c - 6 : c;
                const isFinderDark =
                  isFinder &&
                  (localR === 0 || localR === 2 || localC === 0 || localC === 2 || (localR === 1 && localC === 1));
                const seed = ticketNo.charCodeAt(idx % ticketNo.length) || 49;
                const isData = ((r * 7 + c * 11 + seed) % 2) === 0;
                const on = isFinder ? isFinderDark : isData;
                return `<span class="qr-cell ${on ? 'qr-on' : ''}"></span>`;
              }).join('')}
            </div>
          </div>

          <table class="batch-grid">
            <thead>
              <tr class="shaded">
                <th rowspan="2" class="sub-col chan-col">CHAN<br/>NEL</th>
                <th colspan="12" class="group-title">Aggregate (kg)</th>
                <th colspan="8" class="group-title">Cement (kg)</th>
                <th colspan="5" class="group-title">Water (ltr/kg)</th>
                <th colspan="4" class="group-title">Additive (gm)</th>
              </tr>
              <tr class="shaded">
                <th colspan="3" class="mat-title">20mm</th>
                <th colspan="3" class="mat-title">Sand</th>
                <th colspan="3" class="mat-title">Sand</th>
                <th colspan="3" class="mat-title">10mm</th>
                <th colspan="2" class="mat-title">CEMENT-1</th>
                <th colspan="2" class="mat-title">GGBS</th>
                <th colspan="2" class="mat-title">CEMENT-1</th>
                <th colspan="2" class="mat-title">Flyash</th>
                <th colspan="3" class="mat-title">Water</th>
                <th colspan="2" class="mat-title">Ice</th>
                <th colspan="2" class="mat-title">Add-1</th>
                <th colspan="2" class="mat-title">Add-2</th>
              </tr>
              <tr>
                <td class="shaded lbl-left">RECP/<br/>M3</td>
                <td colspan="3" class="recp-val">${recpAgg20}</td>
                <td colspan="3" class="recp-val">${recpSand1}</td>
                <td colspan="3" class="recp-val">${recpSand2}</td>
                <td colspan="3" class="recp-val">${recpAgg10}</td>
                <td colspan="2" class="recp-val">${recpC1}</td>
                <td colspan="2" class="recp-val">${recpC2}</td>
                <td colspan="2"></td>
                <td colspan="2"></td>
                <td colspan="3" class="recp-val">${recpWater}</td>
                <td colspan="2"></td>
                <td colspan="2" class="recp-val">${recpAdd1}</td>
                <td colspan="2"></td>
              </tr>
              <tr class="shaded">
                <th class="sub-col">BATCH<br/>SIZE</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th><th class="sub-col">%<br/>Ms</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th><th class="sub-col">%<br/>Ms</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th><th class="sub-col">%<br/>Ms</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th><th class="sub-col">%<br/>Ms</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th><th class="sub-col">ADJ.</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
                <th class="sub-col">SET</th><th class="sub-col">ACT</th>
              </tr>
            </thead>
            <tbody>
              ${dropRowsHtml}

              <tr class="summary-row">
                <td class="lbl-left">Tot. Act</td>
                <td colspan="3" class="num">${a20TotAct}</td>
                <td colspan="3" class="num">${s1TotAct}</td>
                <td colspan="3" class="num">${s2TotAct}</td>
                <td colspan="3" class="num">${a10TotAct}</td>
                <td colspan="2" class="num">${c1TotAct}</td>
                <td colspan="2" class="num">${c2TotAct}</td>
                <td colspan="2" class="num">0</td>
                <td colspan="2" class="num">0</td>
                <td colspan="2" class="num">${wTotAct}</td>
                <td class="num">${adjTot}</td>
                <td colspan="2" class="num">0</td>
                <td colspan="2" class="num">${add1TotAct}</td>
                <td colspan="2" class="num">0</td>
              </tr>

              <tr class="summary-row">
                <td class="lbl-left">Tot. Set</td>
                <td colspan="3" class="num">${a20TotSet}</td>
                <td colspan="3" class="num">${s1TotSet}</td>
                <td colspan="3" class="num">${s2TotSet}</td>
                <td colspan="3" class="num">${a10TotSet}</td>
                <td colspan="2" class="num">${c1TotSet}</td>
                <td colspan="2" class="num">${c2TotSet}</td>
                <td colspan="2" class="num">0</td>
                <td colspan="2" class="num">0</td>
                <td colspan="3" class="num">${wTotSet}</td>
                <td colspan="2" class="num">0</td>
                <td colspan="2" class="num">${add1TotSet}</td>
                <td colspan="2" class="num">0</td>
              </tr>

              <tr class="summary-row">
                <td class="lbl-left">Avg Set</td>
                <td colspan="3" class="num">${avg(a20TotSet)}</td>
                <td colspan="3" class="num">${avg(s1TotSet)}</td>
                <td colspan="3" class="num">${avg(s2TotSet)}</td>
                <td colspan="3" class="num">${avg(a10TotSet)}</td>
                <td colspan="2" class="num">${avg(c1TotSet)}</td>
                <td colspan="2" class="num">${avg(c2TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="3" class="num">${avg(wTotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">${avg(add1TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
              </tr>

              <tr class="summary-row">
                <td class="lbl-left">Avg Act</td>
                <td colspan="3" class="num">${avg(a20TotAct)}</td>
                <td colspan="3" class="num">${avg(s1TotAct)}</td>
                <td colspan="3" class="num">${avg(s2TotAct)}</td>
                <td colspan="3" class="num">${avg(a10TotAct)}</td>
                <td colspan="2" class="num">${avg(c1TotAct)}</td>
                <td colspan="2" class="num">${avg(c2TotAct)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="3" class="num">${avg(wTotAct)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">${avg(add1TotAct)}</td>
                <td colspan="2" class="num">0.00</td>
              </tr>

              <tr class="summary-row">
                <td class="lbl-left">Deviation</td>
                <td colspan="3" class="num">${dev(a20TotAct, a20TotSet)}</td>
                <td colspan="3" class="num">${dev(s1TotAct, s1TotSet)}</td>
                <td colspan="3" class="num">${dev(s2TotAct, s2TotSet)}</td>
                <td colspan="3" class="num">${dev(a10TotAct, a10TotSet)}</td>
                <td colspan="2" class="num">${dev(c1TotAct, c1TotSet)}</td>
                <td colspan="2" class="num">${dev(c2TotAct, c2TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="3" class="num">${dev(wTotAct, wTotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">${dev(add1TotAct, add1TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
              </tr>

              <tr class="summary-row">
                <td class="lbl-left">% Deviation</td>
                <td colspan="3" class="num">${pctDev(a20TotAct, a20TotSet)}</td>
                <td colspan="3" class="num">${pctDev(s1TotAct, s1TotSet)}</td>
                <td colspan="3" class="num">${pctDev(s2TotAct, s2TotSet)}</td>
                <td colspan="3" class="num">${pctDev(a10TotAct, a10TotSet)}</td>
                <td colspan="2" class="num">${pctDev(c1TotAct, c1TotSet)}</td>
                <td colspan="2" class="num">${pctDev(c2TotAct, c2TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="3" class="num">${pctDev(wTotAct, wTotSet)}</td>
                <td colspan="2" class="num">0.00</td>
                <td colspan="2" class="num">${pctDev(add1TotAct, add1TotSet)}</td>
                <td colspan="2" class="num">0.00</td>
              </tr>
            </tbody>
          </table>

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
            <span>RMC Batch Report - Delivery</span>
          </h2>
        </div>

        {/* Create Report, Move All to Bill, Batch Mix Design & Mixer Capacity Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenCreateModal}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/30 transition flex items-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-600/20"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Batch Report</span>
          </button>

          {unbilledBatches.length > 0 && (
            <button
              type="button"
              onClick={() => void handleMoveAllToBill()}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-white bg-blue-600 hover:bg-blue-500 border border-blue-400/30 transition flex items-center gap-1.5 cursor-pointer shadow-lg shadow-blue-600/20"
              title="Move Remaining Batch Loads to Billing"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Move All to Bill ({unbilledVolumeM3} m³)</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => openMixDesignModal('M25')}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-amber-300 hover:text-white bg-amber-500/10 hover:bg-amber-600/30 border border-amber-500/30 transition flex items-center gap-1.5 cursor-pointer"
            title="Configure Batch Report Mix Designs (Shared Across All Sites)"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Batch Mix Design</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTempMixerCap(String(plantMixerCapacity));
              setIsMixerCapModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-cyan-400 hover:text-white bg-cyan-500/10 hover:bg-cyan-600/30 border border-cyan-500/30 transition flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/10"
            title="Configure Plant Batching Capacity (Shared Across All Sites)"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Mixer Size: <strong>{plantMixerCapacity} m³ / batch</strong></span>
          </button>
        </div>
      </div>

      {/* Site Order vs Total Created m³ Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-slate-400 uppercase font-bold block">Total Order Quantity</span>
            <strong className="text-lg font-black text-white">{siteTotalOrderQtyM3} m³</strong>
          </div>
          <span className="text-[10px] px-2 py-1 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20 font-bold">
            {currentSite}
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-emerald-400 uppercase font-bold block">Total Created (m³)</span>
            <strong className="text-lg font-black text-emerald-300">{totalCreatedM3} m³</strong>
          </div>
          <span className="text-[10px] px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-bold">
            {batches.length} Loads
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] rounded-2xl p-4 flex items-center justify-between shadow-lg">
          <div>
            <span className="text-[10px] text-amber-400 uppercase font-bold block">Balance Order Left (m³)</span>
            <strong className="text-lg font-black text-amber-300">{remainingSiteOrderM3} m³</strong>
          </div>
          <span className="text-[10px] px-2 py-1 rounded-lg bg-amber-500/10 text-amber-300 border border-amber-500/20 font-bold">
            Remaining
          </span>
        </div>
      </div>

      {/* Control Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search Mixer No, Indent, Location..."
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
          Total TM Dispatches: <strong className="text-white">{filteredBatches.length}</strong> • Total Created: <strong className="text-emerald-400">{totalCreatedM3} m³</strong>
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
                    No batch reports found for {currentSite}. Click “Create Batch Report” to add one.
                  </td>
                </tr>
              ) : (
                filteredBatches.map((b) => {
                  const isExpanded = expandedBatchId === b.id;
                  const isAlreadyMoved = movedBatchIds.has(String(b.sourceId));
                  return (
                    <React.Fragment key={b.id}>
                      <tr className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-4">
                          <div className="text-emerald-400 font-bold">{b.indentNo}</div>
                          <div className="text-[10px] text-slate-400">{b.invoiceNo} • {b.date}</div>
                          {b.siteLocation && (
                            <div className="text-[10px] text-cyan-300 mt-0.5">{b.siteLocation}</div>
                          )}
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
                              title="Auto-calculated (+2.5 min per m³)"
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
                          <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                            {!isAlreadyMoved ? (
                              <button
                                type="button"
                                onClick={() => void handleMoveToBill(b)}
                                disabled={movingBatchId === b.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-600/15 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 transition font-bold text-[11px] cursor-pointer disabled:opacity-60"
                                title="Move Batch Load to Billing"
                                aria-label={`Move ${b.indentNo} to Bill`}
                              >
                                <span>{movingBatchId === b.id ? 'Moving...' : 'Move to Bill'}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold text-[10px]">
                                Billed
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleEditBatchReport(b)}
                              className="inline-flex items-center justify-center p-2 rounded-xl bg-[#121c2d] hover:bg-cyan-600 text-slate-300 hover:text-white transition cursor-pointer"
                              title="Edit Batch Report"
                              aria-label={`Edit ${b.indentNo}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBatchReport(b)}
                              className="inline-flex items-center justify-center p-2 rounded-xl bg-[#121c2d] hover:bg-rose-600 text-slate-300 hover:text-white transition cursor-pointer"
                              title="Delete Batch Report"
                              aria-label={`Delete ${b.indentNo}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePrintBatchDocket(b)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#121c2d] hover:bg-emerald-600 text-slate-300 hover:text-white transition font-bold text-xs cursor-pointer"
                              title="Print Batch Report - Delivery"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print Docket</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#070d1a]">
                          <td colSpan={11} className="p-4 border-t border-[#1b273d]">
                            <div className="bg-[#0b1322] border border-[#1e2d44] rounded-2xl p-4 space-y-4">
                              <div className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl flex flex-wrap items-center justify-between text-xs font-mono gap-2">
                                <div className="flex items-center gap-2">
                                  <Layers className="w-4 h-4 text-cyan-400" />
                                  <span className="font-bold text-white uppercase">
                                    Batch Mix Design (1 m³ Standard Batching Target):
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
                                {b.drops.map((d, dropIdx) => {
                                  const rRow = b.realisticRows[dropIdx];
                                  return (
                                    <div key={d.batchIndex} className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl space-y-1">
                                      <div className="text-[10px] text-emerald-400 font-bold uppercase">Drop #{d.batchIndex}</div>
                                      <div className="text-sm font-extrabold text-white">{d.batchQtyM3} m³</div>
                                      <div className="text-[10px] text-slate-400 pt-1 border-t border-[#131d2d] space-y-0.5 text-left font-mono">
                                        <div>Silo 1: <strong className="text-blue-300">{rRow ? rRow.c1Act : d.silo1Kg} kg</strong></div>
                                        <div>Silo 2: <strong className="text-purple-300">{rRow ? rRow.c2Act : d.silo2Kg} kg</strong></div>
                                        <div>M-Sand 1: <strong className="text-amber-300">{rRow ? rRow.s1Act : d.mSand1Kg} kg</strong></div>
                                        <div>M-Sand 2: <strong className="text-amber-300">{rRow ? rRow.s2Act : d.mSand2Kg} kg</strong></div>
                                        <div>20mm: <strong className="text-emerald-300">{rRow ? rRow.a20Act : d.agg20mmKg} kg</strong></div>
                                        <div>10mm: <strong className="text-emerald-300">{rRow ? rRow.a10Act : d.agg10mmKg} kg</strong></div>
                                        <div>Water: <strong className="text-cyan-300">{rRow ? rRow.wAct : d.waterLtr} L</strong></div>
                                        <div>Add-1: <strong className="text-rose-300">{rRow ? rRow.add1Act : d.add1Gm} gm</strong></div>
                                      </div>
                                    </div>
                                  );
                                })}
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

      {/* MODAL: CREATE OR EDIT BATCH REPORT */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl p-7 sm:p-9 shadow-2xl relative font-mono space-y-6 max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#1b273d]">
              <div className="flex items-center gap-3">
                {editingBatch ? (
                  <Pencil className="w-6 h-6 text-cyan-400" />
                ) : (
                  <Plus className="w-6 h-6 text-emerald-400" />
                )}
                <h4 className="text-lg sm:text-xl font-bold text-white uppercase font-sans">
                  {editingBatch ? 'Edit Batch Report' : 'Create Batch Report'} ({newSiteName || currentSite})
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingBatch(null);
                  setIsCreateModalOpen(false);
                }}
                className="text-slate-400 hover:text-white p-2 rounded-xl bg-[#121c2d] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateBatchReport} className="space-y-5 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Site Name (Ongoing Site)</label>
                  <select
                    value={newSiteName}
                    onChange={(e) => handleSelectOngoingSite(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-emerald-300 font-bold text-sm outline-none focus:border-emerald-500"
                  >
                    {ongoingSites.map(s => (
                      <option key={s.name} value={s.name}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Client Name</label>
                  <input
                    type="text"
                    required
                    value={newClientName}
                    onChange={(e) => setNewClientName(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-white text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="text-cyan-300 flex items-center gap-1.5 mb-1.5 font-bold uppercase text-xs">
                    <MapPin className="w-4 h-4 text-cyan-400" />
                    <span>Site Location / Campus</span>
                  </label>
                  <select
                    value={newSiteLocation}
                    onChange={(e) => setNewSiteLocation(e.target.value)}
                    aria-label="Select site location"
                    className="w-full bg-[#070d1a] border border-cyan-500/40 rounded-2xl px-4 py-3 text-cyan-200 font-bold text-sm outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    {modalLocationOptions.length === 0 ? (
                      <option value="">Default Site Location</option>
                    ) : (
                      modalLocationOptions.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Transit Mixer No. (TM)</label>
                  <select
                    value={newVehicleNo}
                    onChange={(e) => handleSelectTmVehicle(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-amber-300 font-bold text-sm outline-none focus:border-emerald-500"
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
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">TM Load Qty (m³)</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    required
                    value={newVolumeM3}
                    onChange={(e) => handleVolumeModalChange(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-white font-bold text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Total Order Quantity (m³)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={newTotalOrderQtyM3}
                    onChange={(e) => setNewTotalOrderQtyM3(e.target.value)}
                    placeholder="e.g. 50"
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-cyan-300 font-bold text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Total Created (m³)</label>
                  <div className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 flex items-center justify-between text-sm">
                    <span className="text-emerald-300 font-bold">{modalCumulativeAfterLoadM3} m³</span>
                    <span className="text-xs text-amber-300 font-bold">Left: {modalRemainingOrderM3} m³</span>
                  </div>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Recipe / Grade</label>
                  <select
                    value={newMixGrade}
                    onChange={(e) => setNewMixGrade(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-cyan-300 font-bold text-sm outline-none focus:border-emerald-500"
                  >
                    {Object.keys(ownMixDesigns).map(g => (
                      <option key={g} value={g}>{g}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Slump (mm)</label>
                  <input
                    type="number"
                    value={newSlumpMm}
                    onChange={(e) => setNewSlumpMm(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-white text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Order / Invoice No.</label>
                  <input
                    type="text"
                    required
                    value={newInvoiceNo}
                    onChange={(e) => setNewInvoiceNo(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-white text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Indent No.</label>
                  <input
                    type="text"
                    value={newIndentNo}
                    onChange={(e) => setNewIndentNo(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-emerald-300 text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Date</label>
                  <input
                    type="date"
                    required
                    value={newDate}
                    onChange={(e) => setNewDate(e.target.value)}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-4 py-3 text-white text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">Start Time</label>
                    <input
                      type="text"
                      value={newStartTime}
                      onChange={(e) => handleStartTimeModalChange(e.target.value)}
                      placeholder="e.g. 11:40:49 AM"
                      className="w-full bg-[#070d1a] border border-[#1b273d] rounded-2xl px-3.5 py-3 text-cyan-200 text-sm outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-300 block mb-1.5 font-bold uppercase text-xs">End Time (+2.5m/m³)</label>
                    <input
                      type="text"
                      readOnly
                      value={newEndTime}
                      className="w-full bg-[#0b1322] border border-[#1b273d] rounded-2xl px-3.5 py-3 text-emerald-300 font-bold text-sm outline-none cursor-not-allowed"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBatch(null);
                    setIsCreateModalOpen(false);
                  }}
                  className="px-5 py-3 rounded-2xl text-sm font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-3 rounded-2xl text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/20 cursor-pointer flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingBatch ? 'Update Batch Report' : 'Save Batch Report'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BATCH MIX DESIGN (M10 TO M50) */}
      {isMixModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-lg p-6 shadow-2xl relative font-mono space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1b273d]">
              <div className="flex items-center gap-2">
                <Sliders className="w-5 h-5 text-amber-400" />
                <h4 className="text-sm font-bold text-white uppercase font-sans">
                  Batch Mix Design (All Sites)
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsMixModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOwnMixDesign} className="space-y-3 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(ownMixDesigns).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => handleSelectMixGradeInModal(g)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition ${
                      editingMixGrade === g
                        ? 'bg-amber-600 text-white border-amber-400'
                        : 'bg-[#070d1a] text-slate-300 border-[#1b273d] hover:border-slate-500'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Cement-1 / Silo 1 (kg/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.cementKg}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, cementKg: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-blue-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">GGBS / Silo 2 (kg/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.mineralAdmixtureKg}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, mineralAdmixtureKg: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-purple-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Total M-Sand (kg/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.mSandKg}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, mSandKg: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-amber-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">20mm Aggregate (kg/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.agg20mmKg}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, agg20mmKg: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-emerald-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">10mm Aggregate (kg/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.agg10mmKg}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, agg10mmKg: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-emerald-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Water (Litres/m³)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    required
                    value={mixDraft.waterLitres}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, waterLitres: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-cyan-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-slate-300 block mb-1 font-bold uppercase text-[10px]">Admixture Add-1 (gm/m³)</label>
                  <input
                    type="number"
                    step="10"
                    min="0"
                    required
                    value={mixDraft.admixtureGm}
                    onChange={(e) => setMixDraft(prev => ({ ...prev, admixtureGm: Number(e.target.value) }))}
                    className="w-full bg-[#070d1a] border border-[#1b273d] rounded-xl px-3 py-2 text-rose-300 font-bold outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => setIsMixModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 shadow-lg shadow-amber-600/20 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Save {editingMixGrade} Mix</span>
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
                  Mixer Capacity (All Sites)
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
                  Applies across all sites and stays saved until you change it again.
                </p>
              </div>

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
