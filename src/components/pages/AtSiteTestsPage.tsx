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
  Hammer,
  Filter,
  Scale,
  XCircle
} from 'lucide-react';
import { canCreateRecords, getSessionUser, isAdminUser } from '../../utils/accessControl';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

export interface CubeReadingEntry {
  id: string;
  cubeMark: string;
  cubeWeightKg?: number;
  failureLoadKn?: number;
  compStrengthMpa?: number;
  photoBefore?: string;
  photoAfter?: string;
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
  // Summary / backward-compatible fields
  cubeMark: string;
  cubeWeightKg?: number;
  failureLoadKn?: number;
  compStrengthMpa?: number;
  photoBefore?: string;
  photoAfter?: string;
  testStatus: 'PASSED' | 'PENDING' | 'FAILED';
  testedBy: string;
  checkedBy?: string;
  approvedBy?: string;
  remarks?: string;
}

type LabTabId = 'cube' | 'coarse-sieve' | 'aiv' | 'msand-sieve' | 'bulk-density';

const CUBE_ALERTS_CHECKED_KEY = 'concrete360_cube_alerts_checked';
const CUBE_AREA_MM2 = 22500; // 150 x 150 mm

interface CubeTestAlertItem {
  alertKey: string;
  siteName: string;
  siteLocation: string;
  billDate: string;
  mixGrade: string;
  ageDays: 7 | 14 | 28;
  daysSinceBill: number;
  cubesCount: number;
  loadsCount: number;
}

interface CubeScheduleRow {
  scheduleKey: string;
  siteName: string;
  siteLocation: string;
  castDate: string;
  mixGrade: string;
  due7Date: string;
  due14Date: string;
  due28Date: string;
  daysSinceCast: number;
  loadsCount: number;
}

interface SiteInvoiceOption {
  id: string;
  invoiceNo: string;
  siteKey: string;
  clientName: string;
  siteLocation: string;
  date: string;
  mixGrade: string;
  structureElement: string;
  batchVehicleNo: string;
  volumeM3: number;
}

interface CubeFormRow {
  id: string;
  cubeMark: string;
  cubeWeightKg: string;
  failureLoadKn: string;
  photoBefore: string;
  photoAfter: string;
}

// ---------------- IS 383:2016 AGGREGATE & SAND LIMITS ----------------
interface SieveDef {
  key: string;
  label: string;
  min?: number;
  max?: number;
  limitLabel: string;
  isPan?: boolean;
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

const computeSieveRows = (sieves: SieveDef[], weights: Record<string, string>) => {
  const totalWeight = sieves.reduce((sum, s) => sum + toNum(weights[s.key] || ''), 0);
  let cumRetained = 0;
  let allPass = totalWeight > 0;

  const rows = sieves.map((s) => {
    const ret = toNum(weights[s.key] || '');
    cumRetained += ret;
    const pctCumRet = pct(cumRetained, totalWeight);
    const pctPassing = totalWeight > 0 ? Number(Math.max(0, 100 - pctCumRet).toFixed(2)) : 0;

    let ok: boolean | null = null;
    if (totalWeight > 0 && !s.isPan && s.min !== undefined && s.max !== undefined) {
      ok = pctPassing >= s.min && pctPassing <= s.max;
      if (!ok) allPass = false;
    }

    return { ...s, ret, cumRetained: Number(cumRetained.toFixed(2)), pctCumRet, pctPassing, ok };
  });

  return { rows, totalWeight: Number(totalWeight.toFixed(2)), conforms: totalWeight > 0 ? allPass : null };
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
      photoAfter: test.photoAfter
    }
  ];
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

const getBillsForSite = (siteKey: string): SiteInvoiceOption[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const results: SiteInvoiceOption[] = [];
  try {
    const raw = localStorage.getItem(`concrete360_site_invoices_${cleanSite}`);
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list)) {
      list.forEach((inv: any, idx: number) => {
        const normDate = normalizeDateIso(inv?.date || inv?.tripDate);
        results.push({
          id: String(inv?.id || `INV-${idx}`),
          invoiceNo: String(inv?.invoiceNo || inv?.id || `INV-${idx + 1}`),
          siteKey: cleanSite,
          clientName: String(inv?.clientName || cleanSite).trim(),
          siteLocation: String(inv?.siteLocation || inv?.siteAddress || '').trim(),
          date: normDate,
          mixGrade: String(inv?.mixGrade || 'M25').toUpperCase().slice(0, 3),
          structureElement: String(inv?.workElementLabel || inv?.structureElement || '').trim(),
          batchVehicleNo: String(inv?.vehicleNo || '').trim(),
          volumeM3: Number(inv?.volumeM3) || 0
        });
      });
    }
  } catch {}
  return results.sort((a, b) => b.date.localeCompare(a.date));
};

const computeAllSitesCubeAlerts = (checkedSet: Set<string>): CubeTestAlertItem[] => {
  const todayIso = getTodayLocalIso();
  const grouped = new Map<
    string,
    { siteName: string; siteLocation: string; billDate: string; mixGrade: string; loadsCount: number }
  >();
  const seenInvoiceKeys = new Set<string>();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('concrete360_site_invoices_')) continue;
      const sKey = extractCleanSiteName(key.replace('concrete360_site_invoices_', ''));
      if (!sKey || sKey === 'DIRECT_PARTY') continue;

      const invList = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(invList)) continue;

      invList.forEach((inv: any, idx: number) => {
        const normDate = normalizeDateIso(inv?.date || inv?.tripDate);
        if (!normDate) return;

        const vol = Number(inv?.volumeM3) || 0;
        const dedupKey =
          String(inv?.id || '').trim() ||
          `${sKey}|${String(inv?.invoiceNo || idx).trim()}|${normDate}|${vol}`;
        if (seenInvoiceKeys.has(dedupKey)) return;
        seenInvoiceKeys.add(dedupKey);

        const siteLocation = String(inv?.siteLocation || inv?.siteAddress || '').trim();
        const mixGrade = String(inv?.mixGrade || 'M25').toUpperCase();
        const grpKey = `${sKey}|${siteLocation.toLowerCase()}|${normDate}|${mixGrade}`;
        const existing = grouped.get(grpKey);
        if (existing) {
          existing.loadsCount += 1;
        } else {
          grouped.set(grpKey, {
            siteName: sKey,
            siteLocation,
            billDate: normDate,
            mixGrade,
            loadsCount: 1
          });
        }
      });
    }
  } catch {}

  const milestones: Array<7 | 14 | 28> = [7, 14, 28];
  const alerts: CubeTestAlertItem[] = [];

  grouped.forEach((grp) => {
    const daysSince = getDiffDaysFromIso(grp.billDate, todayIso);
    if (daysSince < 7) return;

    milestones.forEach((age) => {
      if (daysSince === age || daysSince === age + 1) {
        const alertKey = `${grp.siteName}|${grp.siteLocation.toLowerCase()}|${grp.billDate}|${grp.mixGrade}|${age}D`;
        if (!checkedSet.has(alertKey)) {
          alerts.push({
            alertKey,
            siteName: grp.siteName,
            siteLocation: grp.siteLocation,
            billDate: grp.billDate,
            mixGrade: grp.mixGrade,
            ageDays: age,
            daysSinceBill: daysSince,
            cubesCount: 3,
            loadsCount: grp.loadsCount
          });
        }
      }
    });
  });

  return alerts.sort((a, b) => a.ageDays - b.ageDays || a.siteName.localeCompare(b.siteName));
};

const computeAllSitesCubeSchedule = (): CubeScheduleRow[] => {
  const todayIso = getTodayLocalIso();
  const grouped = new Map<string, CubeScheduleRow>();
  const seenInvoiceKeys = new Set<string>();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('concrete360_site_invoices_')) continue;
      const sKey = extractCleanSiteName(key.replace('concrete360_site_invoices_', ''));
      if (!sKey || sKey === 'DIRECT_PARTY') continue;

      const invList = JSON.parse(localStorage.getItem(key) || '[]');
      if (!Array.isArray(invList)) continue;

      invList.forEach((inv: any, idx: number) => {
        const normDate = normalizeDateIso(inv?.date || inv?.tripDate);
        if (!normDate) return;

        const vol = Number(inv?.volumeM3) || 0;
        const dedupKey =
          String(inv?.id || '').trim() ||
          `${sKey}|${String(inv?.invoiceNo || idx).trim()}|${normDate}|${vol}`;
        if (seenInvoiceKeys.has(dedupKey)) return;
        seenInvoiceKeys.add(dedupKey);

        const siteLocation = String(inv?.siteLocation || inv?.siteAddress || '').trim();
        const mixGrade = String(inv?.mixGrade || 'M25').toUpperCase();
        const grpKey = `${sKey}|${siteLocation.toLowerCase()}|${normDate}|${mixGrade}`;
        const existing = grouped.get(grpKey);
        if (existing) {
          existing.loadsCount += 1;
        } else {
          grouped.set(grpKey, {
            scheduleKey: grpKey,
            siteName: sKey,
            siteLocation,
            castDate: normDate,
            mixGrade,
            due7Date: addDaysIso(normDate, 7),
            due14Date: addDaysIso(normDate, 14),
            due28Date: addDaysIso(normDate, 28),
            daysSinceCast: getDiffDaysFromIso(normDate, todayIso),
            loadsCount: 1
          });
        }
      });
    }
  } catch {}

  return Array.from(grouped.values()).sort((a, b) => b.castDate.localeCompare(a.castDate));
};

export const AtSiteTestsPage: React.FC = () => {
  const sessionUser = getSessionUser();
  const canCreate = canCreateRecords(sessionUser);
  const canEditOrDelete = isAdminUser(sessionUser) || canCreateRecords(sessionUser);
  const [activeSiteInfo, setActiveSiteInfo] = useState(getOngoingSiteDetails());
  const currentSiteKey = activeSiteInfo.siteName;

  const [activeLabTab, setActiveLabTab] = useState<LabTabId>('cube');

  // ---------------- AGGREGATE & SAND LAB STATE ----------------
  const [labMeta, setLabMeta] = useState({
    project: currentSiteKey,
    sourceQuarry: '',
    reportRef: `LAB-${Math.floor(100 + Math.random() * 900)}`,
    date: getTodayLocalIso(),
    remarks: '',
    testedBy: 'Lab Technician / QC Officer',
    checkedBy: 'Quality Control Engineer',
    approvedBy: 'Quality Head / Plant Incharge'
  });
  const [coarse20, setCoarse20] = useState<Record<string, string>>({});
  const [coarse10, setCoarse10] = useState<Record<string, string>>({});
  const [aivAppType, setAivAppType] = useState<'wearing' | 'general'>('general');
  const [aivTrials, setAivTrials] = useState([
    { w1: '', w2: '', b: '', c: '' },
    { w1: '', w2: '', b: '', c: '' },
    { w1: '', w2: '', b: '', c: '' }
  ]);
  const [msandWeights, setMsandWeights] = useState<Record<string, string>>({});
  const [bdMeasureL, setBdMeasureL] = useState('3.0');
  const [bdGs, setBdGs] = useState('2.65');
  const [bdLoose, setBdLoose] = useState([
    { w1: '', w2: '' },
    { w1: '', w2: '' }
  ]);
  const [bdRodded, setBdRodded] = useState([
    { w1: '', w2: '' },
    { w1: '', w2: '' }
  ]);

  const res20 = useMemo(() => computeSieveRows(COARSE_20MM_SIEVES, coarse20), [coarse20]);
  const res10 = useMemo(() => computeSieveRows(COARSE_10MM_SIEVES, coarse10), [coarse10]);

  const aivCalc = useMemo(() => {
    const trials = aivTrials.map((t) => {
      const w1 = toNum(t.w1);
      const w2 = toNum(t.w2);
      const a = w2 > w1 ? Number((w2 - w1).toFixed(2)) : 0;
      const b = toNum(t.b);
      const c = toNum(t.c);
      const lossPct = a > 0 && (b > 0 || c > 0) ? Number((((a - (b + c)) / a) * 100).toFixed(2)) : 0;
      const aivPct = a > 0 && b > 0 ? Number(((b / a) * 100).toFixed(2)) : null;
      return { w1, w2, a, b, c, lossPct, aivPct };
    });

    const validAivs = trials.map((t) => t.aivPct).filter((v): v is number => v !== null);
    const meanAiv =
      validAivs.length > 0
        ? Number((validAivs.reduce((s, v) => s + v, 0) / validAivs.length).toFixed(2))
        : null;
    const maxLimit = aivAppType === 'wearing' ? 30 : 45;
    const conforms = meanAiv !== null ? meanAiv <= maxLimit : null;
    return { trials, meanAiv, maxLimit, conforms };
  }, [aivTrials, aivAppType]);

  const msandCalc = useMemo(() => {
    const totalWeight = MSAND_SIEVES.reduce((sum, s) => sum + toNum(msandWeights[s.key] || ''), 0);
    let cumRetained = 0;
    let sumPctCumRetForFM = 0;

    const rows = MSAND_SIEVES.map((s) => {
      const ret = toNum(msandWeights[s.key] || '');
      cumRetained += ret;
      const pctCumRet = pct(cumRetained, totalWeight);
      const pctPassing = totalWeight > 0 ? Number(Math.max(0, 100 - pctCumRet).toFixed(2)) : 0;
      if (!s.isPan) {
        sumPctCumRetForFM += pctCumRet;
      }
      return { ...s, ret, cumRetained: Number(cumRetained.toFixed(2)), pctCumRet, pctPassing };
    });

    const fm = totalWeight > 0 ? Number((sumPctCumRetForFM / 100).toFixed(2)) : null;
    const siltPct = totalWeight > 0 ? pct(toNum(msandWeights['pan'] || ''), totalWeight) : null;

    let zone = '—';
    if (totalWeight > 0) {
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

    const conforms = totalWeight > 0 && zone !== 'Non-Conforming' && (siltPct === null || siltPct <= 15);
    return { rows, totalWeight: Number(totalWeight.toFixed(2)), sumPctCumRetForFM: Number(sumPctCumRetForFM.toFixed(2)), fm, siltPct, zone, conforms: totalWeight > 0 ? conforms : null };
  }, [msandWeights]);

  const bdCalc = useMemo(() => {
    const vL = toNum(bdMeasureL) || 3;
    const gs = toNum(bdGs) || 2.65;

    const calcTrial = (t: { w1: string; w2: string }) => {
      const w1 = toNum(t.w1);
      const w2 = toNum(t.w2);
      const w = w2 > w1 ? Number((w2 - w1).toFixed(3)) : 0;
      const densityKgL = w > 0 && vL > 0 ? Number((w / vL).toFixed(3)) : null;
      const densityKgM3 = densityKgL !== null ? Math.round(densityKgL * 1000) : null;
      const voidsPct = densityKgL !== null && gs > 0 ? Number((((gs - densityKgL) / gs) * 100).toFixed(2)) : null;
      return { w1, w2, w, densityKgL, densityKgM3, voidsPct };
    };

    const loose = bdLoose.map(calcTrial);
    const rodded = bdRodded.map(calcTrial);

    const avgOf = (arr: (number | null)[]) => {
      const valid = arr.filter((x): x is number => x !== null);
      if (valid.length === 0) return null;
      return Number((valid.reduce((s, x) => s + x, 0) / valid.length).toFixed(2));
    };

    return {
      vL,
      gs,
      loose,
      rodded,
      meanLooseKgM3: avgOf(loose.map((x) => x.densityKgM3)),
      meanLooseVoids: avgOf(loose.map((x) => x.voidsPct)),
      meanRoddedKgM3: avgOf(rodded.map((x) => x.densityKgM3)),
      meanRoddedVoids: avgOf(rodded.map((x) => x.voidsPct))
    };
  }, [bdMeasureL, bdGs, bdLoose, bdRodded]);

  const handleClearLabTab = () => {
    if (activeLabTab === 'coarse-sieve') {
      setCoarse20({});
      setCoarse10({});
    } else if (activeLabTab === 'aiv') {
      setAivTrials([
        { w1: '', w2: '', b: '', c: '' },
        { w1: '', w2: '', b: '', c: '' },
        { w1: '', w2: '', b: '', c: '' }
      ]);
    } else if (activeLabTab === 'msand-sieve') {
      setMsandWeights({});
    } else if (activeLabTab === 'bulk-density') {
      setBdLoose([
        { w1: '', w2: '' },
        { w1: '', w2: '' }
      ]);
      setBdRodded([
        { w1: '', w2: '' },
        { w1: '', w2: '' }
      ]);
    }
  };

  // ---------------- CUBE TEST STATE ----------------
  const loadSiteTests = (siteKey: string): ConcreteSiteTest[] => {
    try {
      const saved = localStorage.getItem(`concrete360_site_tests_${siteKey}`);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  };

  const [tests, setTests] = useState<ConcreteSiteTest[]>(() => loadSiteTests(activeSiteInfo.siteName));
  const [searchQuery, setSearchQuery] = useState('');

  const [checkedCubeAlerts, setCheckedCubeAlerts] = useState<Set<string>>(() => readCheckedCubeAlerts());
  const [cubeAlerts, setCubeAlerts] = useState<CubeTestAlertItem[]>(() =>
    computeAllSitesCubeAlerts(readCheckedCubeAlerts())
  );
  const [isAlertPopupOpen, setIsAlertPopupOpen] = useState<boolean>(false);

  const monthBounds = getCurrentMonthBounds();
  const [fromDate, setFromDate] = useState<string>(monthBounds.start);
  const [toDate, setToDate] = useState<string>(monthBounds.end);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [selectedBillId, setSelectedBillId] = useState<string>('');

  const makeEmptyCubeRow = (index: number): CubeFormRow => ({
    id: `CUBE-${Date.now()}-${index}-${Math.floor(Math.random() * 1000)}`,
    cubeMark: `C-${index}`,
    cubeWeightKg: '',
    failureLoadKn: '',
    photoBefore: '',
    photoAfter: ''
  });

  const createDefaultForm = (siteName: string, mixGrade: string) => {
    const today = getTodayLocalIso();
    const ongoingInfo = getSiteDetailsFromOngoing(siteName);
    const bills = getBillsForSite(siteName);
    const latestBill = bills[0];

    return {
      siteName,
      structureElement: latestBill?.structureElement || ongoingInfo.structureElement || '',
      cubeSizeArea: '150 x 150 x 150 mm (22,500 mm²)',
      mixGrade: latestBill?.mixGrade || ongoingInfo.mixGrade || mixGrade,
      castingDate: latestBill?.date || today,
      testDate: latestBill?.date ? addDaysIso(latestBill.date, 7) : today,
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

  const availableBillsForFormSite = useMemo(
    () => getBillsForSite(formData.siteName || currentSiteKey),
    [formData.siteName, currentSiteKey, isModalOpen]
  );

  const handleSelectOngoingSiteInForm = (nextSite: string) => {
    const ongoingInfo = getSiteDetailsFromOngoing(nextSite);
    const bills = getBillsForSite(nextSite);
    const latestBill = bills[0];
    setSelectedBillId(latestBill ? latestBill.id : '');

    setFormData((prev) => ({
      ...prev,
      siteName: nextSite,
      structureElement:
        latestBill?.structureElement || ongoingInfo.structureElement || prev.structureElement,
      mixGrade: latestBill?.mixGrade || ongoingInfo.mixGrade || prev.mixGrade,
      castingDate: latestBill?.date || prev.castingDate,
      testDate: latestBill?.date ? addDaysIso(latestBill.date, 7) : prev.testDate
    }));
  };

  const handleSelectBillInForm = (billId: string) => {
    setSelectedBillId(billId);
    const bill = availableBillsForFormSite.find((b) => b.id === billId);
    if (!bill) return;

    setFormData((prev) => ({
      ...prev,
      mixGrade: bill.mixGrade || prev.mixGrade,
      structureElement: bill.structureElement || prev.structureElement,
      castingDate: bill.date || prev.castingDate,
      testDate: bill.date ? addDaysIso(bill.date, 7) : prev.testDate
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
    void cloudStorage.pullFromCloud();

    const handleSync = () => {
      const details = getOngoingSiteDetails();
      setActiveSiteInfo(details);
      setTests(loadSiteTests(details.siteName));
      const latestChecked = readCheckedCubeAlerts();
      setCheckedCubeAlerts(latestChecked);
      setCubeAlerts(computeAllSitesCubeAlerts(latestChecked));
    };

    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const handleMarkCubeAlertChecked = (alertKey: string) => {
    const nextChecked = new Set(checkedCubeAlerts);
    nextChecked.add(alertKey);
    setCheckedCubeAlerts(nextChecked);
    try {
      localStorage.setItem(CUBE_ALERTS_CHECKED_KEY, JSON.stringify(Array.from(nextChecked)));
    } catch {}
    const remaining = computeAllSitesCubeAlerts(nextChecked);
    setCubeAlerts(remaining);
    if (remaining.length === 0) {
      setIsAlertPopupOpen(false);
    }
  };

  const saveToStorage = async (updatedList: ConcreteSiteTest[]) => {
    setTests(updatedList);
    try {
      localStorage.setItem(`concrete360_site_tests_${currentSiteKey}`, JSON.stringify(updatedList));
      window.dispatchEvent(new CustomEvent('concrete360_site_tests_updated', { detail: updatedList }));
    } catch (e) {
      console.error('Failed to update storage', e);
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
    const allRows = computeAllSitesCubeSchedule();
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
    const strengthItems = filteredTests.filter((t) => Number(t.compStrengthMpa) > 0);
    const avgStrength =
      strengthItems.length > 0
        ? (
            strengthItems.reduce((s, t) => s + (Number(t.compStrengthMpa) || 0), 0) /
            strengthItems.length
          ).toFixed(2)
        : '0.00';
    return { totalReports, totalCubes, passed, pending, avgStrength };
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

  const handleCubePhotoUpload = (
    cubeId: string,
    field: 'photoBefore' | 'photoAfter',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateCubeField(cubeId, field, reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleOpenAdd = () => {
    if (!canCreate) return;
    const currentSite = getOngoingSiteDetails();
    const bills = getBillsForSite(currentSite.siteName);
    setSelectedBillId(bills[0]?.id || '');
    setEditingTestId(null);
    setFormData(createDefaultForm(currentSite.siteName, currentSite.mixGrade));
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: ConcreteSiteTest) => {
    if (!canEditOrDelete) return;
    setEditingTestId(item.id);
    setSelectedBillId('');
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
        photoAfter: c.photoAfter || ''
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

    if (supabase) {
      await (supabase as any).from('site_tests').delete().eq('id', id);
      await cloudStorage.pullFromCloud();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate || (editingTestId && !canEditOrDelete)) return;

    const normalizedCubes: CubeReadingEntry[] = formData.cubes.map((c, idx) => {
      const strength = calcStrengthFromKn(c.failureLoadKn);
      return {
        id: c.id || `CUBE-${Date.now()}-${idx + 1}`,
        cubeMark: c.cubeMark.trim() || `C-${idx + 1}`,
        cubeWeightKg: c.cubeWeightKg !== '' ? Number(c.cubeWeightKg) : undefined,
        failureLoadKn: c.failureLoadKn !== '' ? Number(c.failureLoadKn) : undefined,
        compStrengthMpa: strength !== null ? strength : undefined,
        photoBefore: c.photoBefore || undefined,
        photoAfter: c.photoAfter || undefined
      };
    });

    const targetGradeNum = parseInt(formData.mixGrade.replace(/\D/g, ''), 10) || 25;
    let computedStatus: 'PASSED' | 'PENDING' | 'FAILED' = 'PENDING';
    if (averageStrengthMpa !== null) {
      computedStatus = averageStrengthMpa >= targetGradeNum ? 'PASSED' : 'FAILED';
    }

    const firstCube = normalizedCubes[0];
    const marksSummary = normalizedCubes.map((c) => c.cubeMark).join(', ');

    const payload: ConcreteSiteTest = {
      id: editingTestId || `TEST-${Date.now()}`,
      siteKey: formData.siteName.trim() || currentSiteKey,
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
      compStrengthMpa: averageStrengthMpa !== null ? averageStrengthMpa : undefined,
      photoBefore: firstCube?.photoBefore,
      photoAfter: firstCube?.photoAfter,
      testStatus: computedStatus,
      testedBy: formData.testedBy.trim() || 'Lab Technician / QC Officer',
      checkedBy: formData.checkedBy.trim() || 'Quality Control Engineer',
      approvedBy: formData.approvedBy.trim() || 'Quality Head / Client Rep.',
      remarks: formData.remarks.trim()
    };

    if (editingTestId) {
      const updated = tests.map((t) => (t.id === editingTestId ? payload : t));
      saveToStorage(updated);
    } else {
      saveToStorage([payload, ...tests]);
    }

    if (supabase) {
      await (supabase as any).from('site_tests').upsert(
        {
          id: payload.id,
          site_name: currentSiteKey,
          test_date: payload.testDate,
          mix_grade: payload.mixGrade,
          batch_vehicle_no: payload.cubeMark,
          slump_mm: 0,
          concrete_temp_c: 28,
          cube_7day_mpa: payload.ageDays <= 14 ? payload.compStrengthMpa || null : null,
          cube_28day_mpa: payload.ageDays > 14 ? payload.compStrengthMpa || null : null,
          test_status: payload.testStatus,
          tested_by: payload.testedBy,
          remarks: payload.remarks || '',
          updated_at: new Date().toISOString()
        },
        { onConflict: 'id' }
      );
      await cloudStorage.pullFromCloud();
    }

    setIsModalOpen(false);
  };

  const handlePrintSingleTest = (test: ConcreteSiteTest) => {
    const win = window.open('', '_blank');
    if (!win) return;

    const cubeList = normalizeTestCubes(test);
    const isMultiCube = cubeList.length > 1;
    const validStrengths = cubeList
      .map((c) => c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn))
      .filter((v): v is number => v !== null && v !== undefined);
    const avgStrength =
      validStrengths.length > 0
        ? (validStrengths.reduce((s, v) => s + v, 0) / validStrengths.length).toFixed(2)
        : null;

    const readingsRowsHtml = cubeList
      .map((c) => {
        const strVal = c.compStrengthMpa ?? calcStrengthFromKn(c.failureLoadKn);
        return `
          <tr>
            <td>${c.cubeMark || '—'}</td>
            <td>${test.mixGrade}</td>
            <td>${formatDateDDMMYYYY(test.castingDate || '')}</td>
            <td>${formatDateDDMMYYYY(test.testDate)}</td>
            <td>${test.ageDays ?? '—'}</td>
            <td>${c.cubeWeightKg !== undefined ? c.cubeWeightKg : '—'}</td>
            <td>${c.failureLoadKn !== undefined ? c.failureLoadKn : '—'}</td>
            <td><strong>${strVal !== null && strVal !== undefined ? `${strVal} N/mm²` : 'Pending'}</strong></td>
          </tr>
        `;
      })
      .join('');

    const avgRowHtml = isMultiCube
      ? `
        <tr style="background: #f1f5f9;">
          <td colspan="7" style="text-align: right; font-weight: 800;">Average Compressive Strength (${cubeList.length} Cubes):</td>
          <td style="font-weight: 900; color: #0f172a;">${avgStrength ? `${avgStrength} N/mm²` : 'Pending'}</td>
        </tr>
      `
      : '';

    const photosSectionsHtml = cubeList
      .map(
        (c, idx) => `
          <div class="section-title">Photographic Evidence - Cube ${idx + 1} (Ref / Mark: ${c.cubeMark || `C-${idx + 1}`})</div>
          <div class="photo-grid">
            <div class="photo-box">
              <h4>Photo 1: Before Testing / CTM Placement</h4>
              ${c.photoBefore ? `<img src="${c.photoBefore}" alt="Before Testing" />` : `<div class="photo-placeholder">[Attach / Paste Cube ${idx + 1} Photo - Before Test]</div>`}
            </div>
            <div class="photo-box">
              <h4>Photo 2: After Failure / Fracture Pattern</h4>
              ${c.photoAfter ? `<img src="${c.photoAfter}" alt="After Failure" />` : `<div class="photo-placeholder">[Attach / Paste Cube ${idx + 1} Photo - After Failure]</div>`}
            </div>
          </div>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Concrete Compressive Strength Test Sheet - ${test.siteKey || test.id}</title>
          <style>
            @page { size: A4; margin: 12mm; }
            * { box-sizing: border-box; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; line-height: 1.4; }
            .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
            .header h1 { margin: 0; font-size: 18px; font-weight: 900; letter-spacing: 0.4px; }
            .header p { margin: 2px 0 0 0; font-size: 10px; color: #334155; }
            .meta-right { text-align: right; font-size: 10px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
            th, td { border: 1px solid #334155; padding: 6px 8px; text-align: left; font-size: 10px; }
            th { background: #0f172a; color: #ffffff; font-size: 9px; text-transform: uppercase; text-align: center; }
            .section-title { font-size: 11px; font-weight: 800; margin: 12px 0 6px 0; text-transform: uppercase; border-left: 3px solid #0f172a; padding-left: 6px; page-break-after: avoid; }
            .info-grid td.label { font-weight: 700; background: #f1f5f9; width: 20%; }
            .reading-table td { text-align: center; font-weight: 600; }
            .notes-grid { display: flex; gap: 12px; margin-bottom: 12px; }
            .note-box { flex: 1; border: 1px solid #cbd5e1; background: #f8fafc; padding: 8px; font-size: 9.5px; }
            .photo-grid { display: flex; gap: 12px; margin-bottom: 14px; page-break-inside: avoid; }
            .photo-box { flex: 1; border: 1px dashed #64748b; padding: 8px; text-align: center; min-height: 200px; display: flex; flex-direction: column; justify-content: space-between; }
            .photo-box h4 { margin: 0 0 6px 0; font-size: 10px; text-transform: uppercase; color: #334155; }
            .photo-box img { max-width: 100%; max-height: 175px; object-fit: contain; margin: auto; }
            .photo-placeholder { margin: auto; color: #94a3b8; font-size: 10px; }
            .remarks-box { border: 1px solid #334155; padding: 8px; min-height: 55px; margin-bottom: 36px; font-size: 10px; page-break-inside: avoid; }
            .signatures { display: flex; justify-content: space-between; text-align: center; margin-top: 24px; font-size: 10px; page-break-inside: avoid; }
            .sig-col { width: 30%; border-top: 1px solid #334155; padding-top: 5px; }
            .footer { margin-top: 24px; border-top: 1px solid #cbd5e1; padding-top: 6px; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748b; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>BILGI BUILDCON RMC</h1>
              <p>Quality Control & Testing Laboratory • Concrete Cube Compressive Strength Register (IS: 516 & IS: 456:2000)</p>
            </div>
            <div class="meta-right">
              <div><strong>Date:</strong> ${formatDateDDMMYYYY(test.testDate)}</div>
            </div>
          </div>

          <table class="info-grid">
            <tr>
              <td class="label">Client / Project</td>
              <td style="width:30%;">${test.siteKey || ''}</td>
              <td class="label">Structure / Element</td>
              <td style="width:30%;">${test.structureElement || ''}</td>
            </tr>
            <tr>
              <td class="label">Grade (M)</td>
              <td>${test.mixGrade || ''}</td>
              <td class="label">Cube Size / Area</td>
              <td>${test.cubeSizeArea || '150 x 150 x 150 mm (22,500 mm²)'}</td>
            </tr>
          </table>

          <div class="section-title">Compressive Strength Test Reading - ${isMultiCube ? `${cubeList.length} Cubes` : 'Single Cube'} (IS: 516)</div>
          <table class="reading-table">
            <thead>
              <tr>
                <th>Cube ID / Mark</th>
                <th>Grade (M)</th>
                <th>Date of Casting</th>
                <th>Date of Testing</th>
                <th>Age (Days)</th>
                <th>Cube Wt. (kg)</th>
                <th>Failure Load (kN)</th>
                <th>Comp. Strength (N/mm²)</th>
              </tr>
            </thead>
            <tbody>
              ${readingsRowsHtml}
              ${avgRowHtml}
            </tbody>
          </table>

          <div class="notes-grid">
            <div class="note-box">
              <strong>Calculation Formula:</strong><br/>
              Compressive Strength (N/mm²) = (Failure Load in kN × 1000) / Cross-Sectional Area in mm² (22,500 mm²)
            </div>
            <div class="note-box">
              <strong>Reference Standard:</strong><br/>
              Tested in accordance with IS: 516 (Methods of Tests for Strength of Concrete) & IS: 456:2000.
            </div>
          </div>

          ${photosSectionsHtml}

          <div class="remarks-box">
            <strong>Remarks / Curing & Fracture Observations:</strong><br/>
            ${test.remarks || ''}
          </div>

          <div class="signatures">
            <div class="sig-col">
              <strong>Tested By</strong><br/>${test.testedBy || 'Lab Technician / QC Officer'}
            </div>
            <div class="sig-col">
              <strong>Checked By</strong><br/>${test.checkedBy || 'Quality Control Engineer'}
            </div>
            <div class="sig-col">
              <strong>Approved By</strong><br/>${test.approvedBy || 'Quality Head / Client Rep.'}
            </div>
          </div>

          <div class="footer">
            <span>BILGI BUILDCON RMC • Concrete Compressive Strength Test Sheet</span>
            <span>IS: 516 / IS: 456:2000</span>
          </div>

          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const labTabs: { id: LabTabId; label: string; std: string; icon: React.ReactNode }[] = [
    { id: 'cube', label: 'Cube Test Sheet', std: 'IS: 516', icon: <FlaskConical className="w-4 h-4" /> },
    { id: 'coarse-sieve', label: 'Coarse Sieve (20 & 10 mm)', std: 'IS: 2386 Pt I', icon: <Layers className="w-4 h-4" /> },
    { id: 'aiv', label: 'Aggregate Impact (AIV)', std: 'IS: 2386 Pt IV', icon: <Hammer className="w-4 h-4" /> },
    { id: 'msand-sieve', label: 'M-Sand Sieve Analysis', std: 'IS: 383:2016', icon: <Filter className="w-4 h-4" /> },
    { id: 'bulk-density', label: 'Sand Bulk Density', std: 'IS: 2386 Pt III', icon: <Scale className="w-4 h-4" /> }
  ];

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Header */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl no-print">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <FlaskConical className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
                BILGI BUILDCON RMC ({currentSiteKey})
              </span>
              <span className="text-xs font-mono text-slate-400">IS: 516 / IS: 2386 / IS: 383:2016</span>
            </div>
            <h2 className="text-xl font-black text-white mt-1 tracking-tight">
              Quality Control & At-Site Testing Laboratory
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

          {activeLabTab === 'cube' ? (
            canCreate && (
              <button
                onClick={handleOpenAdd}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>+ New Cube Test Sheet</span>
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                onClick={handleClearLabTab}
                className="px-4 py-2.5 bg-[#121d2f] hover:bg-[#1a2847] border border-[#1b273d] text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 text-amber-400" />
                <span>Clear Values</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition cursor-pointer active:scale-95"
              >
                <Printer className="w-4 h-4" />
                <span>Print Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Test Type Selector Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 no-print">
        {labTabs.map((t) => {
          const active = activeLabTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveLabTab(t.id)}
              className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                active
                  ? 'bg-blue-600/20 border-blue-500 text-white shadow-lg shadow-blue-600/15'
                  : 'bg-[#0b1322] border-[#1b273d] text-slate-400 hover:text-white hover:border-slate-600'
              }`}
            >
              <div className={`p-2 rounded-xl shrink-0 ${active ? 'bg-blue-600 text-white' : 'bg-[#070d1a] text-cyan-400'}`}>
                {t.icon}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black truncate">{t.label}</div>
                <div className="text-[10px] font-mono text-slate-400 truncate">{t.std}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* ===================== AGGREGATE & SAND LAB TABS ===================== */}
      {activeLabTab !== 'cube' && (
        <div className="space-y-6">
          {/* Shared Metadata Strip */}
          <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl font-mono text-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Client / Project</label>
              <input
                type="text"
                placeholder="e.g. G B BILGI"
                value={labMeta.project}
                onChange={(e) => setLabMeta({ ...labMeta, project: e.target.value })}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Source / Quarry</label>
              <input
                type="text"
                placeholder="e.g. M B Bilgi Crusher"
                value={labMeta.sourceQuarry}
                onChange={(e) => setLabMeta({ ...labMeta, sourceQuarry: e.target.value })}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Report Ref</label>
              <input
                type="text"
                value={labMeta.reportRef}
                onChange={(e) => setLabMeta({ ...labMeta, reportRef: e.target.value })}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-300 font-bold outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Date</label>
              <input
                type="date"
                value={labMeta.date}
                onChange={(e) => setLabMeta({ ...labMeta, date: e.target.value })}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* 1. COARSE AGGREGATE SIEVE ANALYSIS */}
          {activeLabTab === 'coarse-sieve' && (
            <div className="space-y-6 font-mono">
              {[
                { title: '1. Sieve Analysis of 20 mm Nominal Size Coarse Aggregate', data: res20, state: coarse20, setState: setCoarse20 },
                { title: '2. Sieve Analysis of 10 mm Nominal Size Coarse Aggregate', data: res10, state: coarse10, setState: setCoarse10 }
              ].map((block) => (
                <div key={block.title} className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl">
                  <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-black uppercase tracking-wider text-cyan-300">{block.title}</h3>
                    {block.data.conforms !== null && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                          block.data.conforms
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                            : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                        }`}
                      >
                        {block.data.conforms ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                        <span>{block.data.conforms ? 'Conforming (IS 383)' : 'Non-Conforming'}</span>
                      </span>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-[#1b273d] text-[10px] uppercase text-slate-400 bg-[#070d1a]/50">
                          <th className="py-3 px-5">IS Sieve Size</th>
                          <th className="py-3 px-5">Retained Weight (g)</th>
                          <th className="py-3 px-5">Cumulative Retained (g)</th>
                          <th className="py-3 px-5">% Cum. Retained</th>
                          <th className="py-3 px-5">% Passing</th>
                          <th className="py-3 px-5">IS 383 Limit (%)</th>
                          <th className="py-3 px-5 text-center">Check</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#121c2d]">
                        {block.data.rows.map((r) => (
                          <tr key={r.key} className="hover:bg-[#0e1728]">
                            <td className="py-3 px-5 font-bold text-white">{r.label}</td>
                            <td className="py-2.5 px-5">
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="0"
                                value={block.state[r.key] || ''}
                                onChange={(e) => block.setState({ ...block.state, [r.key]: e.target.value })}
                                className="w-28 px-3 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none focus:border-cyan-400"
                              />
                            </td>
                            <td className="py-3 px-5 text-slate-300">{r.cumRetained}</td>
                            <td className="py-3 px-5 text-slate-300">{r.pctCumRet}%</td>
                            <td className="py-3 px-5 font-black text-cyan-300">{r.pctPassing}%</td>
                            <td className="py-3 px-5 text-slate-400">{r.limitLabel}</td>
                            <td className="py-3 px-5 text-center">
                              {r.ok === null ? (
                                <span className="text-slate-600">—</span>
                              ) : r.ok ? (
                                <span className="text-emerald-400 font-bold">OK</span>
                              ) : (
                                <span className="text-rose-400 font-bold">OUT</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        <tr className="bg-[#070d1a]/70 font-bold">
                          <td className="py-3 px-5 text-white">Total Sample Weight</td>
                          <td className="py-3 px-5 text-emerald-400">{block.data.totalWeight} g</td>
                          <td colSpan={5} className="py-3 px-5 text-right text-slate-400">
                            Test Date: {formatDateDDMMYYYY(labMeta.date)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* 2. AGGREGATE IMPACT VALUE (AIV) */}
          {activeLabTab === 'aiv' && (
            <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
              <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-cyan-300">
                    Aggregate Impact Value (AIV) Test — IS: 2386 Part IV
                  </h3>
                  <p className="text-[11px] text-slate-400 font-sans">
                    15 Blows (Drop Height: 380 ± 5 mm) • Oven Dried (100–110°C for 4 hrs)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAivAppType('wearing')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      aivAppType === 'wearing'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-[#0b1322] text-slate-400 border-[#1b273d]'
                    }`}
                  >
                    Wearing Surfaces (Max 30%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAivAppType('general')}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border cursor-pointer ${
                      aivAppType === 'general'
                        ? 'bg-blue-600 text-white border-blue-500'
                        : 'bg-[#0b1322] text-slate-400 border-[#1b273d]'
                    }`}
                  >
                    General RCC (Max 45%)
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#1b273d] text-[10px] uppercase text-slate-400 bg-[#070d1a]/50">
                      <th className="py-3 px-4">#</th>
                      <th className="py-3 px-4">Observation / Parameter</th>
                      <th className="py-3 px-4">Trial 1</th>
                      <th className="py-3 px-4">Trial 2</th>
                      <th className="py-3 px-4">Trial 3</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#121c2d]">
                    {[
                      { no: 1, label: 'Weight of empty steel cup (W₁) in g', field: 'w1' as const },
                      { no: 2, label: 'Weight of cup + oven-dried sample (W₂) in g', field: 'w2' as const }
                    ].map((row) => (
                      <tr key={row.no}>
                        <td className="py-3 px-4 text-slate-400">{row.no}</td>
                        <td className="py-3 px-4 font-sans text-slate-200">{row.label}</td>
                        {aivTrials.map((t, idx) => (
                          <td key={idx} className="py-2.5 px-4">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="0"
                              value={t[row.field]}
                              onChange={(e) => {
                                const next = [...aivTrials];
                                next[idx] = { ...next[idx], [row.field]: e.target.value };
                                setAivTrials(next);
                              }}
                              className="w-28 px-3 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">3</td>
                      <td className="py-3 px-4 font-sans text-white font-bold">Net weight of sample, A = (W₂ - W₁) in g</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className="py-3 px-4 text-cyan-300 font-black">{t.a || '—'}</td>
                      ))}
                    </tr>
                    {[
                      { no: 4, label: 'Fraction passing 2.36 mm sieve after 15 blows (B) in g', field: 'b' as const },
                      { no: 5, label: 'Fraction retained on 2.36 mm sieve (C) in g', field: 'c' as const }
                    ].map((row) => (
                      <tr key={row.no}>
                        <td className="py-3 px-4 text-slate-400">{row.no}</td>
                        <td className="py-3 px-4 font-sans text-slate-200">{row.label}</td>
                        {aivTrials.map((t, idx) => (
                          <td key={idx} className="py-2.5 px-4">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              placeholder="0"
                              value={t[row.field]}
                              onChange={(e) => {
                                const next = [...aivTrials];
                                next[idx] = { ...next[idx], [row.field]: e.target.value };
                                setAivTrials(next);
                              }}
                              className="w-28 px-3 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">6</td>
                      <td className="py-3 px-4 font-sans text-slate-200">Weight loss check = [(A - (B+C)) / A] × 100 (Max 1%)</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className={`py-3 px-4 font-bold ${Math.abs(t.lossPct) > 1 ? 'text-rose-400' : 'text-slate-300'}`}>
                          {t.a > 0 ? `${t.lossPct}%` : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">7</td>
                      <td className="py-3 px-4 font-sans text-white font-bold">Aggregate Impact Value (%) = (B / A) × 100</td>
                      {aivCalc.trials.map((t, idx) => (
                        <td key={idx} className="py-3 px-4 text-emerald-400 font-black">
                          {t.aivPct !== null ? `${t.aivPct}%` : '—'}
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-[#070d1a] font-black text-sm">
                      <td className="py-4 px-4" colSpan={2}>
                        Mean Aggregate Impact Value (Max {aivCalc.maxLimit}%)
                      </td>
                      <td className="py-4 px-4 text-emerald-400" colSpan={2}>
                        {aivCalc.meanAiv !== null ? `${aivCalc.meanAiv}%` : 'Enter trial values'}
                      </td>
                      <td className="py-4 px-4">
                        {aivCalc.conforms !== null && (
                          <span
                            className={`px-3 py-1 rounded-full text-[11px] border ${
                              aivCalc.conforms
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                            }`}
                          >
                            {aivCalc.conforms ? 'CONFORMING' : 'NON-CONFORMING'}
                          </span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 3. M-SAND SIEVE ANALYSIS */}
          {activeLabTab === 'msand-sieve' && (
            <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
              <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-cyan-300">
                  Sieve Analysis of M-Sand / Fine Aggregate (IS: 2386 Part I & IS: 383:2016)
                </h3>
                <span className="text-xs font-bold text-emerald-400">
                  Zone: {msandCalc.zone}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#1b273d] text-[10px] uppercase text-slate-400 bg-[#070d1a]/50">
                      <th className="py-3 px-4">IS Sieve</th>
                      <th className="py-3 px-4">Ret. Wt (g)</th>
                      <th className="py-3 px-4">Cum. Ret (g)</th>
                      <th className="py-3 px-4">% Cum. Ret</th>
                      <th className="py-3 px-4">% Passing</th>
                      <th className="py-3 px-4">Zone I</th>
                      <th className="py-3 px-4">Zone II</th>
                      <th className="py-3 px-4">Zone III</th>
                      <th className="py-3 px-4">Zone IV</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#121c2d]">
                    {msandCalc.rows.map((r) => (
                      <tr key={r.key} className="hover:bg-[#0e1728]">
                        <td className="py-3 px-4 font-bold text-white">{r.label}</td>
                        <td className="py-2.5 px-4">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            placeholder="0"
                            value={msandWeights[r.key] || ''}
                            onChange={(e) => setMsandWeights({ ...msandWeights, [r.key]: e.target.value })}
                            className="w-24 px-2.5 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none"
                          />
                        </td>
                        <td className="py-3 px-4 text-slate-300">{r.cumRetained}</td>
                        <td className="py-3 px-4 text-slate-300">{r.pctCumRet}%</td>
                        <td className="py-3 px-4 font-black text-cyan-300">{r.pctPassing}%</td>
                        <td className="py-3 px-4 text-slate-400">{r.zoneLabels[0]}</td>
                        <td className="py-3 px-4 text-slate-400">{r.zoneLabels[1]}</td>
                        <td className="py-3 px-4 text-slate-400">{r.zoneLabels[2]}</td>
                        <td className="py-3 px-4 text-slate-400">{r.zoneLabels[3]}</td>
                      </tr>
                    ))}
                    <tr className="bg-[#070d1a] font-bold">
                      <td className="py-3 px-4 text-white">Total (Σ)</td>
                      <td className="py-3 px-4 text-emerald-400">{msandCalc.totalWeight} g</td>
                      <td className="py-3 px-4">—</td>
                      <td className="py-3 px-4 text-cyan-300">Σ = {msandCalc.sumPctCumRetForFM}</td>
                      <td colSpan={5} className="py-3 px-4 text-slate-400">
                        *For crushed sand, up to 20% passing 150 µm is permissible (IS 383 Table 9).
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-5 border-t border-[#1b273d] bg-[#070d1a]/50">
                <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Fineness Modulus (FM)</span>
                  <strong className="text-lg text-cyan-300">{msandCalc.fm !== null ? msandCalc.fm : '—'}</strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Determined Zone</span>
                  <strong className="text-lg text-white">{msandCalc.zone}</strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Silt / Micro-fines (< 150 µm)</span>
                  <strong className={`text-lg ${msandCalc.siltPct !== null && msandCalc.siltPct > 15 ? 'text-rose-400' : 'text-amber-300'}`}>
                    {msandCalc.siltPct !== null ? `${msandCalc.siltPct}%` : '—'}
                  </strong>
                </div>
                <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d]">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Conformance</span>
                  <strong className={`text-lg ${msandCalc.conforms ? 'text-emerald-400' : msandCalc.conforms === false ? 'text-rose-400' : 'text-slate-500'}`}>
                    {msandCalc.conforms === null ? 'Pending' : msandCalc.conforms ? 'Conforming' : 'Non-Conforming'}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* 4. SAND BULK DENSITY & VOIDS */}
          {activeLabTab === 'bulk-density' && (
            <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
              <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-cyan-300">
                  Bulk Density & Voids of Fine Aggregate / Sand (IS: 2386 Part III)
                </h3>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Capacity (L):</span>
                    <input
                      type="number"
                      step="any"
                      min="0.1"
                      value={bdMeasureL}
                      onChange={(e) => setBdMeasureL(e.target.value)}
                      className="w-20 px-2.5 py-1 bg-[#0b1322] border border-cyan-500/40 rounded-lg text-cyan-300 font-bold outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 uppercase font-bold">Sp. Gravity (Gs):</span>
                    <input
                      type="number"
                      step="any"
                      min="0.1"
                      value={bdGs}
                      onChange={(e) => setBdGs(e.target.value)}
                      className="w-20 px-2.5 py-1 bg-[#0b1322] border border-cyan-500/40 rounded-lg text-cyan-300 font-bold outline-none"
                    />
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#1b273d] text-[10px] uppercase text-slate-400 bg-[#070d1a]/50">
                      <th className="py-3 px-4">#</th>
                      <th className="py-3 px-4">Observation / Parameter</th>
                      <th className="py-3 px-4">Loose Trial 1</th>
                      <th className="py-3 px-4">Loose Trial 2</th>
                      <th className="py-3 px-4">Rodded Trial 1</th>
                      <th className="py-3 px-4">Rodded Trial 2</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#121c2d]">
                    <tr>
                      <td className="py-3 px-4 text-slate-400">1</td>
                      <td className="py-3 px-4 font-sans text-slate-200">Empty cylindrical measure (W₁) in kg</td>
                      {bdLoose.map((t, i) => (
                        <td key={`l1-${i}`} className="py-2.5 px-4">
                          <input type="number" step="any" placeholder="0" value={t.w1} onChange={(e) => { const n = [...bdLoose]; n[i] = { ...n[i], w1: e.target.value }; setBdLoose(n); }} className="w-24 px-2.5 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none" />
                        </td>
                      ))}
                      {bdRodded.map((t, i) => (
                        <td key={`r1-${i}`} className="py-2.5 px-4">
                          <input type="number" step="any" placeholder="0" value={t.w1} onChange={(e) => { const n = [...bdRodded]; n[i] = { ...n[i], w1: e.target.value }; setBdRodded(n); }} className="w-24 px-2.5 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none" />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 text-slate-400">2</td>
                      <td className="py-3 px-4 font-sans text-slate-200">Measure + sand sample (W₂) in kg</td>
                      {bdLoose.map((t, i) => (
                        <td key={`l2-${i}`} className="py-2.5 px-4">
                          <input type="number" step="any" placeholder="0" value={t.w2} onChange={(e) => { const n = [...bdLoose]; n[i] = { ...n[i], w2: e.target.value }; setBdLoose(n); }} className="w-24 px-2.5 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none" />
                        </td>
                      ))}
                      {bdRodded.map((t, i) => (
                        <td key={`r2-${i}`} className="py-2.5 px-4">
                          <input type="number" step="any" placeholder="0" value={t.w2} onChange={(e) => { const n = [...bdRodded]; n[i] = { ...n[i], w2: e.target.value }; setBdRodded(n); }} className="w-24 px-2.5 py-1.5 bg-[#070d1a] border border-cyan-500/40 rounded-lg text-amber-300 font-bold outline-none" />
                        </td>
                      ))}
                    </tr>
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">3</td>
                      <td className="py-3 px-4 font-sans text-white font-bold">Net weight of sand, W = (W₂ - W₁) kg</td>
                      {bdCalc.loose.map((x, i) => <td key={`lw-${i}`} className="py-3 px-4 text-cyan-300 font-bold">{x.w || '—'}</td>)}
                      {bdCalc.rodded.map((x, i) => <td key={`rw-${i}`} className="py-3 px-4 text-cyan-300 font-bold">{x.w || '—'}</td>)}
                    </tr>
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">4</td>
                      <td className="py-3 px-4 font-sans text-slate-200">Bulk Density γ = W / V (kg/L)</td>
                      {bdCalc.loose.map((x, i) => <td key={`ld-${i}`} className="py-3 px-4 text-slate-300">{x.densityKgL ?? '—'}</td>)}
                      {bdCalc.rodded.map((x, i) => <td key={`rd-${i}`} className="py-3 px-4 text-slate-300">{x.densityKgL ?? '—'}</td>)}
                    </tr>
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">5</td>
                      <td className="py-3 px-4 font-sans text-white font-bold">Bulk Density (kg/m³)</td>
                      {bdCalc.loose.map((x, i) => <td key={`lm-${i}`} className="py-3 px-4 text-emerald-400 font-black">{x.densityKgM3 ?? '—'}</td>)}
                      {bdCalc.rodded.map((x, i) => <td key={`rm-${i}`} className="py-3 px-4 text-emerald-400 font-black">{x.densityKgM3 ?? '—'}</td>)}
                    </tr>
                    <tr className="bg-[#070d1a]/40">
                      <td className="py-3 px-4 text-slate-400">6</td>
                      <td className="py-3 px-4 font-sans text-slate-200">Voids (%) = [(Gs - γ) / Gs] × 100</td>
                      {bdCalc.loose.map((x, i) => <td key={`lv-${i}`} className="py-3 px-4 text-amber-300 font-bold">{x.voidsPct !== null ? `${x.voidsPct}%` : '—'}</td>)}
                      {bdCalc.rodded.map((x, i) => <td key={`rv-${i}`} className="py-3 px-4 text-amber-300 font-bold">{x.voidsPct !== null ? `${x.voidsPct}%` : '—'}</td>)}
                    </tr>
                    <tr className="bg-[#070d1a] font-black text-sm">
                      <td className="py-4 px-4" colSpan={2}>Mean Bulk Density & Mean Voids</td>
                      <td className="py-4 px-4 text-emerald-400" colSpan={2}>
                        {bdCalc.meanLooseKgM3 !== null ? `${bdCalc.meanLooseKgM3} kg/m³ (${bdCalc.meanLooseVoids}%)` : '—'}
                      </td>
                      <td className="py-4 px-4 text-emerald-400" colSpan={2}>
                        {bdCalc.meanRoddedKgM3 !== null ? `${bdCalc.meanRoddedKgM3} kg/m³ (${bdCalc.meanRoddedVoids}%)` : '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Remarks & Signatures */}
          <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl shadow-xl font-mono text-xs space-y-4">
            <div>
              <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Observations & Remarks</label>
              <input
                type="text"
                placeholder="Enter lab observations / remarks..."
                value={labMeta.remarks}
                onChange={(e) => setLabMeta({ ...labMeta, remarks: e.target.value })}
                className="w-full px-3.5 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-blue-500 font-sans"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Tested By</label>
                <input type="text" value={labMeta.testedBy} onChange={(e) => setLabMeta({ ...labMeta, testedBy: e.target.value })} className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Checked By</label>
                <input type="text" value={labMeta.checkedBy} onChange={(e) => setLabMeta({ ...labMeta, checkedBy: e.target.value })} className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans" />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 uppercase font-bold mb-1">Approved By</label>
                <input type="text" value={labMeta.approvedBy} onChange={(e) => setLabMeta({ ...labMeta, approvedBy: e.target.value })} className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none font-sans" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== CUBE TEST TAB ===================== */}
      {activeLabTab === 'cube' && (
        <>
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
                <span className="text-slate-400 text-[10px] uppercase font-bold block">Avg Comp. Strength</span>
                <strong className="text-cyan-300 text-lg">{stats.avgStrength} N/mm²</strong>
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

          {/* All Sites Cube Cast & Check-To Schedule */}
          <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
            <div className="px-6 py-3.5 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                All Sites Cube Cast Schedule (7 / 14 / 28 Days • 3 Cubes)
              </span>
              <span className="text-[11px] text-slate-400">
                {cubeScheduleRows.length} Site Cast(s)
              </span>
            </div>
            <div className="overflow-x-auto w-full">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                    <th className="py-3.5 px-6">Site Name</th>
                    <th className="py-3.5 px-6">Casted Date</th>
                    <th className="py-3.5 px-6">Grade</th>
                    <th className="py-3.5 px-6">Check To (7-Day)</th>
                    <th className="py-3.5 px-6">Check To (14-Day)</th>
                    <th className="py-3.5 px-6">Check To (28-Day)</th>
                    <th className="py-3.5 px-6 text-right no-print">Status / Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#121c2d] text-slate-200">
                  {cubeScheduleRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500 font-sans">
                        No casted cube schedules found for the selected date range.
                      </td>
                    </tr>
                  ) : (
                    cubeScheduleRows.map((row) => {
                      const key7 = `${row.siteName}|${row.siteLocation.toLowerCase()}|${row.castDate}|${row.mixGrade}|7D`;
                      const key14 = `${row.siteName}|${row.siteLocation.toLowerCase()}|${row.castDate}|${row.mixGrade}|14D`;
                      const key28 = `${row.siteName}|${row.siteLocation.toLowerCase()}|${row.castDate}|${row.mixGrade}|28D`;

                      const is7Due = row.daysSinceCast === 7 || row.daysSinceCast === 8;
                      const is14Due = row.daysSinceCast === 14 || row.daysSinceCast === 15;
                      const is28Due = row.daysSinceCast === 28 || row.daysSinceCast === 29;

                      const dueKey =
                        is7Due && !checkedCubeAlerts.has(key7)
                          ? key7
                          : is14Due && !checkedCubeAlerts.has(key14)
                            ? key14
                            : is28Due && !checkedCubeAlerts.has(key28)
                              ? key28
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
                          <td className={`py-3.5 px-6 whitespace-nowrap ${is7Due && !checkedCubeAlerts.has(key7) ? 'text-amber-300 font-black' : 'text-slate-300'}`}>
                            {formatDateDDMMYYYY(row.due7Date)}
                            {checkedCubeAlerts.has(key7) && <span className="ml-1.5 text-[10px] text-emerald-400">✓</span>}
                          </td>
                          <td className={`py-3.5 px-6 whitespace-nowrap ${is14Due && !checkedCubeAlerts.has(key14) ? 'text-amber-300 font-black' : 'text-slate-300'}`}>
                            {formatDateDDMMYYYY(row.due14Date)}
                            {checkedCubeAlerts.has(key14) && <span className="ml-1.5 text-[10px] text-emerald-400">✓</span>}
                          </td>
                          <td className={`py-3.5 px-6 whitespace-nowrap ${is28Due && !checkedCubeAlerts.has(key28) ? 'text-amber-300 font-black' : 'text-slate-300'}`}>
                            {formatDateDDMMYYYY(row.due28Date)}
                            {checkedCubeAlerts.has(key28) && <span className="ml-1.5 text-[10px] text-emerald-400">✓</span>}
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
                    <th className="py-4 px-5">Avg Strength</th>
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
                                  <div key={c.id || idx} className="whitespace-nowrap">
                                    <span className="text-amber-300 font-bold">{c.cubeMark}:</span>{' '}
                                    <span className="text-slate-300">
                                      {c.failureLoadKn !== undefined ? `${c.failureLoadKn} kN` : '—'}
                                    </span>{' '}
                                    {s !== null && s !== undefined && (
                                      <span className="text-emerald-300 font-bold">({s} N/mm²)</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>

                          <td className="py-4 px-5 font-black text-emerald-400 whitespace-nowrap">
                            {test.compStrengthMpa !== undefined ? `${test.compStrengthMpa} N/mm²` : 'Pending'}
                          </td>

                          <td className="py-4 px-5">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                              test.testStatus === 'PASSED'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                : test.testStatus === 'PENDING'
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                            }`}>
                              <span className="w-1.5 h-1.5 rounded-full bg-current" />
                              {test.testStatus}
                            </span>
                          </td>

                          <td className="py-4 px-5 text-right no-print">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePrintSingleTest(test)}
                                title="Print Test Sheet PDF"
                                className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-cyan-600/20 text-cyan-400 transition cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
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
        </>
      )}

      {/* Pop-Up Modal: Opens only when clicking the Cube Alerts button */}
      {isAlertPopupOpen && cubeAlerts.length > 0 && (
        <div
          onClick={() => setIsAlertPopupOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 no-print"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0b1322] border border-amber-500/40 rounded-3xl w-full max-w-2xl p-6 shadow-2xl relative max-h-[90vh] flex flex-col font-mono"
          >
            <div className="flex items-center justify-between pb-4 border-b border-[#1e2d46]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-amber-300 uppercase tracking-wider font-sans">
                    Cube Testing Alert ({cubeAlerts.length} Due)
                  </h3>
                  <p className="text-[11px] text-slate-400 font-sans">
                    All sites 7 / 14 / 28-day cast & billing schedule • 3 cubes per set (2-day alert window)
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

            <div className="space-y-2.5 py-4 overflow-y-auto">
              {cubeAlerts.map((alert) => (
                <div
                  key={alert.alertKey}
                  className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-3.5 flex items-center justify-between gap-3"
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
                      Cast / Billed: <strong className="text-slate-200">{formatDateDDMMYYYY(alert.billDate)}</strong> • Grade:{' '}
                      <strong className="text-emerald-300">{alert.mixGrade}</strong>
                    </div>
                  </div>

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
              ))}
            </div>

            <div className="pt-3 border-t border-[#1e2d46] flex justify-end">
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
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-4xl p-6 shadow-2xl relative max-h-[92vh] overflow-y-auto font-mono text-xs">
            <div className="flex items-center justify-between pb-4 border-b border-[#1e2d46]">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <FlaskConical className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider font-sans">
                    {editingTestId ? 'Edit Concrete Cube Test Sheet' : 'Concrete Cube Compressive Strength Test Sheet'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    BILGI BUILDCON RMC • Quality Control & Testing Laboratory (IS: 516 & IS: 456:2000)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 pt-4">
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

              {/* Auto-Fill From Bill Dropdown */}
              {availableBillsForFormSite.length > 0 && (
                <div>
                  <label className="block text-cyan-300 font-bold mb-1">
                    Auto-Fill From Bill (Invoice Date, Grade & Vehicle)
                  </label>
                  <select
                    value={selectedBillId}
                    onChange={(e) => handleSelectBillInForm(e.target.value)}
                    className="w-full px-3 py-2 bg-[#070d1a] border border-cyan-500/40 rounded-xl text-cyan-200 font-bold outline-none cursor-pointer"
                  >
                    <option value="">-- Select Bill / Cast Date --</option>
                    {availableBillsForFormSite.map((b) => (
                      <option key={b.id} value={b.id}>
                        {formatDateDDMMYYYY(b.date)} • {b.invoiceNo} • {b.mixGrade} • {b.volumeM3} m³ ({b.batchVehicleNo || 'TM'})
                      </option>
                    ))}
                  </select>
                </div>
              )}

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
                      Cube Readings & Photographic Evidence ({formData.cubes.length} Cube{formData.cubes.length === 1 ? '' : 's'})
                    </span>
                    {averageStrengthMpa !== null && (
                      <span className="ml-3 text-[11px] text-emerald-400 font-bold">
                        Avg Strength: {averageStrengthMpa} N/mm²
                      </span>
                    )}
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
                            onChange={(e) => handleCubePhotoUpload(cube.id, 'photoBefore', e)}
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
                            onChange={(e) => handleCubePhotoUpload(cube.id, 'photoAfter', e)}
                          />
                        </label>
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
                  Remarks / Curing & Fracture Observations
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
                    className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-lg shadow-blue-600/30 transition cursor-pointer"
                  >
                    {editingTestId ? 'Update Test Sheet' : 'Save Test Sheet'}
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
