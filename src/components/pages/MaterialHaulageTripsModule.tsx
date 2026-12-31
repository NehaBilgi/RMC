import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Search,
  X,
  Trash2,
  Edit2,
  Truck,
  Printer,
  RotateCcw,
  Eye,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';
import { BILGI_QA_REV2_GGBS, resolveSiteMixForDate } from './MixDesignModule';

export interface HaulageTripRecord {
  id: string;
  tripDate: string;
  siteName: string; // Strictly scoped to active site
  siteLocation?: string;
  vehicleNumber: string;
  materialName: string;
  purchasedFrom: string;
  dayTrips: number;
  brassPerTrip: number;
  ratePerBrass: number;
  totalAmount: number;
}

export interface FleetVehicle {
  id: string;
  vehicleNumber: string;
  vehicleType: string;
  category: string;
  metricType: 'KM' | 'HMR';
  ownershipType?: 'company' | 'rented';
  rentalRateType?: 'per_day' | 'per_trip';
  rentalAmount?: number;
}

export interface DieselFuelRecord {
  id: string;
  date: string;
  siteName?: string;
  vehicleNumber: string;
  litres: number;
  ratePerLitre: number;
  totalCost: number;
}

export interface VendorAdvanceRecord {
  id: string;
  date: string;
  siteName?: string;
  vendorName?: string;
  supplierName?: string;
  amount: number;
  notes?: string;
  paymentMode?: string;
}

export interface RawMaterialBrassCatalogItem {
  id: string;
  name: string;
  rate: number;
  unit: string;
}

// 1 Brass = 100 cu.ft = 2.83168 m³; ~1,600 kg/m³ bulk density => ~4,530.7 kg per Brass
const M3_PER_BRASS = 2.83168;
const KG_PER_BRASS = 1600 * M3_PER_BRASS;

const DEFAULT_RAW_MATERIAL_RATES: RawMaterialBrassCatalogItem[] = [
  { id: 'RM-M_SAND', name: 'M-SAND', rate: 3700, unit: 'Brass' },
  { id: 'RM-20MM', name: '20MM', rate: 1800, unit: 'Brass' },
  { id: 'RM-10MM', name: '10MM', rate: 1800, unit: 'Brass' },
];

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'MBBILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const normalizeIsoDate = (raw?: string): string => {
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
  return s;
};

const formatDateDMY = (dateStr: string) => {
  const iso = normalizeIsoDate(dateStr);
  if (!iso) return '';
  const parts = iso.split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day}-${month}-${year}`;
  }
  return dateStr;
};

const loadRawMaterialsCatalog = (siteKey: string): RawMaterialBrassCatalogItem[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const merged = DEFAULT_RAW_MATERIAL_RATES.map((d) => ({ ...d }));
  const deletedKeys = new Set<string>();
  const norm = (v: string) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  const keysToCheck = [
    `concrete360_raw_materials_${cleanSite}`,
    `concrete360_raw_material_rates_${cleanSite}`,
  ];

  let foundSiteCustom = false;
  for (const k of keysToCheck) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
          ? parsed.items
          : Array.isArray(parsed?.materials)
            ? parsed.materials
            : [];
      if (list.length > 0) {
        foundSiteCustom = true;
        list.forEach((m: any, idx: number) => {
          const id = String(m.id || m.materialId || `RM-${idx + 1}`).trim();
          const name = String(m.name || m.materialName || m.title || `MATERIAL-${idx + 1}`).trim();
          if (m?.status === 'Deleted') {
            if (id) deletedKeys.add(id);
            if (name) deletedKeys.add(norm(name));
            return;
          }
          const rate = Number(m.ratePerBrass ?? m.rate ?? m.unitRate ?? m.price) || 0;
          const matchIdx = merged.findIndex(
            (existing) => (id && existing.id === id) || (name && norm(existing.name) === norm(name))
          );
          if (matchIdx >= 0) {
            merged[matchIdx] = {
              ...merged[matchIdx],
              name,
              rate,
              unit: String(m.unit || merged[matchIdx].unit || 'Brass'),
            };
          } else {
            merged.unshift({
              id,
              name,
              rate,
              unit: String(m.unit || 'Brass'),
            });
          }
        });
      }
    } catch {}
  }

  if (!foundSiteCustom) {
    return DEFAULT_RAW_MATERIAL_RATES;
  }

  return merged.filter((m) => !deletedKeys.has(m.id) && !deletedKeys.has(norm(m.name)));
};

const lookupCatalogRateForMaterial = (
  catalog: RawMaterialBrassCatalogItem[],
  materialName: string,
  kind: 'SAND' | 'AGG20' | 'AGG10' | 'ANY'
): number => {
  const upperName = String(materialName || '').toUpperCase();

  const exactMatch = catalog.find(
    (m) => m.name.toUpperCase() === upperName || m.id.toUpperCase() === upperName
  );
  if (exactMatch && exactMatch.rate > 0) return exactMatch.rate;

  if (kind === 'SAND' || upperName.includes('SAND')) {
    const sandItem = catalog.find(
      (m) => m.name.toUpperCase().includes('SAND') || m.id.toUpperCase().includes('SAND')
    );
    return sandItem && sandItem.rate > 0 ? sandItem.rate : 3700;
  }

  if (kind === 'AGG20' || upperName.includes('20MM') || upperName.includes('20 MM')) {
    const agg20Item = catalog.find(
      (m) =>
        m.name.toUpperCase().includes('20MM') ||
        m.name.toUpperCase().includes('20 MM') ||
        m.id.toUpperCase().includes('20MM')
    );
    if (agg20Item && agg20Item.rate > 0) return agg20Item.rate;
  }

  if (kind === 'AGG10' || upperName.includes('10MM') || upperName.includes('10 MM')) {
    const agg10Item = catalog.find(
      (m) =>
        m.name.toUpperCase().includes('10MM') ||
        m.name.toUpperCase().includes('10 MM') ||
        m.id.toUpperCase().includes('10MM')
    );
    if (agg10Item && agg10Item.rate > 0) return agg10Item.rate;
  }

  const genericAgg = catalog.find((m) => m.name.toUpperCase().includes('AGG'));
  return genericAgg && genericAgg.rate > 0 ? genericAgg.rate : 1800;
};

const resolveMixDesignMassPerM3 = (
  siteKey: string,
  gradeRaw?: string,
  dateRaw?: string
): { sandRateKg: number; a20RateKg: number; a10RateKg: number } => {
  const cleanSite = extractCleanSiteName(siteKey);
  const gKey = String(gradeRaw || 'M25').substring(0, 3).toUpperCase();
  const qaDefault = BILGI_QA_REV2_GGBS[gKey] || BILGI_QA_REV2_GGBS['M25'];
  const dateIso = normalizeIsoDate(dateRaw);

  const recipe = resolveSiteMixForDate(cleanSite, gKey, dateIso);

  const sandRateKg =
    Number(recipe?.mSandKg ?? qaDefault.mSandKg) > 0
      ? Number(recipe.mSandKg)
      : qaDefault.mSandKg;
  const a20RateKg =
    Number(recipe?.agg20mmKg ?? qaDefault.agg20mmKg) > 0
      ? Number(recipe.agg20mmKg)
      : qaDefault.agg20mmKg;
  const a10RateKg =
    Number(recipe?.agg10mmKg ?? qaDefault.agg10mmKg) > 0
      ? Number(recipe.agg10mmKg)
      : qaDefault.agg10mmKg;

  return { sandRateKg, a20RateKg, a10RateKg };
};

export const readManualHaulageTrips = (siteKey: string): HaulageTripRecord[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const raw = localStorage.getItem(`concrete360_site_haulage_trips_${cleanSite}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => extractCleanSiteName(t.siteName || t.site_name || cleanSite) === cleanSite)
      .filter((t) => {
        const idStr = String(t?.id || '');
        const fromStr = String(t?.purchasedFrom || '').toUpperCase();
        const pumpStr = String(t?.pumpType || '').trim();
        const matStr = String(t?.materialName || t?.material_name || t?.rawMaterial || '').trim().toUpperCase();
        if (pumpStr && (!matStr || matStr === 'PUMP RENTAL')) return false;
        return (
          !idStr.startsWith('BILL-') &&
          !idStr.startsWith('AUTO-REPORT-') &&
          !idStr.startsWith('DAY-') &&
          fromStr !== 'DAILY TOTAL' &&
          !fromStr.includes('MIX DESIGN') &&
          fromStr !== 'AUTO SITE REPORT' &&
          !fromStr.startsWith('BILL ')
        );
      })
      .map((t: any, idx: number) => ({
        id: String(t.id || `MANUAL-${cleanSite}-${idx}`),
        tripDate: normalizeIsoDate(t.tripDate || t.trip_date || t.date || ''),
        siteName: cleanSite,
        siteLocation: t.siteLocation ? String(t.siteLocation).trim() : undefined,
        vehicleNumber: String(t.vehicleNumber || t.vehicle_number || 'BRASS-HAULAGE'),
        materialName: String(t.materialName || t.material_name || 'M-SAND'),
        purchasedFrom: String(t.purchasedFrom || t.purchased_from || 'MANUAL ENTRY'),
        dayTrips: Math.max(0, Number(t.dayTrips ?? t.day_trips ?? 1) || 0),
        brassPerTrip: Math.max(0, Number(t.brassPerTrip ?? t.brass_per_trip ?? 0) || 0),
        ratePerBrass: Math.max(0, Number(t.ratePerBrass ?? t.rate_per_brass ?? 0) || 0),
        totalAmount: Math.max(0, Number(t.totalAmount ?? t.total_amount ?? 0) || 0),
      }));
  } catch {}
  return [];
};

const writeStoredHaulageTrips = (siteKey: string, list: HaulageTripRecord[]) => {
  const cleanSite = extractCleanSiteName(siteKey);
  cloudStorage.runWithoutCloudQueue(() => {
    try {
      localStorage.setItem(`concrete360_site_haulage_trips_${cleanSite}`, JSON.stringify(list));
    } catch {}
  });
};

const loadSiteInvoices = (siteKey: string): any[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const invKeys = [
    `concrete360_site_invoices_${cleanSite}`,
    `concrete360_invoices_${cleanSite}`,
  ];
  const seenIds = new Set<string>();
  const list: any[] = [];

  for (const k of invKeys) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      parsed.forEach((inv: any, idx: number) => {
        const keyId = String(inv?.id || inv?.invoiceNo || `INV-${idx}`);
        if (!seenIds.has(keyId)) {
          seenIds.add(keyId);
          list.push(inv);
        }
      });
    } catch {}
  }

  return list;
};

// Computes one combined row per (tripDate, materialName) directly from Mix Design kg/m³ -> Brass for that site & date
export const computeDailyBrassTripsFromMixDesign = (
  siteKey: string,
  manualRecords: HaulageTripRecord[] = [],
  locationFilter?: string
): HaulageTripRecord[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const locTarget = locationFilter && locationFilter !== 'ALL' ? locationFilter.trim().toLowerCase() : '';
  const catalog = loadRawMaterialsCatalog(cleanSite);

  const sandCatalogItem = catalog.find(
    (m) => m.name.toUpperCase().includes('SAND') || m.id.toUpperCase().includes('SAND')
  );
  const agg20CatalogItem = catalog.find(
    (m) =>
      m.name.toUpperCase().includes('20MM') ||
      m.name.toUpperCase().includes('20 MM') ||
      m.id.toUpperCase().includes('20MM')
  );
  const agg10CatalogItem = catalog.find(
    (m) =>
      m.name.toUpperCase().includes('10MM') ||
      m.name.toUpperCase().includes('10 MM') ||
      m.id.toUpperCase().includes('10MM')
  );

  const sandMatName = sandCatalogItem?.name || 'M-SAND';
  const agg20MatName = agg20CatalogItem?.name || '20MM';
  const agg10MatName = agg10CatalogItem?.name || '10MM';

  const sandRateBrass = lookupCatalogRateForMaterial(catalog, sandMatName, 'SAND');
  const agg20RateBrass = lookupCatalogRateForMaterial(catalog, agg20MatName, 'AGG20');
  const agg10RateBrass = lookupCatalogRateForMaterial(catalog, agg10MatName, 'AGG10');

  const dayMap = new Map<
    string,
    {
      id: string;
      tripDate: string;
      siteName: string;
      vehicleNumber: string;
      materialName: string;
      purchasedFrom: string;
      tripsCount: number;
      totalBrass: number;
      ratePerBrass: number;
    }
  >();

  const addDayEntry = (
    dateRaw: string,
    matName: string,
    rate: number,
    tripsDelta: number,
    brassDelta: number,
    vehicleNo = 'BRASS-HAULAGE'
  ) => {
    const dateIso = normalizeIsoDate(dateRaw) || new Date().toISOString().split('T')[0];
    const cleanMat = String(matName || 'M-SAND').trim();
    const matUpper = cleanMat.toUpperCase();
    const key = `${dateIso}__${matUpper}`;

    const existing = dayMap.get(key);
    if (!existing) {
      dayMap.set(key, {
        id: `DAY-${cleanSite}-${dateIso}-${matUpper.replace(/[^A-Z0-9]/g, '_')}`,
        tripDate: dateIso,
        siteName: cleanSite,
        vehicleNumber: vehicleNo,
        materialName: cleanMat,
        purchasedFrom: 'MIX DESIGN (BRASS)',
        tripsCount: Math.max(0, tripsDelta),
        totalBrass: Math.max(0, brassDelta),
        ratePerBrass: rate,
      });
    } else {
      existing.tripsCount += Math.max(0, tripsDelta);
      existing.totalBrass += Math.max(0, brassDelta);
      if (rate > 0) existing.ratePerBrass = rate;
    }
  };

  const invoices = loadSiteInvoices(cleanSite);
  for (const inv of invoices) {
    if (locTarget) {
      const invLoc = String(inv?.siteLocation || inv?.siteAddress || '').trim().toLowerCase();
      if (invLoc !== locTarget) continue;
    }
    const vol = Number(inv?.volumeM3 ?? inv?.volume ?? 0) || 0;
    if (vol <= 0) continue;

    const invDate = String(inv?.date || inv?.tripDate || new Date().toISOString().split('T')[0]);
    const { sandRateKg, a20RateKg, a10RateKg } = resolveMixDesignMassPerM3(
      cleanSite,
      inv?.mixGrade || inv?.grade || 'M25',
      invDate
    );

    const sandBrass = (vol * sandRateKg) / KG_PER_BRASS;
    const agg20Brass = (vol * a20RateKg) / KG_PER_BRASS;
    const agg10Brass = (vol * a10RateKg) / KG_PER_BRASS;

    if (sandBrass > 0) addDayEntry(invDate, sandMatName, sandRateBrass, 1, sandBrass);
    if (agg20Brass > 0) addDayEntry(invDate, agg20MatName, agg20RateBrass, 1, agg20Brass);
    if (agg10Brass > 0) addDayEntry(invDate, agg10MatName, agg10RateBrass, 1, agg10Brass);
  }

  for (const m of manualRecords) {
    if (locTarget) {
      const mLoc = String(m.siteLocation || '').trim().toLowerCase();
      if (mLoc !== locTarget) continue;
    }
    const tr = Math.max(0, Number(m.dayTrips) || 0);
    const bpt = Math.max(0, Number(m.brassPerTrip) || 0);
    const rate =
      Number(m.ratePerBrass) > 0
        ? Number(m.ratePerBrass)
        : lookupCatalogRateForMaterial(catalog, m.materialName, 'ANY');
    addDayEntry(
      m.tripDate,
      m.materialName,
      rate,
      tr,
      tr * bpt,
      m.vehicleNumber || 'BRASS-HAULAGE'
    );
  }

  return Array.from(dayMap.values())
    .map((item) => {
      const roundedBrass = Number(item.totalBrass.toFixed(2));
      return {
        id: item.id,
        tripDate: item.tripDate,
        siteName: item.siteName,
        vehicleNumber: item.vehicleNumber,
        materialName: item.materialName,
        purchasedFrom: item.purchasedFrom,
        dayTrips: item.tripsCount,
        brassPerTrip: roundedBrass,
        ratePerBrass: item.ratePerBrass,
        totalAmount: Math.round(roundedBrass * item.ratePerBrass),
      };
    })
    .sort((a, b) => b.tripDate.localeCompare(a.tripDate));
};

export const computeSiteGrossHaulageSummary = (
  siteKey: string,
  fromDate = '',
  toDate = '',
  locationFilter?: string
): { amount: number; brass: number; rows: Array<{ tripDate: string; materialName: string; brass: number; amount: number }> } => {
  const cleanSite = extractCleanSiteName(siteKey);
  const manual = readManualHaulageTrips(cleanSite);
  const allRows = computeDailyBrassTripsFromMixDesign(cleanSite, manual, locationFilter);
  const matching = allRows.filter((t) => {
    const iso = normalizeIsoDate(t.tripDate);
    if (fromDate && iso && iso < fromDate) return false;
    if (toDate && iso && iso > toDate) return false;
    return true;
  });

  let totalAmountFloat = 0;
  let totalBrass = 0;
  const rows = matching.map((t) => {
    const b = Number((Number(t.brassPerTrip) || 0).toFixed(2));
    const amtFloat = (Number(t.brassPerTrip) || 0) * (Number(t.ratePerBrass) || 0);
    totalBrass = Number((totalBrass + b).toFixed(2));
    totalAmountFloat += amtFloat;
    return {
      tripDate: t.tripDate,
      materialName: t.materialName,
      brass: b,
      amount: Math.round(amtFloat),
    };
  });

  return {
    amount: Math.round(totalAmountFloat),
    brass: totalBrass,
    rows,
  };
};

export const syncHaulageTripsFromBill = async (
  siteKey: string,
  _bill?: {
    id: string;
    invoiceNo?: string;
    date: string;
    vehicleNo?: string;
    mixGrade?: string;
    volumeM3: number;
  }
) => {
  const cleanSite = extractCleanSiteName(siteKey);
  if (!cleanSite) return;

  const manual = readManualHaulageTrips(cleanSite);
  const computed = computeDailyBrassTripsFromMixDesign(cleanSite, manual);
  writeStoredHaulageTrips(cleanSite, computed);

  window.dispatchEvent(
    new CustomEvent('concrete360_trips_updated', { detail: { siteKey: cleanSite } })
  );
};

export const autoSyncSiteReportBrassTrips = async (
  siteKey: string
): Promise<HaulageTripRecord[]> => {
  const cleanSite = extractCleanSiteName(siteKey);
  const manual = readManualHaulageTrips(cleanSite);
  const computed = computeDailyBrassTripsFromMixDesign(cleanSite, manual);
  writeStoredHaulageTrips(cleanSite, computed);
  return computed;
};

export const MaterialHaulageTripsModule: React.FC = () => {
  const getUserRole = (): 'ADMIN' | 'EMPLOYEE' | 'READ_ONLY' => {
    try {
      const userRaw = sessionStorage.getItem('concrete360_user');
      if (userRaw) {
        const parsed = JSON.parse(userRaw);
        const r = String(parsed.role || '').toUpperCase();
        if (r === 'SUPER_ADMIN' || r === 'ADMIN') return 'ADMIN';
        if (r === 'READ_ONLY' || r === 'AUDITOR') return 'READ_ONLY';
        return 'EMPLOYEE';
      }
    } catch {}
    return 'ADMIN';
  };

  const userRole = getUserRole();
  const canCreate = userRole === 'ADMIN' || userRole === 'EMPLOYEE';
  const canEditOrDelete = userRole === 'ADMIN' || userRole === 'EMPLOYEE';
  const canPrint = userRole === 'ADMIN' || userRole === 'EMPLOYEE';

  const getActiveSiteKey = () => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        try {
          const parsed = JSON.parse(activeRaw);
          return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
        } catch {
          return extractCleanSiteName(activeRaw);
        }
      }
      const selected = sessionStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'MBBILGI';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const availableRawMaterials = useMemo(
    () => loadRawMaterialsCatalog(currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const [trips, setTrips] = useState<HaulageTripRecord[]>(() =>
    computeDailyBrassTripsFromMixDesign(
      getActiveSiteKey(),
      readManualHaulageTrips(getActiveSiteKey())
    )
  );
  const [searchQuery, setSearchQuery] = useState('');

  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [tripDate, setTripDate] = useState(new Date().toISOString().split('T')[0]);
  const [vehicleNumber, setVehicleNumber] = useState('BRASS-HAULAGE');

  const defaultMat = availableRawMaterials[0] || DEFAULT_RAW_MATERIAL_RATES[0];
  const [materialName, setMaterialName] = useState(defaultMat.name);
  const [dayTrips, setDayTrips] = useState<number | ''>(1);
  const [brassPerTrip, setBrassPerTrip] = useState<number | ''>(6);
  const [ratePerBrass, setRatePerBrass] = useState<number | ''>(defaultMat.rate);

  useEffect(() => {
    const reloadFromStorage = () => {
      const siteKey = getActiveSiteKey();
      setCurrentSiteKey(siteKey);
      const manual = readManualHaulageTrips(siteKey);
      const computed = computeDailyBrassTripsFromMixDesign(siteKey, manual);
      writeStoredHaulageTrips(siteKey, computed);
      setTrips(computed);
      setRefreshTick((t) => t + 1);
    };

    reloadFromStorage();

    window.addEventListener('concrete360_site_switched', reloadFromStorage);
    window.addEventListener('concrete360_cloud_synced', reloadFromStorage);
    window.addEventListener('concrete360_trips_updated', reloadFromStorage);
    window.addEventListener('concrete360_invoices_updated', reloadFromStorage);
    window.addEventListener('concrete360_measurement_updated', reloadFromStorage);
    window.addEventListener('concrete360_mix_designs_updated', reloadFromStorage);
    window.addEventListener('concrete360_mix_updated', reloadFromStorage);
    window.addEventListener('concrete360_raw_materials_updated', reloadFromStorage);
    window.addEventListener('concrete360_material_categories_updated', reloadFromStorage);
    window.addEventListener('storage', reloadFromStorage);
    window.addEventListener('focus', reloadFromStorage);

    return () => {
      window.removeEventListener('concrete360_site_switched', reloadFromStorage);
      window.removeEventListener('concrete360_cloud_synced', reloadFromStorage);
      window.removeEventListener('concrete360_trips_updated', reloadFromStorage);
      window.removeEventListener('concrete360_invoices_updated', reloadFromStorage);
      window.removeEventListener('concrete360_measurement_updated', reloadFromStorage);
      window.removeEventListener('concrete360_mix_designs_updated', reloadFromStorage);
      window.removeEventListener('concrete360_mix_updated', reloadFromStorage);
      window.removeEventListener('concrete360_raw_materials_updated', reloadFromStorage);
      window.removeEventListener('concrete360_material_categories_updated', reloadFromStorage);
      window.removeEventListener('storage', reloadFromStorage);
      window.removeEventListener('focus', reloadFromStorage);
    };
  }, []);

  const handleMaterialChange = (selectedMatName: string) => {
    setMaterialName(selectedMatName);
    const catalogRate = lookupCatalogRateForMaterial(availableRawMaterials, selectedMatName, 'ANY');
    if (catalogRate > 0) {
      setRatePerBrass(catalogRate);
    }
  };

  const computedTotalAmount = useMemo(() => {
    const tripsNum = Number(dayTrips) || 0;
    const brassNum = Number(brassPerTrip) || 0;
    const rateNum = Number(ratePerBrass) || 0;
    return Math.round(tripsNum * brassNum * rateNum);
  }, [dayTrips, brassPerTrip, ratePerBrass]);

  const filtered = useMemo(() => {
    return trips.filter((t) => {
      if (extractCleanSiteName(t.siteName || currentSiteKey) !== currentSiteKey) return false;

      const isoTripDate = normalizeIsoDate(t.tripDate);
      const matchDate =
        (!fromDate || !isoTripDate || isoTripDate >= fromDate) &&
        (!toDate || !isoTripDate || isoTripDate <= toDate);

      const q = searchQuery.toLowerCase().trim();
      const matchQuery =
        !q ||
        t.materialName.toLowerCase().includes(q) ||
        t.tripDate.toLowerCase().includes(q) ||
        formatDateDMY(t.tripDate).toLowerCase().includes(q);

      return matchDate && matchQuery;
    });
  }, [trips, fromDate, toDate, searchQuery, currentSiteKey]);

  const overallTotals = useMemo(() => {
    return filtered.reduce(
      (acc, t) => {
        const tr = Number(t.dayTrips) || 0;
        const totalBrass = Number((Number(t.brassPerTrip) || 0).toFixed(2));
        const tripAmount = (Number(t.brassPerTrip) || 0) * (Number(t.ratePerBrass) || 0);

        return {
          trips: acc.trips + tr,
          brass: Number((acc.brass + totalBrass).toFixed(2)),
          amount: Math.round(acc.amount + tripAmount),
        };
      },
      { trips: 0, brass: 0, amount: 0 }
    );
  }, [filtered]);

  const handlePrint = () => {
    if (!canPrint) {
      alert('Permission Denied: Read-Only accounts cannot print records.');
      return;
    }
    window.print();
  };

  const handleOpenAdd = () => {
    if (!canCreate) {
      alert('Permission Denied: Read-Only accounts cannot log trips.');
      return;
    }
    setEditingId(null);
    setTripDate(new Date().toISOString().split('T')[0]);
    setVehicleNumber('BRASS-HAULAGE');
    setMaterialName(defaultMat.name);
    setDayTrips(1);
    setBrassPerTrip(6);
    setRatePerBrass(defaultMat.rate);
    setIsModalOpen(true);
  };

  const handleEdit = (trip: HaulageTripRecord) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit trips.');
      return;
    }
    setEditingId(trip.id);
    setTripDate(normalizeIsoDate(trip.tripDate));
    setVehicleNumber(trip.vehicleNumber || 'BRASS-HAULAGE');
    setMaterialName(trip.materialName);
    setDayTrips(trip.dayTrips);
    setBrassPerTrip(trip.brassPerTrip);
    setRatePerBrass(trip.ratePerBrass);
    setIsModalOpen(true);
  };

  const handleDelete = async (id: string) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can delete trips.');
      return;
    }
    if (window.confirm('Delete this trip record for current site?')) {
      const remainingManual = readManualHaulageTrips(currentSiteKey).filter((t) => t.id !== id);
      const computed = computeDailyBrassTripsFromMixDesign(currentSiteKey, remainingManual);
      setTrips(computed);
      writeStoredHaulageTrips(currentSiteKey, computed);

      if (supabase) {
        try {
          await (supabase as any).from('haulage_trips').delete().eq('id', id);
        } catch {}
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    if (dayTrips === '' || brassPerTrip === '' || ratePerBrass === '') return;

    if (editingId && !canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can modify records.');
      return;
    }

    const manualRecord: HaulageTripRecord = {
      id: editingId || `MANUAL-${Date.now().toString().slice(-5)}`,
      tripDate: normalizeIsoDate(tripDate),
      siteName: currentSiteKey,
      vehicleNumber: vehicleNumber || 'BRASS-HAULAGE',
      purchasedFrom: 'MANUAL ENTRY',
      materialName,
      dayTrips: Number(dayTrips),
      brassPerTrip: Number(brassPerTrip),
      ratePerBrass: Number(ratePerBrass),
      totalAmount: computedTotalAmount,
    };

    const existingManual = readManualHaulageTrips(currentSiteKey);
    const nextManual = editingId
      ? existingManual.map((t) => (t.id === editingId ? manualRecord : t))
      : [manualRecord, ...existingManual];

    const computed = computeDailyBrassTripsFromMixDesign(currentSiteKey, nextManual);
    setTrips(computed);
    writeStoredHaulageTrips(currentSiteKey, computed);

    if (supabase) {
      try {
        for (const rec of computed) {
          await (supabase as any)
            .from('haulage_trips')
            .upsert(
              {
                id: rec.id,
                site_name: currentSiteKey,
                trip_date: rec.tripDate,
                vehicle_number: rec.vehicleNumber,
                material_name: rec.materialName,
                purchased_from: rec.purchasedFrom,
                day_trips: rec.dayTrips,
                brass_per_trip: rec.brassPerTrip,
                rate_per_brass: rec.ratePerBrass,
                total_amount: rec.totalAmount,
                raw_data: rec,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'id' }
            );
        }
      } catch {}
    }

    setIsModalOpen(false);
  };

  return (
    <div className="trips-page space-y-4 sm:space-y-6 font-sans text-slate-100 print:text-black print:space-y-0 w-full max-w-full">
      {/* Screen Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-blue-400 bg-blue-500/10 border border-blue-500/30 px-2.5 py-0.5 rounded-full">
              SITE LOGISTICS ({currentSiteKey})
            </span>
            <h1 className="text-xl sm:text-2xl font-black text-white mt-1">Material Haulage Trips</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canPrint && (
            <button
              onClick={handlePrint}
              className="px-3.5 py-2.5 rounded-xl bg-[#131d33] hover:bg-[#1a2847] border border-[#1E293B] text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
            >
              <Printer className="w-4 h-4 text-slate-300" />
              <span>Print to PDF</span>
            </button>
          )}

          {canCreate && (
            <button
              onClick={handleOpenAdd}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-lg shadow-blue-600/30 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>+ Log Haulage Trips</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 no-print font-mono">
        <div className="trip-summary-card p-4 rounded-2xl bg-[#0B1220] border border-[#1E293B]">
          <div className="text-[10px] font-bold uppercase text-slate-400 font-sans">Gross Haulage Total</div>
          <div className="trip-summary-accent text-xl font-black text-white mt-1">
            ₹{overallTotals.amount.toLocaleString('en-IN')}
          </div>
          <div className="text-[10px] text-slate-500">
            {overallTotals.trips} Trips ({overallTotals.brass} Brass)
          </div>
        </div>

        <div className="trip-summary-card p-4 rounded-2xl bg-[#0B1220] border border-[#1E293B]">
          <div className="text-[10px] font-bold uppercase text-cyan-400 font-sans">Total Brass Hauled</div>
          <div className="trip-summary-accent text-xl font-black text-cyan-300 mt-1">
            {overallTotals.brass.toFixed(2)} Brass
          </div>
          <div className="text-[10px] text-slate-500">Site: {currentSiteKey}</div>
        </div>
      </div>

      {/* Search & Date Range Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl no-print">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search by material, date..."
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
                setFromDate('');
                setToDate('');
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
          Showing <strong className="text-white">{filtered.length}</strong> of {trips.length} records for{' '}
          <strong className="text-blue-400">{currentSiteKey}</strong>
        </div>
      </div>

      {/* Main Table */}
      <div className="bg-[#0B1220] border border-[#1E293B] rounded-2xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1E293B] text-[10px] font-extrabold uppercase text-slate-400 bg-[#080d19]/80 font-mono">
                <th className="py-3 px-4 text-left">DATE</th>
                <th className="py-3 px-4 text-left font-sans">RAW MATERIAL (CATALOG)</th>
                <th className="py-3 px-3 text-center">TRIPS</th>
                <th className="py-3 px-3 text-right">DAY BRASS</th>
                <th className="py-3 px-3 text-right">RATE / BRASS (₹)</th>
                <th className="py-3 px-4 text-right">TOTAL AMOUNT (₹)</th>
                <th className="py-3 px-4 text-center no-print">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E293B]/60 text-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500 font-sans">
                    No haulage trips logged for site <strong>{currentSiteKey}</strong> matching the selected range.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const rowGrossAmount = Math.round(
                    (Number(t.brassPerTrip) || 0) * (Number(t.ratePerBrass) || 0)
                  );

                  return (
                    <tr key={t.id} className="hover:bg-[#121c33]/50 transition-colors">
                      <td className="py-3 px-4 font-mono text-left whitespace-nowrap text-slate-300 font-bold">
                        {formatDateDMY(t.tripDate)}
                      </td>

                      <td className="py-3 px-4 font-bold text-cyan-300 font-sans">{t.materialName}</td>
                      <td className="py-3 px-3 text-center font-mono font-bold">{t.dayTrips}</td>

                      <td className="py-3 px-3 text-right font-mono">{t.brassPerTrip} Brass</td>

                      <td className="py-3 px-3 text-right font-mono text-emerald-400">
                        ₹{Number(t.ratePerBrass || 0).toLocaleString('en-IN')} / Brass
                      </td>

                      <td className="py-3 px-4 text-right font-mono font-black text-emerald-400">
                        ₹{rowGrossAmount.toLocaleString('en-IN')}
                      </td>

                      <td className="py-3 px-4 text-center no-print">
                        {canEditOrDelete ? (
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => handleEdit(t)}
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                              title="Edit Trip"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDelete(t.id)}
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                              title="Delete Trip"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[10px] inline-flex items-center gap-1 font-mono">
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Only</span>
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

      {/* Modal Form */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm no-print animate-in fade-in">
          <div className="bg-[#121927] border border-[#1E293B] rounded-2xl w-full max-w-lg p-6 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex justify-between items-center border-b border-[#1E293B] pb-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Truck className="w-4 h-4 text-blue-400" />
                <span>
                  {editingId
                    ? `Edit Haulage Trip (${currentSiteKey})`
                    : `Log Haulage Trips for ${currentSiteKey}`}
                </span>
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-slate-300 font-bold mb-1">Trip Date *</label>
                <input
                  type="date"
                  required
                  value={tripDate}
                  onChange={(e) => setTripDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#162032] border border-[#1E293B] rounded-xl text-white outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1">
                  Select Raw Material (Raw Materials Catalog) *
                </label>
                <select
                  value={materialName}
                  onChange={(e) => handleMaterialChange(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#162032] border border-[#1E293B] rounded-xl text-amber-300 font-bold outline-none cursor-pointer focus:border-blue-500"
                >
                  {availableRawMaterials.map((m, idx) => (
                    <option key={m.id || idx} value={m.name}>
                      {m.name} (₹{m.rate.toLocaleString('en-IN')} / {m.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Day Trips *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={dayTrips}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDayTrips(val === '' ? '' : Number(val));
                    }}
                    className="w-full px-3 py-2 bg-[#162032] border border-[#1E293B] rounded-xl text-white font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Day Brass *</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={brassPerTrip}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBrassPerTrip(val === '' ? '' : Number(val));
                    }}
                    className="w-full px-3 py-2 bg-[#162032] border border-[#1E293B] rounded-xl text-white font-mono outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-bold mb-1">Rate / Brass (₹) *</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={ratePerBrass}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRatePerBrass(val === '' ? '' : Number(val));
                    }}
                    className="w-full px-3 py-2 bg-[#162032] border border-[#1E293B] rounded-xl text-emerald-400 font-mono outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#080d19] border border-[#1E293B] flex justify-between items-center font-mono">
                <div>
                  <span className="text-xs font-bold text-slate-300 block">Total Day Amount:</span>
                  <span className="text-[10px] text-slate-500">
                    {`(${brassPerTrip || 0} Brass × ₹${ratePerBrass || 0})`}
                  </span>
                </div>
                <span className="text-base font-black text-amber-400">
                  ₹{computedTotalAmount.toLocaleString('en-IN')}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#1E293B]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-slate-400 hover:text-white cursor-pointer font-sans"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer font-sans shadow-lg shadow-blue-600/30 transition"
                >
                  {editingId ? 'Update Record' : `Save for ${currentSiteKey}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MaterialHaulageTripsModule;
