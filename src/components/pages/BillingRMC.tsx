import React, { useState, useEffect, useMemo } from 'react';
import { 
  FileText, 
  X, 
  Truck, 
  Trash2, 
  Edit2, 
  Printer, 
  Filter, 
  Calendar, 
  RotateCcw, 
  Eye, 
  AlertTriangle,
  Phone,
  Wrench,
  Percent,
  ArrowUpDown,
  MapPin
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

interface RMCInvoice {
  id: string;
  invoiceNo: string;
  clientName: string;
  clientAddress: string;
  clientGstin: string;
  clientPhone?: string;
  paymentTerms: string;
  projectSite: string;
  siteAddress: string;
  siteLocation?: string;
  hsnCode: string;
  mixGrade: string;
  vehicleNo: string;
  volumeM3: number;
  unitRate: number;
  discountType: 'flat' | 'percentage';
  discountValue: number;
  pumpType: 'none' | 'static' | 'boom';
  pumpRate: number;
  applyGst: boolean;
  grandTotal: number;
  date: string;
  workElementId?: string;
  sourceBatchId?: string;
}

interface TransitMixerTruck {
  id?: string;
  vehicleNo: string;
  equipmentType?: string;
  capacityM3?: number;
  status?: string;
  ownership?: string;
  isActive?: boolean;
}

interface MaterialCategoryItem {
  id?: string;
  grade?: string;
  name?: string;
  code?: string;
  category?: string;
  description?: string;
  rate?: number | string;
  unitRate?: number | string;
  ratePerM3?: number | string;
  rate_per_m3?: number | string;
  price?: number | string;
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return '';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const resolveSiteStorageKey = (rawSiteKey?: string): string => {
  const clean = extractCleanSiteName(rawSiteKey || '');
  return clean || 'BILGI';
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

const resolveClientLocationsForSite = (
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

  // 1. Dedicated locations registry from Ongoing Sites
  try {
    const regRaw = localStorage.getItem('concrete360_site_locations_registry');
    if (regRaw) {
      const regMap = JSON.parse(regRaw) || {};
      if (Array.isArray(regMap[cleanSite])) {
        regMap[cleanSite].forEach(addLoc);
      }
    }
  } catch {}

  // 2. Active site payload
  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      const parsedActive = JSON.parse(activeRaw);
      if (extractCleanSiteName(parsedActive?.name || parsedActive?.id) === cleanSite) {
        parseLocationsList(parsedActive?.location, parsedActive?.locations).forEach(addLoc);
      }
    }
  } catch {}

  // 3. All ongoing sites matching this site or same client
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

  // 4. Locations already stored on existing invoices for this site
  try {
    const invRaw = localStorage.getItem(`concrete360_site_invoices_${cleanSite}`);
    if (invRaw) {
      const invList = JSON.parse(invRaw);
      if (Array.isArray(invList)) {
        invList.forEach((inv: any) => {
          addLoc(inv?.siteLocation);
          addLoc(inv?.siteAddress);
        });
      }
    }
  } catch {}

  return collected;
};

const extractGradeCode = (raw: any): string => {
  const txt = String(
    raw?.grade || raw?.code || raw?.mixGrade || raw?.name || ''
  )
    .trim()
    .toUpperCase();
  const match = txt.match(/\bM\d{2}\b/);
  return match ? match[0] : txt.split(/\s+/)[0];
};

const parseNumericAmount = (rawVal: any): number => {
  if (typeof rawVal === 'number') {
    return Number.isFinite(rawVal) && rawVal > 0 ? rawVal : 0;
  }
  if (typeof rawVal === 'string') {
    const cleaned = rawVal.replace(/,/g, '').replace(/[₹]/g, '').trim();
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0) return num;
    const match = cleaned.match(/(\d+(?:\.\d+)?)/);
    if (match) {
      const parsed = Number(match[1]);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
  }
  return 0;
};

const extractItemRate = (item: any): number => {
  const directCandidates = [
    item?.ratePerM3,
    item?.rate_per_m3,
    item?.rate,
    item?.unitRate,
    item?.price
  ];
  for (const cand of directCandidates) {
    const num = parseNumericAmount(cand);
    if (num > 0) return num;
  }

  const desc = String(item?.description || '');
  const rateMatch = desc.match(/(?:rate\s*per\s*m³|rate|₹)\s*:?\s*₹?\s*([\d,]+(?:\.\d+)?)/i);
  if (rateMatch) {
    return parseNumericAmount(rateMatch[1]);
  }

  return 0;
};

const formatDateDDMMYYYY = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
};

const parseComparableDate = (dateStr?: string): number => {
  if (!dateStr) return 0;
  const clean = String(dateStr).trim();

  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return new Date(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3])
    ).getTime();
  }

  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return new Date(
      Number(dmyMatch[3]),
      Number(dmyMatch[2]) - 1,
      Number(dmyMatch[1])
    ).getTime();
  }

  const parsed = Date.parse(clean);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const sortInvoicesByDate = (
  list: RMCInvoice[],
  direction: 'desc' | 'asc' = 'desc'
): RMCInvoice[] => {
  return [...list].sort((a, b) => {
    const diff = parseComparableDate(a.date) - parseComparableDate(b.date);
    if (diff !== 0) {
      return direction === 'desc' ? -diff : diff;
    }
    return String(b.invoiceNo || b.id || '').localeCompare(String(a.invoiceNo || a.id || ''));
  });
};

const computeInvoiceTotalWithGst = (inv: RMCInvoice, gstEnabled: boolean): number => {
  const vol = Number(inv.volumeM3) || 0;
  const rate = Number(inv.unitRate) || 0;
  const concreteSub = vol * rate;
  const discVal = Number(inv.discountValue) || 0;
  const discAmt = inv.discountType === 'percentage'
    ? (concreteSub * Math.min(Math.max(discVal, 0), 100)) / 100
    : Math.min(Math.max(discVal, 0), concreteSub);
  const discountedConcrete = concreteSub - discAmt;
  const pumpCharge = inv.pumpType !== 'none' ? (Number(inv.pumpRate) || 0) : 0;
  const taxableSub = discountedConcrete + pumpCharge;
  const gstAmt = gstEnabled ? taxableSub * 0.18 : 0;
  return Math.round(taxableSub + gstAmt);
};

export const BillingRMC: React.FC = () => {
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

  const getActiveSiteKey = (): string => {
    const candidateKeys = [
      'concrete360_active_site',
      'concrete360_selected_site',
      'concrete360_current_site',
      'selected_site',
      'activeSite'
    ];

    for (const store of [localStorage, sessionStorage]) {
      for (const k of candidateKeys) {
        try {
          const raw = store.getItem(k);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw);
            const cleaned = extractCleanSiteName(
              parsed?.name || parsed?.siteName || parsed?.site_name || parsed?.id || ''
            );
            if (cleaned) return cleaned;
          } catch {
            const cleaned = extractCleanSiteName(raw);
            if (cleaned) return cleaned;
          }
        } catch {}
      }
    }
    return '';
  };

  const getPersistedWastage = (siteKey: string): number => {
    try {
      const saved = localStorage.getItem(`concrete360_wastage_percent_${siteKey}`);
      if (saved !== null && saved !== '') {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed)) return Math.max(0, parsed);
      }
      const measurementSession = localStorage.getItem('concrete360_measurement');
      if (measurementSession) {
        const parsedS = JSON.parse(measurementSession);
        if (parsedS.safetyWastagePercent !== undefined && parsedS.safetyWastagePercent !== null && parsedS.safetyWastagePercent !== '') {
          const parsed = parseFloat(parsedS.safetyWastagePercent);
          if (!isNaN(parsed)) return Math.max(0, parsed);
        }
      }
    } catch {}
    return 5;
  };

  const getSiteBulkGstPreference = (siteKey: string, list: RMCInvoice[]): boolean => {
    try {
      const saved = localStorage.getItem(`concrete360_site_bulk_gst_${siteKey}`);
      if (saved !== null) return saved === 'true';
    } catch {}
    if (list.length > 0) {
      return list.every(inv => inv.applyGst !== false);
    }
    return true;
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<RMCInvoice | null>(null);
  const [sortDirection, setSortDirection] = useState<'desc' | 'asc'>('desc');

  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [siteDetails, setSiteDetails] = useState({
    clientName: '',
    clientAddress: '',
    clientGstin: '',
    clientPhone: '',
    paymentTerms: 'Advance',
    projectSite: '',
    siteAddress: '',
    hsnCode: '38245010 (Ready-Mix Concrete)'
  });

  const [clientLocationOptions, setClientLocationOptions] = useState<string[]>([]);
  const [selectedDeliveryLocation, setSelectedDeliveryLocation] = useState<string>('');
  const [isAddingCustomLocation, setIsAddingCustomLocation] = useState<boolean>(false);
  const [customLocationDraft, setCustomLocationDraft] = useState<string>('');

  const [measurementItems, setMeasurementItems] = useState<any[]>([]);
  const [selectedWorkId, setSelectedWorkId] = useState<string>('ALL');

  const [invoices, setInvoices] = useState<RMCInvoice[]>([]);
  const [allBillsGstEnabled, setAllBillsGstEnabled] = useState<boolean>(true);
  const [materialGrades, setMaterialGrades] = useState<MaterialCategoryItem[]>([]);
  const [mixGrade, setMixGrade] = useState('M25');

  const [transitTrucks, setTransitTrucks] = useState<TransitMixerTruck[]>([]);
  const [selectedVehicleNo, setSelectedVehicleNo] = useState<string>('');
  
  const [totalReportVolume, setTotalReportVolume] = useState<number>(0);
  const [remainingVolume, setRemainingVolume] = useState<number>(0);
  const [volumeM3, setVolumeM3] = useState<string | number>(8);
  const [unitRate, setUnitRate] = useState<string | number>(4500);

  // Discount & Pumping states
  const [discountType, setDiscountType] = useState<'flat' | 'percentage'>('flat');
  const [discountValue, setDiscountValue] = useState<string | number>('');
  const [pumpType, setPumpType] = useState<'none' | 'static' | 'boom'>('none');
  const [pumpRate, setPumpRate] = useState<string | number>(10000);

  const [applyGst, setApplyGst] = useState(true);
  const [invoiceDate, setInvoiceDate] = useState<string>(new Date().toISOString().split('T')[0]);

  const readCatalogGradeList = (siteKey?: string): MaterialCategoryItem[] => {
    const storageSite = resolveSiteStorageKey(siteKey || getActiveSiteKey());
    const siteKeys = [
      `concrete360_grades_${storageSite}`,
      `concrete360_material_categories_${storageSite}`
    ];
    const fallbackKeys = [
      'concrete360_grades',
      'concrete360_material_categories',
      'pave_material_categories',
      'concrete360_mix_designs',
      'concrete360_mixes'
    ];

    const parseFromKeys = (keyList: string[]) => {
      const gradeMap = new Map<string, MaterialCategoryItem>();
      for (const k of keyList) {
        try {
          const raw = localStorage.getItem(k);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed) || parsed.length === 0) continue;

          parsed.forEach((item: any) => {
            const catStr = String(item?.category || item?.type || '').toUpperCase();
            if (catStr.includes('RAW') || catStr.includes('BRASS')) return;

            const code = extractGradeCode(item);
            if (!code) return;
            const rateVal = extractItemRate(item);
            if (!gradeMap.has(code)) {
              gradeMap.set(code, {
                ...item,
                grade: code,
                name: item?.name || code,
                rate: rateVal > 0 ? rateVal : 4500,
                ratePerM3: rateVal > 0 ? rateVal : 4500
              });
            }
          });
        } catch {}
      }
      return Array.from(gradeMap.values());
    };

    const siteGrades = parseFromKeys(siteKeys);
    if (siteGrades.length > 0) return siteGrades;

    return parseFromKeys(fallbackKeys);
  };

  const loadMaterialCategories = (siteKey?: string): MaterialCategoryItem[] => {
    const list = readCatalogGradeList(siteKey);
    setMaterialGrades(list);
    return list;
  };

  const gradeRatesByCode = useMemo(() => {
    const map: Record<string, number> = {};
    materialGrades.forEach(item => {
      const code = extractGradeCode(item);
      const r = extractItemRate(item);
      if (code && r > 0) {
        map[code] = r;
      }
    });
    return map;
  }, [materialGrades]);

  const fetchRateForGrade = (gradeStr: string, catalogList?: MaterialCategoryItem[]) => {
    const code = extractGradeCode({ grade: gradeStr }) || 'M25';
    if (catalogList && catalogList.length > 0) {
      const found = catalogList.find(m => extractGradeCode(m) === code);
      if (found) {
        const r = extractItemRate(found);
        if (r > 0) return r;
      }
    } else if (gradeRatesByCode[code] > 0) {
      return gradeRatesByCode[code];
    }
    return 4500;
  };

  const syncUnitRateFromCatalog = (targetGrade?: string) => {
    const activeSite = getActiveSiteKey() || currentSiteKey;
    const latestCatalog = loadMaterialCategories(activeSite);
    const code = extractGradeCode({ grade: targetGrade || mixGrade }) || 'M25';
    const resolvedRate = fetchRateForGrade(code, latestCatalog);
    if (resolvedRate > 0) {
      setUnitRate(resolvedRate);
    }
    return resolvedRate;
  };

  const handleSyncAllBatchRates = async () => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN or EMPLOYEE accounts can update invoice rates.');
      return;
    }

    const activeSite = getActiveSiteKey() || currentSiteKey;
    const latestCatalog = loadMaterialCategories(activeSite);
    let changedCount = 0;

    const updatedInvoices = sortInvoicesByDate(
      invoices.map(inv => {
        if (!inv.sourceBatchId && !String(inv.id || '').startsWith('INV-BATCH-')) {
          return inv;
        }
        const latestRate = fetchRateForGrade(inv.mixGrade, latestCatalog);
        if (latestRate > 0 && latestRate !== Number(inv.unitRate)) {
          changedCount += 1;
          const nextInv: RMCInvoice = {
            ...inv,
            unitRate: latestRate
          };
          nextInv.grandTotal = computeInvoiceTotalWithGst(nextInv, nextInv.applyGst !== false);
          return nextInv;
        }
        return inv;
      }),
      sortDirection
    );

    if (changedCount === 0) {
      alert('All batch-transferred invoices already use the latest catalog rates.');
      return;
    }

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_site_invoices_${currentSiteKey}`, JSON.stringify(updatedInvoices));
      } catch {}
    });
    setInvoices(updatedInvoices);

    if (supabase) {
      try {
        const rows = updatedInvoices
          .filter(inv => inv.sourceBatchId || String(inv.id || '').startsWith('INV-BATCH-'))
          .map(inv => {
            const vol = Number(inv.volumeM3) || 0;
            const rate = Number(inv.unitRate) || 0;
            const concreteSub = vol * rate;
            const discVal = Number(inv.discountValue) || 0;
            const discAmt = inv.discountType === 'percentage'
              ? (concreteSub * Math.min(Math.max(discVal, 0), 100)) / 100
              : Math.min(Math.max(discVal, 0), concreteSub);
            const pumpCharge = inv.pumpType !== 'none' ? (Number(inv.pumpRate) || 0) : 0;
            const basic = Number((concreteSub - discAmt + pumpCharge).toFixed(2));
            const cgst = inv.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
            const sgst = inv.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
            return {
              id: inv.id,
              site_name: currentSiteKey,
              invoice_no: inv.invoiceNo,
              date: inv.date,
              customer_name: inv.clientName,
              customer_gst: inv.applyGst ? inv.clientGstin : '',
              mix_grade: inv.mixGrade,
              volume_m3: inv.volumeM3,
              rate_per_m3: inv.unitRate,
              basic_amount: basic,
              cgst_amount: cgst,
              sgst_amount: sgst,
              total_tax: Number((cgst + sgst).toFixed(2)),
              total_amount: inv.grandTotal,
              vehicle_no: inv.vehicleNo,
              payment_mode: 'PENDING',
              payment_status: 'UNPAID',
              raw_data: inv,
              updated_at: new Date().toISOString()
            };
          });
        if (rows.length > 0) {
          await (supabase as any).from('invoices').upsert(rows, { onConflict: 'id' });
        }
      } catch {}
    }

    alert(`Updated rates on ${changedCount} batch-transferred invoice(s).`);
  };

  const handleMixGradeChange = (newGrade: string) => {
    const code = extractGradeCode({ grade: newGrade }) || newGrade;
    setMixGrade(code);
    syncUnitRateFromCatalog(code);
  };

  const resolveGradeFromReports = (siteKey: string, parsedM: any[]): string => {
    try {
      const explicitGrade = localStorage.getItem(`concrete360_active_mix_grade_${siteKey}`);
      if (explicitGrade && explicitGrade.trim()) {
        return extractGradeCode({ grade: explicitGrade.trim() }) || explicitGrade.trim().toUpperCase();
      }
    } catch {}

    if (Array.isArray(parsedM) && parsedM.length > 0) {
      const firstWithGrade = parsedM.find(it => it.mixGrade && String(it.mixGrade).trim().length > 0);
      if (firstWithGrade && firstWithGrade.mixGrade) {
        return extractGradeCode({ grade: firstWithGrade.mixGrade }) || String(firstWithGrade.mixGrade).trim().toUpperCase();
      }
    }

    return 'M25';
  };

  const loadTransitMixers = (siteKey: string) => {
    const possibleMixerKeys = [
      `concrete360_transit_mixers_${siteKey}`,
      'concrete360_transit_mixers',
      `concrete360_transit_mixer_fleet_${siteKey}`,
      'concrete360_transit_mixer_fleet',
      `concrete360_site_transit_mixers_${siteKey}`,
      'pave_transit_mixers',
      'concrete360_fleet_vehicles'
    ];

    let foundMixers: any[] = [];
    for (const key of possibleMixerKeys) {
      const raw = localStorage.getItem(key);
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            foundMixers = parsed;
            break;
          }
        } catch {}
      }
    }

    let parsedTrucks: TransitMixerTruck[] = [];
    if (foundMixers.length > 0) {
      parsedTrucks = foundMixers
        .map((v: any) => {
          const vNo = String(
            v.vehicleNo ||
            v.vehicleNumber ||
            v.vNo ||
            v.truckNo ||
            v.regNo ||
            v.number ||
            v.name ||
            v.id ||
            ''
          ).trim();

          const eqType = String(v.equipmentType || v.type || v.category || 'Transit Mixer').trim();
          const cap = Number(v.mixerCapacity || v.capacityM3 || v.capacity || 8);
          const statusText = String(v.status || '').toLowerCase();
          const isActive = v.isActive !== false && !statusText.includes('inactive') && !statusText.includes('breakdown');

          return {
            id: v.id ? String(v.id) : undefined,
            vehicleNo: vNo,
            equipmentType: eqType,
            capacityM3: isNaN(cap) || cap <= 0 ? 8 : cap,
            status: v.status || 'Active',
            isActive
          };
        })
        .filter(v => {
          const isMixer =
            v.equipmentType.toLowerCase().includes('mixer') ||
            v.equipmentType.toLowerCase().includes('transit') ||
            !v.equipmentType;
          return v.vehicleNo.length > 0 && isMixer && v.isActive;
        });
    }

    const finalTrucks = parsedTrucks.length > 0
      ? parsedTrucks
      : [{ vehicleNo: 'KA28AC3087', equipmentType: 'Transit Mixer', capacityM3: 8, isActive: true }];

    setTransitTrucks(finalTrucks);
    return finalTrucks;
  };

  const handleSelectDeliveryLocation = (nextLoc: string) => {
    setSelectedDeliveryLocation(nextLoc);
    setSiteDetails(prev => ({
      ...prev,
      siteAddress: nextLoc,
      clientAddress: prev.clientAddress || nextLoc
    }));
  };

  const handleConfirmAddCustomLocation = () => {
    const trimmed = customLocationDraft.trim();
    if (!trimmed) {
      setIsAddingCustomLocation(false);
      return;
    }

    const cleanSite = extractCleanSiteName(currentSiteKey);
    const updatedList = clientLocationOptions.some(
      (l) => l.toLowerCase() === trimmed.toLowerCase()
    )
      ? clientLocationOptions
      : [...clientLocationOptions, trimmed];

    setClientLocationOptions(updatedList);
    handleSelectDeliveryLocation(trimmed);
    setCustomLocationDraft('');
    setIsAddingCustomLocation(false);

    try {
      const regRaw = localStorage.getItem('concrete360_site_locations_registry');
      const regMap = regRaw ? JSON.parse(regRaw) || {} : {};
      regMap[cleanSite] = updatedList;
      localStorage.setItem('concrete360_site_locations_registry', JSON.stringify(regMap));
    } catch {}
  };

  const handleToggleAllBillsGst = async () => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN or EMPLOYEE accounts can update invoice GST.');
      return;
    }

    const nextGstState = !allBillsGstEnabled;
    setAllBillsGstEnabled(nextGstState);
    setApplyGst(nextGstState);

    try {
      localStorage.setItem(`concrete360_site_bulk_gst_${currentSiteKey}`, String(nextGstState));
    } catch {}

    const updatedInvoices = sortInvoicesByDate(
      invoices.map(inv => ({
        ...inv,
        applyGst: nextGstState,
        grandTotal: computeInvoiceTotalWithGst(inv, nextGstState)
      })),
      sortDirection
    );

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_site_invoices_${currentSiteKey}`, JSON.stringify(updatedInvoices));
      } catch {}
    });
    setInvoices(updatedInvoices);

    if (supabase && updatedInvoices.length > 0) {
      try {
        const rows = updatedInvoices.map(inv => {
          const vol = Number(inv.volumeM3) || 0;
          const rate = Number(inv.unitRate) || 0;
          const concreteSub = vol * rate;
          const discVal = Number(inv.discountValue) || 0;
          const discAmt = inv.discountType === 'percentage'
            ? (concreteSub * Math.min(Math.max(discVal, 0), 100)) / 100
            : Math.min(Math.max(discVal, 0), concreteSub);
          const pumpCharge = inv.pumpType !== 'none' ? (Number(inv.pumpRate) || 0) : 0;
          const basic = Number((concreteSub - discAmt + pumpCharge).toFixed(2));
          const cgst = nextGstState ? Number((basic * 0.09).toFixed(2)) : 0;
          const sgst = nextGstState ? Number((basic * 0.09).toFixed(2)) : 0;
          return {
            id: inv.id,
            site_name: currentSiteKey,
            invoice_no: inv.invoiceNo,
            date: inv.date,
            customer_name: inv.clientName,
            customer_gst: nextGstState ? inv.clientGstin : '',
            mix_grade: inv.mixGrade,
            volume_m3: inv.volumeM3,
            rate_per_m3: inv.unitRate,
            basic_amount: basic,
            cgst_amount: cgst,
            sgst_amount: sgst,
            total_tax: Number((cgst + sgst).toFixed(2)),
            total_amount: inv.grandTotal,
            vehicle_no: inv.vehicleNo,
            payment_mode: 'PENDING',
            payment_status: 'UNPAID',
            raw_data: inv,
            updated_at: new Date().toISOString()
          };
        });
        await (supabase as any).from('invoices').upsert(rows, { onConflict: 'id' });
      } catch {}
    }
  };

  const loadSiteData = (preserveModalInputs = false) => {
    const siteKey = getActiveSiteKey();
    setCurrentSiteKey(siteKey);
    const loadedCatalog = loadMaterialCategories(siteKey);

    try {
      let foundSite: any = null;

      const ongoingRaw = localStorage.getItem('concrete360_ongoing_sites') || localStorage.getItem('concrete360_sites');
      if (ongoingRaw) {
        try {
          const parsedList = JSON.parse(ongoingRaw);
          if (Array.isArray(parsedList) && parsedList.length > 0) {
            foundSite = parsedList.find((s: any) => extractCleanSiteName(s.name || s.siteName || s.id) === siteKey);
          }
        } catch {}
      }

      if (!foundSite) {
        const activeRaw = localStorage.getItem('concrete360_active_site');
        if (activeRaw) {
          try {
            foundSite = JSON.parse(activeRaw);
          } catch {}
        }
      }

      let registeredPhone = '';
      try {
        const regRaw = localStorage.getItem('concrete360_site_phone_registry');
        if (regRaw) {
          const regMap = JSON.parse(regRaw);
          if (regMap && regMap[siteKey]) registeredPhone = regMap[siteKey];
        }
      } catch {}

      const resolvedClient = foundSite?.clientName || foundSite?.client || siteKey;
      const resolvedLocation = foundSite?.location || foundSite?.address || 'Ainapur Site';
      const resolvedGstin = foundSite?.gstin || '';
      const resolvedPhone = foundSite?.phone || foundSite?.phoneNumber || foundSite?.contactNo || registeredPhone || '';
      const resolvedProject = foundSite?.siteName || foundSite?.name || siteKey;

      const locChoices = resolveClientLocationsForSite(siteKey, resolvedClient, resolvedLocation);
      setClientLocationOptions(locChoices);

      const activeDelivery =
        selectedDeliveryLocation &&
        locChoices.some((l) => l.toLowerCase() === selectedDeliveryLocation.toLowerCase())
          ? selectedDeliveryLocation
          : locChoices[0] || resolvedLocation;
      setSelectedDeliveryLocation(activeDelivery);

      setSiteDetails({
        clientName: resolvedClient,
        clientAddress: resolvedLocation,
        clientGstin: resolvedGstin,
        clientPhone: resolvedPhone,
        paymentTerms: foundSite?.paymentTerms || 'Advance',
        projectSite: resolvedProject,
        siteAddress: activeDelivery,
        hsnCode: foundSite?.hsnCode || '38245010 (Ready-Mix Concrete)'
      });

      const loadedTrucks = loadTransitMixers(siteKey);

      const savedInvoices = localStorage.getItem(`concrete360_site_invoices_${siteKey}`);
      let existingInvoices: RMCInvoice[] = [];
      if (savedInvoices) {
        const parsedI = JSON.parse(savedInvoices);
        if (Array.isArray(parsedI)) {
          const sortedI = sortInvoicesByDate(parsedI, sortDirection);
          existingInvoices = sortedI;
          setInvoices(sortedI);
        } else {
          setInvoices([]);
        }
      } else {
        setInvoices([]);
      }

      const bulkGst = getSiteBulkGstPreference(siteKey, existingInvoices);
      setAllBillsGstEnabled(bulkGst);

      const measurementsRaw = localStorage.getItem(`concrete360_advanced_measurements_${siteKey}`);
      let parsedM: any[] = [];
      if (measurementsRaw) {
        try {
          const arr = JSON.parse(measurementsRaw);
          if (Array.isArray(arr)) parsedM = arr;
        } catch {}
      }

      setMeasurementItems(parsedM);

      const netTotalVol = parsedM.reduce((sum: number, it: any) => sum + (Number(it.volumeM3) || 0), 0);
      const wastage = getPersistedWastage(siteKey);
      const grossTotalVol = netTotalVol * (1 + wastage / 100);
      setTotalReportVolume(Number(grossTotalVol.toFixed(2)));

      const alreadyInvoiced = existingInvoices.reduce((sum: number, inv: any) => sum + (Number(inv.volumeM3) || 0), 0);
      let rem = Math.max(0, grossTotalVol - alreadyInvoiced);
      rem = Number(rem.toFixed(2));
      setRemainingVolume(rem);

      if (selectedWorkId !== 'ALL') {
        const selItem = parsedM.find(it => it.id === selectedWorkId);
        if (selItem) {
          const selGross = (Number(selItem.volumeM3) || 0) * (1 + wastage / 100);
          const workAlreadyInvoiced = existingInvoices
            .filter(inv => inv.workElementId === selectedWorkId)
            .reduce((sum, inv) => sum + (Number(inv.volumeM3) || 0), 0);
          rem = Number(Math.max(0, selGross - workAlreadyInvoiced).toFixed(2));
          setRemainingVolume(rem);
        }
      }

      if (!preserveModalInputs && !isModalOpen) {
        const reportGrade = resolveGradeFromReports(siteKey, parsedM);
        setMixGrade(reportGrade);
        setUnitRate(fetchRateForGrade(reportGrade, loadedCatalog));
        setApplyGst(bulkGst);

        let activeVNo = selectedVehicleNo;
        if (!activeVNo || !loadedTrucks.some(t => t.vehicleNo === activeVNo)) {
          activeVNo = loadedTrucks[0]?.vehicleNo || 'KA28AC3087';
          setSelectedVehicleNo(activeVNo);
        }

        const activeMixer = loadedTrucks.find(t => t.vehicleNo === activeVNo) || loadedTrucks[0];
        const mixerCapacity = activeMixer?.capacityM3 || 8;
        const defaultVol = rem > 0 && rem < mixerCapacity ? rem : mixerCapacity;
        setVolumeM3(defaultVol);
        setDiscountType('flat');
        setDiscountValue('');
        setPumpType('none');
        setPumpRate(10000);
      } else {
        const activeCode = extractGradeCode({ grade: mixGrade }) || mixGrade || 'M25';
        const latestRate = fetchRateForGrade(activeCode, loadedCatalog);
        if (latestRate > 0) {
          setUnitRate(latestRate);
        }
      }
    } catch {}
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    loadSiteData(false);
  }, []);

  useEffect(() => {
    loadSiteData(isModalOpen);

    const handleCatalogUpdate = () => {
      const activeSite = getActiveSiteKey() || currentSiteKey;
      const latestCatalog = loadMaterialCategories(activeSite);
      const code = extractGradeCode({ grade: mixGrade }) || 'M25';
      const updatedRate = fetchRateForGrade(code, latestCatalog);
      if (updatedRate > 0) {
        setUnitRate(updatedRate);
      }
    };

    const handleSync = () => {
      loadSiteData(isModalOpen);
    };

    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_transit_mixer_updated', handleSync);
    window.addEventListener('concrete360_fleet_updated', handleSync);
    window.addEventListener('concrete360_mix_designs_updated', handleCatalogUpdate);
    window.addEventListener('concrete360_measurement_updated', handleSync);
    window.addEventListener('concrete360_material_categories_updated', handleCatalogUpdate);
    window.addEventListener('storage', handleCatalogUpdate);
    window.addEventListener('focus', handleCatalogUpdate);
    
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_transit_mixer_updated', handleSync);
      window.removeEventListener('concrete360_fleet_updated', handleSync);
      window.removeEventListener('concrete360_mix_designs_updated', handleCatalogUpdate);
      window.removeEventListener('concrete360_measurement_updated', handleSync);
      window.removeEventListener('concrete360_material_categories_updated', handleCatalogUpdate);
      window.removeEventListener('storage', handleCatalogUpdate);
      window.removeEventListener('focus', handleCatalogUpdate);
    };
  }, [selectedWorkId, isModalOpen, sortDirection, mixGrade, currentSiteKey]);

  useEffect(() => {
    if (isModalOpen) {
      syncUnitRateFromCatalog(mixGrade);
    }
  }, [isModalOpen]);

  const filteredInvoices = useMemo(() => {
    const fromMs = fromDate ? parseComparableDate(fromDate) : 0;
    const toMs = toDate ? parseComparableDate(toDate) : 0;

    const matching = invoices.filter(inv => {
      const invMs = parseComparableDate(inv.date);
      if (fromMs && invMs && invMs < fromMs) return false;
      if (toMs && invMs && invMs > toMs) return false;
      return true;
    });
    return sortInvoicesByDate(matching, sortDirection);
  }, [invoices, fromDate, toDate, sortDirection]);

  const handleVehicleChange = (vNo: string) => {
    setSelectedVehicleNo(vNo);
  };

  const handleWorkElementChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const wId = e.target.value;
    setSelectedWorkId(wId);
    const wastage = getPersistedWastage(currentSiteKey);
    const latestCatalog = loadMaterialCategories(currentSiteKey);

    if (wId === 'ALL') {
      const reportGrade = resolveGradeFromReports(currentSiteKey, measurementItems);
      setMixGrade(reportGrade);
      setUnitRate(fetchRateForGrade(reportGrade, latestCatalog));
      loadSiteData(true);
    } else {
      const item = measurementItems.find(it => it.id === wId);
      if (item) {
        const grossVol = (Number(item.volumeM3) || 0) * (1 + wastage / 100);
        const alreadyInvoiced = invoices
          .filter(inv => inv.workElementId === wId)
          .reduce((sum, inv) => sum + (Number(inv.volumeM3) || 0), 0);
        const rem = Number(Math.max(0, grossVol - alreadyInvoiced).toFixed(2));
        setRemainingVolume(rem);

        if (item.mixGrade) {
          const gradeCode = extractGradeCode({ grade: item.mixGrade }) || item.mixGrade;
          setMixGrade(gradeCode);
          setUnitRate(fetchRateForGrade(gradeCode, latestCatalog));
        }
      }
    }
  };

  const numVolume = Number(volumeM3) || 0;
  const numRate = Number(unitRate) || 0;
  const concreteSubtotal = numVolume * numRate;

  // Discount Calculation
  const numDiscountVal = Number(discountValue) || 0;
  const discountAmount = discountType === 'percentage'
    ? (concreteSubtotal * Math.min(Math.max(numDiscountVal, 0), 100)) / 100
    : Math.min(Math.max(numDiscountVal, 0), concreteSubtotal);

  const discountedConcreteTotal = concreteSubtotal - discountAmount;

  // Pumping Charges Calculation
  const activePumpCharge = pumpType !== 'none' ? (Number(pumpRate) || 0) : 0;

  // Taxable Subtotal (Discounted Concrete + Pumping)
  const taxableSubtotal = discountedConcreteTotal + activePumpCharge;

  // 18% GST on Taxable Subtotal
  const gstAmount = applyGst ? taxableSubtotal * 0.18 : 0;
  const grandTotal = taxableSubtotal + gstAmount;

  const currentMixerCapacity = useMemo(() => {
    const found = transitTrucks.find(t => t.vehicleNo === selectedVehicleNo);
    return found?.capacityM3 || 8;
  }, [transitTrucks, selectedVehicleNo]);

  const handleOpenAddModal = () => {
    if (!canCreate) {
      alert('Read-Only mode: Data entry is restricted.');
      return;
    }
    const activeSite = getActiveSiteKey() || currentSiteKey;
    loadSiteData(false);
    const latestCatalog = loadMaterialCategories(activeSite);
    setEditingInvoiceId(null);
    setIsAddingCustomLocation(false);
    setCustomLocationDraft('');

    const refreshedLocs = resolveClientLocationsForSite(
      activeSite,
      siteDetails.clientName || activeSite,
      siteDetails.siteAddress
    );
    setClientLocationOptions(refreshedLocs);
    if (refreshedLocs.length > 0 && !refreshedLocs.includes(selectedDeliveryLocation)) {
      setSelectedDeliveryLocation(refreshedLocs[0]);
    }

    const resolvedReportGrade = resolveGradeFromReports(activeSite, measurementItems);
    setMixGrade(resolvedReportGrade);
    setUnitRate(fetchRateForGrade(resolvedReportGrade, latestCatalog));

    if (transitTrucks.length > 0) {
      const firstTruck = transitTrucks[0];
      setSelectedVehicleNo(firstTruck.vehicleNo);
      const cap = firstTruck.capacityM3 || 8;
      const initialVol = remainingVolume > 0 && remainingVolume < cap ? remainingVolume : cap;
      setVolumeM3(initialVol);
    }
    setDiscountType('flat');
    setDiscountValue('');
    setPumpType('none');
    setPumpRate(10000);
    setApplyGst(allBillsGstEnabled);
    setInvoiceDate(new Date().toISOString().split('T')[0]);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (inv: RMCInvoice) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit invoices.');
      return;
    }
    const activeSite = getActiveSiteKey() || currentSiteKey;
    setEditingInvoiceId(inv.id);
    setIsAddingCustomLocation(false);
    setCustomLocationDraft('');

    const code = extractGradeCode({ grade: inv.mixGrade }) || inv.mixGrade;
    setMixGrade(code);

    const invLoc = inv.siteLocation || inv.siteAddress || siteDetails.siteAddress;
    const refreshedLocs = resolveClientLocationsForSite(
      activeSite,
      inv.clientName || siteDetails.clientName,
      invLoc
    );
    setClientLocationOptions(refreshedLocs);
    if (invLoc) {
      setSelectedDeliveryLocation(invLoc);
    } else if (refreshedLocs.length > 0) {
      setSelectedDeliveryLocation(refreshedLocs[0]);
    }
    
    const existingVNo = inv.vehicleNo || (transitTrucks[0]?.vehicleNo ?? 'KA28AC3087');
    if (existingVNo && !transitTrucks.some(t => t.vehicleNo === existingVNo)) {
      setTransitTrucks(prev => [{ vehicleNo: existingVNo, capacityM3: inv.volumeM3 }, ...prev]);
    }
    setSelectedVehicleNo(existingVNo);
    setVolumeM3(inv.volumeM3);
    setUnitRate(inv.unitRate);
    setDiscountType(inv.discountType || 'flat');
    setDiscountValue(inv.discountValue ?? '');
    setPumpType(inv.pumpType || 'none');
    setPumpRate(inv.pumpRate || 10000);
    setApplyGst(inv.applyGst ?? true);
    setInvoiceDate(inv.date || new Date().toISOString().split('T')[0]);

    if (inv.workElementId) {
      setSelectedWorkId(inv.workElementId);
      const item = measurementItems.find(it => it.id === inv.workElementId);
      if (item) {
        const wastage = getPersistedWastage(currentSiteKey);
        const grossVol = (Number(item.volumeM3) || 0) * (1 + wastage / 100);
        const otherInvoices = invoices.filter(i => i.workElementId === inv.workElementId && i.id !== inv.id);
        const alreadyInvoiced = otherInvoices.reduce((sum, i) => sum + (Number(i.volumeM3) || 0), 0);
        setRemainingVolume(Number(Math.max(0, grossVol - alreadyInvoiced).toFixed(2)));
      }
    } else {
      setSelectedWorkId('ALL');
    }
    setIsModalOpen(true);
  };

  const getCompanyProfileForPrint = async (): Promise<Record<string, any>> => {
    let compProfile: Record<string, any> = {
      name: 'BILGI BUILDCON RMC',
      unitSubtitle: 'Unit of M/S MOHAMMED JAFAR BASHEER AHMED BILGI',
      plantMake: 'CONMAT BATCHING PLANT (0.75 m³)',
      gstin: '29ABWFM2721J1ZA',
      address: 'SY NO 118/13 AINAPUR GRAM BURNAPUR ROAD, VIJAYAPURA-586104',
      division: 'Commercial Ready-Mix Concrete Batching & Supply Division',
      phonePrimary: '9931175133',
      phoneSecondary: '9591055133',
      bankName: 'KOTAK MAHINDRA BANK',
      accountName: 'M/s MOHAMMED JAFAR BASHEER AHMED BILGI',
      accountNo: '9449817122',
      ifscSwift: 'KKBK0008324',
      branch: 'KOTAK MAHINDRA BANK LTD GROUND FLOOR, JALNAGAR, VIJAYAPURA-586101',
      nonGstBankName: '',
      nonGstAccountName: '',
      nonGstAccountNo: '',
      nonGstIfscSwift: '',
      nonGstBranch: ''
    };

    try {
      const savedProf = localStorage.getItem('concrete360_company_profile');
      const savedNonGstRaw = localStorage.getItem('concrete360_non_gst_bank');
      const parsedNonGst = savedNonGstRaw ? JSON.parse(savedNonGstRaw) : {};

      if (savedProf) {
        const parsedP = JSON.parse(savedProf);
        compProfile = {
          ...compProfile,
          ...parsedP,
          unitSubtitle: parsedP.unitSubtitle || 'Unit of M/S MOHAMMED JAFAR BASHEER AHMED BILGI',
          phonePrimary: parsedP.phonePrimary ?? parsedP.phone_primary ?? '9931175133',
          phoneSecondary: parsedP.phoneSecondary ?? parsedP.phone_secondary ?? '9591055133',
          nonGstBankName: parsedP.nonGstBankName ?? parsedP.non_gst_bank_name ?? parsedNonGst.nonGstBankName ?? '',
          nonGstAccountName: parsedP.nonGstAccountName ?? parsedP.non_gst_account_name ?? parsedNonGst.nonGstAccountName ?? '',
          nonGstAccountNo: parsedP.nonGstAccountNo ?? parsedP.non_gst_account_no ?? parsedNonGst.nonGstAccountNo ?? '',
          nonGstIfscSwift: parsedP.nonGstIfscSwift ?? parsedP.non_gst_ifsc_swift ?? parsedNonGst.nonGstIfscSwift ?? '',
          nonGstBranch: parsedP.nonGstBranch ?? parsedP.non_gst_branch ?? parsedNonGst.nonGstBranch ?? ''
        };
      }

      if (!compProfile.phonePrimary && supabase) {
        const { data } = await (supabase as any)
          .from('company_profile')
          .select('*')
          .eq('id', 'primary_company')
          .maybeSingle();

        if (data) {
          compProfile = {
            ...compProfile,
            name: data.name || compProfile.name,
            gstin: data.gstin || compProfile.gstin,
            address: data.address || compProfile.address,
            division: data.division || compProfile.division,
            phonePrimary: data.phone_primary || '9931175133',
            phoneSecondary: data.phone_secondary || '9591055133',
            bankName: data.bank_name || compProfile.bankName,
            accountName: data.account_name || compProfile.accountName,
            accountNo: data.account_no || compProfile.accountNo,
            ifscSwift: data.ifsc_swift || compProfile.ifscSwift,
            branch: data.branch || compProfile.branch,
            nonGstBankName: data.non_gst_bank_name ?? compProfile.nonGstBankName,
            nonGstAccountName: data.non_gst_account_name ?? compProfile.nonGstAccountName,
            nonGstAccountNo: data.non_gst_account_no ?? compProfile.nonGstAccountNo,
            nonGstIfscSwift: data.non_gst_ifsc_swift ?? compProfile.nonGstIfscSwift,
            nonGstBranch: data.non_gst_branch ?? compProfile.nonGstBranch
          };
          localStorage.setItem('concrete360_company_profile', JSON.stringify(compProfile));
        }
      }
    } catch {}

    return compProfile;
  };

  const buildInvoicePageHtml = (
    inv: RMCInvoice,
    compProfile: Record<string, any>,
    isLastPage: boolean
  ): string => {
    const companyContactNumbers = [compProfile.phonePrimary, compProfile.phoneSecondary]
      .map(n => String(n || '').trim())
      .filter(Boolean)
      .join(' / ');

    const concreteSub = inv.volumeM3 * inv.unitRate;
    const invDiscVal = Number(inv.discountValue) || 0;
    const invDiscAmount = inv.discountType === 'percentage'
      ? (concreteSub * invDiscVal) / 100
      : invDiscVal;
    const discConcreteTotal = concreteSub - invDiscAmount;
    const invPumpCharge = inv.pumpType !== 'none' ? (Number(inv.pumpRate) || 0) : 0;
    const taxableVal = discConcreteTotal + invPumpCharge;

    const isGstActive = inv.applyGst ?? true;
    const cgst = isGstActive ? taxableVal * 0.09 : 0;
    const sgst = isGstActive ? taxableVal * 0.09 : 0;
    const calculatedGrandTotal = taxableVal + cgst + sgst;

    const activeBank = isGstActive
      ? {
          title: 'COMPANY REMITTANCE BANK ACCOUNT:',
          bankName: compProfile.bankName,
          accountName: compProfile.accountName,
          accountNo: compProfile.accountNo,
          ifscSwift: compProfile.ifscSwift,
          branch: compProfile.branch
        }
      : {
          title: 'NON-GST REMITTANCE BANK ACCOUNT:',
          bankName: compProfile.nonGstBankName,
          accountName: compProfile.nonGstAccountName,
          accountNo: compProfile.nonGstAccountNo,
          ifscSwift: compProfile.nonGstIfscSwift,
          branch: compProfile.nonGstBranch
        };

    const hasRemittanceBank = Boolean(
      activeBank.bankName || activeBank.accountName || activeBank.accountNo || activeBank.ifscSwift || activeBank.branch
    );

    let linkedReport = null;
    if (inv.workElementId && measurementItems.length > 0) {
      linkedReport = measurementItems.find(it => it.id === inv.workElementId);
    }

    const formattedPrintDate = formatDateDDMMYYYY(inv.date);

    let dynamicPhone = inv.clientPhone || siteDetails.clientPhone || '';
    if (!dynamicPhone) {
      try {
        const phoneReg = localStorage.getItem('concrete360_site_phone_registry');
        if (phoneReg) {
          const map = JSON.parse(phoneReg);
          dynamicPhone = map[currentSiteKey] || '';
        }
      } catch {}
    }

    const headerGstinAndContact = [
      isGstActive ? `Company GSTIN: <strong>${compProfile.gstin}</strong>` : '',
      companyContactNumbers ? `Contact: <strong>${companyContactNumbers}</strong>` : ''
    ].filter(Boolean).join('  |  ');

    return `
      <div class="invoice-page ${isLastPage ? 'last-page' : ''}">
        <div class="top-header">
          <div class="brand">
            <h1>${compProfile.name}</h1>
            ${isGstActive && compProfile.unitSubtitle ? `<div class="unit-subtitle">${compProfile.unitSubtitle}</div>` : ''}
            <p>${compProfile.division} • ${compProfile.plantMake}<br/>
            Corporate Office: ${compProfile.address}${headerGstinAndContact ? `<br/>${headerGstinAndContact}` : ''}</p>
          </div>
          <div class="invoice-meta">
            <div style="font-size: 10px; color: #334155;">
              Invoice No: <strong>${inv.invoiceNo}</strong><br/>
              Invoice Date: <strong>${formattedPrintDate}</strong><br/>
              ${linkedReport ? `Linked Report ID: <strong>${linkedReport.id}</strong>` : ''}
            </div>
          </div>
        </div>

        <div class="parties">
          <div class="party-box">
            <div class="party-title">Billed To (Buyer Details):</div>
            <div><strong>${inv.clientName}</strong></div>
            <div>${inv.clientAddress}</div>
            ${isGstActive ? `<div>GSTIN / Tax ID: ${inv.clientGstin || '29UNREGISTERED'}</div>` : ''}
            ${dynamicPhone ? `<div>Phone No: <strong>${dynamicPhone}</strong></div>` : ''}
          </div>
          <div class="party-box">
            <div class="party-title">Delivery / Site Dispatch Destination:</div>
            <div><strong>Project:</strong> ${inv.projectSite}</div>
            <div><strong>Site Location / Address:</strong> ${inv.siteLocation || inv.siteAddress}</div>
            <div><strong>HSN/SAC Code:</strong> ${inv.hsnCode}</div>
            <div><strong>Transit Mixer Billed:</strong> 1 Load (${inv.volumeM3} m³ total) [V.No: ${inv.vehicleNo}]</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 5%;">#</th>
              <th style="width: 45%;">Description of Goods / Services</th>
              <th style="width: 15%;">HSN/SAC</th>
              <th style="width: 10%;">Qty</th>
              <th style="width: 12%;">Unit Rate (₹)</th>
              <th style="width: 13%;" class="text-right">Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
              <td>
                <strong>Ready-Mix Concrete: ${inv.mixGrade} Grade</strong><br/>
                <span style="font-size:10px; font-weight:bold; color:#0f172a;">Vehicle No (Transit Mixer): ${inv.vehicleNo || 'N/A'}</span><br/>
                <span style="font-size:9px; color:#555;">Automated CONMAT plant batch delivery</span>
              </td>
              <td>38245010</td>
              <td>${inv.volumeM3.toFixed(2)} m³</td>
              <td>₹${inv.unitRate.toLocaleString('en-IN')}</td>
              <td class="text-right">₹${Math.round(concreteSub).toLocaleString('en-IN')}</td>
            </tr>
            ${invDiscAmount > 0 ? `
              <tr>
                <td>-</td>
                <td><strong>Discount Applied</strong> (${inv.discountType === 'percentage' ? `${inv.discountValue}%` : 'Flat ₹'})</td>
                <td>-</td>
                <td>1</td>
                <td>-</td>
                <td class="text-right" style="color: #16a34a;">-₹${Math.round(invDiscAmount).toLocaleString('en-IN')}</td>
              </tr>
            ` : ''}
            ${inv.pumpType !== 'none' ? `
              <tr>
                <td>2</td>
                <td><strong>${inv.pumpType === 'static' ? 'Static Concrete Pump Charges' : 'Boom Concrete Pump Charges'}</strong></td>
                <td>9954</td>
                <td>1 Service</td>
                <td>₹${inv.pumpRate.toLocaleString('en-IN')}</td>
                <td class="text-right">₹${Math.round(invPumpCharge).toLocaleString('en-IN')}</td>
              </tr>
            ` : ''}
          </tbody>
        </table>

        <div class="summary-section" style="justify-content: ${hasRemittanceBank ? 'space-between' : 'flex-end'};">
          ${hasRemittanceBank ? `
            <div class="bank-box">
              <strong>${activeBank.title}</strong><br/>
              ${activeBank.bankName ? `Bank Name: ${activeBank.bankName}<br/>` : ''}
              ${activeBank.accountName ? `Account Name: ${activeBank.accountName}<br/>` : ''}
              ${activeBank.accountNo ? `Account Number: ${activeBank.accountNo}<br/>` : ''}
              ${(activeBank.ifscSwift || activeBank.branch) ? `${activeBank.ifscSwift ? `IFSC / Swift: ${activeBank.ifscSwift}` : ''}${(activeBank.ifscSwift && activeBank.branch) ? ' | ' : ''}${activeBank.branch ? `Branch: ${activeBank.branch}` : ''}` : ''}
            </div>
          ` : ''}
          <div class="totals-box">
            <div class="totals-row"><span>Taxable Subtotal:</span><span>₹${Math.round(taxableVal).toLocaleString('en-IN')}</span></div>
            ${isGstActive ? `
              <div class="totals-row"><span>CGST (9%):</span><span>₹${Math.round(cgst).toLocaleString('en-IN')}</span></div>
              <div class="totals-row"><span>SGST / UTGST (9%):</span><span>₹${Math.round(sgst).toLocaleString('en-IN')}</span></div>
            ` : ''}
            <div class="totals-row" style="font-weight: bold; background: #f1f5f9; color: #0f172a; font-size: 11px;"><span>PAYABLE AMOUNT:</span><span>₹${Math.round(calculatedGrandTotal).toLocaleString('en-IN')}</span></div>
          </div>
        </div>

        <div class="signatures">
          <div class="sig-line">Customer / Receiver Signature & Stamp</div>
          <div class="sig-line" style="visibility: hidden;"></div>
        </div>
      </div>
    `;
  };

  const renderInvoicesPrintWindow = (
    listToPrint: RMCInvoice[],
    compProfile: Record<string, any>,
    docTitle: string
  ) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const pagesHtml = listToPrint
      .map((inv, idx) => buildInvoicePageHtml(inv, compProfile, idx === listToPrint.length - 1))
      .join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>${docTitle}</title>
          <style>
            @page {
              size: A4;
              margin: 0mm;
            }
            * { box-sizing: border-box; }
            body { font-family: Helvetica, Arial, sans-serif; color: #111; font-size: 11px; line-height: 1.4; margin: 0; padding: 0; }
            .invoice-page { padding: 20mm; page-break-after: always; break-after: page; }
            .invoice-page.last-page { page-break-after: auto; break-after: auto; }
            .top-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #f97316; padding-bottom: 12px; margin-bottom: 12px; }
            .brand h1 { font-size: 20px; font-weight: 900; color: #0f172a; margin: 0; }
            .brand h1 span { color: #f97316; }
            .brand .unit-subtitle { font-size: 10.5px; font-weight: 500; color: #1e293b; margin: 2px 0 3px 0; }
            .brand p { font-size: 9px; color: #475569; margin: 2px 0 0 0; }
            .invoice-meta { text-align: right; }
            .parties { display: flex; justify-content: space-between; border: 1px solid #cbd5e1; margin-bottom: 12px; background: #f8fafc; }
            .party-box { width: 50%; padding: 10px; }
            .party-box:first-child { border-right: 1px solid #cbd5e1; }
            .party-title { font-weight: bold; font-size: 10px; color: #0f172a; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
            th { background: #0f172a; color: #ffffff; font-size: 9px; font-weight: bold; text-transform: uppercase; padding: 6px 8px; text-align: left; border: 1px solid #0f172a; }
            td { padding: 6px 8px; border: 1px solid #cbd5e1; font-size: 10px; }
            .text-right { text-align: right; }
            .summary-section { display: flex; justify-content: space-between; margin-bottom: 25px; }
            .bank-box { width: 55%; border: 1px solid #cbd5e1; padding: 8px; background: #f8fafc; font-size: 9px; }
            .totals-box { width: 42%; border: 1px solid #cbd5e1; }
            .totals-row { display: flex; justify-content: space-between; padding: 5px 8px; border-bottom: 1px solid #cbd5e1; font-size: 10px; }
            .totals-row:last-child { border-bottom: none; font-weight: bold; background: #f1f5f9; font-size: 11px; color: #0f172a; }
            .signatures { display: flex; justify-content: space-between; margin-top: 40px; font-size: 9px; }
            .sig-line { width: 160px; border-top: 1px dashed #64748b; text-align: center; padding-top: 4px; }
          </style>
        </head>
        <body>
          ${pagesHtml}
          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handlePrintInvoice = async (inv: RMCInvoice) => {
    if (!canPrint) {
      alert('Permission Denied: Read-Only accounts cannot print invoice documents.');
      return;
    }
    const compProfile = await getCompanyProfileForPrint();
    renderInvoicesPrintWindow([inv], compProfile, `RMC Tax Invoice - ${inv.invoiceNo}`);
  };

  const handlePrintAllInvoices = async () => {
    if (!canPrint) {
      alert('Permission Denied: Read-Only accounts cannot print invoice documents.');
      return;
    }
    if (filteredInvoices.length === 0) return;
    const compProfile = await getCompanyProfileForPrint();
    renderInvoicesPrintWindow(
      filteredInvoices,
      compProfile,
      `RMC Tax Invoices (${currentSiteKey}) - ${filteredInvoices.length} Bills`
    );
  };

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) {
      alert('Read-Only mode: Data entry is restricted.');
      return;
    }

    const resolvedPhone = siteDetails.clientPhone;
    const finalVolume = Number(volumeM3) || 0;
    const finalRate = Number(unitRate) || 0;
    const finalVehicle = selectedVehicleNo || (transitTrucks[0]?.vehicleNo ?? 'N/A');
    const resolvedDelivery =
      selectedDeliveryLocation.trim() || siteDetails.siteAddress || 'Ainapur Site';

    if (editingInvoiceId) {
      if (!canEditOrDelete) {
        alert('Permission Denied: Only ADMIN accounts can modify records.');
        return;
      }
      const oldInv = invoices.find(i => i.id === editingInvoiceId);
      const oldVol = oldInv ? oldInv.volumeM3 : 0;
      const volDiff = finalVolume - oldVol;

      const updatedInvoices = sortInvoicesByDate(
        invoices.map(i => i.id === editingInvoiceId ? {
          ...i,
          clientName: siteDetails.clientName || i.clientName,
          clientAddress: siteDetails.clientAddress || i.clientAddress,
          clientGstin: siteDetails.clientGstin || i.clientGstin,
          clientPhone: resolvedPhone || i.clientPhone || '',
          paymentTerms: siteDetails.paymentTerms || i.paymentTerms,
          projectSite: siteDetails.projectSite || i.projectSite,
          siteAddress: resolvedDelivery,
          siteLocation: resolvedDelivery,
          hsnCode: siteDetails.hsnCode || i.hsnCode,
          mixGrade,
          vehicleNo: finalVehicle,
          volumeM3: finalVolume,
          unitRate: finalRate,
          discountType,
          discountValue: Number(discountValue) || 0,
          pumpType,
          pumpRate: Number(pumpRate) || 0,
          applyGst,
          grandTotal: Math.round(grandTotal),
          date: invoiceDate,
          workElementId: selectedWorkId
        } : i),
        sortDirection
      );

      cloudStorage.runWithoutCloudQueue(() => {
        try {
          localStorage.setItem(`concrete360_site_invoices_${currentSiteKey}`, JSON.stringify(updatedInvoices));
        } catch {}
      });
      setInvoices(updatedInvoices);
      setRemainingVolume(prev => Number(Math.max(0, prev - volDiff).toFixed(2)));

      if (supabase) {
        const targetInv = updatedInvoices.find(i => i.id === editingInvoiceId);
        if (targetInv) {
          const basic = Number((taxableSubtotal).toFixed(2));
          const cgst = targetInv.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
          const sgst = targetInv.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
          const totalTax = cgst + sgst;
          await (supabase as any).from('invoices').upsert({
            id: targetInv.id,
            site_name: currentSiteKey,
            invoice_no: targetInv.invoiceNo,
            date: targetInv.date,
            customer_name: targetInv.clientName,
            customer_gst: targetInv.applyGst ? targetInv.clientGstin : '',
            mix_grade: targetInv.mixGrade,
            volume_m3: targetInv.volumeM3,
            rate_per_m3: targetInv.unitRate,
            basic_amount: basic,
            cgst_amount: cgst,
            sgst_amount: sgst,
            total_tax: totalTax,
            total_amount: targetInv.grandTotal,
            vehicle_no: targetInv.vehicleNo,
            payment_mode: 'PENDING',
            payment_status: 'UNPAID',
            raw_data: targetInv,
            updated_at: new Date().toISOString()
          }, { onConflict: 'id' });
          await cloudStorage.pullFromCloud();
        }
      }
    } else {
      const newInvoice: RMCInvoice = {
        id: `INV-${Date.now()}`,
        invoiceNo: `INV-2026-${Math.floor(100 + Math.random() * 900)}`,
        clientName: siteDetails.clientName || currentSiteKey,
        clientAddress: siteDetails.clientAddress || 'Ainapur Site',
        clientGstin: siteDetails.clientGstin || '',
        clientPhone: resolvedPhone,
        paymentTerms: siteDetails.paymentTerms,
        projectSite: siteDetails.projectSite || currentSiteKey,
        siteAddress: resolvedDelivery,
        siteLocation: resolvedDelivery,
        hsnCode: siteDetails.hsnCode,
        mixGrade,
        vehicleNo: finalVehicle,
        volumeM3: finalVolume,
        unitRate: finalRate,
        discountType,
        discountValue: Number(discountValue) || 0,
        pumpType,
        pumpRate: Number(pumpRate) || 0,
        applyGst,
        grandTotal: Math.round(grandTotal),
        date: invoiceDate,
        workElementId: selectedWorkId
      };

      const updatedInvoices = sortInvoicesByDate([newInvoice, ...invoices], sortDirection);
      cloudStorage.runWithoutCloudQueue(() => {
        try {
          localStorage.setItem(`concrete360_site_invoices_${currentSiteKey}`, JSON.stringify(updatedInvoices));
        } catch {}
      });
      setInvoices(updatedInvoices);
      setRemainingVolume(prev => Number(Math.max(0, prev - finalVolume).toFixed(2)));

      if (supabase) {
        const basic = Number((taxableSubtotal).toFixed(2));
        const cgst = newInvoice.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
        const sgst = newInvoice.applyGst ? Number((basic * 0.09).toFixed(2)) : 0;
        const totalTax = cgst + sgst;
        await (supabase as any).from('invoices').upsert({
          id: newInvoice.id,
          site_name: currentSiteKey,
          invoice_no: newInvoice.invoiceNo,
          date: newInvoice.date,
          customer_name: newInvoice.clientName,
          customer_gst: newInvoice.applyGst ? newInvoice.clientGstin : '',
          mix_grade: newInvoice.mixGrade,
          volume_m3: newInvoice.volumeM3,
          rate_per_m3: newInvoice.unitRate,
          basic_amount: basic,
          cgst_amount: cgst,
          sgst_amount: sgst,
          total_tax: totalTax,
          total_amount: newInvoice.grandTotal,
          vehicle_no: newInvoice.vehicleNo,
          payment_mode: 'PENDING',
          payment_status: 'UNPAID',
          raw_data: newInvoice,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
        await cloudStorage.pullFromCloud();
      }
    }

    setIsModalOpen(false);
    setEditingInvoiceId(null);
  };

  const confirmDeleteExecution = async () => {
    if (!invoiceToDelete) return;

    const targetId = invoiceToDelete.id;
    const deletedVol = invoiceToDelete.volumeM3;
    const linkedBatchId = invoiceToDelete.sourceBatchId;
    const updated = sortInvoicesByDate(
      invoices.filter(i => i.id !== targetId),
      sortDirection
    );

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_site_invoices_${currentSiteKey}`, JSON.stringify(updated));
        if (linkedBatchId) {
          const movedRaw = localStorage.getItem(`concrete360_moved_batch_bills_${currentSiteKey}`);
          if (movedRaw) {
            const movedList: string[] = JSON.parse(movedRaw) || [];
            localStorage.setItem(
              `concrete360_moved_batch_bills_${currentSiteKey}`,
              JSON.stringify(movedList.filter(id => String(id) !== String(linkedBatchId)))
            );
          }
        }
      } catch {}
    });

    setInvoices(updated);
    setRemainingVolume(prev => Number((prev + deletedVol).toFixed(2)));
    setInvoiceToDelete(null);

    if (supabase) {
      await (supabase as any).from('invoices').delete().eq('id', targetId);
      await cloudStorage.pullFromCloud();
    }
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Header & Generate Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-blue-400 bg-blue-500/10 border border-blue-500/30 px-2.5 py-0.5 rounded-full">
            BILLING & INVOICING ({currentSiteKey}) [Client: {siteDetails.clientName}]
          </span>
          <h2 className="text-xl font-black text-white mt-1">Customer RMC Tax Invoices</h2>
          <div className="flex flex-wrap items-center gap-3 mt-1 font-mono text-xs text-slate-400">
            {siteDetails.clientPhone && (
              <span className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-emerald-400" />
                <span>Contact: <strong className="text-emerald-300">{siteDetails.clientPhone}</strong></span>
              </span>
            )}
            {clientLocationOptions.length > 0 && (
              <span className="inline-flex items-center gap-1.5 bg-[#0b1322] border border-cyan-500/40 px-2.5 py-1 rounded-xl">
                <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-[10px] uppercase font-bold text-slate-400">Location:</span>
                <select
                  value={selectedDeliveryLocation}
                  onChange={(e) => handleSelectDeliveryLocation(e.target.value)}
                  aria-label="Change client site location"
                  className="bg-transparent text-cyan-200 font-bold outline-none cursor-pointer text-xs"
                >
                  {clientLocationOptions.map((loc) => (
                    <option key={loc} value={loc} className="bg-[#0b1322] text-white">
                      {loc}
                    </option>
                  ))}
                </select>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canEditOrDelete && invoices.some(inv => inv.sourceBatchId || String(inv.id || '').startsWith('INV-BATCH-')) && (
            <button
              type="button"
              onClick={() => void handleSyncAllBatchRates()}
              className="px-4 py-2.5 bg-[#0b1322] hover:bg-[#121c2d] text-amber-300 hover:text-white font-bold text-xs rounded-xl border border-amber-500/30 flex items-center justify-center gap-2 cursor-pointer transition active:scale-95"
              title="Update all batch-transferred bills to the current rate in Category of Material"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              <span>Sync Batch Rates</span>
            </button>
          )}

          {canPrint && filteredInvoices.length > 0 && (
            <button
              type="button"
              onClick={() => void handlePrintAllInvoices()}
              className="px-4 py-2.5 bg-[#0b1322] hover:bg-[#121c2d] text-cyan-300 hover:text-white font-bold text-xs rounded-xl border border-cyan-500/30 flex items-center justify-center gap-2 cursor-pointer transition active:scale-95"
              title="Print all filtered bills on separate pages"
            >
              <Printer className="w-3.5 h-3.5 text-cyan-400" />
              <span>Print All ({filteredInvoices.length})</span>
            </button>
          )}

          {canEditOrDelete && (
            <button
              type="button"
              onClick={() => void handleToggleAllBillsGst()}
              className={`px-4 py-2.5 font-bold text-xs rounded-xl border flex items-center justify-center gap-2 cursor-pointer transition active:scale-95 ${
                allBillsGstEnabled
                  ? 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border-amber-500/40'
              }`}
              title="Toggle 18% GST for all bills on this site"
            >
              <Percent className="w-3.5 h-3.5" />
              <span>{allBillsGstEnabled ? 'GST Applied (All Bills)' : 'No GST (All Bills)'}</span>
            </button>
          )}

          {canCreate && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 cursor-pointer transition active:scale-95"
            >
              <FileText className="w-4 h-4" />
              <span>+ Generate Customer Invoice</span>
            </button>
          )}
        </div>
      </div>

      {/* Remaining Report Volume Banner */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-4 rounded-2xl flex items-center justify-between font-mono text-xs shadow-xl">
        <div>
          <span className="text-slate-400 uppercase text-[10px] font-bold block">Total Report Volume</span>
          <strong className="text-white text-sm">{totalReportVolume} m³</strong>
        </div>
        <div className="border-l border-[#1b273d] pl-4">
          <span className="text-cyan-400 uppercase text-[10px] font-bold block">Remaining Balance for Next Trip</span>
          <strong className="text-cyan-300 text-sm">{remainingVolume} m³</strong>
        </div>
      </div>

      {/* Date Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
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

          <button
            type="button"
            onClick={() => setSortDirection(prev => (prev === 'desc' ? 'asc' : 'desc'))}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-cyan-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
            title="Toggle date sorting order"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
            <span>{sortDirection === 'desc' ? 'Date: Newest First' : 'Date: Oldest First'}</span>
          </button>

          {(fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setFromDate('');
                setToDate('');
              }}
              className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
              title="Show All Dates"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>All Dates</span>
            </button>
          )}
        </div>

        <div className="text-slate-400 text-right">
          Showing <strong className="text-white">{filteredInvoices.length}</strong> of {invoices.length} invoices
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-6">Date</th>
                <th className="py-4 px-6">Vehicle No</th>
                <th className="py-4 px-6">Client / Location</th>
                <th className="py-4 px-6">Mix Grade</th>
                <th className="py-4 px-6">Volume</th>
                <th className="py-4 px-6">Grand Total</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-16 text-center text-slate-500 font-sans">
                    No tax invoices found matching the selected date range for this site.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-4 px-6 text-slate-300 font-bold">{formatDateDDMMYYYY(inv.date)}</td>
                    <td className="py-4 px-6 text-amber-400 font-black text-sm">{inv.vehicleNo || 'N/A'}</td>
                    <td className="py-4 px-6 font-sans">
                      <div className="font-bold text-cyan-300">{inv.clientName}</div>
                      {(inv.siteLocation || inv.siteAddress) && (
                        <div className="text-[11px] font-mono text-slate-400">
                          {inv.siteLocation || inv.siteAddress}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6 text-cyan-400 font-bold">{inv.mixGrade}</td>
                    <td className="py-4 px-6 font-bold">{inv.volumeM3} m³</td>
                    <td className="py-4 px-6 text-emerald-400 font-extrabold">₹{inv.grandTotal.toLocaleString('en-IN')}</td>
                    <td className="py-4 px-6 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {canPrint && (
                          <button
                            onClick={() => void handlePrintInvoice(inv)}
                            className="text-slate-400 hover:text-cyan-400 p-1 transition cursor-pointer"
                            title="Print Professional Tax Invoice"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        )}

                        {canEditOrDelete && (
                          <>
                            <button
                              onClick={() => handleOpenEditModal(inv)}
                              className="text-slate-400 hover:text-blue-400 p-1 transition cursor-pointer"
                              title="Edit Invoice"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setInvoiceToDelete(inv);
                              }}
                              className="text-slate-400 hover:text-rose-400 p-1 transition cursor-pointer"
                              title="Delete Invoice"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}

                        {!canPrint && !canEditOrDelete && (
                          <span className="text-slate-500 text-[10px] flex items-center gap-1 font-mono">
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Only</span>
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CONFIRM INVOICE DELETE MODAL */}
      {invoiceToDelete && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#22334f] rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-4 font-mono">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white uppercase font-sans">Delete Invoice</h4>
                <p className="text-xs text-slate-400">Reverts billed volume to site balance.</p>
              </div>
            </div>
             
            <p className="text-xs text-slate-300 bg-[#121d2f] p-3 rounded-xl border border-[#1b273d]">
              Are you sure you want to delete invoice <span className="text-rose-400 font-bold">{invoiceToDelete.invoiceNo}</span> ({invoiceToDelete.volumeM3} m³)?
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInvoiceToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteExecution}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 shadow-lg shadow-rose-600/20 cursor-pointer"
              >
                Delete Invoice
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Generation / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/85 backdrop-blur-md animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl w-full max-w-4xl shadow-2xl p-6 sm:p-8 space-y-6 font-mono max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#1b273d] pb-5">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-black text-white uppercase tracking-wider font-sans">
                    {editingInvoiceId ? 'EDIT CUSTOMER RMC INVOICE' : 'GENERATE CUSTOMER RMC INVOICE'}
                  </h3>
                  <p className="text-xs sm:text-sm text-cyan-400 font-mono mt-0.5">
                    Active Client: <strong className="text-white">{siteDetails.clientName || currentSiteKey}</strong> | Site: {currentSiteKey}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingInvoiceId(null);
                }}
                className="text-slate-400 hover:text-white p-2 rounded-xl bg-[#121c2d] cursor-pointer"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleSaveInvoice} className="space-y-5 text-xs sm:text-sm">
              {/* Client Site / Location Dropdown */}
              <div className="bg-[#070d1a] border border-cyan-500/30 p-4 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-cyan-300 font-bold uppercase tracking-wider flex items-center gap-2 text-xs">
                    <MapPin className="w-4 h-4 text-cyan-400" />
                    <span>Delivery Site / Location ({siteDetails.clientName || currentSiteKey}):</span>
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {clientLocationOptions.length} location{clientLocationOptions.length === 1 ? '' : 's'} available
                  </span>
                </div>

                {!isAddingCustomLocation ? (
                  <select
                    value={selectedDeliveryLocation}
                    onChange={(e) => {
                      if (e.target.value === '__ADD_NEW__') {
                        setIsAddingCustomLocation(true);
                        setCustomLocationDraft('');
                      } else {
                        handleSelectDeliveryLocation(e.target.value);
                      }
                    }}
                    className="w-full px-4 py-3.5 bg-[#0b1322] border border-[#1b273d] rounded-xl text-cyan-200 font-bold outline-none cursor-pointer text-sm"
                  >
                    {clientLocationOptions.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                    <option value="__ADD_NEW__">+ Add New Location...</option>
                  </select>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      autoFocus
                      value={customLocationDraft}
                      onChange={(e) => setCustomLocationDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleConfirmAddCustomLocation();
                        }
                      }}
                      placeholder="Enter new site location (e.g. Ashram Road)"
                      className="flex-1 px-4 py-3.5 bg-[#0b1322] border border-cyan-500/50 rounded-xl text-white font-bold outline-none text-sm font-sans"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmAddCustomLocation}
                      className="px-4 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingCustomLocation(false)}
                      className="px-3 py-3.5 bg-[#0b1322] text-slate-400 hover:text-white rounded-xl text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>

              {/* Work Element Selector */}
              <div className="bg-[#070d1a] border border-[#1b273d] p-4 rounded-2xl space-y-2">
                <label className="text-slate-300 font-bold uppercase tracking-wider flex items-center gap-2 text-xs">
                  <Filter className="w-4 h-4 text-blue-400" />
                  <span>Select Structural Work Element (Linked Report):</span>
                </label>
                <select
                  value={selectedWorkId}
                  onChange={handleWorkElementChange}
                  className="w-full px-4 py-3.5 bg-[#0b1322] border border-[#1b273d] rounded-xl text-white font-bold outline-none cursor-pointer text-sm"
                >
                  <option value="ALL">All Site Works Combined</option>
                  {measurementItems.map(it => (
                    <option key={it.id} value={it.id}>
                      {it.id}: {it.label} ({it.volumeM3} m³) {it.mixGrade ? `[${it.mixGrade}]` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Invoice Date & Concrete Mix Grade */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-slate-300 font-bold uppercase tracking-wider flex items-center gap-2 text-xs">
                    <Calendar className="w-4 h-4 text-cyan-400" />
                    <span>Invoice Date:</span>
                  </label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full px-4 py-3.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none focus:border-blue-500 text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-slate-300 font-bold uppercase tracking-wider text-xs">Concrete Mix Grade</label>
                    <span className="text-[11px] text-cyan-400 font-bold">From Category of Material</span>
                  </div>
                  <select
                    value={mixGrade}
                    onChange={(e) => handleMixGradeChange(e.target.value)}
                    className="w-full px-4 py-3.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-400 font-bold outline-none cursor-pointer text-sm"
                  >
                    {materialGrades.map((mat, idx) => {
                      const gradeLabel = extractGradeCode(mat) || mat.grade || mat.name || 'M25';
                      return (
                        <option key={mat.id || idx} value={gradeLabel}>
                          {gradeLabel}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Vehicle Number */}
              <div className="bg-[#070d1a] border border-[#1b273d] p-4 rounded-2xl space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-slate-300 font-bold uppercase tracking-wider flex items-center gap-2 text-xs">
                    <Truck className="w-4 h-4 text-amber-400" />
                    <span>Vehicle Number:</span>
                  </label>
                  <span className="text-xs text-cyan-400 font-mono">From Transit Mixer Page</span>
                </div>

                <select
                  value={selectedVehicleNo}
                  onChange={(e) => handleVehicleChange(e.target.value)}
                  className="w-full px-4 py-3.5 bg-[#0b1322] border border-[#1b273d] rounded-xl text-amber-400 font-bold outline-none cursor-pointer text-sm"
                >
                  {transitTrucks.map((t, idx) => (
                    <option key={t.id || idx} value={t.vehicleNo}>
                      {t.vehicleNo} {t.capacityM3 ? `(${t.capacityM3} m³)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Volume & Unit Rate */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-slate-300 font-bold uppercase tracking-wider text-xs">Volume (m³)</label>
                    <span className={`text-xs font-bold ${remainingVolume > 0 && remainingVolume < currentMixerCapacity ? 'text-amber-400' : 'text-cyan-400'}`}>
                      {remainingVolume > 0 && remainingVolume < currentMixerCapacity
                        ? `Rem. Balance (${remainingVolume} m³)`
                        : `Capacity (${currentMixerCapacity} m³)`}
                    </span>
                  </div>
                  <input
                    type="number"
                    step="any"
                    value={volumeM3}
                    onChange={(e) => {
                      const val = e.target.value;
                      setVolumeM3(val === '' ? '' : Number(val));
                    }}
                    className="w-full px-4 py-3.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-400 font-bold outline-none focus:border-blue-500 text-base"
                  />
                  {remainingVolume > 0 && numVolume > remainingVolume && (
                    <p className="text-xs text-rose-400 mt-1.5 font-sans">
                      ⚠️ Exceeds remaining site balance ({remainingVolume} m³)
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-slate-300 font-bold uppercase tracking-wider text-xs">Unit Rate (₹ / m³)</label>
                    <button
                      type="button"
                      onClick={() => syncUnitRateFromCatalog(mixGrade)}
                      className="text-xs text-amber-400 hover:text-amber-300 underline cursor-pointer"
                    >
                      Sync Rate
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={unitRate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setUnitRate(val === '' ? '' : Number(val));
                    }}
                    className="w-full px-4 py-3.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none focus:border-blue-500 text-base font-mono"
                  />
                </div>
              </div>

              {/* DISCOUNT SECTION */}
              <div className="bg-[#070d1a] border border-[#1b273d] p-4 rounded-2xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-slate-300 font-bold uppercase tracking-wider text-xs">Apply Discount</label>
                  <div className="flex bg-[#0b1322] rounded-lg p-1 border border-[#1b273d] text-xs">
                    <button
                      type="button"
                      onClick={() => setDiscountType('flat')}
                      className={`px-3 py-1.5 rounded-md transition-all font-bold cursor-pointer ${discountType === 'flat' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                    >
                      Flat (₹)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType('percentage')}
                      className={`px-3 py-1.5 rounded-md transition-all font-bold cursor-pointer ${discountType === 'percentage' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`}
                    >
                      Percent (%)
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step="any"
                  placeholder={discountType === 'flat' ? 'Enter discount amount in ₹' : 'Enter discount percentage %'}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full px-4 py-3 bg-[#0b1322] border border-[#1b273d] rounded-xl text-emerald-400 font-bold outline-none focus:border-emerald-500 text-sm font-mono"
                />
              </div>

              {/* PUMPING EQUIPMENT SECTION */}
              <div className="bg-[#070d1a] border border-[#1b273d] p-4 rounded-2xl space-y-3">
                <label className="text-slate-300 font-bold uppercase tracking-wider flex items-center gap-2 text-xs">
                  <Wrench className="w-4 h-4 text-amber-400" />
                  <span>Pump Equipment & Charges</span>
                </label>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setPumpType('none')}
                    className={`py-3 px-4 rounded-xl border text-xs sm:text-sm font-bold transition-all cursor-pointer ${pumpType === 'none' ? 'bg-slate-700 border-slate-500 text-white' : 'bg-[#0b1322] border-[#1b273d] text-slate-400'}`}
                  >
                    No Pump
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPumpType('static'); if (Number(pumpRate) <= 0) setPumpRate(10000); }}
                    className={`py-3 px-4 rounded-xl border text-xs sm:text-sm font-bold transition-all cursor-pointer ${pumpType === 'static' ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400' : 'bg-[#0b1322] border-[#1b273d] text-slate-400'}`}
                  >
                    Static Pump
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPumpType('boom'); if (Number(pumpRate) <= 0) setPumpRate(15000); }}
                    className={`py-3 px-4 rounded-xl border text-xs sm:text-sm font-bold transition-all cursor-pointer ${pumpType === 'boom' ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400' : 'bg-[#0b1322] border-[#1b273d] text-slate-400'}`}
                  >
                    Boom Pump
                  </button>
                </div>

                {pumpType !== 'none' && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1.5 font-bold">
                      {pumpType === 'static' ? 'Static Pump Charges (₹)' : 'Boom Pump Charges (₹)'}
                    </label>
                    <input
                      type="number"
                      value={pumpRate}
                      onChange={(e) => setPumpRate(e.target.value === '' ? '' : Number(e.target.value))}
                      className="w-full px-4 py-3 bg-[#0b1322] border border-[#1b273d] rounded-xl text-amber-400 font-bold outline-none focus:border-emerald-500 text-sm font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <input
                  type="checkbox"
                  id="gstCheck"
                  checked={applyGst}
                  onChange={(e) => setApplyGst(e.target.checked)}
                  className="w-5 h-5 rounded bg-[#070d1a] border-[#1b273d] text-blue-600 focus:ring-0 cursor-pointer"
                />
                <label htmlFor="gstCheck" className="text-slate-300 font-bold cursor-pointer text-sm">
                  Apply GST (18%) on Concrete & Pumping Subtotal
                </label>
              </div>

              <div className="bg-[#070d1a] border border-[#1b273d] p-5 rounded-2xl space-y-2.5 text-sm">
                <div className="flex justify-between text-slate-400">
                  <span>Concrete Subtotal ({numVolume} m³ × ₹{numRate}):</span>
                  <span>₹{Math.round(concreteSubtotal).toLocaleString('en-IN')}</span>
                </div>
                {discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-400">
                    <span>Discount ({discountType === 'percentage' ? `${discountValue}%` : 'Flat'}):</span>
                    <span>-₹{Math.round(discountAmount).toLocaleString('en-IN')}</span>
                  </div>
                )}
                {pumpType !== 'none' && (
                  <div className="flex justify-between text-amber-400">
                    <span>{pumpType === 'static' ? 'Static Pump Charges' : 'Boom Pump Charges'}:</span>
                    <span>+₹{Math.round(Number(pumpRate) || 0).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-300 border-t border-[#1b273d] pt-2">
                  <span>Taxable Subtotal:</span>
                  <span>₹{Math.round(taxableSubtotal).toLocaleString('en-IN')}</span>
                </div>
                {applyGst && (
                  <div className="flex justify-between text-slate-400">
                    <span>GST (18%):</span>
                    <span>₹{Math.round(gstAmount).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2.5 border-t border-[#1b273d] text-base sm:text-lg font-black text-emerald-400">
                  <span>Grand Total:</span>
                  <span>₹{Math.round(grandTotal).toLocaleString('en-IN')}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-5 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingInvoiceId(null);
                  }}
                  className="px-6 py-3.5 bg-[#070d1a] hover:bg-[#121c2d] text-slate-300 font-bold rounded-xl cursor-pointer text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  onClick={handleSaveInvoice}
                  className="px-7 py-3.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-lg shadow-blue-600/30 cursor-pointer text-sm transition"
                >
                  {editingInvoiceId ? 'Update Tax Invoice' : 'Issue Tax Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BillingRMC;
