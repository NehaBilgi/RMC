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

export interface HaulageTripRecord {
  id: string;
  tripDate: string;
  siteName: string; // Strictly scoped to active site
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

const DEFAULT_GRADE_MASS_PER_M3: Record<string, { mSandKg: number; agg20Kg: number; agg10Kg: number }> = {
  M10: { mSandKg: 1057, agg20Kg: 597, agg10Kg: 398 },
  M15: { mSandKg: 1034, agg20Kg: 584, agg10Kg: 390 },
  M20: { mSandKg: 1005, agg20Kg: 567, agg10Kg: 379 },
  M25: { mSandKg: 970, agg20Kg: 680, agg10Kg: 430 },
  M30: { mSandKg: 956, agg20Kg: 541, agg10Kg: 360 },
  M35: { mSandKg: 946, agg20Kg: 535, agg10Kg: 356 },
  M40: { mSandKg: 936, agg20Kg: 529, agg10Kg: 352 },
  M45: { mSandKg: 928, agg20Kg: 524, agg10Kg: 349 },
  M50: { mSandKg: 921, agg20Kg: 520, agg10Kg: 346 },
};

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
  const keysToCheck = [
    `concrete360_raw_materials_${cleanSite}`,
    'concrete360_raw_materials',
    `concrete360_raw_material_rates_${cleanSite}`,
    'concrete360_raw_material_rates',
  ];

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
        return list.map((m: any, idx: number) => {
          const name = String(m.name || m.materialName || m.title || `MATERIAL-${idx + 1}`).trim();
          const rate = Number(m.ratePerBrass ?? m.rate ?? m.unitRate ?? m.price) || 0;
          return {
            id: String(m.id || m.materialId || `RM-${idx + 1}`),
            name,
            rate,
            unit: String(m.unit || 'Brass'),
          };
        });
      }
    } catch {}
  }

  return DEFAULT_RAW_MATERIAL_RATES;
};

const lookupCatalogRateForMaterial = (
  catalog: RawMaterialBrassCatalogItem[],
  materialName: string,
  kind: 'SAND' | 'AGG20' | 'AGG10' | 'ANY'
): number => {
  const upperName = String(materialName || '').toUpperCase();

  const exactMatch = catalog.find(
    (m) =>
      m.name.toUpperCase() === upperName ||
      m.id.toUpperCase() === upperName
  );
  if (exactMatch && exactMatch.rate > 0) return exactMatch.rate;

  if (kind === 'SAND' || upperName.includes('SAND')) {
    const sandItem = catalog.find((m) =>
      m.name.toUpperCase().includes('SAND') || m.id.toUpperCase().includes('SAND')
    );
    return sandItem && sandItem.rate > 0 ? sandItem.rate : 3700;
  }

  if (kind === 'AGG20' || upperName.includes('20MM') || upperName.includes('20 MM')) {
    const agg20Item = catalog.find((m) =>
      m.name.toUpperCase().includes('20MM') ||
      m.name.toUpperCase().includes('20 MM') ||
      m.id.toUpperCase().includes('20MM')
    );
    if (agg20Item && agg20Item.rate > 0) return agg20Item.rate;
  }

  if (kind === 'AGG10' || upperName.includes('10MM') || upperName.includes('10 MM')) {
    const agg10Item = catalog.find((m) =>
      m.name.toUpperCase().includes('10MM') ||
      m.name.toUpperCase().includes('10 MM') ||
      m.id.toUpperCase().includes('10MM')
    );
    if (agg10Item && agg10Item.rate > 0) return agg10Item.rate;
  }

  const genericAgg = catalog.find((m) => m.name.toUpperCase().includes('AGG'));
  return genericAgg && genericAgg.rate > 0 ? genericAgg.rate : 1800;
};

const readStoredHaulageTrips = (siteKey: string): HaulageTripRecord[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const raw = localStorage.getItem(`concrete360_site_haulage_trips_${cleanSite}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t) => extractCleanSiteName(t.siteName || t.site_name || cleanSite) === cleanSite)
      .map((t: any, idx: number) => ({
        id: String(t.id || `TRIP-${cleanSite}-${idx}`),
        tripDate: normalizeIsoDate(t.tripDate || t.trip_date || t.date || ''),
        siteName: cleanSite,
        vehicleNumber: String(t.vehicleNumber || t.vehicle_number || 'BRASS-HAULAGE'),
        materialName: String(t.materialName || t.material_name || 'M-SAND'),
        purchasedFrom: String(t.purchasedFrom || t.purchased_from || 'RAW MATERIAL CATALOG'),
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

// Combines multiple records for the same (tripDate, materialName) into one total row for that day
const aggregateTripsByDayAndMaterial = (
  siteKey: string,
  records: HaulageTripRecord[]
): HaulageTripRecord[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const grouped = new Map<
    string,
    {
      id: string;
      tripDate: string;
      siteName: string;
      vehicleNumber: string;
      materialName: string;
      purchasedFrom: string;
      totalTrips: number;
      totalBrass: number;
      ratePerBrass: number;
    }
  >();

  for (const t of records) {
    const dateIso = normalizeIsoDate(t.tripDate) || new Date().toISOString().split('T')[0];
    const matKey = String(t.materialName || 'M-SAND').trim().toUpperCase();
    const bucketKey = `${dateIso}__${matKey}`;
    const tr = Math.max(0, Number(t.dayTrips) || 0);
    const brass = tr * (Math.max(0, Number(t.brassPerTrip) || 0));
    const rate = Math.max(0, Number(t.ratePerBrass) || 0);

    const existing = grouped.get(bucketKey);
    if (!existing) {
      grouped.set(bucketKey, {
        id: `DAY-${cleanSite}-${dateIso}-${matKey.replace(/[^A-Z0-9]/g, '_')}`,
        tripDate: dateIso,
        siteName: cleanSite,
        vehicleNumber: t.vehicleNumber || 'BRASS-HAULAGE',
        materialName: t.materialName.trim() || matKey,
        purchasedFrom: 'DAILY TOTAL',
        totalTrips: tr > 0 ? tr : 1,
        totalBrass: Number(brass.toFixed(2)),
        ratePerBrass: rate,
      });
    } else {
      existing.totalTrips += tr > 0 ? tr : 1;
      existing.totalBrass = Number((existing.totalBrass + brass).toFixed(2));
      if (rate > 0) existing.ratePerBrass = rate;
    }
  }

  return Array.from(grouped.values()).map((g) => ({
    id: g.id,
    tripDate: g.tripDate,
    siteName: g.siteName,
    vehicleNumber: g.vehicleNumber,
    materialName: g.materialName,
    purchasedFrom: g.purchasedFrom,
    dayTrips: g.totalTrips,
    brassPerTrip: g.totalBrass,
    ratePerBrass: g.ratePerBrass,
    totalAmount: Math.round(g.totalBrass * g.ratePerBrass),
  }));
};

export const syncHaulageTripsFromBill = async (
  siteKey: string,
  bill: {
    id: string;
    invoiceNo?: string;
    date: string;
    vehicleNo?: string;
    mixGrade?: string;
    volumeM3: number;
  }
) => {
  const cleanSite = extractCleanSiteName(siteKey);
  const vol = Number(bill.volumeM3) || 0;
  if (!cleanSite || !bill.id) return;

  const catalog = loadRawMaterialsCatalog(cleanSite);
  const gradeKey = String(bill.mixGrade || 'M25').substring(0, 3).toUpperCase();
  const base = DEFAULT_GRADE_MASS_PER_M3[gradeKey] || DEFAULT_GRADE_MASS_PER_M3['M25'];

  let customMixMap: Record<string, any> = {};
  try {
    const mRaw = localStorage.getItem(`concrete360_mixes_${cleanSite}_GGBS`);
    if (mRaw) customMixMap = JSON.parse(mRaw) || {};
  } catch {}
  const custom = customMixMap[gradeKey] || {};

  const sandRateKg = Number(custom.mSandKg ?? custom.fineAggregateKg ?? base.mSandKg) || base.mSandKg;
  const a20RateKg = Number(custom.agg20mmKg ?? custom.coarse20Kg ?? base.agg20Kg) || base.agg20Kg;
  const a10RateKg = Number(custom.agg10mmKg ?? custom.coarse10Kg ?? base.agg10Kg) || base.agg10Kg;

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

  const specs = [
    {
      suffix: 'SAND',
      materialName: sandCatalogItem?.name || 'M-SAND',
      brass: Number(((vol * sandRateKg) / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, sandCatalogItem?.name || 'M-SAND', 'SAND'),
    },
    {
      suffix: '20MM',
      materialName: agg20CatalogItem?.name || '20MM',
      brass: Number(((vol * a20RateKg) / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, agg20CatalogItem?.name || '20MM', 'AGG20'),
    },
    {
      suffix: '10MM',
      materialName: agg10CatalogItem?.name || '10MM',
      brass: Number(((vol * a10RateKg) / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, agg10CatalogItem?.name || '10MM', 'AGG10'),
    },
  ];

  const existingTrips = readStoredHaulageTrips(cleanSite);
  const withoutBillRecords = existingTrips.filter(
    (t) => !(t.id && String(t.id).startsWith(`BILL-${bill.id}-`))
  );

  const billDateIso = normalizeIsoDate(bill.date);
  const generatedRecords: HaulageTripRecord[] =
    vol > 0
      ? specs.map((s) => ({
          id: `BILL-${bill.id}-${s.suffix}`,
          tripDate: billDateIso,
          siteName: cleanSite,
          vehicleNumber: 'BRASS-HAULAGE',
          materialName: s.materialName,
          purchasedFrom: `BILL ${bill.invoiceNo || bill.id}`,
          dayTrips: 1,
          brassPerTrip: s.brass,
          ratePerBrass: s.ratePerBrass,
          totalAmount: Math.round(s.brass * s.ratePerBrass),
        }))
      : [];

  const mergedTrips = aggregateTripsByDayAndMaterial(cleanSite, [
    ...generatedRecords,
    ...withoutBillRecords,
  ]);
  writeStoredHaulageTrips(cleanSite, mergedTrips);

  window.dispatchEvent(new CustomEvent('concrete360_trips_updated', { detail: { siteKey: cleanSite } }));

  if (supabase) {
    try {
      for (const rec of mergedTrips) {
        await (supabase as any)
          .from('haulage_trips')
          .upsert(
            {
              id: rec.id,
              site_name: cleanSite,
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
};

export const syncAllSiteInvoicesToHaulageTrips = async (
  siteKey: string
): Promise<HaulageTripRecord[]> => {
  const cleanSite = extractCleanSiteName(siteKey);
  const invKeys = [
    `concrete360_site_invoices_${cleanSite}`,
    `concrete360_invoices_${cleanSite}`,
  ];

  const invoiceList: any[] = [];
  for (const k of invKeys) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        invoiceList.push(...parsed);
      }
    } catch {}
  }

  for (const inv of invoiceList) {
    const vol = Number(inv?.volumeM3 ?? inv?.volume ?? 0) || 0;
    const invId = String(inv?.id || inv?.invoiceNo || '').trim();
    if (!invId || vol <= 0) continue;

    await syncHaulageTripsFromBill(cleanSite, {
      id: invId,
      invoiceNo: inv.invoiceNo || inv.billNo || invId,
      date: normalizeIsoDate(
        String(inv.date || inv.tripDate || new Date().toISOString().split('T')[0])
      ),
      vehicleNo: inv.vehicleNo || inv.vehicleNumber,
      mixGrade: inv.mixGrade || inv.grade || 'M25',
      volumeM3: vol,
    });
  }

  const aggregated = aggregateTripsByDayAndMaterial(cleanSite, readStoredHaulageTrips(cleanSite));
  writeStoredHaulageTrips(cleanSite, aggregated);
  return aggregated;
};

export const autoSyncSiteReportBrassTrips = async (siteKey: string): Promise<HaulageTripRecord[]> => {
  const cleanSite = extractCleanSiteName(siteKey);
  const existingTrips = readStoredHaulageTrips(cleanSite);

  const catalog = loadRawMaterialsCatalog(cleanSite);
  let customMixMap: Record<string, any> = {};
  try {
    const mRaw = localStorage.getItem(`concrete360_mixes_${cleanSite}_GGBS`);
    if (mRaw) customMixMap = JSON.parse(mRaw) || {};
  } catch {}

  const getGradeMassRates = (gradeRaw?: string) => {
    const gKey = String(gradeRaw || 'M25').substring(0, 3).toUpperCase();
    const base = DEFAULT_GRADE_MASS_PER_M3[gKey] || DEFAULT_GRADE_MASS_PER_M3['M25'];
    const custom = customMixMap[gKey] || {};
    return {
      sandRateKg: Number(custom.mSandKg ?? custom.fineAggregateKg ?? base.mSandKg) || base.mSandKg,
      a20RateKg: Number(custom.agg20mmKg ?? custom.coarse20Kg ?? base.agg20Kg) || base.agg20Kg,
      a10RateKg: Number(custom.agg10mmKg ?? custom.coarse10Kg ?? base.agg10Kg) || base.agg10Kg,
    };
  };

  let mSandKg = 0;
  let agg20Kg = 0;
  let agg10Kg = 0;
  let latestDate = new Date().toISOString().split('T')[0];

  try {
    const measurementKeys = [
      `concrete360_advanced_measurements_${cleanSite}`,
      `concrete360_site_inventory_${cleanSite}`,
      `siteInventory_${cleanSite}`,
      `concrete360_measurements_${cleanSite}`,
    ];
    let foundMeasurementList = false;
    for (const k of measurementKeys) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : (parsed?.elements || parsed?.items || parsed?.works || []);
      if (Array.isArray(arr) && arr.length > 0) {
        foundMeasurementList = true;
        arr.forEach((item: any) => {
          const vol = Number(item.grossVolumeM3 ?? item.totalVolumeM3 ?? item.volumeM3) || 0;
          if (vol > 0) {
            const rates = getGradeMassRates(item.mixGrade || item.grade);
            mSandKg += vol * rates.sandRateKg;
            agg20Kg += vol * rates.a20RateKg;
            agg10Kg += vol * rates.a10RateKg;
          }
          if (item.date) latestDate = normalizeIsoDate(String(item.date));
        });
        break;
      }
    }

    if (!foundMeasurementList) {
      const batchRaw = localStorage.getItem(`concrete360_manual_batch_reports_${cleanSite}`);
      if (batchRaw) {
        const bArr = JSON.parse(batchRaw);
        if (Array.isArray(bArr) && bArr.length > 0) {
          bArr.forEach((b: any) => {
            const vol = Number(b.volumeM3) || 0;
            if (vol > 0) {
              const rates = getGradeMassRates(b.mixGrade || b.grade);
              mSandKg += vol * rates.sandRateKg;
              agg20Kg += vol * rates.a20RateKg;
              agg10Kg += vol * rates.a10RateKg;
            }
            if (b.date) latestDate = normalizeIsoDate(String(b.date));
          });
        }
      }
    }
  } catch {}

  const sandCatalogItem = catalog.find((m) =>
    m.name.toUpperCase().includes('SAND') || m.id.toUpperCase().includes('SAND')
  );
  const agg20CatalogItem = catalog.find((m) =>
    m.name.toUpperCase().includes('20MM') ||
    m.name.toUpperCase().includes('20 MM') ||
    m.id.toUpperCase().includes('20MM')
  );
  const agg10CatalogItem = catalog.find((m) =>
    m.name.toUpperCase().includes('10MM') ||
    m.name.toUpperCase().includes('10 MM') ||
    m.id.toUpperCase().includes('10MM')
  );

  const autoSpecs = [
    {
      id: `AUTO-REPORT-${cleanSite}-SAND`,
      materialName: sandCatalogItem?.name || 'M-SAND',
      brass: Number((mSandKg / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, sandCatalogItem?.name || 'M-SAND', 'SAND'),
    },
    {
      id: `AUTO-REPORT-${cleanSite}-20MM`,
      materialName: agg20CatalogItem?.name || '20MM',
      brass: Number((agg20Kg / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, agg20CatalogItem?.name || '20MM', 'AGG20'),
    },
    {
      id: `AUTO-REPORT-${cleanSite}-10MM`,
      materialName: agg10CatalogItem?.name || '10MM',
      brass: Number((agg10Kg / KG_PER_BRASS).toFixed(2)),
      ratePerBrass: lookupCatalogRateForMaterial(catalog, agg10CatalogItem?.name || '10MM', 'AGG10'),
    },
  ];

  const autoIds = new Set(autoSpecs.map((s) => s.id));
  const nonAutoTrips = existingTrips.filter((t) => !autoIds.has(String(t.id)));

  const generatedAutoTrips: HaulageTripRecord[] = autoSpecs
    .filter((s) => s.brass > 0)
    .map((s) => ({
      id: s.id,
      tripDate: latestDate,
      siteName: cleanSite,
      vehicleNumber: 'BRASS-HAULAGE',
      materialName: s.materialName,
      purchasedFrom: 'AUTO SITE REPORT',
      dayTrips: 1,
      brassPerTrip: s.brass,
      ratePerBrass: s.ratePerBrass,
      totalAmount: Math.round(s.brass * s.ratePerBrass),
    }));

  const finalTrips = aggregateTripsByDayAndMaterial(cleanSite, [
    ...generatedAutoTrips,
    ...nonAutoTrips,
  ]);
  writeStoredHaulageTrips(cleanSite, finalTrips);

  return finalTrips;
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
    aggregateTripsByDayAndMaterial(getActiveSiteKey(), readStoredHaulageTrips(getActiveSiteKey()))
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Keep date filters empty by default so trips from any date (including 29-11-2026) remain visible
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
      setTrips(aggregateTripsByDayAndMaterial(siteKey, readStoredHaulageTrips(siteKey)));
      setRefreshTick((t) => t + 1);
    };

    const siteAtMount = getActiveSiteKey();
    reloadFromStorage();

    void syncAllSiteInvoicesToHaulageTrips(siteAtMount).then((afterBills) => {
      if (afterBills.length > 0) setTrips(afterBills);
    });

    window.addEventListener('concrete360_site_switched', reloadFromStorage);
    window.addEventListener('concrete360_trips_updated', reloadFromStorage);
    window.addEventListener('concrete360_invoices_updated', reloadFromStorage);
    window.addEventListener('concrete360_measurement_updated', reloadFromStorage);
    window.addEventListener('concrete360_mix_designs_updated', reloadFromStorage);
    window.addEventListener('concrete360_raw_materials_updated', reloadFromStorage);
    window.addEventListener('concrete360_material_categories_updated', reloadFromStorage);
    window.addEventListener('storage', reloadFromStorage);
    window.addEventListener('focus', reloadFromStorage);

    return () => {
      window.removeEventListener('concrete360_site_switched', reloadFromStorage);
      window.removeEventListener('concrete360_trips_updated', reloadFromStorage);
      window.removeEventListener('concrete360_invoices_updated', reloadFromStorage);
      window.removeEventListener('concrete360_measurement_updated', reloadFromStorage);
      window.removeEventListener('concrete360_mix_designs_updated', reloadFromStorage);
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
    const dayAggregated = aggregateTripsByDayAndMaterial(currentSiteKey, trips);
    return dayAggregated.filter((t) => {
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
      const updated = trips.filter((t) => t.id !== id);
      setTrips(updated);
      writeStoredHaulageTrips(currentSiteKey, updated);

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

    const dateIso = normalizeIsoDate(tripDate);
    const matKey = String(materialName || 'M-SAND').trim().toUpperCase();
    const record: HaulageTripRecord = {
      id: editingId || `DAY-${currentSiteKey}-${dateIso}-${matKey.replace(/[^A-Z0-9]/g, '_')}`,
      tripDate: dateIso,
      siteName: currentSiteKey,
      vehicleNumber: vehicleNumber || 'BRASS-HAULAGE',
      purchasedFrom: 'DAILY TOTAL',
      materialName,
      dayTrips: Number(dayTrips),
      brassPerTrip: Number(brassPerTrip),
      ratePerBrass: Number(ratePerBrass),
      totalAmount: Math.round(Number(brassPerTrip) * Number(ratePerBrass)),
    };

    const baseList = editingId
      ? trips.map((t) => (t.id === editingId ? record : t))
      : [record, ...trips];

    const updatedTrips = aggregateTripsByDayAndMaterial(currentSiteKey, baseList);
    setTrips(updatedTrips);
    writeStoredHaulageTrips(currentSiteKey, updatedTrips);

    if (supabase) {
      try {
        for (const rec of updatedTrips) {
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
