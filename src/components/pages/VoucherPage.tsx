import React, { useState, useEffect, useMemo } from 'react';
import {
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Trash2,
  Edit2,
  RotateCcw,
  Printer,
  X,
  Users,
  Fuel,
  Wallet,
  Lock,
  Unlock,
  Truck,
  MapPin,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';
import type { ExpenseCategoryType, OwnerExpenseItem } from './OwnerViewPage';

export type VoucherDirectionType = 'RECEIVED' | 'GIVEN';
export type VoucherCategoryType =
  | 'CLIENT_PAYMENT'
  | 'STAFF_LABOUR'
  | 'DIESEL'
  | 'RENTED_VEHICLE'
  | 'HAULAGE_MATERIAL'
  | 'OTHER_EXPENSE';

export type VoucherViewCategoryFilter =
  | 'ALL'
  | 'SITE_PAYMENTS'
  | 'DIESEL'
  | 'LABOUR_PAYMENT'
  | 'VEHICLE'
  | 'OTHER_EXPENSES';

export type RentalBasisType = 'PER_TRIP' | 'ENGAGE';

export interface VoucherSiteAllocation {
  id: string;
  partyName: string;
  siteLocation?: string;
  amount: number;
}

export interface VoucherEntry {
  id: string;
  voucherNo: string;
  date: string;
  siteKey: string;
  siteLocation?: string;
  direction: VoucherDirectionType;
  category: VoucherCategoryType;
  partyName: string;
  vehicleNo?: string;
  lenderPartyName?: string;
  rentalBasis?: RentalBasisType;
  rentalUnits?: number;
  rentalRate?: number;
  litres?: number;
  dieselRate?: number;
  allocations?: VoucherSiteAllocation[];
  amount: number;
  referenceNo?: string;
  notes?: string;
  linkedExpenseId?: string;
}

interface LocationDueBreakdown {
  label: string;
  totalBilled: number;
  amountPaid: number;
  balanceDue: number;
}

interface WorkDoneClientOption {
  optionKey: string;
  clientName: string;
  siteKey: string;
  siteLocation?: string;
  locations: string[];
  locationDues: Record<string, LocationDueBreakdown>;
  totalBilled: number;
  amountPaid: number;
  balanceDue: number;
}

interface ReceivedLineDraft {
  id: string;
  partyName: string;
  siteLocation: string;
  amount: string;
}

interface StaffLineDraft {
  id: string;
  workerName: string;
  amount: string;
}

interface TransitMixerOption {
  vehicleNo: string;
  capacityM3?: number;
  equipmentType?: string;
}

interface DieselRateConfig {
  rate: number;
  locked: boolean;
}

interface RentedDefaultRateConfig {
  perTripRate: number;
  engageRate: number;
  locked: boolean;
}

const VOUCHER_CATEGORY_LABELS: Record<VoucherCategoryType, string> = {
  CLIENT_PAYMENT: 'Site Payments (Client)',
  STAFF_LABOUR: 'Labour Payment',
  DIESEL: 'Diesel',
  RENTED_VEHICLE: 'Vehicle (Rented)',
  HAULAGE_MATERIAL: 'Other Expenses (Haulage / Material)',
  OTHER_EXPENSE: 'Other Expenses',
};

const VIEW_CATEGORY_OPTIONS: Array<{ key: VoucherViewCategoryFilter; label: string }> = [
  { key: 'ALL', label: 'All Data' },
  { key: 'SITE_PAYMENTS', label: 'Site Payments' },
  { key: 'DIESEL', label: 'Diesel' },
  { key: 'LABOUR_PAYMENT', label: 'Labour Payment' },
  { key: 'VEHICLE', label: 'Vehicle' },
  { key: 'OTHER_EXPENSES', label: 'Other Expenses' },
];

const matchesVoucherCategoryView = (
  category: VoucherCategoryType,
  viewFilter: VoucherViewCategoryFilter
): boolean => {
  if (viewFilter === 'ALL') return true;
  if (viewFilter === 'SITE_PAYMENTS') return category === 'CLIENT_PAYMENT';
  if (viewFilter === 'DIESEL') return category === 'DIESEL';
  if (viewFilter === 'LABOUR_PAYMENT') return category === 'STAFF_LABOUR';
  if (viewFilter === 'VEHICLE') return category === 'RENTED_VEHICLE';
  return category === 'HAULAGE_MATERIAL' || category === 'OTHER_EXPENSE';
};

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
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

const resolveLocationsForSiteOrClient = (
  siteKey: string,
  clientName?: string
): string[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const clientUpper = String(clientName || '').trim().toUpperCase();
  const collected: string[] = [];
  const addLoc = (val: any) => {
    const s = String(val || '').trim();
    if (!s) return;
    if (!collected.some((existing) => existing.toLowerCase() === s.toLowerCase())) {
      collected.push(s);
    }
  };

  try {
    const regRaw = localStorage.getItem('concrete360_site_locations_registry');
    if (regRaw) {
      const regMap = JSON.parse(regRaw) || {};
      if (Array.isArray(regMap[cleanSite])) {
        regMap[cleanSite].forEach(addLoc);
      }
      if (clientUpper && Array.isArray(regMap[clientUpper])) {
        regMap[clientUpper].forEach(addLoc);
      }
    }
  } catch {}

  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      const parsedActive = JSON.parse(activeRaw);
      const aKey = extractCleanSiteName(parsedActive?.name || parsedActive?.id);
      const aClient = String(parsedActive?.clientName || '').trim().toUpperCase();
      if (aKey === cleanSite || (clientUpper && aClient === clientUpper)) {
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

const COMPANY_SAVED_WORKERS_KEY = 'concrete360_saved_workers_COMPANY';

const getSavedWorkersStorageKey = (_siteKey?: string): string => COMPANY_SAVED_WORKERS_KEY;

const loadSavedWorkers = (_siteKey?: string): string[] => {
  const merged = new Set<string>();
  try {
    const primaryRaw = localStorage.getItem(COMPANY_SAVED_WORKERS_KEY);
    if (primaryRaw) {
      const parsed = JSON.parse(primaryRaw);
      if (Array.isArray(parsed)) {
        parsed.forEach((n: any) => {
          const s = String(n || '').trim();
          if (s) merged.add(s);
        });
      }
    }
    // Also merge any legacy per-site saved workers so existing names remain available
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('concrete360_saved_workers_') || k === COMPANY_SAVED_WORKERS_KEY) continue;
      const raw = localStorage.getItem(k);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        parsed.forEach((n: any) => {
          const s = String(n || '').trim();
          if (s) merged.add(s);
        });
      }
    }
  } catch {}
  return Array.from(merged);
};

const persistSavedWorkers = (_siteKey: string, names: string[]): string[] => {
  const cleaned = Array.from(
    new Set(names.map((n) => String(n || '').trim()).filter(Boolean))
  );
  try {
    localStorage.setItem(getSavedWorkersStorageKey(), JSON.stringify(cleaned));
  } catch {}
  return cleaned;
};

const getDieselRateStorageKey = (siteKey: string): string =>
  `concrete360_diesel_rate_config_${extractCleanSiteName(siteKey)}`;

const loadDieselRateConfig = (siteKey: string): DieselRateConfig => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const raw = localStorage.getItem(getDieselRateStorageKey(cleanSite));
    if (raw) {
      const parsed = JSON.parse(raw);
      const r = Number(parsed?.rate);
      if (Number.isFinite(r) && r > 0) {
        return { rate: r, locked: parsed?.locked !== false };
      }
    }
    const legacyRate = Number(localStorage.getItem(`concrete360_diesel_rate_${cleanSite}`));
    if (Number.isFinite(legacyRate) && legacyRate > 0) {
      return { rate: legacyRate, locked: true };
    }
  } catch {}
  return { rate: 90, locked: false };
};

const persistDieselRateConfig = (siteKey: string, cfg: DieselRateConfig): DieselRateConfig => {
  const cleanSite = extractCleanSiteName(siteKey);
  const safeRate = Math.max(0, Number(cfg.rate) || 0);
  const next: DieselRateConfig = { rate: safeRate, locked: Boolean(cfg.locked) };
  try {
    localStorage.setItem(getDieselRateStorageKey(cleanSite), JSON.stringify(next));
    localStorage.setItem(`concrete360_diesel_rate_${cleanSite}`, String(safeRate));
  } catch {}
  return next;
};

const getRentedRateStorageKey = (siteKey: string): string =>
  `concrete360_rented_vehicle_rate_config_${extractCleanSiteName(siteKey)}`;

const loadRentedRateConfig = (siteKey: string): RentedDefaultRateConfig => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const raw = localStorage.getItem(getRentedRateStorageKey(cleanSite));
    if (raw) {
      const parsed = JSON.parse(raw);
      const tripR = Number(parsed?.perTripRate);
      const engR = Number(parsed?.engageRate);
      return {
        perTripRate: Number.isFinite(tripR) && tripR > 0 ? tripR : 1500,
        engageRate: Number.isFinite(engR) && engR > 0 ? engR : 6000,
        locked: parsed?.locked !== false,
      };
    }
  } catch {}
  return { perTripRate: 1500, engageRate: 6000, locked: false };
};

const persistRentedRateConfig = (
  siteKey: string,
  cfg: RentedDefaultRateConfig
): RentedDefaultRateConfig => {
  const cleanSite = extractCleanSiteName(siteKey);
  const next: RentedDefaultRateConfig = {
    perTripRate: Math.max(0, Number(cfg.perTripRate) || 0),
    engageRate: Math.max(0, Number(cfg.engageRate) || 0),
    locked: Boolean(cfg.locked),
  };
  try {
    localStorage.setItem(getRentedRateStorageKey(cleanSite), JSON.stringify(next));
  } catch {}
  return next;
};

const loadTransitMixerVehicles = (siteKey: string): TransitMixerOption[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  const keys = [
    `concrete360_transit_mixers_${cleanSite}`,
    'concrete360_transit_mixers',
    `concrete360_transit_mixer_fleet_${cleanSite}`,
    'concrete360_transit_mixer_fleet',
    `concrete360_site_transit_mixers_${cleanSite}`,
    'concrete360_fleet_vehicles',
    'pave_transit_mixers',
  ];

  const seen = new Map<string, TransitMixerOption>();

  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;

      parsed.forEach((v: any) => {
        const vNo = String(
          v?.vehicleNo ||
            v?.vehicleNumber ||
            v?.vNo ||
            v?.truckNo ||
            v?.regNo ||
            v?.number ||
            v?.name ||
            ''
        )
          .trim()
          .toUpperCase();
        if (!vNo) return;
        const cap = Number(v?.mixerCapacity || v?.capacityM3 || v?.capacity || 0);
        if (!seen.has(vNo)) {
          seen.set(vNo, {
            vehicleNo: vNo,
            capacityM3: Number.isFinite(cap) && cap > 0 ? cap : undefined,
            equipmentType: String(v?.equipmentType || v?.type || 'Transit Mixer'),
          });
        }
      });
    } catch {}
  }

  return Array.from(seen.values());
};

const formatDateDMY = (dateStr: string) => {
  if (!dateStr) return '';
  const clean = String(dateStr).trim();
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return `${Number(isoMatch[3])}-${Number(isoMatch[2])}-${isoMatch[1]}`;
  }
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return `${Number(dmyMatch[1])}-${Number(dmyMatch[2])}-${dmyMatch[3]}`;
  }
  return dateStr;
};

const parseComparableDate = (dateStr?: string): number => {
  if (!dateStr) return 0;
  const clean = String(dateStr).trim();
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3])).getTime();
  }
  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return new Date(Number(dmyMatch[3]), Number(dmyMatch[2]) - 1, Number(dmyMatch[1])).getTime();
  }
  const parsed = Date.parse(clean);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const isWithinDateFilter = (dateStr: string | undefined, fromStr: string, toStr: string): boolean => {
  if (!fromStr && !toStr) return true;
  const itemMs = parseComparableDate(dateStr);
  if (!itemMs) return true;
  if (fromStr) {
    const fromMs = parseComparableDate(fromStr);
    if (fromMs && itemMs < fromMs) return false;
  }
  if (toStr) {
    const toMs = parseComparableDate(toStr);
    if (toMs && itemMs > toMs) return false;
  }
  return true;
};

const mapVoucherCategoryToOwnerExpense = (cat: VoucherCategoryType): ExpenseCategoryType => {
  if (cat === 'STAFF_LABOUR') return 'LABOUR_PAYMENT';
  if (cat === 'DIESEL') return 'DIESEL';
  if (cat === 'HAULAGE_MATERIAL') return 'HAULAGE_MATERIAL';
  return 'OTHER';
};

const getAllVoucherSiteKeys = (fallbackSiteKey: string): string[] => {
  const voucherPrefix = 'concrete360_site_vouchers_';
  const invoicePrefix = 'concrete360_site_invoices_';
  const siteSet = new Set<string>([extractCleanSiteName(fallbackSiteKey)]);

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith(voucherPrefix)) {
        siteSet.add(extractCleanSiteName(key.slice(voucherPrefix.length)));
      } else if (key.startsWith(invoicePrefix)) {
        siteSet.add(extractCleanSiteName(key.slice(invoicePrefix.length)));
      }
    }
  } catch {}

  return Array.from(siteSet).filter(Boolean);
};

const readVouchersForSite = (siteKey: string): VoucherEntry[] => {
  const cleanSite = extractCleanSiteName(siteKey);
  try {
    const raw = localStorage.getItem(`concrete360_site_vouchers_${cleanSite}`);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      return parsed.map((item: any, idx: number) => {
        const category: VoucherCategoryType =
          (item.category as VoucherCategoryType) ||
          (item.direction === 'GIVEN' ? 'OTHER_EXPENSE' : 'CLIENT_PAYMENT');
        const direction: VoucherDirectionType =
          category === 'RENTED_VEHICLE'
            ? 'RECEIVED'
            : item.direction === 'GIVEN'
              ? 'GIVEN'
              : 'RECEIVED';

        return {
          id: String(item.id || `VCH-${cleanSite}-${idx}`),
          voucherNo: String(item.voucherNo || `VCH-${1001 + idx}`),
          date: String(item.date || ''),
          siteKey: extractCleanSiteName(item.siteKey || cleanSite),
          siteLocation: item.siteLocation ? String(item.siteLocation) : undefined,
          direction,
          category,
          partyName: String(item.partyName || ''),
          vehicleNo: item.vehicleNo ? String(item.vehicleNo) : undefined,
          lenderPartyName: item.lenderPartyName ? String(item.lenderPartyName) : undefined,
          rentalBasis:
            item.rentalBasis === 'ENGAGE'
              ? 'ENGAGE'
              : item.rentalBasis === 'PER_TRIP'
                ? 'PER_TRIP'
                : undefined,
          rentalUnits: item.rentalUnits !== undefined ? Number(item.rentalUnits) : undefined,
          rentalRate: item.rentalRate !== undefined ? Number(item.rentalRate) : undefined,
          litres: item.litres !== undefined ? Number(item.litres) : undefined,
          dieselRate: item.dieselRate !== undefined ? Number(item.dieselRate) : undefined,
          allocations: Array.isArray(item.allocations) ? item.allocations : undefined,
          amount: Math.max(0, Number(item.amount) || 0),
          referenceNo: item.referenceNo ? String(item.referenceNo) : '',
          notes: item.notes ? String(item.notes) : '',
          linkedExpenseId: item.linkedExpenseId ? String(item.linkedExpenseId) : undefined,
        };
      });
    }
  } catch {}
  return [];
};

const loadWorkDoneClients = (fallbackSiteKey: string): WorkDoneClientOption[] => {
  const siteKeys = getAllVoucherSiteKeys(fallbackSiteKey);
  const map = new Map<string, WorkDoneClientOption>();

  siteKeys.forEach((sKey) => {
    if (!sKey) return;
    let paymentMap: Record<string, { paidAmount?: number; status?: string }> = {};
    try {
      const pRaw = localStorage.getItem(`concrete360_site_payments_${sKey}`);
      if (pRaw) paymentMap = JSON.parse(pRaw) || {};
    } catch {}

    let invList: any[] = [];
    try {
      const raw = localStorage.getItem(`concrete360_site_invoices_${sKey}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) invList = parsed;
    } catch {}

    invList.forEach((inv: any) => {
      const cName = String(inv.clientName || sKey).trim().toUpperCase();
      const total = Math.max(0, Number(inv.grandTotalINR || inv.grandTotal) || 0);
      const savedPay = paymentMap[inv.id];
      const paid =
        savedPay?.status === 'CLEARED'
          ? total
          : Math.min(Math.max(0, Number(savedPay?.paidAmount) || 0), total);
      const due = Math.max(0, total - paid);
      const regLocs = resolveLocationsForSiteOrClient(sKey, cName);
      const invLoc = String(inv.siteLocation || inv.siteAddress || '').trim();
      if (invLoc && !regLocs.some((l) => l.toLowerCase() === invLoc.toLowerCase())) {
        regLocs.push(invLoc);
      }

      const existing = map.get(cName) || {
        optionKey: cName,
        clientName: cName,
        siteKey: sKey,
        siteLocation: regLocs[0] || '',
        locations: regLocs,
        locationDues: {},
        totalBilled: 0,
        amountPaid: 0,
        balanceDue: 0,
      };

      regLocs.forEach((l) => {
        if (!existing.locations.some((x) => x.toLowerCase() === l.toLowerCase())) {
          existing.locations.push(l);
        }
      });

      const resolvedInvLoc = invLoc || existing.locations[0] || '';
      const locMapKey = resolvedInvLoc.trim().toLowerCase() || '__default__';
      const locBucket = existing.locationDues[locMapKey] || {
        label: resolvedInvLoc || 'Primary Site',
        totalBilled: 0,
        amountPaid: 0,
        balanceDue: 0,
      };
      locBucket.totalBilled += total;
      locBucket.amountPaid += paid;
      locBucket.balanceDue += due;
      existing.locationDues[locMapKey] = locBucket;

      existing.totalBilled += total;
      existing.amountPaid += paid;
      existing.balanceDue += due;
      map.set(cName, existing);
    });
  });

  siteKeys.forEach((sKey) => {
    const vouchers = readVouchersForSite(sKey);
    vouchers.forEach((v) => {
      if (v.direction !== 'RECEIVED' || v.category !== 'CLIENT_PAYMENT') return;
      const lines =
        Array.isArray(v.allocations) && v.allocations.length > 0
          ? v.allocations
          : [{ partyName: v.partyName || sKey, siteLocation: v.siteLocation, amount: v.amount }];

      lines.forEach((ln) => {
        const amt = Math.max(0, Number(ln.amount) || 0);
        if (amt <= 0) return;
        const targetLabel = String(ln.partyName || v.partyName || sKey).trim().toUpperCase();
        const matchKey = Array.from(map.keys()).find(
          (k) =>
            k === targetLabel ||
            map.get(k)?.siteKey.toUpperCase() === targetLabel
        );
        if (matchKey) {
          const item = map.get(matchKey)!;
          item.amountPaid += amt;
          item.balanceDue = Math.max(0, item.balanceDue - amt);

          const rawVLoc = String(ln.siteLocation || v.siteLocation || '').trim().toLowerCase();
          let remainingToDeduct = amt;
          if (rawVLoc && item.locationDues[rawVLoc]) {
            const bucket = item.locationDues[rawVLoc];
            const applied = Math.min(bucket.balanceDue, remainingToDeduct);
            bucket.amountPaid += applied;
            bucket.balanceDue = Math.max(0, bucket.balanceDue - applied);
            remainingToDeduct -= applied;
          }
          if (remainingToDeduct > 0 && !rawVLoc) {
            Object.values(item.locationDues).forEach((bucket) => {
              if (remainingToDeduct <= 0 || bucket.balanceDue <= 0) return;
              const applied = Math.min(bucket.balanceDue, remainingToDeduct);
              bucket.amountPaid += applied;
              bucket.balanceDue = Math.max(0, bucket.balanceDue - applied);
              remainingToDeduct -= applied;
            });
          }
        }
      });
    });
  });

  return Array.from(map.values())
    .filter((c) => c.balanceDue > 0)
    .sort((a, b) => b.balanceDue - a.balanceDue);
};

const getLocationDueForClient = (client: WorkDoneClientOption, locName?: string): number => {
  const keys = Object.keys(client.locationDues || {});
  if (keys.length === 0) return client.balanceDue;
  if (locName && locName.trim()) {
    const key = locName.trim().toLowerCase();
    if (client.locationDues[key]) {
      return Math.max(0, client.locationDues[key].balanceDue);
    }
    return 0;
  }
  return client.balanceDue;
};

export const VoucherPage: React.FC = () => {
  const getActiveSiteKey = () => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        try {
          const parsed = JSON.parse(activeRaw);
          if (parsed.name || parsed.siteName || parsed.id) {
            return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
          }
        } catch {
          return extractCleanSiteName(activeRaw);
        }
      }
      const selected =
        sessionStorage.getItem('concrete360_selected_site') ||
        localStorage.getItem('concrete360_selected_site');
      if (selected) return extractCleanSiteName(selected);
    } catch {}
    return 'BILGI';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [directionFilter, setDirectionFilter] = useState<'ALL' | VoucherDirectionType>('ALL');
  const [viewCategoryFilter, setViewCategoryFilter] =
    useState<VoucherViewCategoryFilter>('ALL');
  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // Create / Edit Voucher Modal
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingVoucherId, setEditingVoucherId] = useState<string | null>(null);
  const [editingVoucherSiteKey, setEditingVoucherSiteKey] = useState<string | null>(null);
  const [vDirection, setVDirection] = useState<VoucherDirectionType>('RECEIVED');
  const [vCategory, setVCategory] = useState<VoucherCategoryType>('CLIENT_PAYMENT');
  const [vDate, setVDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [vPartyName, setVPartyName] = useState<string>('');
  const [vSiteLocation, setVSiteLocation] = useState<string>('');
  const [vAmount, setVAmount] = useState<string>('');

  // Diesel Vehicle No, Litres, and Set & Lock Rate
  const initialDieselCfg = loadDieselRateConfig(getActiveSiteKey());
  const [selectedVehicleNo, setSelectedVehicleNo] = useState<string>('');
  const [dieselLitres, setDieselLitres] = useState<string>('');
  const [dieselRateInput, setDieselRateInput] = useState<string>(String(initialDieselCfg.rate));
  const [isDieselRateLocked, setIsDieselRateLocked] = useState<boolean>(initialDieselCfg.locked);

  // Rented Vehicle Provided to Party (Payment Received)
  const initialRentedCfg = loadRentedRateConfig(getActiveSiteKey());
  const [rentedVehicleNo, setRentedVehicleNo] = useState<string>('');
  const [lenderPartyName, setLenderPartyName] = useState<string>('');
  const [rentalBasis, setRentalBasis] = useState<RentalBasisType>('PER_TRIP');
  const [rentalUnits, setRentalUnits] = useState<string>('1');
  const [rentedDefaultRateInput, setRentedDefaultRateInput] = useState<string>(
    String(initialRentedCfg.perTripRate)
  );
  const [isRentedRateLocked, setIsRentedRateLocked] = useState<boolean>(
    initialRentedCfg.locked
  );

  const [receivedRows, setReceivedRows] = useState<ReceivedLineDraft[]>([
    { id: 'ROW-1', partyName: '', siteLocation: '', amount: '' },
  ]);
  const [staffRows, setStaffRows] = useState<StaffLineDraft[]>([
    { id: 'STF-1', workerName: '', amount: '' },
  ]);
  const [savedWorkers, setSavedWorkers] = useState<string[]>(() =>
    loadSavedWorkers(getActiveSiteKey())
  );
  const [editingWorkerIdx, setEditingWorkerIdx] = useState<number | null>(null);
  const [editingWorkerDraft, setEditingWorkerDraft] = useState<string>('');
  const [vRefNo, setVRefNo] = useState<string>('');
  const [vNotes, setVNotes] = useState<string>('');

  useEffect(() => {
    setSavedWorkers(loadSavedWorkers(currentSiteKey));
    const dCfg = loadDieselRateConfig(currentSiteKey);
    setDieselRateInput(String(dCfg.rate));
    setIsDieselRateLocked(dCfg.locked);

    const rCfg = loadRentedRateConfig(currentSiteKey);
    setRentedDefaultRateInput(
      String(rentalBasis === 'ENGAGE' ? rCfg.engageRate : rCfg.perTripRate)
    );
    setIsRentedRateLocked(rCfg.locked);
  }, [currentSiteKey, refreshTick]);

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => {
      const nextSite = getActiveSiteKey();
      setCurrentSiteKey(nextSite);
      setSavedWorkers(loadSavedWorkers(nextSite));
      const dCfg = loadDieselRateConfig(nextSite);
      setDieselRateInput(String(dCfg.rate));
      setIsDieselRateLocked(dCfg.locked);

      const rCfg = loadRentedRateConfig(nextSite);
      setRentedDefaultRateInput(
        String(rentalBasis === 'ENGAGE' ? rCfg.engageRate : rCfg.perTripRate)
      );
      setIsRentedRateLocked(rCfg.locked);
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_vouchers_updated', handleSync);
    window.addEventListener('concrete360_owner_expenses_updated', handleSync);
    window.addEventListener('concrete360_transit_mixer_updated', handleSync);
    window.addEventListener('concrete360_fleet_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_vouchers_updated', handleSync);
      window.removeEventListener('concrete360_owner_expenses_updated', handleSync);
      window.removeEventListener('concrete360_transit_mixer_updated', handleSync);
      window.removeEventListener('concrete360_fleet_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [rentalBasis]);

  const transitMixerList = useMemo(
    () => loadTransitMixerVehicles(currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const activeSiteLocations = useMemo(
    () => resolveLocationsForSiteOrClient(currentSiteKey, currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const handleToggleSetAndLockDieselRate = () => {
    if (!isDieselRateLocked) {
      const numericRate = Math.max(0, Number(dieselRateInput) || 0);
      if (numericRate <= 0) return;
      const saved = persistDieselRateConfig(currentSiteKey, {
        rate: numericRate,
        locked: true,
      });
      setDieselRateInput(String(saved.rate));
      setIsDieselRateLocked(true);

      const litersNum = Number(dieselLitres);
      if (Number.isFinite(litersNum) && litersNum > 0) {
        setVAmount(String(Math.round(litersNum * saved.rate)));
      }
    } else {
      const unlocked = persistDieselRateConfig(currentSiteKey, {
        rate: Math.max(0, Number(dieselRateInput) || 0),
        locked: false,
      });
      setIsDieselRateLocked(unlocked.locked);
    }
  };

  const handleDieselLitresChange = (nextLitres: string) => {
    setDieselLitres(nextLitres);
    const lNum = Number(nextLitres);
    const rNum = Number(dieselRateInput);
    if (Number.isFinite(lNum) && lNum > 0 && Number.isFinite(rNum) && rNum > 0) {
      setVAmount(String(Math.round(lNum * rNum)));
    } else if (!nextLitres.trim()) {
      setVAmount('');
    }
  };

  const handleDieselRateChange = (nextRate: string) => {
    if (isDieselRateLocked) return;
    setDieselRateInput(nextRate);
    const lNum = Number(dieselLitres);
    const rNum = Number(nextRate);
    if (Number.isFinite(lNum) && lNum > 0 && Number.isFinite(rNum) && rNum > 0) {
      setVAmount(String(Math.round(lNum * rNum)));
    }
  };

  const handleRentalBasisChange = (nextBasis: RentalBasisType) => {
    setRentalBasis(nextBasis);
    const rCfg = loadRentedRateConfig(currentSiteKey);
    const nextRate = nextBasis === 'ENGAGE' ? rCfg.engageRate : rCfg.perTripRate;
    setRentedDefaultRateInput(String(nextRate));
    setIsRentedRateLocked(rCfg.locked);
    const unitsNum = Number(rentalUnits);
    if (Number.isFinite(unitsNum) && unitsNum > 0 && nextRate > 0) {
      setVAmount(String(Math.round(unitsNum * nextRate)));
    }
  };

  const handleToggleSetAndLockRentedRate = () => {
    const rCfg = loadRentedRateConfig(currentSiteKey);
    if (!isRentedRateLocked) {
      const numericRate = Math.max(0, Number(rentedDefaultRateInput) || 0);
      if (numericRate <= 0) return;
      const saved = persistRentedRateConfig(currentSiteKey, {
        perTripRate: rentalBasis === 'PER_TRIP' ? numericRate : rCfg.perTripRate,
        engageRate: rentalBasis === 'ENGAGE' ? numericRate : rCfg.engageRate,
        locked: true,
      });
      setRentedDefaultRateInput(
        String(rentalBasis === 'ENGAGE' ? saved.engageRate : saved.perTripRate)
      );
      setIsRentedRateLocked(true);

      const unitsNum = Number(rentalUnits);
      if (Number.isFinite(unitsNum) && unitsNum > 0) {
        setVAmount(String(Math.round(unitsNum * numericRate)));
      }
    } else {
      const unlocked = persistRentedRateConfig(currentSiteKey, {
        perTripRate: rCfg.perTripRate,
        engageRate: rCfg.engageRate,
        locked: false,
      });
      setIsRentedRateLocked(unlocked.locked);
    }
  };

  const handleRentedUnitsChange = (nextUnits: string) => {
    setRentalUnits(nextUnits);
    const uNum = Number(nextUnits);
    const rNum = Number(rentedDefaultRateInput);
    if (Number.isFinite(uNum) && uNum > 0 && Number.isFinite(rNum) && rNum > 0) {
      setVAmount(String(Math.round(uNum * rNum)));
    } else if (!nextUnits.trim()) {
      setVAmount('');
    }
  };

  const handleRentedRateChange = (nextRate: string) => {
    if (isRentedRateLocked) return;
    setRentedDefaultRateInput(nextRate);
    const uNum = Number(rentalUnits);
    const rNum = Number(nextRate);
    if (Number.isFinite(uNum) && uNum > 0 && Number.isFinite(rNum) && rNum > 0) {
      setVAmount(String(Math.round(uNum * rNum)));
    }
  };

  const workDoneClients = useMemo(
    () => loadWorkDoneClients(currentSiteKey),
    [currentSiteKey, refreshTick]
  );

  const resolveSiteKeyForParty = (partyName: string, fallbackSiteKey: string): string => {
    const cleanParty = extractCleanSiteName(partyName);
    const matched = workDoneClients.find(
      (c) => c.clientName.toUpperCase() === cleanParty
    );
    if (matched?.siteKey) {
      return extractCleanSiteName(matched.siteKey);
    }
    return cleanParty || extractCleanSiteName(fallbackSiteKey);
  };

  const getSuggestedAmountForClient = (name: string, locName?: string): string => {
    const clean = name.trim().toLowerCase();
    if (!clean) return '';
    const found = workDoneClients.find((c) => c.clientName.toLowerCase() === clean);
    if (!found) return '';
    const dueAmt =
      locName && locName.trim() && found.locations.length > 1
        ? getLocationDueForClient(found, locName)
        : found.balanceDue;
    return dueAmt > 0 ? String(Math.round(dueAmt)) : '';
  };

  const getLocationsForClientOption = (clientName: string): string[] => {
    const found = workDoneClients.find(
      (c) => c.clientName.toLowerCase() === clientName.trim().toLowerCase()
    );
    if (found && found.locations.length > 0) return found.locations;
    return resolveLocationsForSiteOrClient(clientName, clientName);
  };

  const handleReceivedRowPickClient = (rowId: string, chosenValue: string) => {
    const [rawClient, rawLoc] = chosenValue.split('||');
    const chosenClient = (rawClient || '').trim();
    // Default to '' (All Sites / Combined Total); user can optionally select a specific site
    const resolvedLoc = (rawLoc || '').trim();

    setReceivedRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        const suggested = getSuggestedAmountForClient(chosenClient, resolvedLoc);
        return {
          ...r,
          partyName: chosenClient,
          siteLocation: resolvedLoc,
          amount: suggested || r.amount,
        };
      })
    );
  };

  const handleAddReceivedSiteRow = () => {
    setReceivedRows((prev) => [
      ...prev,
      {
        id: `ROW-${Date.now()}-${prev.length + 1}`,
        partyName: '',
        siteLocation: '',
        amount: '',
      },
    ]);
  };

  const handleRemoveReceivedSiteRow = (rowId: string) => {
    setReceivedRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const handleAddStaffRow = () => {
    setStaffRows((prev) => [
      ...prev,
      {
        id: `STF-${Date.now()}-${prev.length + 1}`,
        workerName: '',
        amount: '',
      },
    ]);
  };

  const handleRemoveStaffRow = (rowId: string) => {
    setStaffRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const handleSaveWorkerName = (nameToSave: string) => {
    const trimmed = String(nameToSave || '').trim();
    if (!trimmed) return;
    const nextList = persistSavedWorkers(currentSiteKey, [...savedWorkers, trimmed]);
    setSavedWorkers(nextList);
  };

  const handleStartEditSavedWorker = (idx: number) => {
    setEditingWorkerIdx(idx);
    setEditingWorkerDraft(savedWorkers[idx] || '');
  };

  const handleCommitEditSavedWorker = (idx: number) => {
    const trimmed = String(editingWorkerDraft || '').trim();
    const oldName = savedWorkers[idx];
    if (!trimmed) {
      handleDeleteSavedWorker(idx);
      return;
    }
    const nextList = persistSavedWorkers(
      currentSiteKey,
      savedWorkers.map((item, i) => (i === idx ? trimmed : item))
    );
    setSavedWorkers(nextList);
    setStaffRows((prev) =>
      prev.map((r) => (r.workerName === oldName ? { ...r, workerName: trimmed } : r))
    );
    setEditingWorkerIdx(null);
    setEditingWorkerDraft('');
  };

  const handleDeleteSavedWorker = (idx: number) => {
    const removedName = savedWorkers[idx];
    const nextList = persistSavedWorkers(
      currentSiteKey,
      savedWorkers.filter((_, i) => i !== idx)
    );
    setSavedWorkers(nextList);
    if (editingWorkerIdx === idx) {
      setEditingWorkerIdx(null);
      setEditingWorkerDraft('');
    }
    setStaffRows((prev) =>
      prev.map((r) => (r.workerName === removedName ? { ...r, workerName: '' } : r))
    );
  };

  const computedReceivedTotal = useMemo(
    () =>
      receivedRows.reduce((sum, r) => {
        const n = Number(r.amount);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    [receivedRows]
  );

  const computedStaffTotal = useMemo(
    () =>
      staffRows.reduce((sum, r) => {
        const n = Number(r.amount);
        return sum + (Number.isFinite(n) && n > 0 ? n : 0);
      }, 0),
    [staffRows]
  );

  const upsertVoucherToCloud = async (siteKey: string, voucher: VoucherEntry) => {
    if (!supabase) return;
    try {
      cloudStorage.markLocalWrite();
      await (supabase as any).from('vouchers').upsert({
        id: voucher.id,
        site_name: extractCleanSiteName(siteKey),
        voucher_no: voucher.voucherNo,
        date: voucher.date,
        site_location: voucher.siteLocation || '',
        direction: voucher.direction,
        category: voucher.category,
        party_name: voucher.partyName || '',
        amount: Math.round(Number(voucher.amount) || 0),
        reference_no: voucher.referenceNo || '',
        notes: voucher.notes || '',
        linked_expense_id: voucher.linkedExpenseId || '',
        raw_data: voucher,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
    } catch (err) {
      console.warn('[VoucherPage] vouchers upsert error:', err);
    }
  };

  const deleteVoucherFromCloud = async (voucherId: string) => {
    if (!supabase) return;
    try {
      cloudStorage.markLocalWrite();
      await (supabase as any).from('vouchers').delete().eq('id', voucherId);
    } catch (err) {
      console.warn('[VoucherPage] vouchers delete error:', err);
    }
  };

  const writeVouchersForSite = (siteKey: string, list: VoucherEntry[]) => {
    const cleanSite = extractCleanSiteName(siteKey);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_site_vouchers_${cleanSite}`, JSON.stringify(list));
      } catch {}
    });
    setRefreshTick((t) => t + 1);
  };

  const syncGivenVoucherToOwnerExpense = (voucher: VoucherEntry, removeOnly = false) => {
    const voucherSite = extractCleanSiteName(voucher.siteKey || currentSiteKey);
    const cleanSite = voucher.category === 'STAFF_LABOUR' ? 'COMPANY' : voucherSite;
    const expKey = `concrete360_owner_expenses_${cleanSite}`;
    try {
      const raw = localStorage.getItem(expKey);
      const list: OwnerExpenseItem[] = raw ? JSON.parse(raw) || [] : [];
      const targetId = voucher.linkedExpenseId || `VCH-EXP-${voucher.id}`;
      const filtered = list.filter((e) => e.id !== targetId);

      // Also clean up any legacy site-bucket copy if deleting/moving a Staff/Labour voucher
      if (voucher.category === 'STAFF_LABOUR' && voucherSite && voucherSite !== 'COMPANY') {
        const legacyKey = `concrete360_owner_expenses_${voucherSite}`;
        const legacyRaw = localStorage.getItem(legacyKey);
        if (legacyRaw) {
          const legacyList: OwnerExpenseItem[] = JSON.parse(legacyRaw) || [];
          const nextLegacy = legacyList.filter((e) => e.id !== targetId);
          cloudStorage.runWithoutCloudQueue(() => {
            localStorage.setItem(legacyKey, JSON.stringify(nextLegacy));
          });
        }
      }

      if (removeOnly || voucher.direction !== 'GIVEN' || voucher.category === 'RENTED_VEHICLE') {
        cloudStorage.runWithoutCloudQueue(() => {
          localStorage.setItem(expKey, JSON.stringify(filtered));
        });
        if (supabase) {
          cloudStorage.markLocalWrite();
          void (supabase as any).from('owner_expenses').delete().eq('id', targetId);
        }
        return;
      }

      const ownerEntry: OwnerExpenseItem = {
        id: targetId,
        date: voucher.date,
        siteKey: cleanSite,
        category: mapVoucherCategoryToOwnerExpense(voucher.category),
        title: voucher.partyName || VOUCHER_CATEGORY_LABELS[voucher.category],
        amount: Math.round(voucher.amount),
        paymentMode: 'UPI',
        notes: voucher.notes || voucher.referenceNo || `Voucher ${voucher.voucherNo}`,
      };

      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(expKey, JSON.stringify([ownerEntry, ...filtered]));
      });
      if (supabase) {
        cloudStorage.markLocalWrite();
        void (supabase as any).from('owner_expenses').upsert({
          id: ownerEntry.id,
          site_name: cleanSite,
          date: ownerEntry.date,
          category: ownerEntry.category,
          title: ownerEntry.title,
          amount: ownerEntry.amount,
          payment_mode: ownerEntry.paymentMode,
          notes: ownerEntry.notes || '',
          source_voucher_id: voucher.id,
          raw_data: ownerEntry,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      }
    } catch {}
  };

  const openVoucherModal = (
    direction: VoucherDirectionType,
    presetCategory?: VoucherCategoryType
  ) => {
    const vehicles = loadTransitMixerVehicles(currentSiteKey);
    const dieselCfg = loadDieselRateConfig(currentSiteKey);
    const rentedCfg = loadRentedRateConfig(currentSiteKey);
    const defaultLoc = resolveLocationsForSiteOrClient(currentSiteKey, currentSiteKey)[0] || '';

    setEditingVoucherId(null);
    setEditingVoucherSiteKey(null);
    setEditingWorkerIdx(null);
    setEditingWorkerDraft('');
    setVDirection(direction);
    setVCategory(
      presetCategory || (direction === 'RECEIVED' ? 'CLIENT_PAYMENT' : 'STAFF_LABOUR')
    );
    setVDate(new Date().toISOString().split('T')[0]);
    setVSiteLocation(defaultLoc);
    setVRefNo('');
    setVNotes('');
    setSelectedVehicleNo(vehicles[0]?.vehicleNo || '');
    setDieselLitres('');
    setDieselRateInput(String(dieselCfg.rate));
    setIsDieselRateLocked(dieselCfg.locked);
    setRentedVehicleNo('');
    setLenderPartyName('');
    setRentalBasis('PER_TRIP');
    setRentalUnits('1');
    setRentedDefaultRateInput(String(rentedCfg.perTripRate));
    setIsRentedRateLocked(rentedCfg.locked);
    setReceivedRows([{ id: `ROW-${Date.now()}`, partyName: '', siteLocation: '', amount: '' }]);
    setStaffRows([{ id: `STF-${Date.now()}`, workerName: '', amount: '' }]);
    setVPartyName('');
    setVAmount('');
    setIsModalOpen(true);
  };

  const openEditVoucherModal = (entry: VoucherEntry) => {
    const dieselCfg = loadDieselRateConfig(entry.siteKey || currentSiteKey);
    const rentedCfg = loadRentedRateConfig(entry.siteKey || currentSiteKey);
    const basis: RentalBasisType = entry.rentalBasis || 'PER_TRIP';

    setEditingVoucherId(entry.id);
    setEditingVoucherSiteKey(extractCleanSiteName(entry.siteKey || currentSiteKey));
    setEditingWorkerIdx(null);
    setEditingWorkerDraft('');
    setVDirection(entry.direction);
    setVCategory(entry.category);
    setVDate(entry.date || new Date().toISOString().split('T')[0]);
    setVSiteLocation(entry.siteLocation || '');
    setVPartyName(entry.partyName);
    setVAmount(String(entry.amount));
    setSelectedVehicleNo(entry.vehicleNo || '');
    setDieselLitres(entry.litres !== undefined && entry.litres > 0 ? String(entry.litres) : '');
    setDieselRateInput(
      String(entry.dieselRate !== undefined && entry.dieselRate > 0 ? entry.dieselRate : dieselCfg.rate)
    );
    setIsDieselRateLocked(dieselCfg.locked);

    setRentedVehicleNo(entry.vehicleNo || '');
    setLenderPartyName(entry.lenderPartyName || entry.partyName || '');
    setRentalBasis(basis);
    setRentalUnits(entry.rentalUnits !== undefined && entry.rentalUnits > 0 ? String(entry.rentalUnits) : '1');
    setRentedDefaultRateInput(
      String(
        entry.rentalRate !== undefined && entry.rentalRate > 0
          ? entry.rentalRate
          : basis === 'ENGAGE'
            ? rentedCfg.engageRate
            : rentedCfg.perTripRate
      )
    );
    setIsRentedRateLocked(rentedCfg.locked);

    if (entry.allocations && entry.allocations.length > 0) {
      setReceivedRows(
        entry.allocations.map((a, idx) => ({
          id: a.id || `ROW-${idx}`,
          partyName: a.partyName,
          siteLocation: a.siteLocation || entry.siteLocation || '',
          amount: String(a.amount),
        }))
      );
      setStaffRows(
        entry.allocations.map((a, idx) => ({
          id: a.id || `STF-${idx}`,
          workerName: a.partyName,
          amount: String(a.amount),
        }))
      );
    } else {
      setReceivedRows([
        {
          id: `ROW-${Date.now()}`,
          partyName: entry.partyName,
          siteLocation: entry.siteLocation || '',
          amount: String(entry.amount),
        },
      ]);
      setStaffRows([
        {
          id: `STF-${Date.now()}`,
          workerName: entry.partyName,
          amount: String(entry.amount),
        },
      ]);
    }
    setVRefNo(entry.referenceNo || '');
    setVNotes(entry.notes || '');
    setIsModalOpen(true);
  };

  const handleSaveVoucher = (e: React.FormEvent) => {
    e.preventDefault();

    if (vCategory === 'RENTED_VEHICLE') {
      const cleanRentedVNo = rentedVehicleNo.trim().toUpperCase();
      const cleanParty = lenderPartyName.trim().toUpperCase();
      const unitsNum = Math.max(0, Number(rentalUnits) || 0);
      const rateNum = Math.max(0, Number(rentedDefaultRateInput) || 0);
      const computedRent = unitsNum > 0 && rateNum > 0 ? unitsNum * rateNum : 0;
      const numericAmt = Number(vAmount) > 0 ? Number(vAmount) : computedRent;
      if (!cleanRentedVNo || !cleanParty || !numericAmt || numericAmt <= 0) return;

      const targetSite = 'DIRECT_PARTY';
      const existingCfg = loadRentedRateConfig(targetSite);
      if (rateNum > 0) {
        persistRentedRateConfig(targetSite, {
          perTripRate: rentalBasis === 'PER_TRIP' ? rateNum : existingCfg.perTripRate,
          engageRate: rentalBasis === 'ENGAGE' ? rateNum : existingCfg.engageRate,
          locked: isRentedRateLocked,
        });
      }

      if (editingVoucherId && editingVoucherSiteKey && extractCleanSiteName(editingVoucherSiteKey) !== targetSite) {
        const oldCleanSite = extractCleanSiteName(editingVoucherSiteKey);
        const oldFiltered = readVouchersForSite(oldCleanSite).filter((row) => row.id !== editingVoucherId);
        writeVouchersForSite(oldCleanSite, oldFiltered);
      }

      const currentList = readVouchersForSite(targetSite);
      const existingItem = editingVoucherId
        ? currentList.find((row) => row.id === editingVoucherId)
        : undefined;

      const basisText = rentalBasis === 'ENGAGE' ? 'Engage' : 'Trip';
      const voucherId = editingVoucherId || `VCH-${Date.now()}`;
      const record: VoucherEntry = {
        id: voucherId,
        voucherNo:
          existingItem?.voucherNo ||
          `RCV-${Math.floor(1000 + Math.random() * 9000)}`,
        date: vDate,
        siteKey: targetSite,
        siteLocation: undefined,
        direction: 'RECEIVED',
        category: 'RENTED_VEHICLE',
        partyName: `${cleanParty} • V.No: ${cleanRentedVNo} (${unitsNum || 1} ${basisText} @ ₹${rateNum})`,
        vehicleNo: cleanRentedVNo,
        lenderPartyName: cleanParty,
        rentalBasis,
        rentalUnits: unitsNum > 0 ? unitsNum : 1,
        rentalRate: rateNum > 0 ? rateNum : undefined,
        amount: Math.round(numericAmt),
        referenceNo: vRefNo.trim(),
        notes: vNotes.trim(),
      };

      const nextList = editingVoucherId
        ? currentList.map((row) => (row.id === editingVoucherId ? record : row))
        : [record, ...currentList];

      writeVouchersForSite(targetSite, nextList);
      void upsertVoucherToCloud(targetSite, record);
      syncGivenVoucherToOwnerExpense(record, true);

      setIsModalOpen(false);
      setEditingVoucherId(null);
      setEditingVoucherSiteKey(null);
      return;
    }

    if (vDirection === 'RECEIVED') {
      const validLines = receivedRows
        .map((r) => ({
          id: r.id,
          partyName: r.partyName.trim().toUpperCase(),
          siteLocation: r.siteLocation.trim(),
          amount: Math.max(0, Number(r.amount) || 0),
        }))
        .filter((r) => r.partyName && r.amount > 0);

      if (validLines.length === 0) return;

      const existingItem =
        editingVoucherId && editingVoucherSiteKey
          ? readVouchersForSite(editingVoucherSiteKey).find((row) => row.id === editingVoucherId)
          : undefined;

      if (editingVoucherId && editingVoucherSiteKey) {
        const oldList = readVouchersForSite(editingVoucherSiteKey).filter(
          (row) => row.id !== editingVoucherId
        );
        writeVouchersForSite(editingVoucherSiteKey, oldList);
      }

      const groupedBySite = new Map<
        string,
        Array<{ id: string; partyName: string; siteLocation: string; amount: number }>
      >();
      validLines.forEach((ln) => {
        const sKey = resolveSiteKeyForParty(ln.partyName, currentSiteKey);
        const arr = groupedBySite.get(sKey) || [];
        arr.push(ln);
        groupedBySite.set(sKey, arr);
      });

      let groupIdx = 0;
      groupedBySite.forEach((lines, sKey) => {
        const siteList = readVouchersForSite(sKey);
        const totalForSite = lines.reduce((sum, l) => sum + l.amount, 0);
        const namesForSite = lines
          .map((l) => (l.siteLocation ? `${l.partyName} (${l.siteLocation})` : l.partyName))
          .join(' + ');
        const uniqueLocs = Array.from(
          new Set(lines.map((l) => l.siteLocation).filter(Boolean))
        ).join(', ');
        const voucherId =
          editingVoucherId && groupIdx === 0
            ? editingVoucherId
            : `VCH-${Date.now()}-${groupIdx}`;
        groupIdx += 1;

        const record: VoucherEntry = {
          id: voucherId,
          voucherNo:
            existingItem?.voucherNo ||
            `RCV-${Math.floor(1000 + Math.random() * 9000)}`,
          date: vDate,
          siteKey: sKey,
          siteLocation: uniqueLocs || undefined,
          direction: 'RECEIVED',
          category: 'CLIENT_PAYMENT',
          partyName: namesForSite,
          allocations: lines.map((l) => ({
            id: l.id,
            partyName: l.partyName,
            siteLocation: l.siteLocation || undefined,
            amount: Math.round(l.amount),
          })),
          amount: Math.round(totalForSite),
          referenceNo: vRefNo.trim(),
          notes: vNotes.trim(),
        };

        writeVouchersForSite(sKey, [record, ...siteList]);
        void upsertVoucherToCloud(sKey, record);
      });

      setIsModalOpen(false);
      setEditingVoucherId(null);
      setEditingVoucherSiteKey(null);
      return;
    }

    if (vCategory === 'STAFF_LABOUR') {
      const validStaffLines = staffRows
        .map((r) => ({
          id: r.id,
          workerName: r.workerName.trim(),
          amount: Math.max(0, Number(r.amount) || 0),
        }))
        .filter((r) => r.workerName && r.amount > 0);

      if (validStaffLines.length === 0) return;

      const nextWorkers = persistSavedWorkers('COMPANY', [
        ...savedWorkers,
        ...validStaffLines.map((w) => w.workerName),
      ]);
      setSavedWorkers(nextWorkers);

      // Staff / Labour payment is a Company-wide expense, never tied to a single site
      const targetSite = 'COMPANY';
      const oldSiteKey = editingVoucherSiteKey ? extractCleanSiteName(editingVoucherSiteKey) : null;
      const oldItem =
        editingVoucherId && oldSiteKey
          ? readVouchersForSite(oldSiteKey).find((row) => row.id === editingVoucherId)
          : undefined;

      if (editingVoucherId && oldSiteKey && oldSiteKey !== targetSite) {
        const oldFiltered = readVouchersForSite(oldSiteKey).filter((row) => row.id !== editingVoucherId);
        writeVouchersForSite(oldSiteKey, oldFiltered);
        if (oldItem) {
          syncGivenVoucherToOwnerExpense({ ...oldItem, siteKey: oldSiteKey }, true);
        }
      }

      const currentList = readVouchersForSite(targetSite);
      const existingItem =
        oldItem || (editingVoucherId ? currentList.find((row) => row.id === editingVoucherId) : undefined);

      const voucherId = editingVoucherId || `VCH-${Date.now()}`;
      const totalStaffAmt = validStaffLines.reduce((sum, w) => sum + w.amount, 0);
      const record: VoucherEntry = {
        id: voucherId,
        voucherNo:
          existingItem?.voucherNo ||
          `PAY-${Math.floor(1000 + Math.random() * 9000)}`,
        date: vDate,
        siteKey: targetSite,
        siteLocation: undefined,
        direction: 'GIVEN',
        category: 'STAFF_LABOUR',
        partyName: validStaffLines.map((w) => w.workerName).join(', '),
        allocations: validStaffLines.map((w) => ({
          id: w.id,
          partyName: w.workerName,
          amount: Math.round(w.amount),
        })),
        amount: Math.round(totalStaffAmt),
        referenceNo: vRefNo.trim(),
        notes: vNotes.trim(),
        linkedExpenseId: existingItem?.linkedExpenseId || `VCH-EXP-${voucherId}`,
      };

      const nextList = editingVoucherId && (!oldSiteKey || oldSiteKey === targetSite)
        ? currentList.map((row) => (row.id === editingVoucherId ? record : row))
        : [record, ...currentList.filter((row) => row.id !== voucherId)];

      writeVouchersForSite(targetSite, nextList);
      void upsertVoucherToCloud(targetSite, record);
      syncGivenVoucherToOwnerExpense(record, false);

      setIsModalOpen(false);
      setEditingVoucherId(null);
      setEditingVoucherSiteKey(null);
      return;
    }

    if (vCategory === 'DIESEL') {
      const litersNum = Math.max(0, Number(dieselLitres) || 0);
      const rateNum = Math.max(0, Number(dieselRateInput) || 0);
      const computedFromRate = litersNum > 0 && rateNum > 0 ? litersNum * rateNum : 0;
      const numericAmt = Number(vAmount) > 0 ? Number(vAmount) : computedFromRate;
      if (!numericAmt || numericAmt <= 0) return;

      const targetSite = extractCleanSiteName(editingVoucherSiteKey || currentSiteKey);
      persistDieselRateConfig(targetSite, {
        rate: rateNum > 0 ? rateNum : loadDieselRateConfig(targetSite).rate,
        locked: isDieselRateLocked,
      });

      const currentList = readVouchersForSite(targetSite);
      const existingItem = editingVoucherId
        ? currentList.find((row) => row.id === editingVoucherId)
        : undefined;

      const cleanVNo = selectedVehicleNo.trim().toUpperCase();
      const labelParts = [
        cleanVNo ? `V.No: ${cleanVNo}` : '',
        litersNum > 0 ? `${litersNum} L @ ₹${rateNum}/L` : '',
        vPartyName.trim(),
      ].filter(Boolean);

      const voucherId = editingVoucherId || `VCH-${Date.now()}`;
      const record: VoucherEntry = {
        id: voucherId,
        voucherNo:
          existingItem?.voucherNo ||
          `PAY-${Math.floor(1000 + Math.random() * 9000)}`,
        date: vDate,
        siteKey: targetSite,
        siteLocation: vSiteLocation.trim() || undefined,
        direction: 'GIVEN',
        category: 'DIESEL',
        partyName: labelParts.join(' • ') || VOUCHER_CATEGORY_LABELS.DIESEL,
        vehicleNo: cleanVNo || undefined,
        litres: litersNum > 0 ? litersNum : undefined,
        dieselRate: rateNum > 0 ? rateNum : undefined,
        amount: Math.round(numericAmt),
        referenceNo: vRefNo.trim(),
        notes: vNotes.trim(),
        linkedExpenseId: existingItem?.linkedExpenseId || `VCH-EXP-${voucherId}`,
      };

      const nextList = editingVoucherId
        ? currentList.map((row) => (row.id === editingVoucherId ? record : row))
        : [record, ...currentList];

      writeVouchersForSite(targetSite, nextList);
      void upsertVoucherToCloud(targetSite, record);
      syncGivenVoucherToOwnerExpense(record, false);

      setIsModalOpen(false);
      setEditingVoucherId(null);
      setEditingVoucherSiteKey(null);
      return;
    }

    const numericAmt = Number(vAmount);
    if (!numericAmt || numericAmt <= 0) return;

    const targetSite = extractCleanSiteName(editingVoucherSiteKey || currentSiteKey);
    const currentList = readVouchersForSite(targetSite);
    const existingItem = editingVoucherId
      ? currentList.find((row) => row.id === editingVoucherId)
      : undefined;

    const voucherId = editingVoucherId || `VCH-${Date.now()}`;
    const record: VoucherEntry = {
      id: voucherId,
      voucherNo:
        existingItem?.voucherNo ||
        `PAY-${Math.floor(1000 + Math.random() * 9000)}`,
      date: vDate,
      siteKey: targetSite,
      siteLocation: vSiteLocation.trim() || undefined,
      direction: 'GIVEN',
      category: vCategory,
      partyName: vPartyName.trim() || VOUCHER_CATEGORY_LABELS[vCategory],
      amount: Math.round(numericAmt),
      referenceNo: vRefNo.trim(),
      notes: vNotes.trim(),
      linkedExpenseId: existingItem?.linkedExpenseId || `VCH-EXP-${voucherId}`,
    };

    const nextList = editingVoucherId
      ? currentList.map((row) => (row.id === editingVoucherId ? record : row))
      : [record, ...currentList];

    writeVouchersForSite(targetSite, nextList);
    void upsertVoucherToCloud(targetSite, record);
    syncGivenVoucherToOwnerExpense(record, false);

    setIsModalOpen(false);
    setEditingVoucherId(null);
    setEditingVoucherSiteKey(null);
  };

  const handleDeleteVoucher = (entry: VoucherEntry) => {
    if (
      !window.confirm(
        `Delete voucher ${entry.voucherNo} (${entry.partyName} • ₹${entry.amount.toLocaleString('en-IN')})?`
      )
    ) {
      return;
    }
    const targetSite = extractCleanSiteName(entry.siteKey || currentSiteKey);
    const currentList = readVouchersForSite(targetSite);
    const nextList = currentList.filter((row) => row.id !== entry.id);
    writeVouchersForSite(targetSite, nextList);
    void deleteVoucherFromCloud(entry.id);

    if (entry.direction === 'GIVEN') {
      syncGivenVoucherToOwnerExpense(entry, true);
    }
  };

  const voucherSummary = useMemo(() => {
    const allSites = getAllVoucherSiteKeys(currentSiteKey);
    const collected: VoucherEntry[] = [];
    const locationOptionsSet = new Set<string>();

    allSites.forEach((sKey) => {
      resolveLocationsForSiteOrClient(sKey, sKey).forEach((l) => locationOptionsSet.add(l));
      const siteEntries = readVouchersForSite(sKey).filter((v) =>
        isWithinDateFilter(v.date, fromDate, toDate)
      );
      siteEntries.forEach((v) => {
        if (v.siteLocation) locationOptionsSet.add(v.siteLocation);
        v.allocations?.forEach((a) => {
          if (a.siteLocation) locationOptionsSet.add(a.siteLocation);
        });
      });
      collected.push(...siteEntries);
    });

    const receivedList = collected.filter((v) => v.direction === 'RECEIVED');
    const totalReceived = receivedList.reduce((sum, v) => sum + v.amount, 0);
    const rentedReceived = receivedList
      .filter((v) => v.category === 'RENTED_VEHICLE')
      .reduce((sum, v) => sum + v.amount, 0);

    const givenList = collected.filter((v) => v.direction === 'GIVEN');
    const totalGiven = givenList.reduce((sum, v) => sum + v.amount, 0);
    const staffGiven = givenList
      .filter((v) => v.category === 'STAFF_LABOUR')
      .reduce((sum, v) => sum + v.amount, 0);
    const dieselGiven = givenList
      .filter((v) => v.category === 'DIESEL')
      .reduce((sum, v) => sum + v.amount, 0);
    const otherGiven = givenList
      .filter((v) => v.category !== 'STAFF_LABOUR' && v.category !== 'DIESEL')
      .reduce((sum, v) => sum + v.amount, 0);

    const filteredRows = collected
      .filter((v) => {
        if (directionFilter !== 'ALL' && v.direction !== directionFilter) return false;
        if (!matchesVoucherCategoryView(v.category, viewCategoryFilter)) return false;
        if (locationFilter !== 'ALL') {
          const target = locationFilter.toLowerCase();
          const hasLoc =
            (v.siteLocation || '').toLowerCase().includes(target) ||
            (v.allocations || []).some(
              (a) => (a.siteLocation || '').toLowerCase() === target
            );
          if (!hasLoc) return false;
        }
        return true;
      })
      .sort((a, b) => parseComparableDate(b.date) - parseComparableDate(a.date));

    return {
      totalReceived: Math.round(totalReceived),
      rentedReceived: Math.round(rentedReceived),
      totalGiven: Math.round(totalGiven),
      staffGiven: Math.round(staffGiven),
      dieselGiven: Math.round(dieselGiven),
      otherGiven: Math.round(otherGiven),
      netBalance: Math.round(totalReceived - totalGiven),
      allLocations: Array.from(locationOptionsSet).sort(),
      filteredRows,
    };
  }, [currentSiteKey, directionFilter, viewCategoryFilter, locationFilter, fromDate, toDate, refreshTick]);

  const getCompanyProfileForVoucherPrint = (): Record<string, any> => {
    let compProfile: Record<string, any> = {
      name: 'BILGI BUILDCON RMC',
      plantMake: 'CONMAT BATCHING PLANT (0.75 m³)',
      address: 'SY NO 118/13 AINAPUR GRAM BURNAPUR ROAD, VIJAYAPURA-586104',
      division: 'Commercial Ready-Mix Concrete Batching & Supply Division',
      phonePrimary: '9931175133',
      phoneSecondary: '9591055133',
    };

    try {
      const savedProf = localStorage.getItem('concrete360_company_profile');
      if (savedProf) {
        const parsedP = JSON.parse(savedProf);
        compProfile = {
          ...compProfile,
          ...parsedP,
          name: parsedP.name || compProfile.name,
          plantMake: parsedP.plantMake ?? compProfile.plantMake,
          address: parsedP.address ?? compProfile.address,
          division: parsedP.division ?? compProfile.division,
          phonePrimary: parsedP.phonePrimary ?? parsedP.phone_primary ?? compProfile.phonePrimary,
          phoneSecondary: parsedP.phoneSecondary ?? parsedP.phone_secondary ?? compProfile.phoneSecondary,
        };
      }
    } catch {}

    return compProfile;
  };

  const handlePrintVouchers = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const compProfile = getCompanyProfileForVoucherPrint();
    const contacts = [compProfile.phonePrimary, compProfile.phoneSecondary]
      .map((n) => String(n || '').trim())
      .filter(Boolean)
      .join(' / ');

    const printedTotalAmount = voucherSummary.filteredRows.reduce(
      (sum, v) => sum + (Number(v.amount) || 0),
      0
    );

    const rowsHtml = voucherSummary.filteredRows
      .map(
        (v, idx) => `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${v.voucherNo}</strong></td>
            <td>${formatDateDMY(v.date)}</td>
            <td>${
              v.category === 'RENTED_VEHICLE' || v.siteKey === 'DIRECT_PARTY'
                ? 'Direct Party'
                : v.category === 'STAFF_LABOUR' || v.siteKey === 'COMPANY'
                  ? 'Company Expense'
                  : `${v.siteKey}${v.siteLocation ? `<br/><span style="color:#475569;font-size:8.5px;">${v.siteLocation}</span>` : ''}`
            }</td>
            <td>${VOUCHER_CATEGORY_LABELS[v.category]}</td>
            <td><strong>${v.partyName}</strong>${v.notes ? `<br/><span style="color:#64748b;font-size:8.5px;">${v.notes}</span>` : ''}</td>
            <td class="right"><strong>₹${v.amount.toLocaleString('en-IN')}</strong></td>
          </tr>
        `
      )
      .join('');

    const footerRowHtml =
      voucherSummary.filteredRows.length > 0
        ? `
          <tr class="total-row">
            <td colspan="6" class="right"><strong>Total Amount</strong></td>
            <td class="right"><strong>₹${Math.round(printedTotalAmount).toLocaleString('en-IN')}</strong></td>
          </tr>
        `
        : '';

    win.document.write(`
      <html>
        <head>
          <title>Payment Vouchers - ${compProfile.name}</title>
          <style>
            @page { size: A4; margin: 12mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10px; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 10px; }
            h1 { margin: 0; font-size: 17px; font-weight: 900; }
            .meta { font-size: 9px; color: #475569; margin-top: 3px; line-height: 1.35; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; }
            th { background: #0f172a; color: #fff; padding: 6px; text-align: left; font-size: 8.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 9.5px; }
            .total-row td { background: #f8fafc; font-size: 10px; border-top: 2px solid #0f172a; }
            .right { text-align: right; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>${compProfile.name}</h1>
            <div class="meta">
              ${[compProfile.division, compProfile.plantMake].filter(Boolean).join(' • ')}<br/>
              ${compProfile.address ? `Address: ${compProfile.address}` : ''}
              ${contacts ? ` | Contact: <strong>${contacts}</strong>` : ''}
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Voucher No</th>
                <th>Date</th>
                <th>Site / Location</th>
                <th>Category</th>
                <th>Party / Details</th>
                <th class="right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || '<tr><td colspan="7" style="text-align:center;padding:12px;">No vouchers found.</td></tr>'}
              ${footerRowHtml}
            </tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Card */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 text-[10px] font-mono font-bold uppercase tracking-wider inline-flex items-center gap-1">
              <Receipt className="w-3 h-3" />
              <span>All Sites Vouchers</span>
            </span>
          </div>
          <h2 className="text-2xl font-black text-white mt-2 tracking-tight">Payment Vouchers</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            All sites payments received (clients & rented vehicles) and payments given (staff, diesel, or other expenses).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openVoucherModal('RECEIVED', 'CLIENT_PAYMENT')}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-emerald-600/25 transition cursor-pointer"
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>+ Payment Received</span>
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal('RECEIVED', 'RENTED_VEHICLE')}
            className="px-4 py-2.5 bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Truck className="w-4 h-4" />
            <span>+ Rented Vehicle</span>
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal('GIVEN', 'STAFF_LABOUR')}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 shadow-lg shadow-blue-600/25 transition cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>+ Pay Staff</span>
          </button>

          <button
            type="button"
            onClick={() => openVoucherModal('GIVEN', 'DIESEL')}
            className="px-4 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Fuel className="w-4 h-4 text-amber-400" />
            <span>+ Diesel / Expense</span>
          </button>

          <button
            type="button"
            onClick={handlePrintVouchers}
            className="px-3.5 py-2.5 bg-[#121c2d] hover:bg-[#1a2842] border border-[#1b273d] text-slate-200 font-bold rounded-xl text-xs flex items-center gap-1.5 transition cursor-pointer"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {/* Main 3 KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono">
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Payment Received
            </span>
            <ArrowDownLeft className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black text-emerald-400 mt-2">
            ₹{voucherSummary.totalReceived.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block truncate">
            Rented Vehicle: ₹{voucherSummary.rentedReceived.toLocaleString('en-IN')} • All Sites Receipts
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Payment Given
            </span>
            <ArrowUpRight className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 mt-2">
            ₹{voucherSummary.totalGiven.toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block truncate">
            Staff: ₹{voucherSummary.staffGiven.toLocaleString('en-IN')} • Diesel: ₹{voucherSummary.dieselGiven.toLocaleString('en-IN')} • Other: ₹{voucherSummary.otherGiven.toLocaleString('en-IN')}
          </span>
        </div>

        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-2xl shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 uppercase font-bold tracking-wider">
              Net Voucher Balance
            </span>
            <Wallet className="w-4 h-4 text-cyan-400" />
          </div>
          <div
            className={`text-2xl font-black mt-2 ${
              voucherSummary.netBalance >= 0 ? 'text-cyan-300' : 'text-rose-400'
            }`}
          >
            {voucherSummary.netBalance < 0 ? '-' : ''}₹{Math.abs(voucherSummary.netBalance).toLocaleString('en-IN')}
          </div>
          <span className="text-[10px] text-slate-500 mt-1 block">
            Received minus Given (All Sites)
          </span>
        </div>
      </div>

      {/* Filter Strip */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] space-y-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 bg-[#070d1a] border border-[#1b273d] p-1 rounded-xl">
              {(['ALL', 'RECEIVED', 'GIVEN'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirectionFilter(dir)}
                  className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                    directionFilter === dir
                      ? 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {dir === 'ALL' ? 'All' : dir === 'RECEIVED' ? 'Received' : 'Given'}
                </button>
              ))}
            </div>

            <select
              value={viewCategoryFilter}
              onChange={(e) =>
                setViewCategoryFilter(e.target.value as VoucherViewCategoryFilter)
              }
              className="bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl text-white outline-none cursor-pointer text-xs"
            >
              {VIEW_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>

            {voucherSummary.allLocations.length > 0 && (
              <div className="flex items-center gap-1.5 bg-[#070d1a] border border-cyan-500/40 px-3 py-2 rounded-xl">
                <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <select
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  aria-label="Filter vouchers by site location"
                  className="bg-transparent text-cyan-200 font-bold outline-none cursor-pointer text-xs"
                >
                  <option value="ALL" className="bg-[#0b1322] text-white">
                    All Locations
                  </option>
                  {voucherSummary.allLocations.map((loc) => (
                    <option key={loc} value={loc} className="bg-[#0b1322] text-white">
                      {loc}
                    </option>
                  ))}
                </select>
              </div>
            )}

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

            {(fromDate || toDate || directionFilter !== 'ALL' || viewCategoryFilter !== 'ALL' || locationFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setDirectionFilter('ALL');
                  setViewCategoryFilter('ALL');
                  setLocationFilter('ALL');
                }}
                className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="text-slate-400">
            All Sites • Showing <strong className="text-white">{voucherSummary.filteredRows.length}</strong> voucher(s)
          </div>
        </div>

        {/* Data View Selector Chips */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1b273d]">
          <span className="text-[10px] text-slate-400 uppercase font-bold mr-1">
            Select Data:
          </span>
          {VIEW_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setViewCategoryFilter(opt.key)}
              className={`px-3 py-1 rounded-xl font-bold text-[11px] cursor-pointer transition border ${
                viewCategoryFilter === opt.key
                  ? 'bg-blue-600 text-white border-blue-400 shadow'
                  : 'bg-[#070d1a] text-slate-300 hover:text-white border-[#1b273d]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Vouchers Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            All Sites Voucher Log ({VIEW_CATEGORY_OPTIONS.find((o) => o.key === viewCategoryFilter)?.label || 'All Data'})
          </span>
          <span className="text-[11px] text-slate-400">
            {voucherSummary.filteredRows.length} Entry(ies)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Voucher #</th>
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-5">Site / Location</th>
                <th className="py-3.5 px-5">Type</th>
                <th className="py-3.5 px-5">Category</th>
                <th className="py-3.5 px-5">Party / Details</th>
                <th className="py-3.5 px-5 text-right">Amount (₹)</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {voucherSummary.filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 font-sans">
                    No vouchers logged yet. Click “+ Payment Received”, “+ Rented Vehicle”, “+ Pay Staff”, or “+ Diesel / Expense” to log one.
                  </td>
                </tr>
              ) : (
                voucherSummary.filteredRows.map((v) => {
                  const isReceived = v.direction === 'RECEIVED';
                  return (
                    <tr key={v.id} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-3.5 px-5 font-bold text-cyan-300">{v.voucherNo}</td>
                      <td className="py-3.5 px-5 text-slate-300">{formatDateDMY(v.date)}</td>
                      <td className="py-3.5 px-5">
                        {v.category === 'RENTED_VEHICLE' || v.siteKey === 'DIRECT_PARTY' ? (
                          <span className="inline-block px-2 py-0.5 rounded-lg bg-slate-800/80 text-slate-300 font-bold text-[11px]">
                            Direct Party
                          </span>
                        ) : v.category === 'STAFF_LABOUR' || v.siteKey === 'COMPANY' ? (
                          <span className="inline-block px-2 py-0.5 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-300 font-bold text-[11px]">
                            Company Expense
                          </span>
                        ) : (
                          <>
                            <div className="text-slate-300 font-bold">{v.siteKey}</div>
                            {v.siteLocation && (
                              <div className="text-[10px] text-cyan-300 mt-0.5">{v.siteLocation}</div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                            isReceived
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {isReceived ? 'RECEIVED' : 'GIVEN'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-amber-300">{VOUCHER_CATEGORY_LABELS[v.category]}</td>
                      <td className="py-3.5 px-5 font-sans">
                        <div className="font-bold text-white">{v.partyName}</div>
                        {v.allocations && v.allocations.length > 1 && (
                          <div className="text-[11px] text-cyan-300 font-mono">
                            {v.allocations
                              .map(
                                (a) =>
                                  `${a.partyName}${a.siteLocation ? ` [${a.siteLocation}]` : ''}: ₹${a.amount.toLocaleString('en-IN')}`
                              )
                              .join(' • ')}
                          </div>
                        )}
                        {(v.referenceNo || v.notes) && (
                          <div className="text-[11px] text-slate-400">
                            {[v.referenceNo, v.notes].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-3.5 px-5 text-right font-black ${
                          isReceived ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isReceived ? '+' : '-'}₹{v.amount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditVoucherModal(v)}
                            className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 cursor-pointer transition"
                            title="Edit Voucher"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVoucher(v)}
                            className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                            title="Delete Voucher"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Add / Edit Voucher Modal */}
      {isModalOpen && (
        <div
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-5 sm:p-8 font-sans"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-4xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-7 py-5 border-b border-[#1e293b]">
              <div>
                <h3 className="text-white font-bold text-lg">
                  {editingVoucherId
                    ? 'Edit Voucher'
                    : vCategory === 'RENTED_VEHICLE'
                      ? 'New Voucher (Direct Party)'
                      : vCategory === 'STAFF_LABOUR'
                        ? 'New Voucher (Company Expense)'
                        : `New Voucher (${currentSiteKey})`}
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  Payment received or given (staff, rented vehicle, diesel, other)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-xl bg-[#0b0f17] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveVoucher} className="p-7 space-y-5 text-sm overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setVDirection('RECEIVED');
                    setVCategory('CLIENT_PAYMENT');
                  }}
                  className={`py-3 px-4 rounded-2xl border font-bold cursor-pointer transition ${
                    vDirection === 'RECEIVED'
                      ? 'bg-emerald-600/20 border-emerald-400 text-emerald-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Payment Received
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVDirection('GIVEN');
                    if (vCategory === 'CLIENT_PAYMENT' || vCategory === 'RENTED_VEHICLE') {
                      setVCategory('STAFF_LABOUR');
                    }
                  }}
                  className={`py-3 px-4 rounded-2xl border font-bold cursor-pointer transition ${
                    vDirection === 'GIVEN'
                      ? 'bg-rose-600/20 border-rose-400 text-rose-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Payment Given
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">Date *</label>
                  <input
                    type="date"
                    required
                    value={vDate}
                    onChange={(e) => setVDate(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">Category *</label>
                  {vDirection === 'RECEIVED' ? (
                    <select
                      value={vCategory}
                      onChange={(e) => setVCategory(e.target.value as VoucherCategoryType)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-emerald-300 font-bold outline-none focus:border-cyan-500"
                    >
                      <option value="CLIENT_PAYMENT">Payment Received (Client)</option>
                      <option value="RENTED_VEHICLE">Rented Vehicle (Trip / Engage)</option>
                    </select>
                  ) : (
                    <select
                      value={vCategory}
                      onChange={(e) => setVCategory(e.target.value as VoucherCategoryType)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-amber-300 font-bold outline-none focus:border-cyan-500"
                    >
                      <option value="STAFF_LABOUR">Staff / Labour Payment</option>
                      <option value="DIESEL">Diesel</option>
                      <option value="HAULAGE_MATERIAL">Haulage / Material</option>
                      <option value="OTHER_EXPENSE">Other Expense</option>
                    </select>
                  )}
                </div>
              </div>

              {activeSiteLocations.length > 0 &&
                vCategory !== 'CLIENT_PAYMENT' &&
                vCategory !== 'RENTED_VEHICLE' &&
                vCategory !== 'STAFF_LABOUR' && (
                <div>
                  <label className="flex items-center gap-1.5 text-cyan-300 font-bold mb-1.5 text-xs">
                    <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Site Location / Campus ({currentSiteKey})</span>
                  </label>
                  <select
                    value={vSiteLocation}
                    onChange={(e) => setVSiteLocation(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-cyan-500/40 rounded-2xl px-4 py-3 text-cyan-200 font-bold outline-none focus:border-cyan-500 cursor-pointer"
                  >
                    {activeSiteLocations.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {vDirection === 'RECEIVED' && vCategory === 'RENTED_VEHICLE' ? (
                <div className="space-y-3.5 bg-[#0b0f17]/70 border border-[#1e293b] rounded-2xl p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Party Name (Rented To) *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Party name"
                        value={lenderPartyName}
                        onChange={(e) => setLenderPartyName(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white font-bold outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Vehicle No (V.NO) *
                      </label>
                      <input
                        type="text"
                        required
                        list="rented-vehicle-options"
                        placeholder="e.g. KA28AB1234"
                        value={rentedVehicleNo}
                        onChange={(e) => setRentedVehicleNo(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-amber-300 font-mono font-bold uppercase outline-none focus:border-cyan-500"
                      />
                      <datalist id="rented-vehicle-options">
                        {transitMixerList.map((t) => (
                          <option key={t.vehicleNo} value={t.vehicleNo} />
                        ))}
                      </datalist>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Per Trip or Engage *
                      </label>
                      <select
                        value={rentalBasis}
                        onChange={(e) => handleRentalBasisChange(e.target.value as RentalBasisType)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-bold outline-none focus:border-cyan-500"
                      >
                        <option value="PER_TRIP">Per Trip</option>
                        <option value="ENGAGE">Engage / Shift</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        {rentalBasis === 'ENGAGE' ? 'No. of Engagements *' : 'No. of Trips *'}
                      </label>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        required
                        value={rentalUnits}
                        onChange={(e) => handleRentedUnitsChange(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-mono font-bold outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-300 font-bold text-xs">
                          Default Rate ({rentalBasis === 'ENGAGE' ? 'Per Engage' : 'Per Trip'}) (₹) *
                        </label>
                        <button
                          type="button"
                          onClick={handleToggleSetAndLockRentedRate}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                            isRentedRateLocked
                              ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40'
                              : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                          }`}
                        >
                          {isRentedRateLocked ? (
                            <>
                              <Unlock className="w-3 h-3" />
                              <span>Edit Rate</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Set Rate & Lock</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        disabled={isRentedRateLocked}
                        value={rentedDefaultRateInput}
                        onChange={(e) => handleRentedRateChange(e.target.value)}
                        className={`w-full border rounded-2xl px-4 py-3 font-mono font-bold outline-none ${
                          isRentedRateLocked
                            ? 'bg-[#121824] border-amber-500/40 text-amber-300 cursor-not-allowed'
                            : 'bg-[#0b0f17] border-[#2a374a] text-white focus:border-cyan-500'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Payment Received (₹) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        placeholder="0"
                        value={vAmount}
                        onChange={(e) => setVAmount(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-emerald-400 font-mono font-bold outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>
                </div>
              ) : vDirection === 'RECEIVED' ? (
                <div className="space-y-3.5 bg-[#0b0f17]/70 border border-[#1e293b] rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-slate-200 font-bold text-xs">
                        Received From (Client / Party) & Amount *
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {workDoneClients.length} pending site(s)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddReceivedSiteRow}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Site & Amount</span>
                    </button>
                  </div>

                  {receivedRows.map((row, index) => {
                    const matchedClient = workDoneClients.find(
                      (c) => c.clientName.toLowerCase() === row.partyName.trim().toLowerCase()
                    );
                    const rowLocations = row.partyName
                      ? getLocationsForClientOption(row.partyName)
                      : [];
                    const selectValue = matchedClient ? matchedClient.clientName : row.partyName || '';

                    return (
                      <div
                        key={row.id}
                        className="bg-[#121824] border border-[#2a374a] rounded-2xl p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono uppercase text-cyan-400 font-bold">
                            Site #{index + 1}
                          </span>
                          {receivedRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveReceivedSiteRow(row.id)}
                              className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                              title="Remove site row"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className={rowLocations.length > 0 ? 'sm:col-span-5' : 'sm:col-span-8'}>
                            <label className="block text-xs text-slate-300 font-bold mb-1.5">
                              Party / Client Name *
                            </label>
                            <select
                              required
                              value={selectValue}
                              onChange={(e) => handleReceivedRowPickClient(row.id, e.target.value)}
                              className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-mono text-xs font-bold outline-none focus:border-cyan-500"
                            >
                              <option value="">-- Choose Client / Site from Total Work Done --</option>
                              {workDoneClients.map((c) => (
                                <option key={c.clientName} value={c.clientName}>
                                  {c.clientName} — Total Due: ₹
                                  {Math.round(c.balanceDue).toLocaleString('en-IN')}
                                  {c.locations.length > 1
                                    ? ` (All ${c.locations.length} Sites Combined)`
                                    : c.locations[0]
                                      ? ` (${c.locations[0]})`
                                      : ''}
                                </option>
                              ))}
                              {row.partyName &&
                                !workDoneClients.some(
                                  (c) => c.clientName.toLowerCase() === row.partyName.trim().toLowerCase()
                                ) && (
                                  <option value={row.partyName}>
                                    {row.partyName}
                                    {row.siteLocation ? ` (${row.siteLocation})` : ''}
                                  </option>
                                )}
                            </select>
                          </div>

                          {rowLocations.length > 0 && (
                            <div className="sm:col-span-4">
                              <label className="flex items-center gap-1 text-xs text-cyan-300 font-bold mb-1.5">
                                <MapPin className="w-3.5 h-3.5 text-cyan-400" />
                                <span>Site / Location (Optional)</span>
                              </label>
                              <select
                                value={row.siteLocation || ''}
                                onChange={(e) => {
                                  const locVal = e.target.value;
                                  const nextSuggested = getSuggestedAmountForClient(row.partyName, locVal);
                                  setReceivedRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id
                                        ? {
                                            ...r,
                                            siteLocation: locVal,
                                            amount: nextSuggested || r.amount,
                                          }
                                        : r
                                    )
                                  );
                                }}
                                className="w-full bg-[#0b0f17] border border-cyan-500/40 rounded-2xl px-4 py-3 text-cyan-200 font-mono text-xs font-bold outline-none focus:border-cyan-500 cursor-pointer"
                              >
                                <option value="">
                                  All Sites (Combined Total
                                  {matchedClient
                                    ? ` — ₹${Math.round(matchedClient.balanceDue).toLocaleString('en-IN')}`
                                    : ''}
                                  )
                                </option>
                                {rowLocations.map((loc) => {
                                  const locDue = matchedClient
                                    ? getLocationDueForClient(matchedClient, loc)
                                    : 0;
                                  return (
                                    <option key={loc} value={loc}>
                                      {loc}
                                      {matchedClient && rowLocations.length > 1
                                        ? ` — Due: ₹${Math.round(locDue).toLocaleString('en-IN')}`
                                        : ''}
                                    </option>
                                  );
                                })}
                              </select>
                            </div>
                          )}

                          <div className="sm:col-span-3">
                            <label className="block text-xs text-slate-300 font-bold mb-1.5">
                              Amount (₹) *
                            </label>
                            <input
                              type="number"
                              min="1"
                              step="any"
                              required
                              placeholder="0"
                              value={row.amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                setReceivedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, amount: val } : r))
                                );
                              }}
                              className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-emerald-400 font-mono font-bold outline-none focus:border-cyan-500"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#0b0f17] border border-[#2a374a] font-mono">
                    <span className="text-slate-300 text-xs">Total Received Amount:</span>
                    <strong className="text-emerald-400 text-base">
                      ₹{Math.round(computedReceivedTotal).toLocaleString('en-IN')}
                    </strong>
                  </div>
                </div>
              ) : vCategory === 'STAFF_LABOUR' ? (
                <div className="space-y-3.5 bg-[#0b0f17]/70 border border-[#1e293b] rounded-2xl p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-slate-200 font-bold text-xs">
                        Staff / Worker Name * & Amount (₹) *
                      </label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {savedWorkers.length} saved name(s)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddStaffRow}
                      className="px-3.5 py-1.5 rounded-xl bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Worker</span>
                    </button>
                  </div>

                  <datalist id="saved-staff-worker-names">
                    {savedWorkers.map((name, idx) => (
                      <option key={`${name}-${idx}`} value={name} />
                    ))}
                  </datalist>

                  {staffRows.map((row, index) => (
                    <div
                      key={row.id}
                      className="bg-[#121824] border border-[#2a374a] rounded-2xl p-4 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono uppercase text-amber-300 font-bold">
                          Staff / Worker #{index + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveWorkerName(row.workerName)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold cursor-pointer transition"
                            title="Save typed name to list"
                          >
                            Save Name
                          </button>
                          {staffRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveStaffRow(row.id)}
                              className="text-rose-400 hover:text-rose-300 p-1 cursor-pointer"
                              title="Remove worker row"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <div className="sm:col-span-2">
                          <label className="block text-xs text-slate-300 font-bold mb-1.5">
                            Staff / Worker Name *
                          </label>
                          <input
                            type="text"
                            required
                            list="saved-staff-worker-names"
                            placeholder="e.g. Staff salary / labour wages"
                            value={row.workerName}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStaffRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, workerName: val } : r))
                              );
                            }}
                            onBlur={(e) => handleSaveWorkerName(e.target.value)}
                            className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                          />
                        </div>

                        <div>
                          <label className="block text-xs text-slate-300 font-bold mb-1.5">
                            Amount (₹) *
                          </label>
                          <input
                            type="number"
                            min="1"
                            step="any"
                            required
                            placeholder="0"
                            value={row.amount}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStaffRows((prev) =>
                                prev.map((r) => (r.id === row.id ? { ...r, amount: val } : r))
                              );
                            }}
                            className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-rose-400 font-mono font-bold outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#0b0f17] border border-[#2a374a] font-mono">
                    <span className="text-slate-300 text-xs">Total Staff / Labour Amount:</span>
                    <strong className="text-rose-400 text-base">
                      ₹{Math.round(computedStaffTotal).toLocaleString('en-IN')}
                    </strong>
                  </div>

                  {savedWorkers.length > 0 && (
                    <div className="pt-2 border-t border-[#1e293b] space-y-2">
                      <span className="block text-xs font-bold text-slate-400">
                        Saved Staff / Worker Names (Company / All Staff)
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {savedWorkers.map((wName, idx) => (
                          <div
                            key={`${wName}-${idx}`}
                            className="flex items-center gap-1.5 bg-[#121824] border border-[#2a374a] rounded-xl px-3 py-1.5 text-xs"
                          >
                            {editingWorkerIdx === idx ? (
                              <>
                                <input
                                  type="text"
                                  value={editingWorkerDraft}
                                  onChange={(e) => setEditingWorkerDraft(e.target.value)}
                                  className="bg-[#0b0f17] border border-cyan-500 rounded-lg px-2 py-1 text-white text-xs outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCommitEditSavedWorker(idx)}
                                  className="text-emerald-400 hover:text-emerald-300 font-bold text-xs px-1 cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingWorkerIdx(null);
                                    setEditingWorkerDraft('');
                                  }}
                                  className="text-slate-400 hover:text-white text-xs px-1 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const blankIdx = staffRows.findIndex((r) => !r.workerName.trim());
                                    if (blankIdx >= 0) {
                                      const targetId = staffRows[blankIdx].id;
                                      setStaffRows((prev) =>
                                        prev.map((r) =>
                                          r.id === targetId ? { ...r, workerName: wName } : r
                                        )
                                      );
                                    } else {
                                      setStaffRows((prev) => [
                                        ...prev,
                                        {
                                          id: `STF-${Date.now()}-${prev.length + 1}`,
                                          workerName: wName,
                                          amount: '',
                                        },
                                      ]);
                                    }
                                  }}
                                  className="text-cyan-300 hover:text-white font-semibold cursor-pointer"
                                  title="Select worker name"
                                >
                                  {wName}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditSavedWorker(idx)}
                                  className="p-1 text-blue-400 hover:text-blue-300 cursor-pointer"
                                  title="Edit saved name"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSavedWorker(idx)}
                                  className="p-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                                  title="Delete saved name"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : vCategory === 'DIESEL' ? (
                <div className="space-y-3.5 bg-[#0b0f17]/70 border border-[#1e293b] rounded-2xl p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Vehicle No (V.NO) *
                      </label>
                      <select
                        required
                        value={selectedVehicleNo}
                        onChange={(e) => setSelectedVehicleNo(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-amber-300 font-mono text-xs font-bold outline-none focus:border-cyan-500"
                      >
                        <option value="">-- Select Vehicle No from Transit Mixer --</option>
                        {transitMixerList.map((t) => (
                          <option key={t.vehicleNo} value={t.vehicleNo}>
                            {t.vehicleNo}
                            {t.capacityM3 ? ` (${t.capacityM3} m³)` : ''}
                          </option>
                        ))}
                        <option value="PUMP / PLANT">PUMP / PLANT</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Diesel Litres (L)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="e.g. 50"
                        value={dieselLitres}
                        onChange={(e) => handleDieselLitresChange(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-cyan-300 font-mono font-bold outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-300 font-bold text-xs">
                          Diesel Rate (₹ / L) *
                        </label>
                        <button
                          type="button"
                          onClick={handleToggleSetAndLockDieselRate}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition ${
                            isDieselRateLocked
                              ? 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40'
                              : 'bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border-emerald-500/40'
                          }`}
                        >
                          {isDieselRateLocked ? (
                            <>
                              <Unlock className="w-3 h-3" />
                              <span>Edit Rate</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Set Rate & Lock</span>
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        disabled={isDieselRateLocked}
                        value={dieselRateInput}
                        onChange={(e) => handleDieselRateChange(e.target.value)}
                        className={`w-full border rounded-2xl px-4 py-3 font-mono font-bold outline-none ${
                          isDieselRateLocked
                            ? 'bg-[#121824] border-amber-500/40 text-amber-300 cursor-not-allowed'
                            : 'bg-[#0b0f17] border-[#2a374a] text-white focus:border-cyan-500'
                        }`}
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                        Amount (₹) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        placeholder="0"
                        value={vAmount}
                        onChange={(e) => setVAmount(e.target.value)}
                        className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-rose-400 font-mono font-bold outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-300 font-bold mb-1.5 text-xs">
                      Payee / Expense Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Site / material expense"
                      value={vPartyName}
                      onChange={(e) => setVPartyName(e.target.value)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-300 font-bold mb-1.5 text-xs">Amount (₹) *</label>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      required
                      placeholder="0"
                      value={vAmount}
                      onChange={(e) => setVAmount(e.target.value)}
                      className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-rose-400 font-mono font-bold outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">Reference / Bill No</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={vRefNo}
                    onChange={(e) => setVRefNo(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-bold mb-1.5 text-xs">Remarks</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={vNotes}
                    onChange={(e) => setVNotes(e.target.value)}
                    className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-2xl px-4 py-3 text-white outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#1e293b]">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-6 py-2.5 rounded-xl text-xs font-bold text-white cursor-pointer transition flex items-center gap-1.5 ${
                    vDirection === 'RECEIVED'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-blue-600 hover:bg-blue-500'
                  }`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{editingVoucherId ? 'Update Voucher' : 'Save Voucher'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default VoucherPage;
