import React, { useState, useEffect, useMemo } from 'react';
import {
  FlaskConical,
  Plus,
  Trash2,
  Edit2,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
  Printer,
  RotateCcw,
  ShieldCheck,
  Check,
  Camera,
  Layers,
  Filter,
  Hammer,
  ChevronDown,
  ChevronUp,
  Video,
  ExternalLink,
  FileDown
} from 'lucide-react';
import { canCreateRecords, getSessionUser, isAdminUser } from '../../utils/accessControl';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';
import { generateCubeTestPdfBlob } from '../../utils/cubeTestPdf';
import {
  CubeTestAlertItem,
  CubeScheduleRow,
  CUBE_ALERTS_EVENT,
  CUBE_PREFILL_EVENT,
  computeAllSitesCubeAlerts as computeSharedCubeAlerts,
  computeAllSitesCubeSchedule as computeSharedCubeSchedule,
  readCheckedCubeAlerts as readSharedCheckedCubeAlerts,
  persistCheckedCubeAlert,
  isCubeMilestoneChecked,
  consumeCubeTestPrefill
} from '../../utils/cubeSchedule';

export interface CubeReadingEntry {
  id: string;
  cubeMark: string;
  cubeWeightKg?: number;
  failureLoadKn?: number;
  compStrengthMpa?: number;
  photoBefore?: string;
  photoAfter?: string;
  videoUrl?: string;
  videoName?: string;
  videoStoragePath?: string;
}

export interface ConcreteSiteTest {
  id: string;
  reportRef?: string;
  testDate: string; // Date of Testing
  castingDate: string; // Date of Casting
  siteKey: string; // Client / Project
  structureElement: string;
  mixDesignBatch?: string;
  cubeSizeArea: string;
  mixGrade: string; // Grade (M)
  ageDays: number;
  cubes: CubeReadingEntry[];
  cubeMark: string;
  cubeWeightKg?: number;
  failureLoadKn?: number;
  compStrengthMpa?: number;
  photoBefore?: string;
  photoAfter?: string;
  videoUrl?: string;
  testStatus: 'PASSED' | 'PENDING' | 'FAILED';
  testedBy: string;
  checkedBy?: string;
  approvedBy?: string;
  remarks?: string;
}

export interface AggregateSieveReport {
  id: string;
  testDate: string;
  sourceQuarry: string;
  condition: string;
  initialWeight20?: string;
  initialWeight10?: string;
  weights20: Record<string, string>;
  weights10: Record<string, string>;
  observations: string;
  testedBy: string;
  checkedBy: string;
  approvedBy: string;
}

export interface MSandSieveReport {
  id: string;
  testDate: string;
  sourceQuarry: string;
  initialWeight?: string;
  weights: Record<string, string>;
  observations: string;
  testedBy: string;
  checkedBy: string;
  approvedBy: string;
}

export interface AivTrialEntry {
  w1: string;
  w2: string;
  b: string;
  c: string;
}

export interface AivTestReport {
  id: string;
  reportRef: string;
  testDate: string;
  sourceQuarry: string;
  aggregateType: string;
  testFraction: string;
  sampleCondition: string;
  hammerBlows: string;
  appType: 'wearing' | 'general';
  trials: [AivTrialEntry, AivTrialEntry, AivTrialEntry];
  observations: string;
  testedBy: string;
  checkedBy: string;
  approvedBy: string;
}

interface CompanyPrintInfo {
  name: string;
  address: string;
  phones: string[];
}

const CUBE_ALERTS_CHECKED_KEY = 'concrete360_cube_alerts_checked';
const AGGREGATE_SIEVE_STORAGE_KEY = 'concrete360_aggregate_sieve_reports';
const MSAND_SIEVE_STORAGE_KEY = 'concrete360_msand_sieve_reports';
const AIV_TEST_STORAGE_KEY = 'concrete360_aiv_test_reports';
const CUBE_VIDEO_BUCKET = 'cube-test-videos';
const VIDEO_DB_NAME = 'concrete360_cube_videos_db';
const VIDEO_STORE_NAME = 'videos';
const CUBE_AREA_MM2 = 22500; // 150 x 150 mm

const DEFAULT_COMPANY_PRINT_INFO: CompanyPrintInfo = {
  name: 'BILGI BUILDCON RMC',
  address: 'SY NO 118/13 AINAPUR GRAM BURNAPUR ROAD, VIJAYAPURA-586104',
  phones: ['+91 9931175133', '+91 9591055133']
};

const COMPANY_STORAGE_KEYS = [
  'concrete360_company_details',
  'concrete360_company_info',
  'concrete360_company_profile',
  'concrete360_company_settings',
  'concrete360_company'
];

const readCompanyPrintInfo = (): CompanyPrintInfo => {
  try {
    for (const key of COMPANY_STORAGE_KEYS) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') continue;

      const name = String(
        parsed.companyName || parsed.name || parsed.businessName || DEFAULT_COMPANY_PRINT_INFO.name
      ).trim();

      const address = String(
        parsed.officeAddress ||
          parsed.corporateAddress ||
          parsed.address ||
          DEFAULT_COMPANY_PRINT_INFO.address
      ).trim();

      const rawPhones = [
        parsed.contactNumber1,
        parsed.contact1,
        parsed.phone1,
        parsed.phone,
        parsed.contactNumber2,
        parsed.contact2,
        parsed.phone2,
        ...(Array.isArray(parsed.phones) ? parsed.phones : [])
      ]
        .map((p) => String(p || '').trim())
        .filter(Boolean);

      const phones = Array.from(new Set(rawPhones));

      return {
        name: name || DEFAULT_COMPANY_PRINT_INFO.name,
        address: address || DEFAULT_COMPANY_PRINT_INFO.address,
        phones: phones.length > 0 ? phones : DEFAULT_COMPANY_PRINT_INFO.phones
      };
    }
  } catch {}
  return DEFAULT_COMPANY_PRINT_INFO;
};

const buildPrintCompanyBlock = (
  company: CompanyPrintInfo,
  subtitle: string,
  rightMetaHtml: string
) => `
  <div class="header">
    <div>
      <h1>${company.name}</h1>
      <p class="company-addr">${company.address}</p>
      ${company.phones.length > 0 ? `<p class="company-addr">Tel: ${company.phones.join(' / ')}</p>` : ''}
      <p>${subtitle}</p>
    </div>
    <div class="meta-right">
      ${rightMetaHtml}
    </div>
  </div>
`;

const MODAL_SCROLL_CLASS =
  'space-y-4 px-6 pb-6 pt-4 overflow-y-auto flex-1 min-h-0 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-track]:my-3 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-400/50 hover:[&::-webkit-scrollbar-thumb]:bg-slate-400/80';

interface CubeFormRow {
  id: string;
  cubeMark: string;
  cubeWeightKg: string;
  failureLoadKn: string;
  photoBefore: string;
  photoAfter: string;
  videoUrl: string;
  videoName: string;
  videoStoragePath: string;
}

interface SieveDef {
  key: string;
  label: string;
  min?: number;
  max?: number;
  limitLabel: string;
  isPan?: boolean;
}

interface FineSieveDef {
  key: string;
  label: string;
  isPan?: boolean;
  zone1?: [number, number];
  zone2?: [number, number];
  zone3?: [number, number];
  zone4?: [number, number];
  zoneLabels: [string, string, string, string];
}

const COARSE_20MM_SIEVES: SieveDef[] = [
  { key: '40', label: '40 mm', min: 100, max: 100, limitLabel: '100' },
  { key: '20', label: '20 mm', min: 85, max: 100, limitLabel: '85-100' },
  { key: '10', label: '10 mm', min: 0, max: 20, limitLabel: '0-20' },
  { key: '4.75', label: '4.75 mm', min: 0, max: 5, limitLabel: '0-5' },
  { key: 'pan', label: 'Pan', limitLabel: '—', isPan: true }
];

const COARSE_10MM_SIEVES: SieveDef[] = [
  { key: '12.5', label: '12.5 mm', min: 100, max: 100, limitLabel: '100' },
  { key: '10', label: '10 mm', min: 85, max: 100, limitLabel: '85-100' },
  { key: '4.75', label: '4.75 mm', min: 0, max: 20, limitLabel: '0-20' },
  { key: '2.36', label: '2.36 mm', min: 0, max: 5, limitLabel: '0-5' },
  { key: 'pan', label: 'Pan', limitLabel: '—', isPan: true }
];

const MSAND_SIEVES: FineSieveDef[] = [
  { key: '10', label: '10 mm', zone1: [100, 100], zone2: [100, 100], zone3: [100, 100], zone4: [100, 100], zoneLabels: ['100', '100', '100', '100'] },
  { key: '4.75', label: '4.75 mm', zone1: [90, 100], zone2: [90, 100], zone3: [90, 100], zone4: [95, 100], zoneLabels: ['90-100', '90-100', '90-100', '95-100'] },
  { key: '2.36', label: '2.36 mm', zone1: [60, 95], zone2: [75, 100], zone3: [85, 100], zone4: [95, 100], zoneLabels: ['60-95', '75-100', '85-100', '95-100'] },
  { key: '1.18', label: '1.18 mm', zone1: [30, 70], zone2: [55, 90], zone3: [75, 100], zone4: [90, 100], zoneLabels: ['30-70', '55-90', '75-100', '90-100'] },
  { key: '600', label: '600 µm', zone1: [15, 34], zone2: [35, 59], zone3: [60, 79], zone4: [80, 100], zoneLabels: ['15-34', '35-59', '60-79', '80-100'] },
  { key: '300', label: '300 µm', zone1: [5, 20], zone2: [8, 30], zone3: [12, 40], zone4: [15, 50], zoneLabels: ['5-20', '8-30', '12-40', '15-50'] },
  { key: '150', label: '150 µm', zone1: [0, 20], zone2: [0, 20], zone3: [0, 20], zone4: [0, 15], zoneLabels: ['0-10*', '0-10*', '0-10*', '0-15*'] },
  { key: 'pan', label: 'Pan (< 150 µm)', isPan: true, zoneLabels: ['—', '—', '—', '—'] }
];

const toNum = (val: string): number => {
  const n = parseFloat(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const pct = (part: number, total: number): number => {
  if (total <= 0) return 0;
  return Number(((part / total) * 100).toFixed(2));
};

const computeSieveRows = (
  sieves: SieveDef[],
  weights: Record<string, string>,
  initialWeightStr?: string
) => {
  const sievedTotal = sieves.reduce((sum, s) => sum + toNum(weights[s.key] || ''), 0);
  const initialWeight = toNum(initialWeightStr || '');
  const denominator = initialWeight > 0 ? initialWeight : sievedTotal;
  let cumRetained = 0;
  let allPass = sievedTotal > 0;

  const rows = sieves.map((s) => {
    const ret = toNum(weights[s.key] || '');
    cumRetained += ret;
    const pctCumRet = pct(cumRetained, denominator);
    const pctPassing = denominator > 0 ? Number(Math.max(0, 100 - pctCumRet).toFixed(2)) : 0;

    let ok: boolean | null = null;
    if (sievedTotal > 0 && denominator > 0 && !s.isPan && s.min !== undefined && s.max !== undefined) {
      ok = pctPassing >= s.min && pctPassing <= s.max;
      if (!ok) allPass = false;
    }

    return { ...s, ret, cumRetained: Number(cumRetained.toFixed(2)), pctCumRet, pctPassing, ok };
  });

  const lossGrams =
    initialWeight > 0 && sievedTotal > 0 ? Number((initialWeight - sievedTotal).toFixed(2)) : null;
  const lossPct =
    initialWeight > 0 && sievedTotal > 0
      ? Number(((Math.abs(initialWeight - sievedTotal) / initialWeight) * 100).toFixed(2))
      : null;
  const lossOk = lossPct !== null ? lossPct <= 1 : null;

  return {
    rows,
    totalWeight: Number(sievedTotal.toFixed(2)),
    initialWeight: Number(initialWeight.toFixed(2)),
    lossGrams,
    lossPct,
    lossOk,
    conforms: sievedTotal > 0 && denominator > 0 ? allPass : null
  };
};

const computeMSandSieve = (weights: Record<string, string>, initialWeightStr?: string) => {
  const sievedTotal = MSAND_SIEVES.reduce((sum, s) => sum + toNum(weights[s.key] || ''), 0);
  const initialWeight = toNum(initialWeightStr || '');
  const denominator = initialWeight > 0 ? initialWeight : sievedTotal;
  let cumRetained = 0;
  let sumPctCumRetForFM = 0;

  const rows = MSAND_SIEVES.map((s) => {
    const ret = toNum(weights[s.key] || '');
    cumRetained += ret;
    const pctCumRet = pct(cumRetained, denominator);
    const pctPassing = denominator > 0 ? Number(Math.max(0, 100 - pctCumRet).toFixed(2)) : 0;
    if (!s.isPan) sumPctCumRetForFM += pctCumRet;
    return { ...s, ret, cumRetained: Number(cumRetained.toFixed(2)), pctCumRet, pctPassing };
  });

  const fm = sievedTotal > 0 && denominator > 0 ? Number((sumPctCumRetForFM / 100).toFixed(2)) : null;
  const siltPct =
    sievedTotal > 0 && denominator > 0 ? pct(toNum(weights['pan'] || ''), denominator) : null;

  const lossGrams =
    initialWeight > 0 && sievedTotal > 0 ? Number((initialWeight - sievedTotal).toFixed(2)) : null;
  const lossPct =
    initialWeight > 0 && sievedTotal > 0
      ? Number(((Math.abs(initialWeight - sievedTotal) / initialWeight) * 100).toFixed(2))
      : null;
  const lossOk = lossPct !== null ? lossPct <= 1 : null;

  let zone = '—';
  if (sievedTotal > 0 && denominator > 0) {
    const matchesZone = (zKey: 'zone1' | 'zone2' | 'zone3' | 'zone4') =>
      rows.every((r) => {
        if (r.isPan || !r[zKey]) return true;
        const [min, max] = r[zKey]!;
        return r.pctPassing >= min && r.pctPassing <= max;
      });
    if (matchesZone('zone2')) zone = 'Zone II';
    else if (matchesZone('zone1')) zone = 'Zone I';
    else if (matchesZone('zone3')) zone = 'Zone III';
    else if (matchesZone('zone4')) zone = 'Zone IV';
    else zone = 'Non-Conforming';
  }

  const conforms =
    sievedTotal > 0 && denominator > 0
      ? zone !== 'Non-Conforming' && (siltPct === null || siltPct <= 15)
      : null;

  return {
    rows,
    totalWeight: Number(sievedTotal.toFixed(2)),
    initialWeight: Number(initialWeight.toFixed(2)),
    lossGrams,
    lossPct,
    lossOk,
    sumPctCumRetForFM: Number(sumPctCumRetForFM.toFixed(2)),
    fm,
    siltPct,
    zone,
    conforms
  };
};

const computeAiv = (
  trialsInput: [AivTrialEntry, AivTrialEntry, AivTrialEntry],
  appType: 'wearing' | 'general'
) => {
  const trials = trialsInput.map((t) => {
    const w1 = toNum(t.w1);
    const w2 = toNum(t.w2);
    const a = w2 > w1 ? Number((w2 - w1).toFixed(2)) : 0;
    const b = toNum(t.b);
    const c = toNum(t.c);
    const lossPct =
      a > 0 && (t.b !== '' || t.c !== '')
        ? Number((((a - (b + c)) / a) * 100).toFixed(2))
        : null;
    const aivPct = a > 0 && t.b !== '' ? Number(((b / a) * 100).toFixed(2)) : null;
    return { w1, w2, a, b, c, lossPct, aivPct };
  });

  const validAivs = trials.map((t) => t.aivPct).filter((v): v is number => v !== null);
  const meanAiv =
    validAivs.length > 0
      ? Number((validAivs.reduce((s, v) => s + v, 0) / validAivs.length).toFixed(2))
      : null;
  const maxLimit = appType === 'wearing' ? 30 : 45;
  const conforms = meanAiv !== null ? meanAiv <= maxLimit : null;
  return { trials, meanAiv, maxLimit, conforms };
};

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

const addDaysIso = (isoStr: string, days: number): string => {
  const norm = normalizeDateIso(isoStr);
  if (!norm) return '';
  const [y, m, d] = norm.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const getDiffDaysFromIso = (fromIso: string, toIso: string): number => {
  const a = normalizeDateIso(fromIso);
  const b = normalizeDateIso(toIso);
  if (!a || !b) return -1;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const msA = new Date(ay, am - 1, ad).getTime();
  const msB = new Date(by, bm - 1, bd).getTime();
  return Math.round((msB - msA) / (1000 * 60 * 60 * 24));
};

const readCheckedCubeAlerts = (): Set<string> => {
  try {
    const raw = localStorage.getItem(CUBE_ALERTS_CHECKED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
};

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'MBBILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const formatDateDDMMYYYY = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
};

const calcStrengthFromKn = (loadKnRaw: string | number | undefined): number | null => {
  const loadKn = typeof loadKnRaw === 'number' ? loadKnRaw : parseFloat(String(loadKnRaw || ''));
  if (!Number.isFinite(loadKn) || loadKn <= 0) return null;
  return Number(((loadKn * 1000) / CUBE_AREA_MM2).toFixed(2));
};

const getRequiredStrengthMpa = (mixGrade: string, ageDays: number): number => {
  const gradeNum = parseInt(String(mixGrade || '').replace(/\D/g, ''), 10) || 25;
  const age = Number(ageDays) || 0;
  let factor = 1.0;
  if (age < 3) factor = 0.25;
  else if (age < 7) factor = 0.45;
  else if (age < 14) factor = 0.65; // IS 456:2000 7-day target (>= 65% of characteristic strength)
  else if (age < 28) factor = 0.9;  // 14-day target (>= 90%)
  return Number((gradeNum * factor).toFixed(2));
};

const evaluateCubeTestStatus = (
  mixGrade: string,
  ageDays: number,
  cubes: Array<{ compStrengthMpa?: number | null; failureLoadKn?: number | string }>
): 'PASSED' | 'PENDING' | 'FAILED' => {
  const strengths = cubes
    .map((c) => {
      if (typeof c.compStrengthMpa === 'number' && Number.isFinite(c.compStrengthMpa) && c.compStrengthMpa > 0) {
        return c.compStrengthMpa;
      }
      return calcStrengthFromKn(c.failureLoadKn);
    })
    .filter((v): v is number => v !== null && v > 0);

  if (strengths.length === 0) return 'PENDING';
  const requiredMpa = getRequiredStrengthMpa(mixGrade, ageDays);
  return strengths.every((val) => val >= requiredMpa) ? 'PASSED' : 'FAILED';
};

const normalizeTestCubes = (test: ConcreteSiteTest): CubeReadingEntry[] => {
  if (Array.isArray(test.cubes) && test.cubes.length > 0) {
    return test.cubes;
  }
  return [
    {
      id: `${test.id}-C1`,
      cubeMark: test.cubeMark || 'C-1',
      cubeWeightKg: test.cubeWeightKg,
      failureLoadKn: test.failureLoadKn,
      compStrengthMpa:
        test.compStrengthMpa ?? (calcStrengthFromKn(test.failureLoadKn) ?? undefined),
      photoBefore: test.photoBefore,
      photoAfter: test.photoAfter,
      videoUrl: test.videoUrl
    }
  ];
};

const openVideoDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(VIDEO_DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(VIDEO_STORE_NAME)) {
        req.result.createObjectStore(VIDEO_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const readVideoBlobLocal = async (id: string): Promise<Blob | null> => {
  try {
    const db = await openVideoDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readonly');
      const req = tx.objectStore(VIDEO_STORE_NAME).get(id);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
};

const parseLocalVideoId = (url: string): string | null => {
  if (!url.startsWith('local-video://')) return null;
  const id = url.replace('local-video://', '').trim();
  return id || null;
};

const uploadCubeVideoToCloud = async (
  fileOrBlob: Blob,
  originalName: string,
  siteKey: string,
  cubeId: string
): Promise<{ publicUrl: string; storagePath: string }> => {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }
  const safeSite = (siteKey || 'GENERAL').replace(/[^a-zA-Z0-9_-]/g, '_');
  const rawExt = (originalName.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  const safeCubeId = (cubeId || 'CUBE').replace(/[^a-zA-Z0-9_-]/g, '_');
  const storagePath = `${safeSite}/${Date.now()}_${safeCubeId}.${rawExt}`;

  const { error: uploadError } = await (supabase as any).storage
    .from(CUBE_VIDEO_BUCKET)
    .upload(storagePath, fileOrBlob, {
      cacheControl: '3600',
      contentType: fileOrBlob.type || 'video/mp4',
      upsert: true
    });

  if (uploadError) {
    throw uploadError;
  }

  const { data: pubData } = (supabase as any).storage
    .from(CUBE_VIDEO_BUCKET)
    .getPublicUrl(storagePath);

  const publicUrl = String(pubData?.publicUrl || '').trim();
  if (!publicUrl) {
    throw new Error('Could not generate a public video URL.');
  }
  return { publicUrl, storagePath };
};

const uploadCubePhotoToCloud = async (
  dataUrl: string,
  siteKey: string,
  cubeId: string,
  slot: 'before' | 'after'
): Promise<string | null> => {
  if (!supabase || !dataUrl.startsWith('data:image/')) return null;
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const safeSite = (siteKey || 'GENERAL').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeCubeId = (cubeId || 'CUBE').replace(/[^a-zA-Z0-9_-]/g, '_');
    const storagePath = `photos/${safeSite}/${Date.now()}_${safeCubeId}_${slot}.jpg`;

    const { error: uploadError } = await (supabase as any).storage
      .from(CUBE_VIDEO_BUCKET)
      .upload(storagePath, blob, {
        cacheControl: '3600',
        contentType: 'image/jpeg',
        upsert: true
      });
    if (uploadError) return null;

    const { data: pubData } = (supabase as any).storage
      .from(CUBE_VIDEO_BUCKET)
      .getPublicUrl(storagePath);
    return String(pubData?.publicUrl || '').trim() || null;
  } catch {
    return null;
  }
};

const compressImageToDataUrl = (file: File, maxDim = 960, quality = 0.65): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Failed to decode image'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

const mergeSiteTestsPreservingMedia = (
  incoming: ConcreteSiteTest[],
  previous: ConcreteSiteTest[]
): ConcreteSiteTest[] => {
  const prevById = new Map(previous.map((t) => [t.id, t]));
  return incoming.map((t) => {
    const prev = prevById.get(t.id);
    if (!prev) return t;

    const prevCubes = normalizeTestCubes(prev);
    const nextCubes = normalizeTestCubes(t).map((c, idx) => {
      const matched =
        prevCubes.find((pc) => pc.id === c.id || pc.cubeMark === c.cubeMark) || prevCubes[idx];
      return {
        ...c,
        photoBefore: c.photoBefore || matched?.photoBefore,
        photoAfter: c.photoAfter || matched?.photoAfter,
        videoUrl: c.videoUrl || matched?.videoUrl,
        videoName: c.videoName || matched?.videoName,
        videoStoragePath: c.videoStoragePath || matched?.videoStoragePath
      };
    });

    return {
      ...t,
      cubes: nextCubes,
      photoBefore: t.photoBefore || nextCubes[0]?.photoBefore || prev.photoBefore,
      photoAfter: t.photoAfter || nextCubes[0]?.photoAfter || prev.photoAfter,
      videoUrl: t.videoUrl || nextCubes[0]?.videoUrl || prev.videoUrl
    };
  });
};

const isDirectVideoFileUrl = (url: string): boolean => {
  const clean = url.split('?')[0].toLowerCase();
  return (
    url.startsWith('blob:') ||
    clean.endsWith('.mp4') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.m4v') ||
    url.includes('/storage/v1/object/public/')
  );
};

const getCurrentMonthBounds = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const format = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  return { start: format(firstDay), end: format(lastDay) };
};

const getOngoingSiteDetails = () => {
  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      try {
        const parsed = JSON.parse(activeRaw);
        return {
          siteName: extractCleanSiteName(parsed.name || parsed.siteName || parsed.id),
          mixGrade: parsed.mixGrade || parsed.grade || parsed.defaultConcreteGrade || 'M25'
        };
      } catch {
        return {
          siteName: extractCleanSiteName(activeRaw),
          mixGrade: 'M25'
        };
      }
    }
    const selected = sessionStorage.getItem('concrete360_selected_site');
    if (selected) {
      return {
        siteName: extractCleanSiteName(selected),
        mixGrade: 'M25'
      };
    }
  } catch {}
  return { siteName: 'MBBILGI', mixGrade: 'M25' };
};

const getAllOngoingSiteNames = (): string[] => {
  const names = new Set<string>();
  try {
    const ongoingRaw =
      localStorage.getItem('concrete360_ongoing_sites') ||
      localStorage.getItem('concrete360_sites');
    if (ongoingRaw) {
      const list = JSON.parse(ongoingRaw);
      if (Array.isArray(list)) {
        list.forEach((s: any) => {
          const clean = extractCleanSiteName(s?.name || s?.siteName || s?.id);
          if (clean && clean !== 'DIRECT_PARTY' && !clean.startsWith('BACKUP_')) {
            names.add(clean);
          }
        });
      }
    }
  } catch {}
  return Array.from(names).sort();
};

const getSiteDetailsFromOngoing = (siteKey: string) => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const ongoingRaw =
      localStorage.getItem('concrete360_ongoing_sites') ||
      localStorage.getItem('concrete360_sites');
    if (ongoingRaw) {
      const list = JSON.parse(ongoingRaw);
      if (Array.isArray(list)) {
        const found = list.find(
          (s: any) => extractCleanSiteName(s?.name || s?.siteName || s?.id) === cleanSite
        );
        if (found) {
          return {
            clientName: String(found.clientName || found.client || cleanSite).trim(),
            structureElement: String(found.scope || found.element || found.structure || '').trim(),
            mixGrade: String(found.mixGrade || found.grade || found.defaultConcreteGrade || 'M25')
              .toUpperCase()
              .slice(0, 3)
          };
        }
      }
    }
  } catch {}
  return { clientName: cleanSite, structureElement: '', mixGrade: 'M25' };
};

const loadAggregateReports = (): AggregateSieveReport[] => {
  try {
    const raw = localStorage.getItem(AGGREGATE_SIEVE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const loadMSandReports = (): MSandSieveReport[] => {
  try {
    const raw = localStorage.getItem(MSAND_SIEVE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const loadAivReports = (): AivTestReport[] => {
  try {
    const raw = localStorage.getItem(AIV_TEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const createEmptyAggregateForm = (): Omit<AggregateSieveReport, 'id'> => ({
  testDate: getTodayLocalIso(),
  sourceQuarry: '',
  condition: 'Oven Dried / Dry',
  initialWeight20: '',
  initialWeight10: '',
  weights20: {},
  weights10: {},
  observations: '',
  testedBy: 'Lab Technician / QC Officer',
  checkedBy: 'Quality Control Engineer',
  approvedBy: 'Resident Engineer / QA Head'
});

const createEmptyMSandForm = (): Omit<MSandSieveReport, 'id'> => ({
  testDate: getTodayLocalIso(),
  sourceQuarry: '',
  initialWeight: '',
  weights: {},
  observations: '',
  testedBy: 'Lab Technician / QC Officer',
  checkedBy: 'Quality Control Engineer',
  approvedBy: 'Quality Head / Plant Incharge'
});

const createEmptyAivForm = (): Omit<AivTestReport, 'id'> => ({
  reportRef: '',
  testDate: getTodayLocalIso(),
  sourceQuarry: '',
  aggregateType: '20 mm',
  testFraction: 'Passing 22.5 mm & Retained on 20 mm',
  sampleCondition: 'Oven Dried (100-110°C for 4 hrs)',
  hammerBlows: '15 Blows (Drop Height: 380 ± 5 mm)',
  appType: 'general',
  trials: [
    { w1: '', w2: '', b: '', c: '' },
    { w1: '', w2: '', b: '', c: '' },
    { w1: '', w2: '', b: '', c: '' }
  ],
  observations: '',
  testedBy: 'Lab Technician / QC Officer',
  checkedBy: 'Quality Control Engineer',
  approvedBy: 'Quality Head / Plant Incharge'
});

const PRINT_BASE_STYLES = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; line-height: 1.4; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
  .header h1 { margin: 0; font-size: 18px; font-weight: 900; letter-spacing: 0.4px; }
  .header p { margin: 2px 0 0 0; font-size: 10px; color: #334155; }
  .header p.company-addr { font-weight: 600; color: #0f172a; }
  .meta-right { text-align: right; font-size: 10px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
  th, td { border: 1px solid #334155; padding: 6px 8px; text-align: left; font-size: 10px; }
  th { background: #0f172a; color: #ffffff; font-size: 9px; text-transform: uppercase; text-align: center; }
  .section-title { font-size: 11px; font-weight: 800; margin: 12px 0 6px 0; text-transform: uppercase; border-left: 3px solid #0f172a; padding-left: 6px; page-break-after: avoid; }
  .info-grid td.label { font-weight: 700; background: #f1f5f9; width: 22%; }
  .reading-table td { text-align: center; font-weight: 600; }
  .remarks-box { border: 1px solid #334155; padding: 8px; min-height: 55px; margin-bottom: 36px; font-size: 10px; page-break-inside: avoid; }
  .signatures { display: flex; justify-content: space-between; text-align: center; margin-top: 24px; font-size: 10px; page-break-inside: avoid; }
  .sig-col { width: 30%; border-top: 1px solid #334155; padding-top: 5px; }
  .footer { margin-top: 24px; border-top: 1px solid #cbd5e1; padding-top: 6px; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748b; }
`;

export const AtSiteTestsPage: React.FC = () => {
  const sessionUser = getSessionUser();
  const canCreate = canCreateRecords(sessionUser);
  const canEditOrDelete = isAdminUser(sessionUser);
  const [activeSiteInfo, setActiveSiteInfo] = useState(getOngoingSiteDetails());
  const currentSiteKey = activeSiteInfo.siteName;

  const [companyPrintInfo, setCompanyPrintInfo] = useState<CompanyPrintInfo>(() =>
    readCompanyPrintInfo()
  );

  // Collapsible Cast Schedule Dropdown State
  const [isScheduleOpen, setIsScheduleOpen] = useState<boolean>(false);

  // Single Toggleable Lab Reports Panel (Aggregate, M-Sand, or AIV via buttons — not stacked)
  const [openLabPanel, setOpenLabPanel] = useState<'none' | 'aggregate' | 'msand' | 'aiv'>('none');

  // ==================== AGGREGATE SIEVE TEST STATE ====================
  const [aggReports, setAggReports] = useState<AggregateSieveReport[]>(() => loadAggregateReports());
  const [isAggModalOpen, setIsAggModalOpen] = useState(false);
  const [editingAggId, setEditingAggId] = useState<string | null>(null);
  const [aggForm, setAggForm] = useState<Omit<AggregateSieveReport, 'id'>>(() => createEmptyAggregateForm());

  const aggSieve20 = useMemo(
    () => computeSieveRows(COARSE_20MM_SIEVES, aggForm.weights20, aggForm.initialWeight20),
    [aggForm.weights20, aggForm.initialWeight20]
  );

  const aggSieve10 = useMemo(
    () => computeSieveRows(COARSE_10MM_SIEVES, aggForm.weights10, aggForm.initialWeight10),
    [aggForm.weights10, aggForm.initialWeight10]
  );

  const saveAggReportsLocal = (updated: AggregateSieveReport[]) => {
    setAggReports(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(AGGREGATE_SIEVE_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save aggregate sieve reports', e);
      }
    });
    cloudStorage.markLocalWrite();
  };

  const handleOpenAddAgg = () => {
    if (!canCreate) return;
    setEditingAggId(null);
    setAggForm(createEmptyAggregateForm());
    setIsAggModalOpen(true);
  };

  const handleOpenEditAgg = (report: AggregateSieveReport) => {
    if (!canEditOrDelete) return;
    setEditingAggId(report.id);
    setAggForm({
      testDate: report.testDate,
      sourceQuarry: report.sourceQuarry || '',
      condition: report.condition || 'Oven Dried / Dry',
      initialWeight20: report.initialWeight20 || '',
      initialWeight10: report.initialWeight10 || '',
      weights20: { ...(report.weights20 || {}) },
      weights10: { ...(report.weights10 || {}) },
      observations: report.observations || '',
      testedBy: report.testedBy || 'Lab Technician / QC Officer',
      checkedBy: report.checkedBy || 'Quality Control Engineer',
      approvedBy: report.approvedBy || 'Resident Engineer / QA Head'
    });
    setIsAggModalOpen(true);
  };

  const handleDeleteAgg = async (id: string) => {
    if (!canEditOrDelete) return;
    if (!window.confirm('Delete this Aggregate Sieve Analysis report?')) return;
    const updated = aggReports.filter((r) => r.id !== id);
    saveAggReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('aggregate_sieve_reports').delete().eq('id', id);
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: AGGREGATE_SIEVE_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }
  };

  const handleSubmitAgg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || (editingAggId && !canEditOrDelete)) return;

    const payload: AggregateSieveReport = {
      id: editingAggId || `AGG-${Date.now()}`,
      testDate: aggForm.testDate,
      sourceQuarry: aggForm.sourceQuarry.trim(),
      condition: aggForm.condition.trim() || 'Oven Dried / Dry',
      initialWeight20: (aggForm.initialWeight20 || '').trim(),
      initialWeight10: (aggForm.initialWeight10 || '').trim(),
      weights20: { ...aggForm.weights20 },
      weights10: { ...aggForm.weights10 },
      observations: aggForm.observations.trim(),
      testedBy: aggForm.testedBy.trim() || 'Lab Technician / QC Officer',
      checkedBy: aggForm.checkedBy.trim() || 'Quality Control Engineer',
      approvedBy: aggForm.approvedBy.trim() || 'Resident Engineer / QA Head'
    };

    const updated = editingAggId
      ? aggReports.map((r) => (r.id === editingAggId ? payload : r))
      : [payload, ...aggReports];
    saveAggReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('aggregate_sieve_reports').upsert(
        {
          id: payload.id,
          test_date: payload.testDate,
          source_quarry: payload.sourceQuarry,
          condition: payload.condition,
          weights_20: payload.weights20,
          weights_10: payload.weights10,
          observations: payload.observations,
          tested_by: payload.testedBy,
          checked_by: payload.checkedBy,
          approved_by: payload.approvedBy,
          raw_data: payload,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: AGGREGATE_SIEVE_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }

    setOpenLabPanel('aggregate');
    setIsAggModalOpen(false);
  };

  const handlePrintAggregateReport = (report: AggregateSieveReport) => {
    const win = window.open('', '_blank');
    if (!win) return;

    const company = readCompanyPrintInfo();
    const s20 = computeSieveRows(COARSE_20MM_SIEVES, report.weights20 || {}, report.initialWeight20);
    const s10 = computeSieveRows(COARSE_10MM_SIEVES, report.weights10 || {}, report.initialWeight10);

    const buildSieveTable = (title: string, calc: ReturnType<typeof computeSieveRows>) => `
      <div class="section-title">${title}</div>
      <table class="reading-table">
        <thead>
          <tr>
            <th>IS Sieve Size</th>
            <th>Retained Weight (g)</th>
            <th>Cumulative Retained (g)</th>
            <th>% Cum. Retained</th>
            <th>% Passing</th>
            <th>IS 383 Limit (%)</th>
          </tr>
        </thead>
        <tbody>
          ${calc.rows
            .map(
              (r) => `
            <tr>
              <td>${r.label}</td>
              <td>${calc.totalWeight > 0 ? r.ret : ''}</td>
              <td>${calc.totalWeight > 0 ? r.cumRetained : ''}</td>
              <td>${calc.totalWeight > 0 ? `${r.pctCumRet}%` : ''}</td>
              <td><strong>${calc.totalWeight > 0 ? `${r.pctPassing}%` : ''}</strong></td>
              <td>${r.limitLabel}</td>
            </tr>
          `
            )
            .join('')}
          <tr style="background:#f1f5f9;font-weight:800;">
            <td>Total Sieved Weight</td>
            <td>${calc.totalWeight} g${calc.initialWeight > 0 ? ` / Initial: ${calc.initialWeight} g` : ''}</td>
            <td colspan="2" style="text-align:right;">${calc.lossPct !== null ? `Sieving Loss: ${calc.lossPct}% (${calc.lossOk ? '≤1% OK' : '>1% Re-test'}) • ` : ''}Conformance:</td>
            <td colspan="2">${calc.conforms === null ? '—' : calc.conforms ? 'Conforming' : 'Non-Conforming'}</td>
          </tr>
        </tbody>
      </table>
    `;

    win.document.write(`
      <html>
        <head>
          <title>Aggregate Sieve Analysis Report - ${formatDateDDMMYYYY(report.testDate)}</title>
          <style>${PRINT_BASE_STYLES}</style>
        </head>
        <body>
          ${buildPrintCompanyBlock(
            company,
            'Quality Control &amp; Testing Laboratory &bull; Sieve Analysis of Coarse Aggregates (IS: 2386 Part I &amp; IS: 383:2016)',
            `<div><strong>Date:</strong> ${formatDateDDMMYYYY(report.testDate)}</div>`
          )}

          <table class="info-grid">
            <tr>
              <td class="label">Sample Tested</td>
              <td style="width:28%;">20 mm &amp; 10 mm Coarse Aggregates</td>
              <td class="label">Source / Quarry</td>
              <td style="width:28%;">${report.sourceQuarry || ''}</td>
            </tr>
            <tr>
              <td class="label">Condition</td>
              <td colspan="3">${report.condition || 'Oven Dried / Dry'}</td>
            </tr>
          </table>

          ${buildSieveTable('1. Sieve Analysis of 20 mm Nominal Size Coarse Aggregate', s20)}
          ${buildSieveTable('2. Sieve Analysis of 10 mm Nominal Size Coarse Aggregate', s10)}

          <div class="remarks-box">
            <strong>Observations &amp; Test Verdict:</strong><br/>
            ${report.observations || ''}
          </div>

          <div class="signatures">
            <div class="sig-col"><strong>Tested By</strong><br/>${report.testedBy || 'Lab Technician / QC Officer'}</div>
            <div class="sig-col"><strong>Checked By</strong><br/>${report.checkedBy || 'Quality Control Engineer'}</div>
            <div class="sig-col"><strong>Approved By</strong><br/>${report.approvedBy || 'Resident Engineer / QA Head'}</div>
          </div>

          <div class="footer">
            <span>${company.name} &bull; ${company.address}</span>
            <span>IS 383:2016 / IS 2386 Part I &bull; Page 1 of 1</span>
          </div>

          <script>
            (function () {
              var printed = false;
              function triggerPrint() {
                if (printed) return;
                printed = true;
                requestAnimationFrame(function () {
                  setTimeout(function () {
                    window.print();
                  }, 150);
                });
              }

              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }

              var safetyTimer = setTimeout(triggerPrint, 2500);
              Promise.all(
                imgs.map(function (img) {
                  var loadPromise = img.complete
                    ? Promise.resolve()
                    : new Promise(function (res) {
                        img.addEventListener('load', res, { once: true });
                        img.addEventListener('error', res, { once: true });
                      });
                  return loadPromise.then(function () {
                    if (typeof img.decode === 'function') {
                      return img.decode().catch(function () {});
                    }
                  });
                })
              ).then(function () {
                clearTimeout(safetyTimer);
                triggerPrint();
              });
            })();
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  // ==================== M-SAND SIEVE TEST STATE ====================
  const [msandReports, setMsandReports] = useState<MSandSieveReport[]>(() => loadMSandReports());
  const [isMsandModalOpen, setIsMsandModalOpen] = useState(false);
  const [editingMsandId, setEditingMsandId] = useState<string | null>(null);
  const [msandForm, setMsandForm] = useState<Omit<MSandSieveReport, 'id'>>(() =>
    createEmptyMSandForm()
  );

  const msandCalc = useMemo(
    () => computeMSandSieve(msandForm.weights, msandForm.initialWeight),
    [msandForm.weights, msandForm.initialWeight]
  );

  const saveMSandReportsLocal = (updated: MSandSieveReport[]) => {
    setMsandReports(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(MSAND_SIEVE_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save M-Sand sieve reports', e);
      }
    });
    cloudStorage.markLocalWrite();
  };

  const handleOpenAddMSand = () => {
    if (!canCreate) return;
    setEditingMsandId(null);
    setMsandForm(createEmptyMSandForm());
    setIsMsandModalOpen(true);
  };

  const handleOpenEditMSand = (rep: MSandSieveReport) => {
    if (!canEditOrDelete) return;
    setEditingMsandId(rep.id);
    setMsandForm({
      testDate: rep.testDate,
      sourceQuarry: rep.sourceQuarry || '',
      initialWeight: rep.initialWeight || '',
      weights: { ...(rep.weights || {}) },
      observations: rep.observations || '',
      testedBy: rep.testedBy || 'Lab Technician / QC Officer',
      checkedBy: rep.checkedBy || 'Quality Control Engineer',
      approvedBy: rep.approvedBy || 'Quality Head / Plant Incharge'
    });
    setIsMsandModalOpen(true);
  };

  const handleDeleteMSand = async (id: string) => {
    if (!canEditOrDelete) return;
    if (!window.confirm('Delete this M-Sand Sieve Analysis report?')) return;
    const updated = msandReports.filter((r) => r.id !== id);
    saveMSandReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('msand_sieve_reports').delete().eq('id', id);
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: MSAND_SIEVE_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }
  };

  const handleSubmitMSand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || (editingMsandId && !canEditOrDelete)) return;

    const payload: MSandSieveReport = {
      id: editingMsandId || `MSAND-${Date.now()}`,
      testDate: msandForm.testDate,
      sourceQuarry: msandForm.sourceQuarry.trim(),
      initialWeight: (msandForm.initialWeight || '').trim(),
      weights: { ...msandForm.weights },
      observations: msandForm.observations.trim(),
      testedBy: msandForm.testedBy.trim() || 'Lab Technician / QC Officer',
      checkedBy: msandForm.checkedBy.trim() || 'Quality Control Engineer',
      approvedBy: msandForm.approvedBy.trim() || 'Quality Head / Plant Incharge'
    };

    const updated = editingMsandId
      ? msandReports.map((r) => (r.id === editingMsandId ? payload : r))
      : [payload, ...msandReports];
    saveMSandReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('msand_sieve_reports').upsert(
        {
          id: payload.id,
          test_date: payload.testDate,
          source_quarry: payload.sourceQuarry,
          weights: payload.weights,
          observations: payload.observations,
          tested_by: payload.testedBy,
          checked_by: payload.checkedBy,
          approved_by: payload.approvedBy,
          raw_data: payload,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: MSAND_SIEVE_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }

    setOpenLabPanel('msand');
    setIsMsandModalOpen(false);
  };

  const handlePrintMSandReport = (rep: MSandSieveReport) => {
    const win = window.open('', '_blank');
    if (!win) return;

    const company = readCompanyPrintInfo();
    const calc = computeMSandSieve(rep.weights || {}, rep.initialWeight);
    const rowsHtml = calc.rows
      .map(
        (r) => `
      <tr>
        <td><strong>${r.label}</strong></td>
        <td>${calc.totalWeight > 0 ? r.ret : ''}</td>
        <td>${calc.totalWeight > 0 ? r.cumRetained : ''}</td>
        <td>${calc.totalWeight > 0 ? `${r.pctCumRet}%` : ''}</td>
        <td><strong>${calc.totalWeight > 0 ? `${r.pctPassing}%` : ''}</strong></td>
        <td>${r.zoneLabels[0]}</td>
        <td>${r.zoneLabels[1]}</td>
        <td>${r.zoneLabels[2]}</td>
        <td>${r.zoneLabels[3]}</td>
      </tr>
    `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>M-Sand Sieve Analysis Report - ${formatDateDDMMYYYY(rep.testDate)}</title>
          <style>
            ${PRINT_BASE_STYLES}
            th, td { padding: 5px 6px; font-size: 9.5px; }
            th { font-size: 8.5px; }
            .reading-table td, table td { text-align: center; }
            .info-grid td { text-align: left; }
            .summary-grid { display: flex; gap: 10px; margin-bottom: 12px; }
            .summary-box { flex: 1; border: 1px solid #334155; background: #f8fafc; padding: 8px; font-size: 10px; }
          </style>
        </head>
        <body>
          ${buildPrintCompanyBlock(
            company,
            'Quality Control &amp; Testing Laboratory &bull; Sieve Analysis of M-Sand / Fine Aggregate (IS: 2386 Part I &amp; IS: 383:2016)',
            `<div><strong>Date:</strong> ${formatDateDDMMYYYY(rep.testDate)}</div>`
          )}

          <table class="info-grid">
            <tr>
              <td class="label">Material Tested</td>
              <td style="width:28%;">Manufactured Sand (M-Sand)</td>
              <td class="label">Source / Quarry</td>
              <td style="width:28%;">${rep.sourceQuarry || ''}</td>
            </tr>
            <tr>
              <td class="label">Total Sample Wt. (g)</td>
              <td><strong>${calc.initialWeight > 0 ? `${calc.initialWeight} g` : `${calc.totalWeight} g`}</strong></td>
              <td class="label">Sieved Wt. / Loss</td>
              <td><strong>${calc.totalWeight} g</strong>${calc.lossPct !== null ? ` (Loss: ${calc.lossPct}% ${calc.lossOk ? '✓ ≤1%' : '⚠ >1%'})` : ''}</td>
            </tr>
          </table>

          <div class="section-title">Gradation Test &amp; IS 383:2016 Zone Grading Limits for Fine Aggregates</div>
          <table>
            <thead>
              <tr>
                <th>IS Sieve Size</th>
                <th>Ret. Wt. (g)</th>
                <th>Cum. Ret. Wt. (g)</th>
                <th>% Cum. Ret.</th>
                <th>% Passing</th>
                <th>Zone I</th>
                <th>Zone II</th>
                <th>Zone III</th>
                <th>Zone IV</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr style="background:#f1f5f9;font-weight:800;">
                <td>Total / Sum (Σ)</td>
                <td>${calc.totalWeight} g</td>
                <td>—</td>
                <td>Σ = ${calc.sumPctCumRetForFM}</td>
                <td colspan="5" style="text-align:left;font-weight:400;font-size:8.5px;">*For crushed sand, up to 20% passing 150 µm is permissible per IS 383 Table 9.</td>
              </tr>
            </tbody>
          </table>

          <div class="summary-grid">
            <div class="summary-box"><strong>Fineness Modulus (FM):</strong><br/>${calc.fm !== null ? calc.fm : '—'}</div>
            <div class="summary-box"><strong>Determined Grading Zone:</strong><br/>${calc.zone}</div>
            <div class="summary-box"><strong>Pan / Micro-fines (&lt; 150 µm):</strong><br/>${calc.siltPct !== null ? `${calc.siltPct}%` : '—'} (Ref Max 15%)</div>
            <div class="summary-box"><strong>Overall Conformance:</strong><br/>${calc.conforms === null ? '—' : calc.conforms ? 'Conforming' : 'Non-Conforming'}</div>
          </div>

          <div class="remarks-box">
            <strong>Observations &amp; Test Remarks:</strong><br/>
            ${rep.observations || ''}
          </div>

          <div class="signatures">
            <div class="sig-col"><strong>Tested By</strong><br/>${rep.testedBy || 'Lab Technician / QC Officer'}</div>
            <div class="sig-col"><strong>Checked By</strong><br/>${rep.checkedBy || 'Quality Control Engineer'}</div>
            <div class="sig-col"><strong>Approved By</strong><br/>${rep.approvedBy || 'Quality Head / Plant Incharge'}</div>
          </div>

          <div class="footer">
            <span>${company.name} &bull; ${company.address}</span>
            <span>IS 383:2016 / IS 2386 Part I &bull; Page 1 of 1</span>
          </div>

          <script>
            (function () {
              var printed = false;
              function triggerPrint() {
                if (printed) return;
                printed = true;
                requestAnimationFrame(function () {
                  setTimeout(function () {
                    window.print();
                  }, 150);
                });
              }

              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }

              var safetyTimer = setTimeout(triggerPrint, 2500);
              Promise.all(
                imgs.map(function (img) {
                  var loadPromise = img.complete
                    ? Promise.resolve()
                    : new Promise(function (res) {
                        img.addEventListener('load', res, { once: true });
                        img.addEventListener('error', res, { once: true });
                      });
                  return loadPromise.then(function () {
                    if (typeof img.decode === 'function') {
                      return img.decode().catch(function () {});
                    }
                  });
                })
              ).then(function () {
                clearTimeout(safetyTimer);
                triggerPrint();
              });
            })();
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  // ==================== AGGREGATE IMPACT VALUE (AIV) TEST STATE ====================
  const [aivReports, setAivReports] = useState<AivTestReport[]>(() => loadAivReports());
  const [isAivModalOpen, setIsAivModalOpen] = useState(false);
  const [editingAivId, setEditingAivId] = useState<string | null>(null);
  const [aivForm, setAivForm] = useState<Omit<AivTestReport, 'id'>>(() => createEmptyAivForm());

  const aivCalc = useMemo(
    () => computeAiv(aivForm.trials, aivForm.appType),
    [aivForm.trials, aivForm.appType]
  );

  const saveAivReportsLocal = (updated: AivTestReport[]) => {
    setAivReports(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(AIV_TEST_STORAGE_KEY, JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save AIV test reports', e);
      }
    });
    cloudStorage.markLocalWrite();
  };

  const handleOpenAddAiv = () => {
    if (!canCreate) return;
    setEditingAivId(null);
    setAivForm(createEmptyAivForm());
    setIsAivModalOpen(true);
  };

  const handleOpenEditAiv = (rep: AivTestReport) => {
    if (!canEditOrDelete) return;
    setEditingAivId(rep.id);
    setAivForm({
      reportRef: rep.reportRef || '',
      testDate: rep.testDate,
      sourceQuarry: rep.sourceQuarry || '',
      aggregateType: rep.aggregateType || '20 mm',
      testFraction: rep.testFraction || 'Passing 22.5 mm & Retained on 20 mm',
      sampleCondition: rep.sampleCondition || 'Oven Dried (100-110°C for 4 hrs)',
      hammerBlows: rep.hammerBlows || '15 Blows (Drop Height: 380 ± 5 mm)',
      appType: rep.appType === 'wearing' ? 'wearing' : 'general',
      trials: [
        { ...(rep.trials?.[0] || { w1: '', w2: '', b: '', c: '' }) },
        { ...(rep.trials?.[1] || { w1: '', w2: '', b: '', c: '' }) },
        { ...(rep.trials?.[2] || { w1: '', w2: '', b: '', c: '' }) }
      ],
      observations: rep.observations || '',
      testedBy: rep.testedBy || 'Lab Technician / QC Officer',
      checkedBy: rep.checkedBy || 'Quality Control Engineer',
      approvedBy: rep.approvedBy || 'Quality Head / Plant Incharge'
    });
    setIsAivModalOpen(true);
  };

  const handleDeleteAiv = async (id: string) => {
    if (!canEditOrDelete) return;
    if (!window.confirm('Delete this Aggregate Impact Value (AIV) report?')) return;
    const updated = aivReports.filter((r) => r.id !== id);
    saveAivReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('aiv_test_reports').delete().eq('id', id);
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: AIV_TEST_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }
  };

  const updateAivTrial = (idx: 0 | 1 | 2, field: keyof AivTrialEntry, value: string) => {
    setAivForm((prev) => {
      const nextTrials: [AivTrialEntry, AivTrialEntry, AivTrialEntry] = [
        { ...prev.trials[0] },
        { ...prev.trials[1] },
        { ...prev.trials[2] }
      ];
      nextTrials[idx] = { ...nextTrials[idx], [field]: value };
      return { ...prev, trials: nextTrials };
    });
  };

  const handleSubmitAiv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || (editingAivId && !canEditOrDelete)) return;

    const payload: AivTestReport = {
      id: editingAivId || `AIV-${Date.now()}`,
      reportRef: aivForm.reportRef.trim(),
      testDate: aivForm.testDate,
      sourceQuarry: aivForm.sourceQuarry.trim(),
      aggregateType: aivForm.aggregateType.trim() || '20 mm',
      testFraction: aivForm.testFraction.trim() || 'Passing 22.5 mm & Retained on 20 mm',
      sampleCondition: aivForm.sampleCondition.trim() || 'Oven Dried (100-110°C for 4 hrs)',
      hammerBlows: aivForm.hammerBlows.trim() || '15 Blows (Drop Height: 380 ± 5 mm)',
      appType: aivForm.appType,
      trials: [
        { ...aivForm.trials[0] },
        { ...aivForm.trials[1] },
        { ...aivForm.trials[2] }
      ],
      observations: aivForm.observations.trim(),
      testedBy: aivForm.testedBy.trim() || 'Lab Technician / QC Officer',
      checkedBy: aivForm.checkedBy.trim() || 'Quality Control Engineer',
      approvedBy: aivForm.approvedBy.trim() || 'Quality Head / Plant Incharge'
    };

    const updated = editingAivId
      ? aivReports.map((r) => (r.id === editingAivId ? payload : r))
      : [payload, ...aivReports];
    saveAivReportsLocal(updated);

    if (supabase) {
      const { error } = await (supabase as any).from('aiv_test_reports').upsert(
        {
          id: payload.id,
          report_ref: payload.reportRef,
          test_date: payload.testDate,
          source_quarry: payload.sourceQuarry,
          aggregate_type: payload.aggregateType,
          test_fraction: payload.testFraction,
          sample_condition: payload.sampleCondition,
          hammer_blows: payload.hammerBlows,
          app_type: payload.appType,
          trials: payload.trials,
          observations: payload.observations,
          tested_by: payload.testedBy,
          checked_by: payload.checkedBy,
          approved_by: payload.approvedBy,
          raw_data: payload,
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );
      if (error) {
        await (supabase as any).from('app_data_store').upsert(
          { storage_key: AIV_TEST_STORAGE_KEY, data: updated, updated_at: new Date().toISOString() },
          { onConflict: 'storage_key' }
        );
      } else {
        await cloudStorage.pullFromCloud({ force: true, silent: true });
      }
    }

    setOpenLabPanel('aiv');
    setIsAivModalOpen(false);
  };

  const handlePrintAivReport = (rep: AivTestReport) => {
    const win = window.open('', '_blank');
    if (!win) return;

    const company = readCompanyPrintInfo();
    const calc = computeAiv(rep.trials, rep.appType);
    const valOrBlank = (raw: string) => (raw !== '' ? raw : '');

    win.document.write(`
      <html>
        <head>
          <title>Aggregate Impact Value (AIV) Test Report - ${formatDateDDMMYYYY(rep.testDate)}</title>
          <style>
            ${PRINT_BASE_STYLES}
            .center { text-align: center; }
          </style>
        </head>
        <body>
          ${buildPrintCompanyBlock(
            company,
            'Quality Control &amp; Testing Laboratory &bull; Aggregate Impact Value (AIV) Test (IS: 2386 Part IV &amp; IS: 383:2016)',
            `<div><strong>Report Ref:</strong> ${rep.reportRef || '—'}</div><div><strong>Date:</strong> ${formatDateDDMMYYYY(rep.testDate)}</div>`
          )}

          <table class="info-grid">
            <tr>
              <td class="label">Aggregate Type</td>
              <td style="width:28%;">${rep.aggregateType || '20 mm'}</td>
              <td class="label">Source / Quarry</td>
              <td style="width:28%;">${rep.sourceQuarry || ''}</td>
            </tr>
            <tr>
              <td class="label">Test Fraction</td>
              <td>${rep.testFraction || 'Passing 22.5 mm &amp; Retained on 20 mm'}</td>
              <td class="label">Sample Condition</td>
              <td>${rep.sampleCondition || 'Oven Dried (100-110°C for 4 hrs)'}</td>
            </tr>
            <tr>
              <td class="label">No. of Hammer Blows</td>
              <td colspan="3">${rep.hammerBlows || '15 Blows (Drop Height: 380 ± 5 mm)'}</td>
            </tr>
          </table>

          <div class="section-title">Aggregate Impact Value (AIV) Test Observations &amp; Calculations</div>
          <table>
            <thead>
              <tr>
                <th style="width:8%;">Sl. No.</th>
                <th>Description of Observation / Parameter</th>
                <th style="width:14%;">Trial 1</th>
                <th style="width:14%;">Trial 2</th>
                <th style="width:14%;">Trial 3</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="center">1</td>
                <td>Weight of empty cylindrical steel cup (W₁) in g</td>
                <td class="center">${valOrBlank(rep.trials[0].w1)}</td>
                <td class="center">${valOrBlank(rep.trials[1].w1)}</td>
                <td class="center">${valOrBlank(rep.trials[2].w1)}</td>
              </tr>
              <tr>
                <td class="center">2</td>
                <td>Weight of cup + oven-dried aggregate sample (W₂) in g</td>
                <td class="center">${valOrBlank(rep.trials[0].w2)}</td>
                <td class="center">${valOrBlank(rep.trials[1].w2)}</td>
                <td class="center">${valOrBlank(rep.trials[2].w2)}</td>
              </tr>
              <tr style="background:#f8fafc;font-weight:700;">
                <td class="center">3</td>
                <td>Net weight of aggregate sample taken, A = (W₂ - W₁) in g</td>
                <td class="center">${calc.trials[0].a > 0 ? calc.trials[0].a : ''}</td>
                <td class="center">${calc.trials[1].a > 0 ? calc.trials[1].a : ''}</td>
                <td class="center">${calc.trials[2].a > 0 ? calc.trials[2].a : ''}</td>
              </tr>
              <tr>
                <td class="center">4</td>
                <td>Fraction passing 2.36 mm IS sieve after 15 blows (B) in g</td>
                <td class="center">${valOrBlank(rep.trials[0].b)}</td>
                <td class="center">${valOrBlank(rep.trials[1].b)}</td>
                <td class="center">${valOrBlank(rep.trials[2].b)}</td>
              </tr>
              <tr>
                <td class="center">5</td>
                <td>Weight of fraction retained on 2.36 mm IS sieve (C) in g</td>
                <td class="center">${valOrBlank(rep.trials[0].c)}</td>
                <td class="center">${valOrBlank(rep.trials[1].c)}</td>
                <td class="center">${valOrBlank(rep.trials[2].c)}</td>
              </tr>
              <tr>
                <td class="center">6</td>
                <td>Percentage weight loss check = [(A - (B+C)) / A] × 100 (Max 1%)</td>
                <td class="center">${calc.trials[0].lossPct !== null ? `${calc.trials[0].lossPct}%` : ''}</td>
                <td class="center">${calc.trials[1].lossPct !== null ? `${calc.trials[1].lossPct}%` : ''}</td>
                <td class="center">${calc.trials[2].lossPct !== null ? `${calc.trials[2].lossPct}%` : ''}</td>
              </tr>
              <tr style="background:#f8fafc;font-weight:700;">
                <td class="center">7</td>
                <td>Aggregate Impact Value (%) = (B / A) × 100</td>
                <td class="center">${calc.trials[0].aivPct !== null ? `${calc.trials[0].aivPct}%` : ''}</td>
                <td class="center">${calc.trials[1].aivPct !== null ? `${calc.trials[1].aivPct}%` : ''}</td>
                <td class="center">${calc.trials[2].aivPct !== null ? `${calc.trials[2].aivPct}%` : ''}</td>
              </tr>
              <tr style="background:#f1f5f9;font-weight:900;">
                <td colspan="2" style="text-align:right;">Mean Aggregate Impact Value (Average of Trials) (%)</td>
                <td colspan="3" class="center">${calc.meanAiv !== null ? `${calc.meanAiv}%` : '—'}</td>
              </tr>
            </tbody>
          </table>

          <div class="section-title">IS: 383:2016 Specification Limits &amp; Compliance Status</div>
          <table>
            <thead>
              <tr>
                <th>Type of Concrete / Application (IS: 383:2016 Clause 5.4)</th>
                <th style="width:20%;">Max. Permissible AIV</th>
                <th style="width:22%;">Applicable Check</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Concrete for wearing surfaces (Runways, Roads, Pavements, Industrial Floors)</td>
                <td class="center"><strong>30%</strong></td>
                <td class="center">${rep.appType === 'wearing' ? '☑ Applicable' : '☐ Applicable'}</td>
              </tr>
              <tr>
                <td>Concrete other than wearing surfaces (General RCC / Structural Concrete)</td>
                <td class="center"><strong>45%</strong></td>
                <td class="center">${rep.appType === 'general' ? '☑ Applicable' : '☐ Applicable'}</td>
              </tr>
              <tr style="background:#f1f5f9;font-weight:800;">
                <td colspan="2">Overall Test Result &amp; Conformance Status</td>
                <td class="center">
                  ${calc.conforms === null ? '☐ Conforming  ☐ Non-Conforming' : calc.conforms ? '☑ Conforming  ☐ Non-Conforming' : '☐ Conforming  ☑ Non-Conforming'}
                </td>
              </tr>
            </tbody>
          </table>

          <div class="remarks-box">
            <strong>Observations &amp; Test Remarks:</strong><br/>
            ${rep.observations || ''}
          </div>

          <div class="signatures">
            <div class="sig-col"><strong>Tested By</strong><br/>${rep.testedBy || 'Lab Technician / QC Officer'}</div>
            <div class="sig-col"><strong>Checked By</strong><br/>${rep.checkedBy || 'Quality Control Engineer'}</div>
            <div class="sig-col"><strong>Approved By</strong><br/>${rep.approvedBy || 'Quality Head / Plant Incharge'}</div>
          </div>

          <div class="footer">
            <span>${company.name} &bull; ${company.address}</span>
            <span>IS: 2386 Part IV / IS: 383:2016 &bull; Page 1 of 1</span>
          </div>

          <script>
            (function () {
              var printed = false;
              function triggerPrint() {
                if (printed) return;
                printed = true;
                requestAnimationFrame(function () {
                  setTimeout(function () {
                    window.print();
                  }, 150);
                });
              }

              var imgs = Array.prototype.slice.call(document.images || []);
              if (imgs.length === 0) {
                triggerPrint();
                return;
              }

              var safetyTimer = setTimeout(triggerPrint, 2500);
              Promise.all(
                imgs.map(function (img) {
                  var loadPromise = img.complete
                    ? Promise.resolve()
                    : new Promise(function (res) {
                        img.addEventListener('load', res, { once: true });
                        img.addEventListener('error', res, { once: true });
                      });
                  return loadPromise.then(function () {
                    if (typeof img.decode === 'function') {
                      return img.decode().catch(function () {});
                    }
                  });
                })
              ).then(function () {
                clearTimeout(safetyTimer);
                triggerPrint();
              });
            })();
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  // ==================== CUBE COMPRESSIVE STRENGTH STATE ====================
  const loadSiteTests = (siteKey: string): ConcreteSiteTest[] => {
    try {
      const saved = localStorage.getItem(`concrete360_site_tests_${siteKey}`);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((t: ConcreteSiteTest) => {
            const cubeList = normalizeTestCubes(t);
            const recomputedStatus = evaluateCubeTestStatus(t.mixGrade, t.ageDays, cubeList);
            return recomputedStatus !== t.testStatus
              ? { ...t, testStatus: recomputedStatus }
              : t;
          });
        }
      }
    } catch {}
    return [];
  };

  const [tests, setTests] = useState<ConcreteSiteTest[]>(() => loadSiteTests(activeSiteInfo.siteName));
  const [searchQuery, setSearchQuery] = useState('');

  const [checkedCubeAlerts, setCheckedCubeAlerts] = useState<Set<string>>(() =>
    readSharedCheckedCubeAlerts()
  );
  const [cubeAlerts, setCubeAlerts] = useState<CubeTestAlertItem[]>(() =>
    computeSharedCubeAlerts(readSharedCheckedCubeAlerts())
  );
  const [isAlertPopupOpen, setIsAlertPopupOpen] = useState<boolean>(false);

  const monthBounds = getCurrentMonthBounds();
  const [fromDate, setFromDate] = useState<string>(monthBounds.start);
  const [toDate, setToDate] = useState<string>(monthBounds.end);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);

  const [uploadingKeys, setUploadingKeys] = useState<string[]>([]);
  const uploadingCubeId = uploadingKeys.length > 0 ? uploadingKeys[0].split(':')[0] : null;
  const isUploadingAnyMedia = uploadingKeys.length > 0;
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [previewVideo, setPreviewVideo] = useState<{ url: string; title: string } | null>(null);

  useEffect(() => {
    return () => {
      if (previewVideo?.url.startsWith('blob:')) {
        URL.revokeObjectURL(previewVideo.url);
      }
    };
  }, [previewVideo]);

  const handleOpenVideoPreview = async (rawUrl: string, title: string) => {
    const localId = parseLocalVideoId(rawUrl);
    if (!localId) {
      setPreviewVideo({ url: rawUrl, title });
      return;
    }

    try {
      const blob = await readVideoBlobLocal(localId);
      if (!blob) {
        window.alert('Local video file was not found in this browser. Re-upload the video or paste a hosted HTTPS link.');
        return;
      }
      const objectUrl = URL.createObjectURL(blob);
      setPreviewVideo({ url: objectUrl, title });
    } catch (err) {
      console.error('Failed to read local video:', err);
      window.alert('Could not open local video preview.');
    }
  };

  const makeEmptyCubeRow = (index: number): CubeFormRow => ({
    id: `CUBE-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`,
    cubeMark: `C-${index}`,
    cubeWeightKg: '',
    failureLoadKn: '',
    photoBefore: '',
    photoAfter: '',
    videoUrl: '',
    videoName: '',
    videoStoragePath: ''
  });

  const createDefaultForm = (siteName: string, mixGrade: string) => {
    const today = getTodayLocalIso();
    const ongoingInfo = getSiteDetailsFromOngoing(siteName);

    return {
      siteName,
      structureElement: ongoingInfo.structureElement || '',
      cubeSizeArea: '150 x 150 x 150 mm (22,500 mm²)',
      mixGrade: ongoingInfo.mixGrade || mixGrade,
      castingDate: today,
      testDate: addDaysIso(today, 7),
      cubes: [makeEmptyCubeRow(1)],
      testedBy: 'Lab Technician / QC Officer',
      checkedBy: 'Quality Control Engineer',
      approvedBy: 'Quality Head / Client Rep.',
      remarks: ''
    };
  };

  const [formData, setFormData] = useState(() =>
    createDefaultForm(activeSiteInfo.siteName, activeSiteInfo.mixGrade)
  );

  const ongoingSiteNames = useMemo(() => getAllOngoingSiteNames(), [currentSiteKey, tests, isModalOpen]);

  const handleSelectOngoingSiteInForm = (nextSite: string) => {
    const ongoingInfo = getSiteDetailsFromOngoing(nextSite);

    setFormData((prev) => ({
      ...prev,
      siteName: nextSite,
      structureElement: ongoingInfo.structureElement || prev.structureElement,
      mixGrade: ongoingInfo.mixGrade || prev.mixGrade
    }));
  };

  const calculatedAgeDays = useMemo(() => {
    const diff = getDiffDaysFromIso(formData.castingDate, formData.testDate);
    return diff >= 0 ? diff : 0;
  }, [formData.castingDate, formData.testDate]);

  const averageStrengthMpa = useMemo(() => {
    const valid = formData.cubes
      .map((c) => calcStrengthFromKn(c.failureLoadKn))
      .filter((v): v is number => v !== null);
    if (valid.length === 0) return null;
    const avg = valid.reduce((sum, v) => sum + v, 0) / valid.length;
    return Number(avg.toFixed(2));
  }, [formData.cubes]);

  useEffect(() => {
    void cloudStorage.pullFromCloud({ silent: true });

    const handlePrefill = () => {
      const prefill = consumeCubeTestPrefill();
      if (!prefill || !canCreate) return;
      const targetSite = extractCleanSiteName(prefill.siteName);
      const ongoingInfo = getSiteDetailsFromOngoing(targetSite);
      const safeGrade = ['M15', 'M20', 'M25', 'M30', 'M35', 'M40', 'M45', 'M50'].includes(
        String(prefill.mixGrade || '').toUpperCase()
      )
        ? String(prefill.mixGrade).toUpperCase()
        : ongoingInfo.mixGrade || 'M25';
      const count = Math.max(1, prefill.cubesCount || 3);
      setEditingTestId(null);
      setFormData({
        siteName: targetSite,
        structureElement: prefill.siteLocation
          ? `${ongoingInfo.structureElement || 'Structural Element'} (${prefill.siteLocation})`
          : ongoingInfo.structureElement || '',
        cubeSizeArea: '150 x 150 x 150 mm (22,500 mm²)',
        mixGrade: safeGrade,
        castingDate: prefill.castingDate,
        testDate: prefill.testDate || addDaysIso(prefill.castingDate, prefill.ageDays || 7),
        cubes: Array.from({ length: count }, (_, idx) => makeEmptyCubeRow(idx + 1)),
        testedBy: 'Lab Technician / QC Officer',
        checkedBy: 'Quality Control Engineer',
        approvedBy: 'Quality Head / Client Rep.',
        remarks: `${prefill.ageDays}-Day IS: 516 Cube Set (${count} Cubes) • Cast ${formatDateDDMMYYYY(prefill.castingDate)}`
      });
      setIsAlertPopupOpen(false);
      setIsModalOpen(true);
    };

    handlePrefill();

    const handleSync = () => {
      const details = getOngoingSiteDetails();
      setActiveSiteInfo(details);
      setTests((prev) => mergeSiteTestsPreservingMedia(loadSiteTests(details.siteName), prev));
      setAggReports(loadAggregateReports());
      setMsandReports(loadMSandReports());
      setAivReports(loadAivReports());
      setCompanyPrintInfo(readCompanyPrintInfo());
      const latestChecked = readSharedCheckedCubeAlerts();
      setCheckedCubeAlerts(latestChecked);
      setCubeAlerts(computeSharedCubeAlerts(latestChecked));
    };

    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_site_tests_updated', handleSync);
    window.addEventListener('concrete360_lab_reports_updated', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_company_updated', handleSync);
    window.addEventListener(CUBE_ALERTS_EVENT, handleSync);
    window.addEventListener(CUBE_PREFILL_EVENT, handlePrefill);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_site_tests_updated', handleSync);
      window.removeEventListener('concrete360_lab_reports_updated', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_company_updated', handleSync);
      window.removeEventListener(CUBE_ALERTS_EVENT, handleSync);
      window.removeEventListener(CUBE_PREFILL_EVENT, handlePrefill);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const handleMarkCubeAlertChecked = (alertKey: string) => {
    cloudStorage.markLocalWrite();
    const nextChecked = persistCheckedCubeAlert(alertKey);
    setCheckedCubeAlerts(nextChecked);
    const remaining = computeSharedCubeAlerts(nextChecked);
    setCubeAlerts(remaining);
    if (remaining.length === 0) {
      setIsAlertPopupOpen(false);
    }
  };

  const handleOpenThreeCubeTestSheet = (target: {
    siteName: string;
    siteLocation?: string;
    castingDate: string;
    testDate: string;
    mixGrade: string;
    ageDays: 7 | 28;
  }) => {
    if (!canCreate) return;
    const cleanTarget = extractCleanSiteName(target.siteName);
    const ongoingInfo = getSiteDetailsFromOngoing(cleanTarget);
    const safeGrade = ['M15', 'M20', 'M25', 'M30', 'M35', 'M40', 'M45', 'M50'].includes(
      String(target.mixGrade || '').toUpperCase()
    )
      ? String(target.mixGrade).toUpperCase()
      : ongoingInfo.mixGrade || 'M25';

    setEditingTestId(null);
    setFormData({
      siteName: cleanTarget,
      structureElement: target.siteLocation
        ? `${ongoingInfo.structureElement || 'Structural Element'} (${target.siteLocation})`
        : ongoingInfo.structureElement || '',
      cubeSizeArea: '150 x 150 x 150 mm (22,500 mm²)',
      mixGrade: safeGrade,
      castingDate: target.castingDate,
      testDate: target.testDate,
      cubes: [makeEmptyCubeRow(1), makeEmptyCubeRow(2), makeEmptyCubeRow(3)],
      testedBy: 'Lab Technician / QC Officer',
      checkedBy: 'Quality Control Engineer',
      approvedBy: 'Quality Head / Client Rep.',
      remarks: `${target.ageDays}-Day IS: 516 Cube Set (3 Cubes) • Cast ${formatDateDDMMYYYY(target.castingDate)}`
    });
    setIsAlertPopupOpen(false);
    setIsModalOpen(true);
  };

  const saveToStorage = async (updatedList: ConcreteSiteTest[]) => {
    setTests(updatedList);
    const storageKey = `concrete360_site_tests_${currentSiteKey}`;
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedList));
      window.dispatchEvent(new CustomEvent('concrete360_site_tests_updated', { detail: updatedList }));
    } catch (e) {
      // Fallback on QuotaExceededError: preserve all cube readings & video links while trimming older inline base64 photos
      try {
        const trimmed = updatedList.map((item, idx) => {
          if (idx === 0) return item;
          return {
            ...item,
            photoBefore: item.photoBefore?.startsWith('data:') ? undefined : item.photoBefore,
            photoAfter: item.photoAfter?.startsWith('data:') ? undefined : item.photoAfter,
            cubes: Array.isArray(item.cubes)
              ? item.cubes.map((c) => ({
                  ...c,
                  photoBefore: c.photoBefore?.startsWith('data:') ? undefined : c.photoBefore,
                  photoAfter: c.photoAfter?.startsWith('data:') ? undefined : c.photoAfter
                }))
              : item.cubes
          };
        });
        localStorage.setItem(storageKey, JSON.stringify(trimmed));
        window.dispatchEvent(new CustomEvent('concrete360_site_tests_updated', { detail: updatedList }));
      } catch (innerErr) {
        console.error('Failed to update storage', e, innerErr);
      }
    }
  };

  const filteredTests = useMemo(() => {
    return tests.filter((t) => {
      if (fromDate && t.testDate < fromDate) return false;
      if (toDate && t.testDate > toDate) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      const cubeList = normalizeTestCubes(t);
      const anyMarkMatch = cubeList.some((c) => (c.cubeMark || '').toLowerCase().includes(q));
      return (
        anyMarkMatch ||
        (t.cubeMark || '').toLowerCase().includes(q) ||
        (t.mixGrade || '').toLowerCase().includes(q) ||
        (t.id || '').toLowerCase().includes(q) ||
        (t.siteKey || '').toLowerCase().includes(q) ||
        (t.remarks && t.remarks.toLowerCase().includes(q))
      );
    });
  }, [tests, fromDate, toDate, searchQuery]);

  const cubeScheduleRows = useMemo(() => {
    const allRows = computeSharedCubeSchedule();
    return allRows.filter((row) => {
      if (fromDate && row.castDate < fromDate) return false;
      if (toDate && row.castDate > toDate) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        row.siteName.toLowerCase().includes(q) ||
        row.siteLocation.toLowerCase().includes(q) ||
        row.mixGrade.toLowerCase().includes(q)
      );
    });
  }, [fromDate, toDate, searchQuery, checkedCubeAlerts, cubeAlerts]);

  const stats = useMemo(() => {
    const totalReports = filteredTests.length;
    const totalCubes = filteredTests.reduce((sum, t) => sum + normalizeTestCubes(t).length, 0);
    const passed = filteredTests.filter((t) => t.testStatus === 'PASSED').length;
    const pending = filteredTests.filter((t) => t.testStatus === 'PENDING').length;
    const latestWithResults = filteredTests.find((t) =>
      normalizeTestCubes(t).some(
        (c) => (c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn)) !== null
      )
    );
    const latestResultSummary = latestWithResults
      ? normalizeTestCubes(latestWithResults)
          .map((c) => c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn))
          .filter((v): v is number => v !== null && v !== undefined)
          .join(' / ')
      : '0.00';
    return { totalReports, totalCubes, passed, pending, latestResultSummary };
  }, [filteredTests]);

  const handleAddCubeRow = () => {
    setFormData((prev) => ({
      ...prev,
      cubes: [...prev.cubes, makeEmptyCubeRow(prev.cubes.length + 1)]
    }));
  };

  const handleRemoveCubeRow = (cubeId: string) => {
    setFormData((prev) => {
      if (prev.cubes.length <= 1) return prev;
      return {
        ...prev,
        cubes: prev.cubes.filter((c) => c.id !== cubeId)
      };
    });
  };

  const updateCubeField = (
    cubeId: string,
    field: keyof Omit<CubeFormRow, 'id'>,
    value: string
  ) => {
    setFormData((prev) => ({
      ...prev,
      cubes: prev.cubes.map((c) => (c.id === cubeId ? { ...c, [field]: value } : c))
    }));
  };

  const handleCubePhotoUpload = async (
    cubeId: string,
    field: 'photoBefore' | 'photoAfter',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const uploadKey = `${cubeId}:${field}`;
    setUploadingKeys((prev) => [...prev, uploadKey]);
    try {
      const compressed = await compressImageToDataUrl(file, 960, 0.68);
      let finalPhoto = compressed;
      if (supabase) {
        const siteFolder = extractCleanSiteName(formData.siteName || currentSiteKey);
        const cloudUrl = await uploadCubePhotoToCloud(
          compressed,
          siteFolder,
          cubeId,
          field === 'photoBefore' ? 'before' : 'after'
        );
        if (cloudUrl) {
          finalPhoto = cloudUrl;
        } else {
          // Shrink inline fallback further so multi-cube storage stays well under localStorage quota
          finalPhoto = await compressImageToDataUrl(file, 640, 0.55);
        }
      }
      updateCubeField(cubeId, field, finalPhoto);
    } catch (err) {
      console.error('Photo compression failed:', err);
      window.alert('Could not process the selected photo. Please try a different image.');
    } finally {
      setUploadingKeys((prev) => prev.filter((k) => k !== uploadKey));
    }
  };

  const handleCubeVideoUpload = async (
    cubeId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!supabase) {
      window.alert('Supabase cloud storage is not configured. Paste a public https:// video link instead.');
      return;
    }

    const uploadKey = `${cubeId}:video`;
    setUploadingKeys((prev) => [...prev, uploadKey]);
    try {
      const siteFolder = extractCleanSiteName(formData.siteName || currentSiteKey);
      const { publicUrl, storagePath } = await uploadCubeVideoToCloud(
        file,
        file.name,
        siteFolder,
        cubeId
      );

      setFormData((prev) => ({
        ...prev,
        cubes: prev.cubes.map((c) =>
          c.id === cubeId
            ? { ...c, videoUrl: publicUrl, videoName: file.name, videoStoragePath: storagePath }
            : c
        )
      }));
    } catch (err: any) {
      console.error('Cube video upload failed:', err);
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('bucket') || msg.toLowerCase().includes('row-level security')) {
        window.alert(
          `Video upload blocked: Please create the public "${CUBE_VIDEO_BUCKET}" bucket in Supabase Storage (or run the updated SQL migration) so a shareable HTTPS link can be generated for Print/PDF.`
        );
      } else {
        window.alert(
          msg ||
            `Video upload failed (max 50 MB for Supabase free tier). Ensure "${CUBE_VIDEO_BUCKET}" bucket exists and is public, or paste an https:// video link.`
        );
      }
    } finally {
      setUploadingKeys((prev) => prev.filter((k) => k !== uploadKey));
    }
  };

  const handleOpenAdd = () => {
    if (!canCreate) return;
    const currentSite = getOngoingSiteDetails();
    setEditingTestId(null);
    setFormData(createDefaultForm(currentSite.siteName, currentSite.mixGrade));
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: ConcreteSiteTest) => {
    if (!canEditOrDelete) return;
    setEditingTestId(item.id);
    const existingCubes = normalizeTestCubes(item);
    setFormData({
      siteName: item.siteKey || currentSiteKey,
      structureElement: item.structureElement || '',
      cubeSizeArea: item.cubeSizeArea || '150 x 150 x 150 mm (22,500 mm²)',
      mixGrade: item.mixGrade || 'M25',
      castingDate: item.castingDate || item.testDate,
      testDate: item.testDate,
      cubes: existingCubes.map((c, idx) => ({
        id: c.id || `CUBE-EDIT-${idx}`,
        cubeMark: c.cubeMark || `C-${idx + 1}`,
        cubeWeightKg: c.cubeWeightKg !== undefined ? String(c.cubeWeightKg) : '',
        failureLoadKn: c.failureLoadKn !== undefined ? String(c.failureLoadKn) : '',
        photoBefore: c.photoBefore || '',
        photoAfter: c.photoAfter || '',
        videoUrl: c.videoUrl || '',
        videoName: c.videoName || '',
        videoStoragePath: c.videoStoragePath || ''
      })),
      testedBy: item.testedBy || 'Lab Technician / QC Officer',
      checkedBy: item.checkedBy || 'Quality Control Engineer',
      approvedBy: item.approvedBy || 'Quality Head / Client Rep.',
      remarks: item.remarks || ''
    });
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!canEditOrDelete) return;
    if (!window.confirm('Delete this cube compressive strength test record?')) return;
    const updated = tests.filter((t) => String(t.id).trim() !== String(id).trim());
    cloudStorage.runWithoutCloudQueue(() => {
      void saveToStorage(updated);
    });
    cloudStorage.markLocalWrite();

    if (supabase) {
      await (supabase as any).from('site_tests').delete().eq('id', id);
      await cloudStorage.pullFromCloud({ force: true, silent: true });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || (editingTestId && !canEditOrDelete)) return;

    const targetSiteKey = extractCleanSiteName(formData.siteName.trim() || currentSiteKey);

    const normalizedCubes: CubeReadingEntry[] = await Promise.all(
      formData.cubes.map(async (c, idx) => {
        const strength = calcStrengthFromKn(c.failureLoadKn);
        let finalVideoUrl = c.videoUrl.trim() || undefined;
        let finalVideoStoragePath = c.videoStoragePath || undefined;
        let finalPhotoBefore = c.photoBefore || undefined;
        let finalPhotoAfter = c.photoAfter || undefined;

        if (supabase) {
          if (finalPhotoBefore?.startsWith('data:image/')) {
            const uploadedBefore = await uploadCubePhotoToCloud(
              finalPhotoBefore,
              targetSiteKey,
              c.id || `CUBE-${idx + 1}`,
              'before'
            );
            if (uploadedBefore) finalPhotoBefore = uploadedBefore;
          }
          if (finalPhotoAfter?.startsWith('data:image/')) {
            const uploadedAfter = await uploadCubePhotoToCloud(
              finalPhotoAfter,
              targetSiteKey,
              c.id || `CUBE-${idx + 1}`,
              'after'
            );
            if (uploadedAfter) finalPhotoAfter = uploadedAfter;
          }

          // Auto-promote any legacy local-video:// blob in IndexedDB to a public Supabase https:// link
          if (finalVideoUrl) {
            const localId = parseLocalVideoId(finalVideoUrl);
            if (localId) {
              try {
                const blob = await readVideoBlobLocal(localId);
                if (blob) {
                  const uploaded = await uploadCubeVideoToCloud(
                    blob,
                    c.videoName || `${c.cubeMark || `Cube-${idx + 1}`}.mp4`,
                    targetSiteKey,
                    c.id || `CUBE-${idx + 1}`
                  );
                  finalVideoUrl = uploaded.publicUrl;
                  finalVideoStoragePath = uploaded.storagePath;
                }
              } catch (migrationErr) {
                console.warn('Could not auto-upload local video to Supabase Storage:', migrationErr);
              }
            }
          }
        }

        return {
          id: c.id || `CUBE-${Date.now()}-${idx + 1}`,
          cubeMark: c.cubeMark.trim() || `C-${idx + 1}`,
          cubeWeightKg: c.cubeWeightKg !== '' ? Number(c.cubeWeightKg) : undefined,
          failureLoadKn: c.failureLoadKn !== '' ? Number(c.failureLoadKn) : undefined,
          compStrengthMpa: strength !== null ? strength : undefined,
          photoBefore: finalPhotoBefore,
          photoAfter: finalPhotoAfter,
          videoUrl: finalVideoUrl,
          videoName: c.videoName || undefined,
          videoStoragePath: finalVideoStoragePath
        };
      })
    );

    // Evaluate each cube individually against the IS: 456 age-adjusted requirement (no averaging required to pass)
    const computedStatus = evaluateCubeTestStatus(
      formData.mixGrade,
      calculatedAgeDays,
      normalizedCubes
    );

    const firstCube = normalizedCubes[0];
    const marksSummary = normalizedCubes.map((c) => c.cubeMark).join(', ');
    const validCubeStrengths = normalizedCubes
      .map((c) => c.compStrengthMpa)
      .filter((v): v is number => v !== undefined && v !== null);
    const primaryStrengthMpa = validCubeStrengths.length > 0 ? validCubeStrengths[0] : undefined;

    const payload: ConcreteSiteTest = {
      id: editingTestId || `TEST-${Date.now()}`,
      siteKey: targetSiteKey,
      structureElement: formData.structureElement.trim(),
      cubeSizeArea: formData.cubeSizeArea.trim() || '150 x 150 x 150 mm (22,500 mm²)',
      mixGrade: formData.mixGrade,
      castingDate: formData.castingDate,
      testDate: formData.testDate,
      ageDays: calculatedAgeDays,
      cubes: normalizedCubes,
      cubeMark: marksSummary,
      cubeWeightKg: firstCube?.cubeWeightKg,
      failureLoadKn: firstCube?.failureLoadKn,
      compStrengthMpa: primaryStrengthMpa,
      photoBefore: firstCube?.photoBefore,
      photoAfter: firstCube?.photoAfter,
      videoUrl: firstCube?.videoUrl,
      testStatus: computedStatus,
      testedBy: formData.testedBy.trim() || 'Lab Technician / QC Officer',
      checkedBy: formData.checkedBy.trim() || 'Quality Control Engineer',
      approvedBy: formData.approvedBy.trim() || 'Quality Head / Client Rep.',
      remarks: formData.remarks.trim()
    };

    let updatedTargetList: ConcreteSiteTest[] = [];
    cloudStorage.runWithoutCloudQueue(() => {
      if (targetSiteKey === currentSiteKey) {
        const updated = editingTestId
          ? tests.map((t) => (t.id === editingTestId ? payload : t))
          : [payload, ...tests];
        updatedTargetList = updated;
        void saveToStorage(updated);
      } else {
        if (editingTestId) {
          const oldFiltered = tests.filter((t) => t.id !== editingTestId);
          void saveToStorage(oldFiltered);
        }
        const existingTarget = loadSiteTests(targetSiteKey).filter((t) => t.id !== payload.id);
        updatedTargetList = [payload, ...existingTarget];
        try {
          localStorage.setItem(
            `concrete360_site_tests_${targetSiteKey}`,
            JSON.stringify(updatedTargetList)
          );
          window.dispatchEvent(new CustomEvent('concrete360_site_tests_updated'));
        } catch {}
      }
    });
    cloudStorage.markLocalWrite();

    if (supabase) {
      const richRow = {
        id: payload.id,
        site_name: targetSiteKey,
        report_ref: payload.reportRef || '',
        test_date: payload.testDate,
        casting_date: payload.castingDate || payload.testDate,
        structure_element: payload.structureElement || '',
        mix_design_batch: payload.mixDesignBatch || '',
        cube_size_area: payload.cubeSizeArea,
        mix_grade: payload.mixGrade,
        age_days: payload.ageDays,
        cubes: payload.cubes || [],
        batch_vehicle_no: payload.cubeMark,
        slump_mm: 0,
        concrete_temp_c: 28,
        cube_weight_kg: payload.cubeWeightKg ?? null,
        failure_load_kn: payload.failureLoadKn ?? null,
        comp_strength_mpa: payload.compStrengthMpa ?? null,
        cube_7day_mpa: payload.ageDays <= 14 ? payload.compStrengthMpa ?? null : null,
        cube_28day_mpa: payload.ageDays > 14 ? payload.compStrengthMpa ?? null : null,
        photo_before: payload.photoBefore || null,
        photo_after: payload.photoAfter || null,
        video_url: payload.videoUrl || null,
        test_status: payload.testStatus,
        tested_by: payload.testedBy,
        checked_by: payload.checkedBy || '',
        approved_by: payload.approvedBy || '',
        remarks: payload.remarks || '',
        raw_data: payload,
        updated_at: new Date().toISOString()
      };

      const { error: upsertErr } = await (supabase as any)
        .from('site_tests')
        .upsert(richRow, { onConflict: 'id' });

      if (upsertErr) {
        console.warn('[AtSiteTestsPage] site_tests rich upsert failed, retrying minimal + app_data_store:', upsertErr);
        await (supabase as any).from('site_tests').upsert(
          {
            id: payload.id,
            site_name: targetSiteKey,
            test_date: payload.testDate,
            mix_grade: payload.mixGrade,
            batch_vehicle_no: payload.cubeMark,
            slump_mm: 0,
            concrete_temp_c: 28,
            cube_7day_mpa: payload.ageDays <= 14 ? payload.compStrengthMpa ?? null : null,
            cube_28day_mpa: payload.ageDays > 14 ? payload.compStrengthMpa ?? null : null,
            test_status: payload.testStatus,
            tested_by: payload.testedBy,
            remarks: payload.remarks || '',
            updated_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );
        await (supabase as any)
          .from('app_data_store')
          .upsert(
            [
              {
                storage_key: `concrete360_site_tests_${targetSiteKey}`,
                data: updatedTargetList,
                updated_at: new Date().toISOString()
              }
            ],
            { onConflict: 'storage_key' }
          );
      }
      cloudStorage.markLocalWrite();
    }

    // Auto-check matching 7-Day or 28-Day cube alert once a test sheet is recorded for that site cast date
    if (payload.castingDate && (payload.ageDays === 7 || payload.ageDays === 8 || payload.ageDays === 28 || payload.ageDays === 29)) {
      const milestoneAge = payload.ageDays >= 28 ? 28 : 7;
      const matchingAlerts = computeSharedCubeAlerts(readSharedCheckedCubeAlerts()).filter(
        (a) => a.siteName === targetSiteKey && a.billDate === payload.castingDate && a.ageDays === milestoneAge
      );
      if (matchingAlerts.length > 0) {
        let updatedChecked = readSharedCheckedCubeAlerts();
        matchingAlerts.forEach((m) => {
          updatedChecked = persistCheckedCubeAlert(m.alertKey, m.legacyAlertKeys);
        });
        setCheckedCubeAlerts(updatedChecked);
        setCubeAlerts(computeSharedCubeAlerts(updatedChecked));
      }
    }

    setIsModalOpen(false);
  };

  const handleDownloadSingleTestPdf = async (test: ConcreteSiteTest) => {
    setDownloadingPdfId(test.id);
    try {
      const company = readCompanyPrintInfo();
      const cubeList = normalizeTestCubes(test);
      const validStrengths = cubeList
        .map((c) => c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn))
        .filter((v): v is number => v !== null && v !== undefined);
      const avgStrength =
        validStrengths.length > 0
          ? Number((validStrengths.reduce((s, v) => s + v, 0) / validStrengths.length).toFixed(2))
          : null;

      const blob = await generateCubeTestPdfBlob({
        companyName: company.name,
        companyAddress: company.address,
        companyPhones: company.phones,
        siteKey: test.siteKey || '',
        structureElement: test.structureElement,
        mixGrade: test.mixGrade,
        cubeSizeArea: test.cubeSizeArea,
        castingDate: test.castingDate,
        testDate: test.testDate,
        ageDays: test.ageDays,
        cubes: cubeList.map((c) => ({
          cubeMark: c.cubeMark,
          cubeWeightKg: c.cubeWeightKg,
          failureLoadKn: c.failureLoadKn,
          compStrengthMpa: c.compStrengthMpa ?? (calcStrengthFromKn(c.failureLoadKn) ?? undefined),
          photoBefore: c.photoBefore,
          photoAfter: c.photoAfter,
          videoUrl: c.videoUrl
        })),
        averageStrengthMpa: avgStrength,
        remarks: test.remarks,
        testedBy: test.testedBy,
        checkedBy: test.checkedBy,
        approvedBy: test.approvedBy
      });

      const safeSite = (test.siteKey || 'SITE').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeDate = formatDateDDMMYYYY(test.testDate || '').replace(/[^0-9-]/g, '') || 'Report';
      const fileName = `${safeSite}_Cube_Test_${safeDate}.pdf`;

      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    } catch (err) {
      console.error('Failed to build shareable PDF:', err);
      window.alert('Could not generate the downloadable PDF. Please try Print -> Save as PDF instead.');
    } finally {
      setDownloadingPdfId(null);
    }
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Header (Clean: Cube Alerts & New Cube Test Sheet only) */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl no-print">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <FlaskConical className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
                {companyPrintInfo.name} ({currentSiteKey})
              </span>
              <span className="text-xs font-mono text-slate-400">IS: 516 &amp; IS: 456:2000</span>
            </div>
            <h2 className="text-xl font-black text-white mt-1 tracking-tight">
              Concrete Cube Compressive Strength Register
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {cubeAlerts.length > 0 && (
            <button
              type="button"
              onClick={() => setIsAlertPopupOpen(true)}
              className="relative px-4 py-2.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold rounded-xl transition flex items-center gap-2 cursor-pointer shadow-md"
              title="Click to view due cube test dates for all sites"
            >
              <span className="absolute -top-1 -right-1 flex h-3 w-3" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500 border border-white/80" />
              </span>
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Cube Alerts ({cubeAlerts.length})</span>
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>+ New Cube Test Sheet</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Stats Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 font-mono no-print">
        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl flex items-center gap-3.5 shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-bold block">Cubes Tested</span>
            <strong className="text-white text-lg">
              {stats.totalCubes} Cubes ({stats.totalReports} Sheets)
            </strong>
          </div>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl flex items-center gap-3.5 shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-bold block">Quality Passed</span>
            <strong className="text-emerald-400 text-lg">{stats.passed} Sheets</strong>
          </div>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl flex items-center gap-3.5 shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-bold block">Results Pending</span>
            <strong className="text-amber-400 text-lg">{stats.pending} Sheets</strong>
          </div>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl flex items-center gap-3.5 shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-slate-400 text-[10px] uppercase font-bold block">Latest Test Result</span>
            <strong className="text-cyan-300 text-lg">{stats.latestResultSummary} N/mm²</strong>
          </div>
        </div>
      </div>

      {/* Date & Search Filters */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl no-print">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search site, cube mark, grade..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 placeholder-slate-500 font-sans"
            />
          </div>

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

          {(fromDate || toDate || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                const b = getCurrentMonthBounds();
                setFromDate(b.start);
                setToDate(b.end);
                setSearchQuery('');
              }}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
              title="Reset Filters"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reset</span>
            </button>
          )}
        </div>

        <div className="text-slate-400 text-right">
          Showing <strong className="text-white">{filteredTests.length}</strong> of {tests.length} reports
        </div>
      </div>

      {/* All Sites Cube Cast & Check-To Schedule (Collapsible Dropdown) */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <button
          type="button"
          onClick={() => setIsScheduleOpen((prev) => !prev)}
          className="w-full px-6 py-3.5 border-b border-[#1b273d] bg-[#070d1a] hover:bg-[#0d1628] flex items-center justify-between cursor-pointer transition"
        >
          <span className="text-xs font-bold uppercase tracking-wider text-cyan-300 text-left">
            All Sites Cube Cast Schedule (7 &amp; 28 Days • 3 Cubes)
          </span>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 shrink-0">
            <span>{cubeScheduleRows.length} Site Cast(s)</span>
            {isScheduleOpen ? (
              <ChevronUp className="w-4 h-4 text-cyan-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-cyan-400" />
            )}
          </div>
        </button>

        {isScheduleOpen && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-3.5 px-6">Site Name</th>
                  <th className="py-3.5 px-6">Casted Date</th>
                  <th className="py-3.5 px-6">Grade</th>
                  <th className="py-3.5 px-6">Check To (7-Day)</th>
                  <th className="py-3.5 px-6">Check To (28-Day)</th>
                  <th className="py-3.5 px-6 text-right no-print">Status / Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {cubeScheduleRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 font-sans">
                      No casted cube schedules found for the selected date range.
                    </td>
                  </tr>
                ) : (
                  cubeScheduleRows.map((row) => {
                    const checked7 = isCubeMilestoneChecked(checkedCubeAlerts, row.key7, row.legacyKeys7);
                    const checked28 = isCubeMilestoneChecked(checkedCubeAlerts, row.key28, row.legacyKeys28);

                    const is7Due = row.daysSinceCast === 7 || row.daysSinceCast === 8;
                    const is28Due = row.daysSinceCast === 28 || row.daysSinceCast === 29;

                    const dueKey =
                      is7Due && !checked7
                        ? row.key7
                        : is28Due && !checked28
                          ? row.key28
                          : null;

                    return (
                      <tr key={row.scheduleKey} className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-3.5 px-6 font-sans">
                          <strong className="text-emerald-400 font-bold uppercase block">{row.siteName}</strong>
                          {row.siteLocation && (
                            <span className="text-[10px] text-cyan-300 font-mono block">{row.siteLocation}</span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 font-bold text-white whitespace-nowrap">
                          {formatDateDDMMYYYY(row.castDate)}
                        </td>
                        <td className="py-3.5 px-6">
                          <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                            {row.mixGrade}
                          </span>
                        </td>
                        <td className="py-3.5 px-6 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenThreeCubeTestSheet({
                                siteName: row.siteName,
                                siteLocation: row.siteLocation,
                                castingDate: row.castDate,
                                testDate: row.due7Date,
                                mixGrade: row.primaryGrade,
                                ageDays: 7
                              })
                            }
                            title="Open 7-Day (3-Cube) Test Sheet"
                            className={`inline-flex items-center gap-1 hover:underline cursor-pointer ${
                              is7Due && !checked7 ? 'text-amber-300 font-black' : 'text-slate-300 hover:text-cyan-300'
                            }`}
                          >
                            <span>{formatDateDDMMYYYY(row.due7Date)}</span>
                            {checked7 && <span className="text-[10px] text-emerald-400">✓</span>}
                          </button>
                        </td>
                        <td className="py-3.5 px-6 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              handleOpenThreeCubeTestSheet({
                                siteName: row.siteName,
                                siteLocation: row.siteLocation,
                                castingDate: row.castDate,
                                testDate: row.due28Date,
                                mixGrade: row.primaryGrade,
                                ageDays: 28
                              })
                            }
                            title="Open 28-Day (3-Cube) Test Sheet"
                            className={`inline-flex items-center gap-1 hover:underline cursor-pointer ${
                              is28Due && !checked28 ? 'text-amber-300 font-black' : 'text-slate-300 hover:text-cyan-300'
                            }`}
                          >
                            <span>{formatDateDDMMYYYY(row.due28Date)}</span>
                            {checked28 && <span className="text-[10px] text-emerald-400">✓</span>}
                          </button>
                        </td>
                        <td className="py-3.5 px-6 text-right no-print">
                          {dueKey ? (
                            <button
                              type="button"
                              onClick={() => handleMarkCubeAlertChecked(dueKey)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Mark Checked</span>
                            </button>
                          ) : (
                            <span className="text-[10px] text-slate-400">
                              {row.daysSinceCast < 7 ? `Day ${Math.max(0, row.daysSinceCast)}` : 'Scheduled'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* IS: 516 Test Reports Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-5">Cubes</th>
                <th className="py-4 px-5">Client / Project</th>
                <th className="py-4 px-5">Grade</th>
                <th className="py-4 px-5">Cast / Test Date</th>
                <th className="py-4 px-5">Age</th>
                <th className="py-4 px-5">Cube Readings</th>
                <th className="py-4 px-5">Cube Results</th>
                <th className="py-4 px-5">Status</th>
                <th className="py-4 px-5 text-right no-print">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredTests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-slate-500 font-sans">
                    {"No compressive strength test sheets recorded yet. Click '+ New Cube Test Sheet' to add."}
                  </td>
                </tr>
              ) : (
                filteredTests.map((test) => {
                  const cubeList = normalizeTestCubes(test);
                  return (
                    <tr key={test.id} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-4 px-5 whitespace-nowrap">
                        <strong className="text-amber-400 block">
                          {cubeList.length} Cube{cubeList.length === 1 ? '' : 's'}
                        </strong>
                        <span className="text-[10px] text-slate-400 block">
                          {cubeList.map((c) => c.cubeMark).join(', ')}
                        </span>
                      </td>

                      <td className="py-4 px-5 font-sans">
                        <strong className="text-emerald-400 block font-bold uppercase">{test.siteKey}</strong>
                        {test.structureElement && (
                          <span className="text-[10px] text-slate-400 font-mono block">{test.structureElement}</span>
                        )}
                      </td>

                      <td className="py-4 px-5">
                        <span className="px-2.5 py-1 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                          {test.mixGrade}
                        </span>
                      </td>

                      <td className="py-4 px-5 whitespace-nowrap">
                        <span className="text-slate-300 block">Cast: {formatDateDDMMYYYY(test.castingDate || '')}</span>
                        <span className="text-cyan-300 text-[10px] block">Test: {formatDateDDMMYYYY(test.testDate)}</span>
                      </td>

                      <td className="py-4 px-5 font-bold text-slate-200 whitespace-nowrap">
                        {test.ageDays ?? '—'} Days
                      </td>

                      <td className="py-4 px-5">
                        <div className="space-y-0.5 text-[11px]">
                          {cubeList.map((c, idx) => {
                            const s = c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn);
                            return (
                              <div key={c.id || idx} className="flex items-center gap-2 whitespace-nowrap">
                                <span className="text-amber-300 font-bold">{c.cubeMark}:</span>{' '}
                                <span className="text-slate-300">
                                  {c.failureLoadKn !== undefined ? `${c.failureLoadKn} kN` : '—'}
                                </span>{' '}
                                {s !== null && s !== undefined && (
                                  <span className="text-emerald-300 font-bold">({s} N/mm²)</span>
                                )}
                                {c.videoUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleOpenVideoPreview(
                                        c.videoUrl!,
                                        `${test.siteKey} • ${c.cubeMark} Testing Video`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold cursor-pointer"
                                    title="Open cube testing video"
                                  >
                                    <Video className="w-3 h-3" />
                                    <span>Video</span>
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      <td className="py-4 px-5 font-black whitespace-nowrap">
                        {(() => {
                          const reqMpa = getRequiredStrengthMpa(test.mixGrade, test.ageDays);
                          const results = cubeList
                            .map((c, idx) => ({
                              mark: c.cubeMark || `C-${idx + 1}`,
                              val: c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn)
                            }))
                            .filter((r): r is { mark: string; val: number } => r.val !== null && r.val !== undefined);
                          if (results.length === 0) {
                            return <span className="text-slate-400">Pending</span>;
                          }
                          return (
                            <div className="space-y-0.5 text-[11px]">
                              {results.map((r, i) => (
                                <div
                                  key={`${r.mark}-${i}`}
                                  className={r.val >= reqMpa ? 'text-emerald-400' : 'text-rose-400'}
                                >
                                  {r.mark}: {r.val} N/mm²
                                </div>
                              ))}
                              <div className="text-[9px] text-slate-400 font-normal">
                                Min ({test.ageDays}D): ≥ {reqMpa} N/mm²
                              </div>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-4 px-5">
                        {(() => {
                          const effectiveStatus = evaluateCubeTestStatus(
                            test.mixGrade,
                            test.ageDays,
                            cubeList
                          );
                          return (
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              effectiveStatus === 'PASSED'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                : effectiveStatus === 'PENDING'
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                            }`}>
                              <span className="w-1.5 h-1.5 rounded-full bg-current" />
                              {effectiveStatus}
                            </span>
                          );
                        })()}
                      </td>

                      <td className="py-4 px-5 text-right no-print">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={downloadingPdfId === test.id}
                            onClick={() => void handleDownloadSingleTestPdf(test)}
                            title="Download Shareable PDF (with Clickable Video Link & Photos)"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold transition cursor-pointer disabled:opacity-50"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>{downloadingPdfId === test.id ? '...' : 'PDF'}</span>
                          </button>
                          {canEditOrDelete && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(test)}
                                title="Edit Test Sheet"
                                className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(test.id)}
                                title="Delete Test Sheet"
                                className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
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

      {/* Saved Lab Reports Card (Toggle Buttons: Aggregate, M-Sand & AIV — Same Page, Not Stacked) */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono no-print">
        <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                setOpenLabPanel((prev) => (prev === 'aggregate' ? 'none' : 'aggregate'))
              }
              className={`px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                openLabPanel === 'aggregate'
                  ? 'bg-cyan-600/25 border-cyan-400 text-cyan-200 shadow-md shadow-cyan-600/15'
                  : 'bg-[#0b1322] border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/15'
              }`}
            >
              <Layers className="w-4 h-4 text-cyan-400" />
              <span>Aggregate Sieve Test ({aggReports.length})</span>
              {openLabPanel === 'aggregate' ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenLabPanel((prev) => (prev === 'msand' ? 'none' : 'msand'))
              }
              className={`px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                openLabPanel === 'msand'
                  ? 'bg-emerald-600/25 border-emerald-400 text-emerald-200 shadow-md shadow-emerald-600/15'
                  : 'bg-[#0b1322] border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15'
              }`}
            >
              <Filter className="w-4 h-4 text-emerald-400" />
              <span>M-Sand Sieve Test ({msandReports.length})</span>
              {openLabPanel === 'msand' ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenLabPanel((prev) => (prev === 'aiv' ? 'none' : 'aiv'))
              }
              className={`px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition ${
                openLabPanel === 'aiv'
                  ? 'bg-violet-600/25 border-violet-400 text-violet-200 shadow-md shadow-violet-600/15'
                  : 'bg-[#0b1322] border-violet-500/40 text-violet-300 hover:bg-violet-500/15'
              }`}
            >
              <Hammer className="w-4 h-4 text-violet-400" />
              <span>AIV Impact Test ({aivReports.length})</span>
              {openLabPanel === 'aiv' ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
          </div>

          {canCreate && openLabPanel === 'aggregate' && (
            <button
              type="button"
              onClick={handleOpenAddAgg}
              className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl text-[11px] flex items-center gap-1.5 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>+ New Aggregate Test</span>
            </button>
          )}

          {canCreate && openLabPanel === 'msand' && (
            <button
              type="button"
              onClick={handleOpenAddMSand}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-[11px] flex items-center gap-1.5 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>+ New M-Sand Test</span>
            </button>
          )}

          {canCreate && openLabPanel === 'aiv' && (
            <button
              type="button"
              onClick={handleOpenAddAiv}
              className="px-3.5 py-2 bg-violet-600 hover:bg-violet-500 text-white font-bold rounded-xl text-[11px] flex items-center gap-1.5 cursor-pointer transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>+ New AIV Test</span>
            </button>
          )}
        </div>

        {/* Aggregate Sieve Analysis Table */}
        {openLabPanel === 'aggregate' && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-4 px-5">Test Date</th>
                  <th className="py-4 px-5">Source / Quarry</th>
                  <th className="py-4 px-5">Condition</th>
                  <th className="py-4 px-5">20 mm Status</th>
                  <th className="py-4 px-5">10 mm Status</th>
                  <th className="py-4 px-5">Observations</th>
                  <th className="py-4 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {aggReports.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500 font-sans">
                      {"No Aggregate Sieve Analysis reports saved yet. Click '+ New Aggregate Test' to add."}
                    </td>
                  </tr>
                ) : (
                  aggReports.map((rep) => {
                    const s20 = computeSieveRows(COARSE_20MM_SIEVES, rep.weights20 || {}, rep.initialWeight20);
                    const s10 = computeSieveRows(COARSE_10MM_SIEVES, rep.weights10 || {}, rep.initialWeight10);
                    return (
                      <tr key={rep.id} className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-5 font-bold text-white whitespace-nowrap">
                          {formatDateDDMMYYYY(rep.testDate)}
                        </td>
                        <td className="py-4 px-5 font-sans font-bold text-cyan-300">
                          {rep.sourceQuarry || '—'}
                        </td>
                        <td className="py-4 px-5 font-sans text-slate-300">
                          {rep.condition || 'Oven Dried / Dry'}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          {s20.conforms === null ? (
                            <span className="text-slate-500">—</span>
                          ) : s20.conforms ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              Conforming ({s20.totalWeight} g)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                              Non-Conforming
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          {s10.conforms === null ? (
                            <span className="text-slate-500">—</span>
                          ) : s10.conforms ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              Conforming ({s10.totalWeight} g)
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                              Non-Conforming
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-5 font-sans text-slate-300 max-w-xs truncate">
                          {rep.observations || '—'}
                        </td>
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintAggregateReport(rep)}
                              title="Print Aggregate Sieve Report PDF"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-cyan-600/20 text-cyan-400 transition cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {canEditOrDelete && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditAgg(rep)}
                                  title="Edit Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAgg(rep.id)}
                                  title="Delete Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* M-Sand Sieve Analysis Table */}
        {openLabPanel === 'msand' && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-4 px-5">Test Date</th>
                  <th className="py-4 px-5">Source / Quarry</th>
                  <th className="py-4 px-5">Sample Wt.</th>
                  <th className="py-4 px-5">FM</th>
                  <th className="py-4 px-5">Zone</th>
                  <th className="py-4 px-5">Fines ({'<' } 150 µm)</th>
                  <th className="py-4 px-5">Status</th>
                  <th className="py-4 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {msandReports.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 font-sans">
                      {"No M-Sand Sieve Analysis reports saved yet. Click '+ New M-Sand Test' to add."}
                    </td>
                  </tr>
                ) : (
                  msandReports.map((rep) => {
                    const calc = computeMSandSieve(rep.weights || {}, rep.initialWeight);
                    return (
                      <tr key={rep.id} className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-5 font-bold text-white whitespace-nowrap">
                          {formatDateDDMMYYYY(rep.testDate)}
                        </td>
                        <td className="py-4 px-5 font-sans font-bold text-emerald-300">
                          {rep.sourceQuarry || '—'}
                        </td>
                        <td className="py-4 px-5 text-slate-300 whitespace-nowrap">
                          {calc.initialWeight > 0 ? `${calc.initialWeight} g` : `${calc.totalWeight} g`}
                        </td>
                        <td className="py-4 px-5 font-bold text-cyan-300">
                          {calc.fm !== null ? calc.fm : '—'}
                        </td>
                        <td className="py-4 px-5 font-bold text-white whitespace-nowrap">
                          {calc.zone}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          <span className={calc.siltPct !== null && calc.siltPct > 15 ? 'text-rose-400 font-bold' : 'text-amber-300 font-bold'}>
                            {calc.siltPct !== null ? `${calc.siltPct}%` : '—'}
                          </span>
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          {calc.conforms === null ? (
                            <span className="text-slate-500">—</span>
                          ) : calc.conforms ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              Conforming
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                              Non-Conforming
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintMSandReport(rep)}
                              title="Print M-Sand Sieve Report PDF"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-emerald-600/20 text-emerald-400 transition cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {canEditOrDelete && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditMSand(rep)}
                                  title="Edit Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMSand(rep.id)}
                                  title="Delete Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Aggregate Impact Value (AIV) Table */}
        {openLabPanel === 'aiv' && (
          <div className="overflow-x-auto w-full">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                  <th className="py-4 px-5">Test Date</th>
                  <th className="py-4 px-5">Report Ref</th>
                  <th className="py-4 px-5">Source / Quarry</th>
                  <th className="py-4 px-5">Aggregate</th>
                  <th className="py-4 px-5">Application / Limit</th>
                  <th className="py-4 px-5">Mean AIV</th>
                  <th className="py-4 px-5">Status</th>
                  <th className="py-4 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#121c2d] text-slate-200">
                {aivReports.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500 font-sans">
                      {"No Aggregate Impact Value (AIV) reports saved yet. Click '+ New AIV Test' to add."}
                    </td>
                  </tr>
                ) : (
                  aivReports.map((rep) => {
                    const calc = computeAiv(rep.trials, rep.appType);
                    return (
                      <tr key={rep.id} className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-5 font-bold text-white whitespace-nowrap">
                          {formatDateDDMMYYYY(rep.testDate)}
                        </td>
                        <td className="py-4 px-5 text-violet-300 font-bold whitespace-nowrap">
                          {rep.reportRef || '—'}
                        </td>
                        <td className="py-4 px-5 font-sans font-bold text-slate-200">
                          {rep.sourceQuarry || '—'}
                        </td>
                        <td className="py-4 px-5 font-sans text-slate-300 whitespace-nowrap">
                          {rep.aggregateType || '20 mm'}
                        </td>
                        <td className="py-4 px-5 font-sans text-slate-300 whitespace-nowrap">
                          {rep.appType === 'wearing' ? 'Wearing (Max 30%)' : 'General RCC (Max 45%)'}
                        </td>
                        <td className="py-4 px-5 font-black text-violet-300 whitespace-nowrap">
                          {calc.meanAiv !== null ? `${calc.meanAiv}%` : '—'}
                        </td>
                        <td className="py-4 px-5 whitespace-nowrap">
                          {calc.conforms === null ? (
                            <span className="text-slate-500">—</span>
                          ) : calc.conforms ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                              Conforming
                            </span>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                              Non-Conforming
                            </span>
                          )}
                        </td>
                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePrintAivReport(rep)}
                              title="Print AIV Test Report PDF"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-violet-600/20 text-violet-400 transition cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {canEditOrDelete && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditAiv(rep)}
                                  title="Edit Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteAiv(rep.id)}
                                  title="Delete Report"
                                  className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Video Player Modal (Opens when client/user clicks a cube Video link) */}
      {previewVideo && (
        <div
          onClick={() => setPreviewVideo(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0b1322] border border-cyan-500/40 rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col font-mono text-xs"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e2d46] bg-[#070d1a]">
              <div className="flex items-center gap-2.5 min-w-0">
                <Video className="w-5 h-5 text-cyan-400 shrink-0" />
                <span className="text-sm font-black text-white truncate font-sans">
                  {previewVideo.title}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewVideo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[11px] font-bold flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Link</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewVideo(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-xl bg-[#121c2d] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 bg-black flex flex-col items-center justify-center gap-3">
              {isDirectVideoFileUrl(previewVideo.url) ? (
                <video
                  src={previewVideo.url}
                  controls
                  autoPlay
                  playsInline
                  className="w-full max-h-[65vh] rounded-2xl bg-black"
                />
              ) : (
                <div className="py-12 text-center space-y-3 font-sans">
                  <p className="text-slate-300 text-sm">
                    This link is hosted externally and plays best in a new tab.
                  </p>
                  <a
                    href={previewVideo.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Watch Testing Video</span>
                  </a>
                </div>
              )}
              <div className="w-full text-[11px] text-slate-400 break-all font-mono">
                Link: <span className="text-cyan-300">{previewVideo.url}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pop-Up Modal: Opens only when clicking the Cube Alerts button */}
      {isAlertPopupOpen && cubeAlerts.length > 0 && (
        <div
          onClick={() => setIsAlertPopupOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0b1322] border border-amber-500/40 rounded-3xl w-full max-w-2xl shadow-2xl relative max-h-[90vh] overflow-hidden flex flex-col font-mono"
          >
            <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-[#1e2d46] shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-amber-300 uppercase tracking-wider font-sans">
                    Cube Testing Alert ({cubeAlerts.length} Due)
                  </h3>
                  <p className="text-[11px] text-slate-400 font-sans">
                    All sites 7 &amp; 28-day schedule • 3 cubes per site date (2-day alert window)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAlertPopupOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-xl bg-[#121c2d] cursor-pointer"
                title="Close popup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5 px-6 py-4 overflow-y-auto flex-1 min-h-0">
              {cubeAlerts.map((alert) => (
                <div
                  key={alert.alertKey}
                  className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-300 border border-amber-500/40">
                        {alert.ageDays}-DAY TEST
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                        3 Cubes
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Day {alert.daysSinceBill - alert.ageDays + 1} of 2
                      </span>
                    </div>
                    <div className="text-sm font-black text-white mt-1.5 truncate">
                      {alert.siteName}
                      {alert.siteLocation ? (
                        <span className="text-xs font-semibold text-cyan-300"> ({alert.siteLocation})</span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Cast: <strong className="text-slate-200">{formatDateDDMMYYYY(alert.billDate)}</strong> • Due:{' '}
                      <strong className="text-amber-300">{formatDateDDMMYYYY(alert.dueDate)}</strong> • Grade:{' '}
                      <strong className="text-emerald-300">{alert.mixGrade}</strong>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {canCreate && (
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenThreeCubeTestSheet({
                            siteName: alert.siteName,
                            siteLocation: alert.siteLocation,
                            castingDate: alert.billDate,
                            testDate: alert.dueDate,
                            mixGrade: alert.primaryGrade,
                            ageDays: alert.ageDays
                          })
                        }
                        className="px-3 py-2 rounded-xl bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                        title="Record 3-Cube Test Sheet for this cast date"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Record 3 Cubes</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleMarkCubeAlertChecked(alert.alertKey)}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition active:scale-95"
                      title="Mark cube test as checked so it won't show again"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Checked</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="px-6 py-3 border-t border-[#1e2d46] flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setIsAlertPopupOpen(false)}
                className="px-5 py-2 bg-[#121c2d] hover:bg-[#1a2842] text-slate-200 text-xs font-bold rounded-xl cursor-pointer transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Multi-Cube IS: 516 Concrete Cube Compressive Strength Test Sheet */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl shadow-2xl relative max-h-[92vh] overflow-hidden flex flex-col font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between px-6 pt-6 pb-4 border-b border-[#1e2d46] gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <FlaskConical className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider font-sans">
                    {editingTestId ? 'Edit Concrete Cube Test Sheet' : 'Concrete Cube Compressive Strength Test Sheet'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {companyPrintInfo.name} • Quality Control &amp; Testing Laboratory (IS: 516 &amp; IS: 456:2000)
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    handleOpenAddAgg();
                  }}
                  className="px-3.5 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Aggregate Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    handleOpenAddMSand();
                  }}
                  className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5 text-emerald-400" />
                  <span>M-Sand Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    handleOpenAddAiv();
                  }}
                  className="px-3.5 py-2 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Hammer className="w-3.5 h-3.5 text-violet-400" />
                  <span>AIV Impact Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className={MODAL_SCROLL_CLASS}>
              {/* Client / Project (Only Currently Present Ongoing Sites) */}
              <div>
                <label className="block text-slate-300 font-bold mb-1">
                  Client / Project (From Ongoing Sites) *
                </label>
                <select
                  value={formData.siteName}
                  onChange={(e) => handleSelectOngoingSiteInForm(e.target.value)}
                  className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-emerald-400 font-bold outline-none cursor-pointer"
                >
                  {ongoingSiteNames.map((site) => (
                    <option key={site} value={site}>
                      {site}
                    </option>
                  ))}
                </select>
              </div>

              {/* Structure / Element */}
              <div>
                <label className="block text-slate-300 font-bold mb-1">Structure / Element</label>
                <input
                  type="text"
                  placeholder="e.g. Slab / Footing / Column"
                  value={formData.structureElement}
                  onChange={(e) => setFormData({ ...formData, structureElement: e.target.value })}
                  className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
                />
              </div>

              {/* Grade (M) & Cube Size / Area */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Grade (M) *</label>
                  <select
                    value={formData.mixGrade}
                    onChange={(e) => setFormData({ ...formData, mixGrade: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-300 font-bold outline-none cursor-pointer"
                  >
                    <option value="M15">M15</option>
                    <option value="M20">M20</option>
                    <option value="M25">M25</option>
                    <option value="M30">M30</option>
                    <option value="M35">M35</option>
                    <option value="M40">M40</option>
                    <option value="M50">M50</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Cube Size / Area</label>
                  <input
                    type="text"
                    readOnly
                    value={formData.cubeSizeArea}
                    className="w-full px-3 py-2 bg-[#070d1a]/70 border border-[#1b273d] rounded-xl text-slate-300 outline-none cursor-not-allowed"
                  />
                </div>
              </div>

              {/* Date of Casting, Date of Testing, Auto Age */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Date of Casting *</label>
                  <input
                    type="date"
                    required
                    value={formData.castingDate}
                    onChange={(e) => setFormData({ ...formData, castingDate: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Date of Testing *</label>
                  <input
                    type="date"
                    required
                    value={formData.testDate}
                    onChange={(e) => setFormData({ ...formData, testDate: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Age (Days) — Auto</label>
                  <div className="w-full px-3 py-2 bg-[#070d1a]/70 border border-[#1b273d] rounded-xl text-cyan-300 font-black">
                    {calculatedAgeDays} Days
                  </div>
                </div>
              </div>

              {/* Multiple Cubes Section */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-black uppercase text-amber-300">
                      Cube Readings &amp; Photographic Evidence ({formData.cubes.length} Cube{formData.cubes.length === 1 ? '' : 's'})
                    </span>
                    <span className="ml-3 text-[11px] text-cyan-300 font-bold">
                      Target ({calculatedAgeDays} Days): ≥ {getRequiredStrengthMpa(formData.mixGrade, calculatedAgeDays)} N/mm²
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddCubeRow}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[3]" />
                    <span>+ Add Cube</span>
                  </button>
                </div>

                {formData.cubes.map((cube, idx) => {
                  const cubeStrength = calcStrengthFromKn(cube.failureLoadKn);
                  return (
                    <div
                      key={cube.id}
                      className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-[#1b273d] pb-2">
                        <span className="text-xs font-black text-cyan-300 uppercase">
                          Cube #{idx + 1}
                        </span>
                        {formData.cubes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCubeRow(cube.id)}
                            className="text-rose-400 hover:text-rose-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-slate-300 font-bold mb-1">Cube ID / Mark *</label>
                          <input
                            type="text"
                            required
                            placeholder={`C-${idx + 1}`}
                            value={cube.cubeMark}
                            onChange={(e) => updateCubeField(cube.id, 'cubeMark', e.target.value)}
                            className="w-full px-3 py-2 bg-[#0b1322] border border-[#1b273d] rounded-xl text-amber-400 font-bold outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 font-bold mb-1">Cube Wt. (kg)</label>
                          <input
                            type="number"
                            step="any"
                            placeholder="e.g. 8.35"
                            value={cube.cubeWeightKg}
                            onChange={(e) => updateCubeField(cube.id, 'cubeWeightKg', e.target.value)}
                            className="w-full px-3 py-2 bg-[#0b1322] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 font-bold mb-1">Failure Load (kN)</label>
                          <input
                            type="number"
                            step="any"
                            placeholder="e.g. 576.0"
                            value={cube.failureLoadKn}
                            onChange={(e) => updateCubeField(cube.id, 'failureLoadKn', e.target.value)}
                            className="w-full px-3 py-2 bg-[#0b1322] border border-[#1b273d] rounded-xl text-amber-300 font-bold outline-none focus:border-blue-500"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-300 font-bold mb-1">Comp. Strength (N/mm²)</label>
                          <div className="w-full px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-emerald-400 font-black">
                            {cubeStrength !== null ? `${cubeStrength} N/mm²` : 'Enter Load'}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="border border-dashed border-[#2a3b5c] hover:border-cyan-500/60 bg-[#0b1322] rounded-xl p-2.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition min-h-[100px]">
                          <span className="text-[10px] font-bold uppercase text-cyan-300">
                            Cube #{idx + 1} Photo 1: Before Testing
                          </span>
                          {cube.photoBefore ? (
                            <img
                              src={cube.photoBefore}
                              alt={`Cube ${idx + 1} before test`}
                              className="max-h-20 rounded-lg object-contain"
                            />
                          ) : (
                            <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                              <Camera className="w-3.5 h-3.5" />
                              <span>Click to attach photo</span>
                            </div>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => void handleCubePhotoUpload(cube.id, 'photoBefore', e)}
                          />
                        </label>

                        <label className="border border-dashed border-[#2a3b5c] hover:border-cyan-500/60 bg-[#0b1322] rounded-xl p-2.5 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition min-h-[100px]">
                          <span className="text-[10px] font-bold uppercase text-cyan-300">
                            Cube #{idx + 1} Photo 2: After Failure
                          </span>
                          {cube.photoAfter ? (
                            <img
                              src={cube.photoAfter}
                              alt={`Cube ${idx + 1} after failure`}
                              className="max-h-20 rounded-lg object-contain"
                            />
                          ) : (
                            <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
                              <Camera className="w-3.5 h-3.5" />
                              <span>Click to attach photo</span>
                            </div>
                          )}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => void handleCubePhotoUpload(cube.id, 'photoAfter', e)}
                          />
                        </label>
                      </div>

                      {/* Per-Cube Testing Video Upload & Shareable Client Link */}
                      <div className="bg-[#0b1322] border border-[#1b273d] rounded-xl p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase text-cyan-300 flex items-center gap-1.5">
                            <Video className="w-3.5 h-3.5" />
                            <span>Cube #{idx + 1} Testing Video Link</span>
                          </span>
                          <label className="px-3 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-200 text-[10px] font-bold cursor-pointer transition">
                            {uploadingKeys.includes(`${cube.id}:video`) ? 'Uploading...' : 'Upload Video'}
                            <input
                              type="file"
                              accept="video/*"
                              className="hidden"
                              disabled={uploadingKeys.includes(`${cube.id}:video`)}
                              onChange={(e) => void handleCubeVideoUpload(cube.id, e)}
                            />
                          </label>
                        </div>

                        <input
                          type="url"
                          placeholder="Paste video link or auto-generated link after upload..."
                          value={cube.videoUrl}
                          onChange={(e) => updateCubeField(cube.id, 'videoUrl', e.target.value)}
                          className="w-full px-3 py-1.5 bg-[#070d1a] border border-[#1b273d] rounded-lg text-cyan-200 text-[11px] outline-none focus:border-cyan-500"
                        />

                        {cube.videoUrl && (
                          <div className="space-y-1 pt-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleOpenVideoPreview(
                                    cube.videoUrl,
                                    `${cube.cubeMark || `Cube #${idx + 1}`} Testing Video`
                                  )
                                }
                                className="text-[11px] text-emerald-400 underline font-bold cursor-pointer truncate text-left"
                              >
                                {cube.videoUrl}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  updateCubeField(cube.id, 'videoUrl', '');
                                  updateCubeField(cube.id, 'videoName', '');
                                  updateCubeField(cube.id, 'videoStoragePath', '');
                                }}
                                className="text-[10px] text-rose-400 hover:text-rose-300 shrink-0 cursor-pointer"
                              >
                                Clear
                              </button>
                            </div>
                            {cube.videoUrl.startsWith('local-video://') && (
                              <p className="text-[10px] text-amber-300 font-sans">
                                Stored locally only — click &quot;Update Test Sheet&quot; or re-upload to generate a clickable https:// link for Print/PDF.
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Calculation Formula Info */}
              <div className="bg-[#070d1a] border border-[#1b273d] rounded-xl p-3 text-[10px] text-slate-400">
                <strong className="text-slate-200">Formula (IS: 516):</strong> Compressive Strength (N/mm²) = (Failure Load in kN × 1000) / 22,500 mm²
              </div>

              {/* Remarks */}
              <div>
                <label className="block text-slate-300 font-bold mb-1">
                  Remarks / Curing &amp; Fracture Observations
                </label>
                <input
                  type="text"
                  placeholder="e.g. Satisfactory cone failure observed after 28-day water curing"
                  value={formData.remarks}
                  onChange={(e) => setFormData({ ...formData, remarks: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-slate-300 font-sans text-xs outline-none focus:border-blue-500"
                />
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tested By</label>
                  <input
                    type="text"
                    value={formData.testedBy}
                    onChange={(e) => setFormData({ ...formData, testedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Checked By</label>
                  <input
                    type="text"
                    value={formData.checkedBy}
                    onChange={(e) => setFormData({ ...formData, checkedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Approved By</label>
                  <input
                    type="text"
                    value={formData.approvedBy}
                    onChange={(e) => setFormData({ ...formData, approvedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
                  />
                </div>
              </div>

              {/* Form Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#1e2d46]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 bg-[#070d1a] hover:bg-[#121c2d] text-slate-300 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                {canCreate && (
                  <button
                    type="submit"
                    disabled={isUploadingAnyMedia}
                    className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-lg shadow-blue-600/30 transition cursor-pointer"
                  >
                    {isUploadingAnyMedia
                      ? 'Uploading Media...'
                      : editingTestId
                        ? 'Update Test Sheet'
                        : 'Save Test Sheet'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Coarse Aggregate Sieve Analysis (Same Page — No Site Field) */}
      {isAggModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl shadow-2xl relative max-h-[92vh] overflow-hidden flex flex-col font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between px-6 pt-6 pb-4 border-b border-[#1e2d46] gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider font-sans">
                    {editingAggId ? 'Edit Aggregate Sieve Analysis' : 'Coarse Aggregate Sieve Analysis Test'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {companyPrintInfo.name} • IS: 2386 Part I &amp; IS: 383:2016
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAggModalOpen(false);
                    handleOpenAddMSand();
                  }}
                  className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5 text-emerald-400" />
                  <span>M-Sand Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAggModalOpen(false);
                    handleOpenAddAiv();
                  }}
                  className="px-3.5 py-2 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Hammer className="w-3.5 h-3.5 text-violet-400" />
                  <span>AIV Impact Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAggModalOpen(false);
                    handleOpenAdd();
                  }}
                  className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cube Test Sheet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAggModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitAgg} className={MODAL_SCROLL_CLASS}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Test Date *</label>
                  <input
                    type="date"
                    required
                    value={aggForm.testDate}
                    onChange={(e) => setAggForm({ ...aggForm, testDate: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-cyan-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Source / Quarry</label>
                  <input
                    type="text"
                    placeholder="e.g. M B Bilgi Crusher"
                    value={aggForm.sourceQuarry}
                    onChange={(e) => setAggForm({ ...aggForm, sourceQuarry: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-cyan-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Condition</label>
                  <input
                    type="text"
                    placeholder="e.g. Oven Dried / Dry"
                    value={aggForm.condition}
                    onChange={(e) => setAggForm({ ...aggForm, condition: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-cyan-500 font-sans"
                  />
                </div>
              </div>

              {[
                {
                  title: '1. Sieve Analysis of 20 mm Nominal Size Coarse Aggregate',
                  field: 'weights20' as const,
                  initField: 'initialWeight20' as const,
                  defaultPlaceholder: 'e.g. 5000',
                  calc: aggSieve20
                },
                {
                  title: '2. Sieve Analysis of 10 mm Nominal Size Coarse Aggregate',
                  field: 'weights10' as const,
                  initField: 'initialWeight10' as const,
                  defaultPlaceholder: 'e.g. 2000',
                  calc: aggSieve10
                }
              ].map((grp) => (
                <div key={grp.field} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-amber-300 uppercase">{grp.title}</span>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-[#070d1a] border border-cyan-500/40 px-2.5 py-1 rounded-lg">
                        <span className="text-[10px] font-bold text-slate-300">Total Sample Wt. (g):</span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder={grp.defaultPlaceholder}
                          value={aggForm[grp.initField] || ''}
                          onChange={(e) =>
                            setAggForm((prev) => ({
                              ...prev,
                              [grp.initField]: e.target.value
                            }))
                          }
                          className="w-20 bg-transparent text-amber-300 font-bold outline-none text-[11px]"
                        />
                      </div>
                      {grp.calc.conforms !== null && (
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                            grp.calc.conforms
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {grp.calc.conforms ? 'Conforming (IS 383)' : 'Non-Conforming'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-[#1b273d]">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#070d1a] text-[10px] text-slate-400 uppercase border-b border-[#1b273d]">
                          <th className="py-2.5 px-3">IS Sieve Size</th>
                          <th className="py-2.5 px-3">Retained Wt. (g)</th>
                          <th className="py-2.5 px-3">Cum. Retained (g)</th>
                          <th className="py-2.5 px-3">% Cum. Retained</th>
                          <th className="py-2.5 px-3">% Passing</th>
                          <th className="py-2.5 px-3">IS 383 Limit (%)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#121c2d]">
                        {grp.calc.rows.map((r) => (
                          <tr key={r.key}>
                            <td className="py-2 px-3 font-bold text-white">{r.label}</td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="0"
                                value={aggForm[grp.field][r.key] || ''}
                                onChange={(e) =>
                                  setAggForm((prev) => ({
                                    ...prev,
                                    [grp.field]: {
                                      ...prev[grp.field],
                                      [r.key]: e.target.value
                                    }
                                  }))
                                }
                                className="w-24 px-2.5 py-1 bg-[#070d1a] border border-cyan-500/40 rounded text-amber-300 font-bold outline-none"
                              />
                            </td>
                            <td className="py-2 px-3 text-slate-300">{r.cumRetained}</td>
                            <td className="py-2 px-3 text-slate-300">{r.pctCumRet}%</td>
                            <td className="py-2 px-3 font-black text-cyan-300">{r.pctPassing}%</td>
                            <td className="py-2 px-3 text-slate-400">{r.limitLabel}</td>
                          </tr>
                        ))}
                        <tr className="bg-[#070d1a] font-bold">
                          <td className="py-2.5 px-3 text-white">Total Sieved Weight</td>
                          <td className="py-2.5 px-3 text-emerald-400">{grp.calc.totalWeight} g</td>
                          <td colSpan={4} className="py-2.5 px-3 text-[10px] font-sans">
                            {grp.calc.lossPct !== null ? (
                              <span className={grp.calc.lossOk ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                                Initial: {grp.calc.initialWeight} g • Loss: {grp.calc.lossGrams} g ({grp.calc.lossPct}%){' '}
                                {grp.calc.lossOk ? '✓ Within IS 2386 limit (≤ 1%)' : '⚠ Exceeds 1% loss — check weighing'}
                              </span>
                            ) : (
                              <span className="text-slate-400 font-normal">
                                Enter Total Sample Wt. (g) above to verify sieving loss ≤ 1% (IS 2386 Part I).
                              </span>
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              <div>
                <label className="block text-slate-300 font-bold mb-1">Observations &amp; Test Verdict</label>
                <input
                  type="text"
                  placeholder="e.g. Both 20 mm and 10 mm aggregates conform to IS 383:2016 grading limits"
                  value={aggForm.observations}
                  onChange={(e) => setAggForm({ ...aggForm, observations: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-sans outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tested By</label>
                  <input
                    type="text"
                    value={aggForm.testedBy}
                    onChange={(e) => setAggForm({ ...aggForm, testedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Checked By</label>
                  <input
                    type="text"
                    value={aggForm.checkedBy}
                    onChange={(e) => setAggForm({ ...aggForm, checkedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Approved By</label>
                  <input
                    type="text"
                    value={aggForm.approvedBy}
                    onChange={(e) => setAggForm({ ...aggForm, approvedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#1e2d46]">
                <button
                  type="button"
                  onClick={() => setIsAggModalOpen(false)}
                  className="px-5 py-2.5 bg-[#070d1a] hover:bg-[#121c2d] text-slate-300 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                {canCreate && (
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-xl shadow-lg shadow-cyan-600/30 transition cursor-pointer"
                  >
                    {editingAggId ? 'Update Aggregate Report' : 'Save Aggregate Report'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: M-Sand Sieve Analysis (Same Page — No Site Field) */}
      {isMsandModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl shadow-2xl relative max-h-[92vh] overflow-hidden flex flex-col font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between px-6 pt-6 pb-4 border-b border-[#1e2d46] gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                  <Filter className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider font-sans">
                    {editingMsandId ? 'Edit M-Sand Sieve Analysis' : 'M-Sand / Fine Aggregate Sieve Analysis'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {companyPrintInfo.name} • IS: 2386 Part I &amp; IS: 383:2016
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsMsandModalOpen(false);
                    handleOpenAddAgg();
                  }}
                  className="px-3.5 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Aggregate Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMsandModalOpen(false);
                    handleOpenAddAiv();
                  }}
                  className="px-3.5 py-2 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/40 text-violet-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Hammer className="w-3.5 h-3.5 text-violet-400" />
                  <span>AIV Impact Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMsandModalOpen(false);
                    handleOpenAdd();
                  }}
                  className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cube Test Sheet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsMsandModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitMSand} className={MODAL_SCROLL_CLASS}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Test Date *</label>
                  <input
                    type="date"
                    required
                    value={msandForm.testDate}
                    onChange={(e) => setMsandForm({ ...msandForm, testDate: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Source / Quarry</label>
                  <input
                    type="text"
                    placeholder="e.g. M B Bilgi Crusher"
                    value={msandForm.sourceQuarry}
                    onChange={(e) => setMsandForm({ ...msandForm, sourceQuarry: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-emerald-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Total Sample Weight (g)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="e.g. 1000"
                    value={msandForm.initialWeight || ''}
                    onChange={(e) => setMsandForm({ ...msandForm, initialWeight: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-emerald-500/40 rounded-xl text-amber-300 font-bold outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black text-emerald-300 uppercase">
                    Gradation Test &amp; IS 383:2016 Zone Grading Limits
                  </span>
                  {msandCalc.conforms !== null && (
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        msandCalc.conforms
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      }`}
                    >
                      {msandCalc.zone} • {msandCalc.conforms ? 'Conforming' : 'Non-Conforming'}
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#1b273d]">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-[#070d1a] text-[10px] text-slate-400 uppercase border-b border-[#1b273d]">
                        <th className="py-2.5 px-3">IS Sieve</th>
                        <th className="py-2.5 px-3">Ret. Wt (g)</th>
                        <th className="py-2.5 px-3">Cum. Ret (g)</th>
                        <th className="py-2.5 px-3">% Cum.</th>
                        <th className="py-2.5 px-3">% Pass</th>
                        <th className="py-2.5 px-2">Zone I</th>
                        <th className="py-2.5 px-2">Zone II</th>
                        <th className="py-2.5 px-2">Zone III</th>
                        <th className="py-2.5 px-2">Zone IV</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#121c2d]">
                      {msandCalc.rows.map((r) => (
                        <tr key={r.key}>
                          <td className="py-2 px-3 font-bold text-white whitespace-nowrap">{r.label}</td>
                          <td className="py-2 px-3">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="0"
                              value={msandForm.weights[r.key] || ''}
                              onChange={(e) =>
                                setMsandForm((prev) => ({
                                  ...prev,
                                  weights: {
                                    ...prev.weights,
                                    [r.key]: e.target.value
                                  }
                                }))
                              }
                              className="w-20 px-2 py-1 bg-[#070d1a] border border-emerald-500/40 rounded text-amber-300 font-bold outline-none"
                            />
                          </td>
                          <td className="py-2 px-3 text-slate-300">{r.cumRetained}</td>
                          <td className="py-2 px-3 text-slate-300">{r.pctCumRet}%</td>
                          <td className="py-2 px-3 font-black text-cyan-300">{r.pctPassing}%</td>
                          <td className="py-2 px-2 text-slate-400">{r.zoneLabels[0]}</td>
                          <td className="py-2 px-2 text-slate-400">{r.zoneLabels[1]}</td>
                          <td className="py-2 px-2 text-slate-400">{r.zoneLabels[2]}</td>
                          <td className="py-2 px-2 text-slate-400">{r.zoneLabels[3]}</td>
                        </tr>
                      ))}
                      <tr className="bg-[#070d1a] font-bold">
                        <td className="py-2.5 px-3 text-white">Total Sieved (Σ)</td>
                        <td className="py-2.5 px-3 text-emerald-400">{msandCalc.totalWeight} g</td>
                        <td className="py-2.5 px-3">—</td>
                        <td className="py-2.5 px-3 text-cyan-300">Σ = {msandCalc.sumPctCumRetForFM}</td>
                        <td colSpan={5} className="py-2.5 px-3 text-[10px] font-normal text-slate-400">
                          {msandCalc.lossPct !== null ? (
                            <span className={msandCalc.lossOk ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                              Initial: {msandCalc.initialWeight} g • Loss: {msandCalc.lossGrams} g ({msandCalc.lossPct}%){' '}
                              {msandCalc.lossOk ? '✓ ≤ 1% OK' : '⚠ > 1% Re-test'}
                            </span>
                          ) : (
                            '*For crushed sand, up to 20% passing 150 µm is permissible per IS 383 Table 9.'
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Fineness Modulus</span>
                  <strong className="text-base text-cyan-300">{msandCalc.fm !== null ? msandCalc.fm : '—'}</strong>
                </div>
                <div className="p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Grading Zone</span>
                  <strong className="text-base text-white">{msandCalc.zone}</strong>
                </div>
                <div className="p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">
                    Pan / Micro-fines (&lt; <span className="normal-case">150 µm</span>)
                  </span>
                  <strong className={`text-base ${msandCalc.siltPct !== null && msandCalc.siltPct > 15 ? 'text-rose-400' : 'text-amber-300'}`}>
                    {msandCalc.siltPct !== null ? `${msandCalc.siltPct}%` : '—'}
                  </strong>
                </div>
                <div className="p-3 rounded-xl bg-[#070d1a] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Conformance</span>
                  <strong className={`text-base ${msandCalc.conforms ? 'text-emerald-400' : msandCalc.conforms === false ? 'text-rose-400' : 'text-slate-500'}`}>
                    {msandCalc.conforms === null ? 'Pending' : msandCalc.conforms ? 'Conforming' : 'Non-Conforming'}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">Observations &amp; Test Remarks</label>
                <input
                  type="text"
                  placeholder="e.g. M-Sand sample conforms to Zone II grading limits per IS 383:2016"
                  value={msandForm.observations}
                  onChange={(e) => setMsandForm({ ...msandForm, observations: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-sans outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tested By</label>
                  <input
                    type="text"
                    value={msandForm.testedBy}
                    onChange={(e) => setMsandForm({ ...msandForm, testedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Checked By</label>
                  <input
                    type="text"
                    value={msandForm.checkedBy}
                    onChange={(e) => setMsandForm({ ...msandForm, checkedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Approved By</label>
                  <input
                    type="text"
                    value={msandForm.approvedBy}
                    onChange={(e) => setMsandForm({ ...msandForm, approvedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#1e2d46]">
                <button
                  type="button"
                  onClick={() => setIsMsandModalOpen(false)}
                  className="px-5 py-2.5 bg-[#070d1a] hover:bg-[#121c2d] text-slate-300 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                {canCreate && (
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-lg shadow-emerald-600/30 transition cursor-pointer"
                  >
                    {editingMsandId ? 'Update M-Sand Report' : 'Save M-Sand Report'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Aggregate Impact Value (AIV) Test (Same Page — No Site Field) */}
      {isAivModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl shadow-2xl relative max-h-[92vh] overflow-hidden flex flex-col font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between px-6 pt-6 pb-4 border-b border-[#1e2d46] gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-violet-500/10 border border-violet-500/30 flex items-center justify-center text-violet-400">
                  <Hammer className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider font-sans">
                    {editingAivId ? 'Edit Aggregate Impact Value (AIV) Test' : 'Aggregate Impact Value (AIV) Test'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {companyPrintInfo.name} • IS: 2386 Part IV &amp; IS: 383:2016
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsAivModalOpen(false);
                    handleOpenAddAgg();
                  }}
                  className="px-3.5 py-2 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Aggregate Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAivModalOpen(false);
                    handleOpenAddMSand();
                  }}
                  className="px-3.5 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5 text-emerald-400" />
                  <span>M-Sand Sieve Test</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAivModalOpen(false);
                    handleOpenAdd();
                  }}
                  className="px-3.5 py-2 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-amber-400" />
                  <span>Cube Test Sheet</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAivModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmitAiv} className={MODAL_SCROLL_CLASS}>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Test Date *</label>
                  <input
                    type="date"
                    required
                    value={aivForm.testDate}
                    onChange={(e) => setAivForm({ ...aivForm, testDate: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Report Ref</label>
                  <input
                    type="text"
                    placeholder="e.g. AIV-001"
                    value={aivForm.reportRef}
                    onChange={(e) => setAivForm({ ...aivForm, reportRef: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-violet-300 font-bold outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Source / Quarry</label>
                  <input
                    type="text"
                    placeholder="e.g. M B Bilgi Crusher"
                    value={aivForm.sourceQuarry}
                    onChange={(e) => setAivForm({ ...aivForm, sourceQuarry: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500 font-sans"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Aggregate Type</label>
                  <input
                    type="text"
                    value={aivForm.aggregateType}
                    onChange={(e) => setAivForm({ ...aivForm, aggregateType: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Test Fraction</label>
                  <input
                    type="text"
                    value={aivForm.testFraction}
                    onChange={(e) => setAivForm({ ...aivForm, testFraction: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500 font-sans"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Sample Condition</label>
                  <input
                    type="text"
                    value={aivForm.sampleCondition}
                    onChange={(e) => setAivForm({ ...aivForm, sampleCondition: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500 font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">No. of Hammer Blows</label>
                  <input
                    type="text"
                    value={aivForm.hammerBlows}
                    onChange={(e) => setAivForm({ ...aivForm, hammerBlows: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-violet-500 font-sans"
                  />
                </div>
              </div>

              {/* Application Limit Selector (IS: 383:2016 Clause 5.4) */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#070d1a] border border-[#1b273d] rounded-2xl p-3">
                <span className="text-[11px] font-bold text-slate-300 font-sans">
                  IS: 383:2016 Clause 5.4 Application Limit:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAivForm({ ...aivForm, appType: 'wearing' })}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                      aivForm.appType === 'wearing'
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'bg-[#0b1322] text-slate-400 border-[#1b273d] hover:text-white'
                    }`}
                  >
                    Wearing Surfaces (Max 30%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAivForm({ ...aivForm, appType: 'general' })}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer transition ${
                      aivForm.appType === 'general'
                        ? 'bg-violet-600 text-white border-violet-400'
                        : 'bg-[#0b1322] text-slate-400 border-[#1b273d] hover:text-white'
                    }`}
                  >
                    General RCC / Structural (Max 45%)
                  </button>
                </div>
              </div>

              {/* Observations & Calculations Table */}
              <div className="overflow-x-auto rounded-xl border border-[#1b273d]">
                <table className="w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-[#070d1a] text-[10px] text-slate-400 uppercase border-b border-[#1b273d]">
                      <th className="py-2.5 px-3 w-12">Sl.</th>
                      <th className="py-2.5 px-3">Description of Observation / Parameter</th>
                      <th className="py-2.5 px-3">Trial 1</th>
                      <th className="py-2.5 px-3">Trial 2</th>
                      <th className="py-2.5 px-3">Trial 3</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#121c2d]">
                    <tr>
                      <td className="py-2 px-3 text-slate-400">1</td>
                      <td className="py-2 px-3 font-sans text-slate-200">Weight of empty cylindrical steel cup (W₁) in g</td>
                      {([0, 1, 2] as const).map((idx) => (
                        <td key={idx} className="py-2 px-3">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={aivForm.trials[idx].w1}
                            onChange={(e) => updateAivTrial(idx, 'w1', e.target.value)}
                            className="w-24 px-2.5 py-1 bg-[#070d1a] border border-violet-500/40 rounded text-amber-300 font-bold outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-400">2</td>
                      <td className="py-2 px-3 font-sans text-slate-200">Weight of cup + oven-dried aggregate sample (W₂) in g</td>
                      {([0, 1, 2] as const).map((idx) => (
                        <td key={idx} className="py-2 px-3">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={aivForm.trials[idx].w2}
                            onChange={(e) => updateAivTrial(idx, 'w2', e.target.value)}
                            className="w-24 px-2.5 py-1 bg-[#070d1a] border border-violet-500/40 rounded text-amber-300 font-bold outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-[#070d1a]/50">
                      <td className="py-2 px-3 text-slate-400">3</td>
                      <td className="py-2 px-3 font-sans text-white font-bold">Net weight of aggregate sample, A = (W₂ - W₁) in g</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className="py-2 px-3 text-cyan-300 font-black">
                          {t.a > 0 ? t.a : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-400">4</td>
                      <td className="py-2 px-3 font-sans text-slate-200">Fraction passing 2.36 mm IS sieve after 15 blows (B) in g</td>
                      {([0, 1, 2] as const).map((idx) => (
                        <td key={idx} className="py-2 px-3">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={aivForm.trials[idx].b}
                            onChange={(e) => updateAivTrial(idx, 'b', e.target.value)}
                            className="w-24 px-2.5 py-1 bg-[#070d1a] border border-violet-500/40 rounded text-amber-300 font-bold outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-slate-400">5</td>
                      <td className="py-2 px-3 font-sans text-slate-200">Fraction retained on 2.36 mm IS sieve after 15 blows (C) in g</td>
                      {([0, 1, 2] as const).map((idx) => (
                        <td key={idx} className="py-2 px-3">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={aivForm.trials[idx].c}
                            onChange={(e) => updateAivTrial(idx, 'c', e.target.value)}
                            className="w-24 px-2.5 py-1 bg-[#070d1a] border border-violet-500/40 rounded text-amber-300 font-bold outline-none"
                          />
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-[#070d1a]/50">
                      <td className="py-2 px-3 text-slate-400">6</td>
                      <td className="py-2 px-3 font-sans text-slate-300">Weight Loss %, ((A - (B + C)) / A) × 100</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className="py-2 px-3 text-slate-300 font-bold">
                          {t.lossPct !== null ? `${t.lossPct}%` : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-violet-500/10">
                      <td className="py-2 px-3 text-slate-400">7</td>
                      <td className="py-2 px-3 font-sans text-white font-bold">Aggregate Impact Value (%), (B / A) × 100</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className="py-2 px-3 text-violet-300 font-black">
                          {t.aivPct !== null ? `${t.aivPct}%` : '—'}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="p-3 bg-[#070d1a] border border-[#1b273d] rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-400">Mean AIV (%): </span>
                  <span className="text-white font-black text-sm">
                    {aivCalc.meanAiv !== null ? `${aivCalc.meanAiv}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">IS 383 Max Limit: </span>
                  <span className="text-slate-200 font-bold">&le; {aivCalc.maxLimit}%</span>
                </div>
                <div>
                  <span className="text-slate-400">Status: </span>
                  <span
                    className={`font-black ${
                      aivCalc.conforms === null
                        ? 'text-slate-400'
                        : aivCalc.conforms
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {aivCalc.conforms === null
                      ? 'Pending'
                      : aivCalc.conforms
                        ? 'CONFORMING (PASS)'
                        : 'NON-CONFORMING (FAIL)'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">Observations &amp; Test Verdict</label>
                <textarea
                  rows={2}
                  value={aivForm.observations}
                  onChange={(e) => setAivForm({ ...aivForm, observations: e.target.value })}
                  placeholder="Enter aggregate toughness/suitability notes..."
                  className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Tested By</label>
                  <input
                    type="text"
                    value={aivForm.testedBy}
                    onChange={(e) => setAivForm({ ...aivForm, testedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Checked By</label>
                  <input
                    type="text"
                    value={aivForm.checkedBy}
                    onChange={(e) => setAivForm({ ...aivForm, checkedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Approved By</label>
                  <input
                    type="text"
                    value={aivForm.approvedBy}
                    onChange={(e) => setAivForm({ ...aivForm, approvedBy: e.target.value })}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#1e2d46]">
                <button
                  type="button"
                  onClick={() => setIsAivModalOpen(false)}
                  className="px-5 py-2.5 bg-[#070d1a] hover:bg-[#121c2d] text-slate-300 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                {canCreate && (
                  <button
                    type="submit"
                    className="px-6 py-2.5 bg-violet-600 hover:bg-violet-500 text-white font-bold rounded-xl shadow-lg shadow-violet-600/30 transition cursor-pointer"
                  >
                    {editingAivId ? 'Update AIV Report' : 'Save AIV Report'}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AtSiteTestsPage;
