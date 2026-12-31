import { supabase } from '../lib/supabase';

export const CUBE_ALERTS_CHECKED_KEY = 'concrete360_cube_alerts_checked';
export const CUBE_TEST_PREFILL_KEY = 'concrete360_cube_test_prefill';
export const CUBE_ALERTS_EVENT = 'concrete360_cube_alerts_updated';
export const CUBE_PREFILL_EVENT = 'concrete360_cube_prefill_ready';

export const CUBE_MILESTONES: ReadonlyArray<7 | 28> = [7, 28];

export interface CubeTestAlertItem {
  alertKey: string;
  legacyAlertKeys: string[];
  siteName: string;
  siteLocation: string;
  billDate: string;
  dueDate: string;
  mixGrade: string;
  primaryGrade: string;
  ageDays: 7 | 28;
  daysSinceBill: number;
  cubesCount: number;
  loadsCount: number;
}

export interface CubeScheduleRow {
  scheduleKey: string;
  siteName: string;
  siteLocation: string;
  castDate: string;
  mixGrade: string;
  primaryGrade: string;
  due7Date: string;
  due28Date: string;
  key7: string;
  key28: string;
  legacyKeys7: string[];
  legacyKeys28: string[];
  daysSinceCast: number;
  loadsCount: number;
}

export interface CubeTestPrefillPayload {
  siteName: string;
  siteLocation?: string;
  castingDate: string;
  testDate: string;
  mixGrade: string;
  ageDays: 7 | 28;
  cubesCount: number;
  alertKey?: string;
}

const cleanSiteKey = (name: string): string => {
  if (!name) return 'MBBILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

export const getTodayLocalIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const normalizeDateIso = (raw?: string): string => {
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

export const addDaysIso = (isoStr: string, days: number): string => {
  const norm = normalizeDateIso(isoStr);
  if (!norm) return '';
  const [y, m, d] = norm.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

export const getDiffDaysFromIso = (fromIso: string, toIso: string): number => {
  const a = normalizeDateIso(fromIso);
  const b = normalizeDateIso(toIso);
  if (!a || !b) return -1;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const msA = new Date(ay, am - 1, ad).getTime();
  const msB = new Date(by, bm - 1, bd).getTime();
  return Math.round((msB - msA) / (1000 * 60 * 60 * 24));
};

export const formatDateDDMMYYYY = (dateStr: string): string => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
};

export const readCheckedCubeAlerts = (): Set<string> => {
  try {
    const raw = localStorage.getItem(CUBE_ALERTS_CHECKED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
};

export const isCubeMilestoneChecked = (
  checkedSet: Set<string>,
  primaryKey: string,
  legacyKeys: string[] = []
): boolean => {
  if (checkedSet.has(primaryKey)) return true;
  return legacyKeys.some((k) => checkedSet.has(k));
};

export const persistCheckedCubeAlert = (alertKey: string, extraKeys: string[] = []): Set<string> => {
  const nextChecked = readCheckedCubeAlerts();
  nextChecked.add(alertKey);
  extraKeys.forEach((k) => {
    if (k) nextChecked.add(k);
  });
  const nextList = Array.from(nextChecked);
  try {
    localStorage.setItem(CUBE_ALERTS_CHECKED_KEY, JSON.stringify(nextList));
    window.dispatchEvent(new CustomEvent(CUBE_ALERTS_EVENT, { detail: alertKey }));
  } catch {}

  if (supabase) {
    void (supabase as any)
      .from('app_data_store')
      .upsert(
        [
          {
            storage_key: CUBE_ALERTS_CHECKED_KEY,
            data: nextList,
            updated_at: new Date().toISOString()
          }
        ],
        { onConflict: 'storage_key' }
      )
      .catch(() => {});
  }

  return nextChecked;
};

export const saveCubeTestPrefill = (payload: CubeTestPrefillPayload): void => {
  try {
    sessionStorage.setItem(CUBE_TEST_PREFILL_KEY, JSON.stringify(payload));

    // Also switch active site cleanly so the target site's test register opens in context
    const targetClean = cleanSiteKey(payload.siteName);
    if (targetClean) {
      const sitesRaw =
        localStorage.getItem('concrete360_ongoing_sites') ||
        localStorage.getItem('concrete360_sites');
      let matchedSite: any = null;
      if (sitesRaw) {
        const parsed = JSON.parse(sitesRaw);
        if (Array.isArray(parsed)) {
          matchedSite = parsed.find(
            (s: any) => cleanSiteKey(s?.name || s?.siteName || s?.id) === targetClean
          );
        }
      }
      const nextSiteObj = matchedSite
        ? { ...matchedSite, name: cleanSiteKey(matchedSite.name || matchedSite.siteName || matchedSite.id) }
        : {
            id: targetClean,
            name: targetClean,
            location: payload.siteLocation || '',
            mixGrade: payload.mixGrade || 'M25'
          };
      localStorage.setItem('concrete360_active_site', JSON.stringify(nextSiteObj));
      sessionStorage.setItem('concrete360_selected_site', targetClean);
      window.dispatchEvent(new CustomEvent('concrete360_site_switched', { detail: nextSiteObj }));
    }

    window.dispatchEvent(new CustomEvent(CUBE_PREFILL_EVENT, { detail: payload }));
  } catch {}
};

export const consumeCubeTestPrefill = (): CubeTestPrefillPayload | null => {
  try {
    const raw = sessionStorage.getItem(CUBE_TEST_PREFILL_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(CUBE_TEST_PREFILL_KEY);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.siteName || !parsed.castingDate) {
      return null;
    }
    return parsed as CubeTestPrefillPayload;
  } catch {
    return null;
  }
};

interface SiteDateBucket {
  scheduleKey: string;
  siteName: string;
  siteLocation: string;
  castDate: string;
  grades: Set<string>;
  primaryGrade: string;
  loadsCount: number;
}

const collectSiteDateBuckets = (): SiteDateBucket[] => {
  const grouped = new Map<string, SiteDateBucket>();
  const seenInvoiceKeys = new Set<string>();

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith('concrete360_site_invoices_')) continue;
      const sKey = cleanSiteKey(key.replace('concrete360_site_invoices_', ''));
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
        const rawGrade = String(inv?.mixGrade || 'M25').toUpperCase().trim() || 'M25';
        // Group strictly by Site + Location + Cast Date -> 3 cubes per site on that date (no per-vehicle multiplication)
        const grpKey = `${sKey}|${siteLocation.toLowerCase()}|${normDate}`;

        const existing = grouped.get(grpKey);
        if (existing) {
          existing.grades.add(rawGrade);
          existing.loadsCount += 1;
        } else {
          grouped.set(grpKey, {
            scheduleKey: grpKey,
            siteName: sKey,
            siteLocation,
            castDate: normDate,
            grades: new Set([rawGrade]),
            primaryGrade: rawGrade,
            loadsCount: 1
          });
        }
      });
    }
  } catch {}

  return Array.from(grouped.values());
};

/**
 * Computes all due 7-Day and 28-Day cube testing alerts across every site.
 * Strictly 1 set of 3 cubes per site/location per cast date (never 1 per truck),
 * shown during the 2-day alert window (day 7-8 and day 28-29).
 */
export const computeAllSitesCubeAlerts = (checkedSet: Set<string>): CubeTestAlertItem[] => {
  const todayIso = getTodayLocalIso();
  const buckets = collectSiteDateBuckets();
  const alerts: CubeTestAlertItem[] = [];

  buckets.forEach((grp) => {
    const diffDays = getDiffDaysFromIso(grp.castDate, todayIso);
    if (diffDays < 7) return;

    const gradeList = Array.from(grp.grades);
    const mixGrade = gradeList.join(' / ');

    CUBE_MILESTONES.forEach((age) => {
      if (diffDays === age || diffDays === age + 1) {
        const alertKey = `${grp.scheduleKey}|${age}D`;
        const legacyAlertKeys = gradeList.map((g) => `${grp.scheduleKey}|${g}|${age}D`);
        if (!isCubeMilestoneChecked(checkedSet, alertKey, legacyAlertKeys)) {
          alerts.push({
            alertKey,
            legacyAlertKeys,
            siteName: grp.siteName,
            siteLocation: grp.siteLocation,
            billDate: grp.castDate,
            dueDate: addDaysIso(grp.castDate, age),
            mixGrade,
            primaryGrade: grp.primaryGrade,
            ageDays: age,
            daysSinceBill: diffDays,
            cubesCount: 3,
            loadsCount: grp.loadsCount
          });
        }
      }
    });
  });

  return alerts.sort((a, b) => {
    if (a.ageDays !== b.ageDays) return a.ageDays - b.ageDays;
    return b.billDate.localeCompare(a.billDate);
  });
};

/**
 * Computes the All Sites Cube Cast Schedule (7-Day and 28-Day milestones only, 3 cubes per site date).
 */
export const computeAllSitesCubeSchedule = (): CubeScheduleRow[] => {
  const todayIso = getTodayLocalIso();
  const buckets = collectSiteDateBuckets();

  return buckets
    .map((grp) => {
      const gradeList = Array.from(grp.grades);
      return {
        scheduleKey: grp.scheduleKey,
        siteName: grp.siteName,
        siteLocation: grp.siteLocation,
        castDate: grp.castDate,
        mixGrade: gradeList.join(' / '),
        primaryGrade: grp.primaryGrade,
        due7Date: addDaysIso(grp.castDate, 7),
        due28Date: addDaysIso(grp.castDate, 28),
        key7: `${grp.scheduleKey}|7D`,
        key28: `${grp.scheduleKey}|28D`,
        legacyKeys7: gradeList.map((g) => `${grp.scheduleKey}|${g}|7D`),
        legacyKeys28: gradeList.map((g) => `${grp.scheduleKey}|${g}|28D`),
        daysSinceCast: getDiffDaysFromIso(grp.castDate, todayIso),
        loadsCount: grp.loadsCount
      };
    })
    .sort((a, b) => b.castDate.localeCompare(a.castDate));
};
