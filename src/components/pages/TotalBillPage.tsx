import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, 
  RotateCcw, 
  Printer, 
  Plus, 
  X, 
  Trash2, 
  Edit3, 
  Eye, 
  FlaskConical,
  ArrowUpDown,
  Wallet,
  Check,
  CheckCircle2
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

type PaymentStatusType = 'CLEARED' | 'HALF_PAID' | 'PENDING';

interface PaymentRecord {
  paidAmount: number;
  status: PaymentStatusType;
  updatedAt?: string;
}

interface LedgerItem {
  id: string;
  type: 'INVOICE' | 'HAULAGE';
  vehicleNo: string;
  invoiceNo: string;
  date: string;
  clientName: string;
  mixGrade: string;
  volumeM3: number;
  grandTotal: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: PaymentStatusType;
  applyGst?: boolean;
  originalData?: any;
}

interface VehicleItem {
  id?: string;
  vehicleNo: string;
  equipmentType: string;
  rent?: number;
  tariff?: number;
}

export interface ConcreteSiteTest {
  id: string;
  testDate: string;
  siteKey: string;
  mixGrade: string;
  batchVehicleNo: string;
  slumpMm: number;
  concreteTempC: number;
  cube7DayMpa?: number;
  cube28DayMpa?: number;
  testStatus: 'PASSED' | 'PENDING' | 'FAILED';
  testedBy: string;
  remarks?: string;
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return '';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const isOwnerBrassOnlyTrip = (trip: any): boolean => {
  const idStr = String(trip?.id || '');
  const vehStr = String(trip?.vehicle || trip?.vehicle_number || trip?.vehicleNumber || '')
    .trim()
    .toUpperCase();
  const srcStr = String(trip?.purchasedFrom || trip?.purchased_from || '')
    .trim()
    .toUpperCase();
  return (
    idStr.startsWith('BILL-') ||
    idStr.startsWith('AUTO-REPORT-') ||
    vehStr === 'BRASS-HAULAGE' ||
    srcStr.startsWith('BILL ') ||
    srcStr === 'AUTO SITE REPORT'
  );
};

const readInvoicesForSite = (siteKey: string): any[] => {
  const target = extractCleanSiteName(siteKey);
  if (!target) return [];

  try {
    const directRaw = localStorage.getItem(`concrete360_site_invoices_${target}`);
    if (directRaw) {
      const parsed = JSON.parse(directRaw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }

    const merged = new Map<string, any>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('concrete360_site_invoices_')) continue;
      const suffixSite = extractCleanSiteName(k.replace('concrete360_site_invoices_', ''));
      if (suffixSite === target) {
        const arr = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(arr)) {
          arr.forEach((inv: any, idx: number) => {
            const keyId = String(inv?.id || inv?.invoiceNo || `${suffixSite}-${idx}`);
            merged.set(keyId, inv);
          });
        }
      }
    }
    return Array.from(merged.values());
  } catch {
    return [];
  }
};

const formatDateDDMMYYYY = (dateStr: string) => {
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

const sortByDateField = <T extends { date?: string; testDate?: string; id?: string }>(
  list: T[],
  direction: 'asc' | 'desc' = 'asc'
): T[] => {
  return [...list].sort((a, b) => {
    const rawA = a.date ?? a.testDate ?? '';
    const rawB = b.date ?? b.testDate ?? '';
    const diff = parseComparableDate(rawA) - parseComparableDate(rawB);
    if (diff !== 0) {
      return direction === 'asc' ? diff : -diff;
    }
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
};

const resolvePaymentState = (
  grandTotal: number,
  saved?: PaymentRecord
): { paidAmount: number; pendingAmount: number; paymentStatus: PaymentStatusType } => {
  const total = Math.max(0, Number(grandTotal) || 0);
  if (!saved) {
    return { paidAmount: 0, pendingAmount: total, paymentStatus: 'PENDING' };
  }

  if (saved.status === 'CLEARED') {
    return { paidAmount: total, pendingAmount: 0, paymentStatus: 'CLEARED' };
  }

  const paid = Math.min(Math.max(0, Number(saved.paidAmount) || 0), total);
  const pending = Math.max(0, total - paid);

  if (paid <= 0) {
    return { paidAmount: 0, pendingAmount: total, paymentStatus: 'PENDING' };
  }
  if (pending <= 0) {
    return { paidAmount: total, pendingAmount: 0, paymentStatus: 'CLEARED' };
  }
  return {
    paidAmount: paid,
    pendingAmount: pending,
    paymentStatus: 'HALF_PAID'
  };
};

export const TotalBillPage: React.FC = () => {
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
    return '';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [siteTests, setSiteTests] = useState<ConcreteSiteTest[]>([]);
  const [vehicleOptions, setVehicleOptions] = useState<VehicleItem[]>([]);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  const [tripData, setTripData] = useState({
    trip_date: new Date().toISOString().split('T')[0],
    vehicle_number: '',
    pump_type: 'Boom Pump',
    rent: 5000
  });

  // Quick Advance / Settlement Bar Input
  const [advanceInput, setAdvanceInput] = useState<string>('');

  // Payment Status Modal State
  const [paymentModalItem, setPaymentModalItem] = useState<LedgerItem | null>(null);
  const [draftPaidAmount, setDraftPaidAmount] = useState<string>('0');
  const [draftPaymentStatus, setDraftPaymentStatus] = useState<PaymentStatusType>('PENDING');

  const loadData = () => {
    const siteKey = getActiveSiteKey();
    setCurrentSiteKey(siteKey);
    try {
      let paymentMap: Record<string, PaymentRecord> = {};
      try {
        const payRaw = localStorage.getItem(`concrete360_site_payments_${siteKey}`);
        if (payRaw) paymentMap = JSON.parse(payRaw) || {};
      } catch {}

      // 1. Invoices
      const parsedInvoices = readInvoicesForSite(siteKey);
      const invoiceLedger: LedgerItem[] = Array.isArray(parsedInvoices)
        ? parsedInvoices.map((inv: any) => {
            const total = Number(inv.grandTotalINR || inv.grandTotal) || 0;
            const pay = resolvePaymentState(total, paymentMap[inv.id]);
            return {
              id: inv.id,
              type: 'INVOICE',
              vehicleNo: inv.vehicleNo || 'N/A',
              invoiceNo: inv.invoiceNo || inv.id,
              date: inv.date,
              clientName: inv.clientName || siteKey,
              mixGrade: inv.mixGrade || 'M25',
              volumeM3: Number(inv.volumeM3) || 0,
              grandTotal: total,
              paidAmount: pay.paidAmount,
              pendingAmount: pay.pendingAmount,
              paymentStatus: pay.paymentStatus,
              applyGst: inv.applyGst ?? true
            };
          })
        : [];

      // 2. Haulage / Rental Trips (exclude owner-only brass haulage entries)
      const savedTrips = localStorage.getItem(`concrete360_site_haulage_trips_${siteKey}`);
      const parsedTrips = savedTrips ? JSON.parse(savedTrips) : [];
      const haulageLedger: LedgerItem[] = Array.isArray(parsedTrips)
        ? parsedTrips
            .filter((trip: any) => !isOwnerBrassOnlyTrip(trip))
            .map((trip: any) => {
              const total = Number(trip.totalAmount || trip.rentAmount || trip.rent) || 0;
              const pay = resolvePaymentState(total, paymentMap[trip.id]);
              return {
                id: trip.id,
                type: 'HAULAGE',
                vehicleNo: trip.vehicle || trip.vehicle_number || trip.vehicleNumber || 'PUMP',
                invoiceNo: `RENT-${trip.vehicle || trip.vehicle_number || trip.vehicleNumber || 'PUMP'}`,
                date: trip.date || trip.tripDate,
                clientName: `${trip.pumpType || trip.rawMaterial || 'Pump'}`,
                mixGrade: 'Vehicle Rental & Haulage',
                volumeM3: 0,
                grandTotal: total,
                paidAmount: pay.paidAmount,
                pendingAmount: pay.pendingAmount,
                paymentStatus: pay.paymentStatus,
                originalData: trip
              };
            })
        : [];

      setLedgerItems(sortByDateField([...invoiceLedger, ...haulageLedger], sortDirection));

      // 3. QA / QC Concrete Tests
      const savedTests = localStorage.getItem(`concrete360_site_tests_${siteKey}`);
      if (savedTests) {
        const parsedT = JSON.parse(savedTests);
        if (Array.isArray(parsedT)) setSiteTests(sortByDateField(parsedT, sortDirection));
      } else {
        setSiteTests([]);
      }

      // 4. Vehicles
      const savedVehicles = localStorage.getItem(`concrete360_transit_mixers_${siteKey}`) || localStorage.getItem('concrete360_transit_mixers');
      if (savedVehicles) {
        const parsedV = JSON.parse(savedVehicles);
        if (Array.isArray(parsedV)) setVehicleOptions(parsedV);
      }
    } catch {
      setLedgerItems([]);
      setSiteTests([]);
    }
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    loadData();
    const handleSync = () => loadData();
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_transit_mixer_updated', handleSync);
    window.addEventListener('concrete360_site_tests_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_transit_mixer_updated', handleSync);
      window.removeEventListener('concrete360_site_tests_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [sortDirection, fromDate, toDate]);

  const persistPaymentMap = (nextMap: Record<string, PaymentRecord>) => {
    try {
      const payKey = `concrete360_site_payments_${currentSiteKey}`;
      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(payKey, JSON.stringify(nextMap));
      });
    } catch {}
  };

  const applySettlementToItems = (
    itemsToUpdate: LedgerItem[],
    totalAdvanceToAllocate: number,
    forceClearAll = false
  ) => {
    const payKey = `concrete360_site_payments_${currentSiteKey}`;
    let existingMap: Record<string, PaymentRecord> = {};
    try {
      const raw = localStorage.getItem(payKey);
      if (raw) existingMap = JSON.parse(raw) || {};
    } catch {}

    let remainingAdvance = Math.max(0, totalAdvanceToAllocate);
    const updatedIds = new Set(itemsToUpdate.map(it => it.id));

    const nextList = ledgerItems.map(row => {
      if (!updatedIds.has(row.id)) return row;
      const total = Math.max(0, Number(row.grandTotal) || 0);

      let paid = 0;
      if (forceClearAll) {
        paid = total;
      } else {
        paid = Math.min(total, remainingAdvance);
        remainingAdvance = Math.max(0, remainingAdvance - paid);
      }

      const pending = Math.max(0, total - paid);
      const status: PaymentStatusType =
        paid >= total && total > 0 ? 'CLEARED' : paid > 0 ? 'HALF_PAID' : 'PENDING';

      existingMap[row.id] = {
        paidAmount: paid,
        status,
        updatedAt: new Date().toISOString()
      };

      return {
        ...row,
        paidAmount: paid,
        pendingAmount: pending,
        paymentStatus: status
      };
    });

    persistPaymentMap(existingMap);
    setLedgerItems(nextList);
  };

  const handleOpenPaymentModal = (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN or EMPLOYEE accounts can update payment status.');
      return;
    }
    setPaymentModalItem(item);
    setDraftPaymentStatus(item.paymentStatus);
    setDraftPaidAmount(String(item.paidAmount));
  };

  const handleQuickPresetStatus = (preset: PaymentStatusType) => {
    if (!paymentModalItem) return;
    const total = paymentModalItem.grandTotal;
    setDraftPaymentStatus(preset);
    if (preset === 'CLEARED') {
      setDraftPaidAmount(String(total));
    } else if (preset === 'HALF_PAID') {
      setDraftPaidAmount(String(Math.round(total / 2)));
    } else {
      setDraftPaidAmount('0');
    }
  };

  const handleSavePaymentStatus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalItem) return;

    const total = Math.max(0, Number(paymentModalItem.grandTotal) || 0);
    let paid = Math.min(Math.max(0, Number(draftPaidAmount) || 0), total);
    let finalStatus: PaymentStatusType = draftPaymentStatus;

    if (draftPaymentStatus === 'CLEARED') {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (draftPaymentStatus === 'PENDING' && paid <= 0) {
      paid = 0;
      finalStatus = 'PENDING';
    } else if (paid >= total && total > 0) {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (paid > 0) {
      finalStatus = 'HALF_PAID';
    } else {
      paid = 0;
      finalStatus = 'PENDING';
    }

    const pending = Math.max(0, total - paid);

    const payKey = `concrete360_site_payments_${currentSiteKey}`;
    let existingMap: Record<string, PaymentRecord> = {};
    try {
      const existingRaw = localStorage.getItem(payKey);
      existingMap = existingRaw ? JSON.parse(existingRaw) || {} : {};
    } catch {}
    existingMap[paymentModalItem.id] = {
      paidAmount: paid,
      status: finalStatus,
      updatedAt: new Date().toISOString()
    };
    persistPaymentMap(existingMap);

    setLedgerItems(prev =>
      prev.map(row =>
        row.id === paymentModalItem.id
          ? {
              ...row,
              paidAmount: paid,
              pendingAmount: pending,
              paymentStatus: finalStatus
            }
          : row
      )
    );
    setPaymentModalItem(null);
  };

  const handleVehicleChange = (selectedVehicleNo: string) => {
    const found = vehicleOptions.find(v => v.vehicleNo === selectedVehicleNo);
    if (found) {
      setTripData(prev => ({
        ...prev,
        vehicle_number: found.vehicleNo,
        pump_type: found.equipmentType || prev.pump_type,
        rent: Number(found.rent || found.tariff || prev.rent || 0)
      }));
    } else {
      setTripData(prev => ({ ...prev, vehicle_number: selectedVehicleNo }));
    }
  };

  const handleOpenAddModal = () => {
    if (!canCreate) {
      alert('Permission Denied: Read-Only accounts cannot log trips.');
      return;
    }
    setEditingTripId(null);
    setTripData({
      trip_date: new Date().toISOString().split('T')[0],
      vehicle_number: '',
      pump_type: 'Boom Pump',
      rent: 5000
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit records.');
      return;
    }
    if (item.type !== 'HAULAGE' || !item.originalData) return;
    const trip = item.originalData;
    setEditingTripId(trip.id);
    setTripData({
      trip_date: trip.date || trip.tripDate || new Date().toISOString().split('T')[0],
      vehicle_number: trip.vehicle || trip.vehicle_number || trip.vehicleNumber || '',
      pump_type: trip.pumpType || 'Boom Pump',
      rent: Number(trip.totalAmount || trip.rentAmount || trip.rent || 5000)
    });
    setIsModalOpen(true);
  };

  const handleDeleteHaulageTrip = async (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can delete records.');
      return;
    }
    if (item.type !== 'HAULAGE') return;
    if (!window.confirm(`Are you sure you want to delete rental record for vehicle ${item.vehicleNo}?`)) return;

    try {
      const targetId = item.id || item.originalData?.id;
      const savedTrips = JSON.parse(localStorage.getItem(`concrete360_site_haulage_trips_${currentSiteKey}`) || '[]');
      const updatedTrips = savedTrips.filter((t: any) => t.id !== item.id && t.id !== item.originalData?.id);
      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(`concrete360_site_haulage_trips_${currentSiteKey}`, JSON.stringify(updatedTrips));
      });
      
      if (supabase && targetId) {
        await (supabase as any).from('haulage_trips').delete().eq('id', targetId);
        await cloudStorage.pullFromCloud();
      }

      loadData();
    } catch {}
  };

  const handleSaveTripRecord = async () => {
    if (!canCreate) return;
    if (editingTripId && !canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can modify records.');
      return;
    }

    const totalAmount = tripData.rent;
    const selectedVehicleNo = tripData.vehicle_number || 'KA-28-EX-0000';
    const savedTrips = JSON.parse(localStorage.getItem(`concrete360_site_haulage_trips_${currentSiteKey}`) || '[]');

    let updatedTrips;
    let targetTrip: any;
    if (editingTripId) {
      updatedTrips = savedTrips.map((t: any) => {
        if (t.id === editingTripId) {
          targetTrip = {
            ...t,
            date: tripData.trip_date,
            tripDate: tripData.trip_date,
            vehicle: selectedVehicleNo,
            vehicleNumber: selectedVehicleNo,
            pumpType: tripData.pump_type,
            materialName: tripData.pump_type || 'Pump Rental',
            rentAmount: tripData.rent,
            totalAmount: totalAmount
          };
          return targetTrip;
        }
        return t;
      });
    } else {
      targetTrip = {
        id: 'TRIP-' + Date.now(),
        date: tripData.trip_date,
        tripDate: tripData.trip_date,
        vehicle: selectedVehicleNo,
        vehicleNumber: selectedVehicleNo,
        rawMaterial: 'Pump Rental',
        materialName: tripData.pump_type || 'Pump Rental',
        pumpType: tripData.pump_type,
        rentAmount: tripData.rent,
        totalAmount: totalAmount
      };
      updatedTrips = [targetTrip, ...savedTrips];
    }

    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem(`concrete360_site_haulage_trips_${currentSiteKey}`, JSON.stringify(updatedTrips));
    });

    if (supabase && targetTrip) {
      await (supabase as any).from('haulage_trips').upsert({
        id: targetTrip.id,
        site_name: currentSiteKey,
        trip_date: targetTrip.date,
        vehicle_number: targetTrip.vehicle,
        material_name: targetTrip.pumpType || 'Pump Rental',
        purchased_from: 'RENTAL FLEET',
        day_trips: 1,
        brass_per_trip: 0,
        rate_per_brass: targetTrip.rentAmount,
        total_amount: targetTrip.totalAmount,
        raw_data: targetTrip,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      await cloudStorage.pullFromCloud();
    }

    loadData();
    setIsModalOpen(false);
  };

  // Filtered & Date-Sorted Ledger Items
  const filteredItems = useMemo(() => {
    const fromMs = fromDate ? parseComparableDate(fromDate) : 0;
    const toMs = toDate ? parseComparableDate(toDate) : 0;

    const matching = ledgerItems.filter(item => {
      const itemMs = parseComparableDate(item.date);
      if (!itemMs) return true;
      if (fromMs && itemMs < fromMs) return false;
      if (toMs && itemMs > toMs) return false;
      return true;
    });
    return sortByDateField(matching, sortDirection);
  }, [ledgerItems, fromDate, toDate, sortDirection]);

  // Filtered & Date-Sorted Quality Tests
  const filteredTests = useMemo(() => {
    const fromMs = fromDate ? parseComparableDate(fromDate) : 0;
    const toMs = toDate ? parseComparableDate(toDate) : 0;

    const matching = siteTests.filter(t => {
      const tMs = parseComparableDate(t.testDate);
      if (!tMs) return true;
      if (fromMs && tMs < fromMs) return false;
      if (toMs && tMs > toMs) return false;
      return true;
    });
    return sortByDateField(matching, sortDirection);
  }, [siteTests, fromDate, toDate, sortDirection]);

  const totalBillSum = filteredItems.reduce((sum, item) => sum + (Number(item.grandTotal) || 0), 0);
  const totalPaidSum = filteredItems.reduce((sum, item) => sum + (Number(item.paidAmount) || 0), 0);
  const totalPendingSum = filteredItems.reduce((sum, item) => sum + (Number(item.pendingAmount) || 0), 0);
  const totalVolDelivered = filteredItems.reduce((sum, item) => sum + (Number(item.volumeM3) || 0), 0);
  const hasAnyNonGstInvoice = filteredItems.some(
    item => item.type === 'INVOICE' && item.applyGst === false
  );

  const handlePrintSummary = () => {
    if (!canPrint) {
      alert('Permission Denied: Read-Only accounts cannot print records.');
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const invoiceRows = filteredItems.filter(item => item.type === 'INVOICE');
    const isNonGstReport = invoiceRows.some(inv => inv.applyGst === false);
    const isGstBill = !isNonGstReport;

    const totalTaxableAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? amt / 1.18 : amt);
    }, 0);

    const totalCgstAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? (amt - amt / 1.18) / 2 : 0);
    }, 0);

    const totalSgstAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? (amt - amt / 1.18) / 2 : 0);
    }, 0);

    let compProfile: Record<string, any> = {
      name: 'BILGI BUILDCON RMC',
      gstin: '29ABWFM2721J1ZA',
      address: 'SY NO 118/13 AINAPUR GRAM BURNAPUR ROAD, VIJAYAPURA-586104',
      division: 'Commercial Ready-Mix Concrete Batching & Supply Division',
      phonePrimary: '',
      phoneSecondary: '',
      bankName: 'KOTAK MAHINDRA BANK',
      accountName: 'M/s MOHAMMED JAFAR BASHEER AHMED BILGI',
      accountNo: '9449817122',
      accountNumber: '9449817122',
      ifscSwift: 'KKBK0008234',
      ifsc: 'KKBK0008234',
      branch: 'KOTAK MAHINDRA BANK LTD GROUND FLOOR, JALNAGAR, VIJAYAPURA-586101',
      nonGstBankName: '',
      nonGstAccountName: '',
      nonGstAccountNo: '',
      nonGstIfscSwift: '',
      nonGstBranch: ''
    };

    try {
      const savedProf = localStorage.getItem('concrete360_company_profile');
      const savedPhones = localStorage.getItem('concrete360_company_phones');
      const savedNonGstRaw = localStorage.getItem('concrete360_non_gst_bank');
      const parsedP = savedProf ? JSON.parse(savedProf) : {};
      const parsedPhones = savedPhones ? JSON.parse(savedPhones) : {};
      const parsedNonGst = savedNonGstRaw ? JSON.parse(savedNonGstRaw) : {};

      compProfile = {
        ...compProfile,
        ...parsedP,
        phonePrimary:
          parsedP.phonePrimary ||
          parsedP.phone_primary ||
          parsedPhones.phonePrimary ||
          '',
        phoneSecondary:
          parsedP.phoneSecondary ||
          parsedP.phone_secondary ||
          parsedPhones.phoneSecondary ||
          '',
        nonGstBankName:
          parsedP.nonGstBankName ||
          parsedP.non_gst_bank_name ||
          parsedNonGst.nonGstBankName ||
          '',
        nonGstAccountName:
          parsedP.nonGstAccountName ||
          parsedP.non_gst_account_name ||
          parsedNonGst.nonGstAccountName ||
          '',
        nonGstAccountNo:
          parsedP.nonGstAccountNo ||
          parsedP.non_gst_account_no ||
          parsedNonGst.nonGstAccountNo ||
          '',
        nonGstIfscSwift:
          parsedP.nonGstIfscSwift ||
          parsedP.non_gst_ifsc_swift ||
          parsedNonGst.nonGstIfscSwift ||
          '',
        nonGstBranch:
          parsedP.nonGstBranch ||
          parsedP.non_gst_branch ||
          parsedNonGst.nonGstBranch ||
          ''
      };
    } catch {}

    const companyContactNumbers = [compProfile.phonePrimary, compProfile.phoneSecondary]
      .map(n => String(n || '').trim())
      .filter(Boolean)
      .join(' / ');

    const activeBank = isGstBill
      ? {
          title: 'COMPANY REMITTANCE BANK ACCOUNT:',
          bankName: compProfile.bankName,
          accountName: compProfile.accountName,
          accountNo: compProfile.accountNo || compProfile.accountNumber || '',
          ifscSwift: compProfile.ifscSwift || compProfile.ifsc || '',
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

    const headerGstinAndContact = [
      isGstBill && compProfile.gstin ? `Company GSTIN: <strong>${compProfile.gstin}</strong>` : '',
      companyContactNumbers ? `Contact: <strong>${companyContactNumbers}</strong>` : ''
    ].filter(Boolean).join('  |  ');

    printWindow.document.write(`
      <html>
        <head>
          <title>${isNonGstReport ? 'ESTIMATED ' : ''}TOTAL BILL & SITE SUMMARY - ${currentSiteKey}</title>
          <style>
            @page {
              size: auto;
              margin: 5mm;
            }
            body { font-family: Helvetica, Arial, sans-serif; padding: 15px; color: #111; font-size: 11px; line-height: 1.4; margin: 0; }
            .top-header { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 8px; }
            .brand h1 { font-size: 20px; font-weight: 900; color: #0f172a; margin: 0; }
            .brand p { font-size: 9px; color: #475569; margin: 3px 0 0 0; }
            .doc-badge {
              display: inline-block;
              margin-top: 2px;
              font-size: 7.5px;
              font-weight: 500;
              letter-spacing: 0.8px;
              color: #94a3b8;
              background: transparent;
              border: none;
              padding: 0;
            }
            .orange-bar { border-bottom: 2px solid #f97316; margin-top: 10px; margin-bottom: 15px; }
            .parties { display: flex; justify-content: space-between; border: 1px solid #cbd5e1; margin-bottom: 15px; background: #f8fafc; }
            .party-box { width: 50%; padding: 10px; }
            .party-box:first-child { border-right: 1px solid #cbd5e1; }
            .party-title { font-weight: bold; font-size: 10px; color: #0f172a; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
            th { background: #0f172a; color: #ffffff; font-size: 9px; font-weight: bold; text-transform: uppercase; padding: 6px 8px; text-align: left; border: 1px solid #0f172a; }
            td { padding: 6px 8px; border: 1px solid #cbd5e1; font-size: 10px; }
            .text-right { text-align: right; }
            .text-center { text-align: center; }
            .bottom-section { display: flex; justify-content: ${hasRemittanceBank ? 'space-between' : 'flex-end'}; align-items: flex-start; gap: 20px; margin-top: 15px; }
            .bank-box { width: 55%; border: 1px solid #cbd5e1; padding: 10px; background: #f8fafc; font-size: 10px; }
            .totals-box { width: 42%; border: 1px solid #cbd5e1; }
            .totals-row { display: flex; justify-content: space-between; padding: 6px 10px; border-bottom: 1px solid #cbd5e1; font-size: 10px; }
            .totals-row:last-child { border-bottom: none; font-weight: bold; background: #f1f5f9; font-size: 11px; color: #0f172a; }
          </style>
        </head>
        <body>
          <div class="top-header">
            <div class="brand">
              <h1>${compProfile.name}</h1>
              ${isNonGstReport ? `<div class="doc-badge">ESTIMATED</div>` : ''}
              <p>${compProfile.division}<br/>
              Corporate Office: ${compProfile.address}${headerGstinAndContact ? `<br/>${headerGstinAndContact}` : ''}</p>
            </div>
            <div style="text-align: right; font-size: 10px;">
              Date: <strong>${formatDateDDMMYYYY(new Date().toISOString().split('T')[0])}</strong>
            </div>
          </div>
          <div class="orange-bar"></div>

          <div class="parties">
            <div class="party-box">
              <div class="party-title">BILLED TO (BUYER DETAILS):</div>
              <div><strong>${currentSiteKey}</strong></div>
              <div>Site Location: AINAPUR</div>
            </div>
            <div class="party-box">
              <div class="party-title">DISPATCH DESTINATION:</div>
              <div><strong>Project Site:</strong> ${currentSiteKey}</div>
              <div><strong>Total Ledger Entries:</strong> ${filteredItems.length} records</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 5%;">#</th>
                <th style="width: 15%;">Date</th>
                <th style="width: 20%;">Vehicle No</th>
                <th style="width: 30%;">Client / Equipment</th>
                <th style="width: 15%;">Volume</th>
                <th style="width: 15%;" class="text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${filteredItems.length === 0 ? `
                <tr><td colspan="6" style="text-align: center; padding: 15px;">No records found for this range.</td></tr>
              ` : filteredItems.map((item, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td>${formatDateDDMMYYYY(item.date)}</td>
                  <td><strong>${item.vehicleNo}</strong></td>
                  <td>${item.clientName}</td>
                  <td>${item.type === 'INVOICE' ? `${item.volumeM3} m³` : 'Rental'}</td>
                  <td class="text-right">₹${item.grandTotal.toLocaleString('en-IN')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="bottom-section">
            ${hasRemittanceBank ? `
              <div class="bank-box">
                <div style="font-weight: bold; font-size: 10px; color: #0f172a; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px;">${activeBank.title}</div>
                ${activeBank.bankName ? `<div>Bank Name: <strong>${activeBank.bankName}</strong></div>` : ''}
                ${activeBank.accountName ? `<div>Account Name: <strong>${activeBank.accountName}</strong></div>` : ''}
                ${activeBank.accountNo ? `<div>Account Number: <strong>${activeBank.accountNo}</strong></div>` : ''}
                ${(activeBank.ifscSwift || activeBank.branch) ? `<div>${activeBank.ifscSwift ? `IFSC / Swift: <strong>${activeBank.ifscSwift}</strong>` : ''}${(activeBank.ifscSwift && activeBank.branch) ? ' | ' : ''}${activeBank.branch ? `Branch: ${activeBank.branch}` : ''}</div>` : ''}
              </div>
            ` : ''}

            <div class="totals-box">
              <div class="totals-row"><span>Total Concrete Volume:</span><span>${totalVolDelivered.toFixed(2)} m³</span></div>
              ${isGstBill ? `
                <div class="totals-row"><span>Taxable Amount:</span><span>₹${Math.round(totalTaxableAmount).toLocaleString('en-IN')}</span></div>
                <div class="totals-row"><span>CGST (9%):</span><span>₹${Math.round(totalCgstAmount).toLocaleString('en-IN')}</span></div>
                <div class="totals-row"><span>SGST (9%):</span><span>₹${Math.round(totalSgstAmount).toLocaleString('en-IN')}</span></div>
              ` : ''}
              <div class="totals-row"><span>Cleared Amount:</span><span>₹${totalPaidSum.toLocaleString('en-IN')}</span></div>
              <div class="totals-row"><span>Pending Amount:</span><span>₹${totalPendingSum.toLocaleString('en-IN')}</span></div>
              <div class="totals-row"><span>TOTAL SITE FINANCIAL LEDGER:</span><span>₹${totalBillSum.toLocaleString('en-IN')}</span></div>
            </div>
          </div>

          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
            SITE FINANCIAL LEDGER ({currentSiteKey})
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2 flex-wrap">
            <span>Total Bill & Site QA Summary</span>
            {hasAnyNonGstInvoice && (
              <span className="text-[10px] font-mono font-medium uppercase tracking-wider text-slate-500">
                ESTIMATED
              </span>
            )}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {canCreate && (
            <button
              onClick={handleOpenAddModal}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer rounded-xl shadow-lg shadow-blue-600/25 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Log Haulage Trips</span>
            </button>
          )}

          {canPrint && (
            <button
              onClick={handlePrintSummary}
              className="px-4 py-2 bg-[#121d2f] hover:bg-[#1a2847] border border-[#1E293B] text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer rounded-xl transition"
            >
              <Printer className="w-4 h-4 text-cyan-400" />
              <span>Print QA Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Card Banner */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl space-y-5 font-mono">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
                Total Ledger ({currentSiteKey})
              </span>
              <div className="text-2xl font-black text-white mt-0.5">
                ₹{totalBillSum.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="border-t sm:border-t-0 sm:border-l border-[#17253d] pt-4 sm:pt-0 sm:pl-6">
            <span className="text-[10px] text-emerald-400 uppercase tracking-wider block font-bold">
              Cleared Amount
            </span>
            <div className="text-2xl font-black text-emerald-400 mt-0.5">
              ₹{totalPaidSum.toLocaleString('en-IN')}
            </div>
          </div>

          <div className="border-t lg:border-t-0 lg:border-l border-[#17253d] pt-4 lg:pt-0 lg:pl-6">
            <span className="text-[10px] text-amber-400 uppercase tracking-wider block font-bold">
              Pending / Balance Amount
            </span>
            <div className="text-2xl font-black text-amber-400 mt-0.5">
              ₹{totalPendingSum.toLocaleString('en-IN')}
            </div>
          </div>

          <div className="border-t sm:border-t-0 sm:border-l border-[#17253d] pt-4 sm:pt-0 sm:pl-6 text-left sm:text-right">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
              Total Billed Concrete Volume
            </span>
            <div className="text-xl font-black text-cyan-400 mt-0.5">
              {totalVolDelivered.toFixed(2)} <span className="text-xs text-slate-400 font-sans">m³</span>
            </div>
          </div>
        </div>

        {/* Quick Clear Full Amount or Enter Advance Given */}
        {canEditOrDelete && filteredItems.length > 0 && (
          <div className="pt-4 border-t border-[#17253d] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Advance Given (₹):</span>
              <input
                type="number"
                min={0}
                placeholder="Enter advance amount..."
                value={advanceInput}
                onChange={(e) => setAdvanceInput(e.target.value)}
                className="w-44 px-3 py-1.5 bg-[#070d1a] border border-[#1b273d] focus:border-cyan-500 rounded-xl text-cyan-300 font-bold outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const amt = Math.max(0, Number(advanceInput) || 0);
                  applySettlementToItems(filteredItems, amt, false);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 font-bold transition cursor-pointer flex items-center gap-1.5"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Apply Advance</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdvanceInput(String(totalBillSum));
                  applySettlementToItems(filteredItems, totalBillSum, true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Clear Full Amount (₹{totalBillSum.toLocaleString('en-IN')})</span>
              </button>

              {totalPaidSum > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceInput('0');
                    applySettlementToItems(filteredItems, 0, false);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white font-bold transition cursor-pointer"
                >
                  Reset Pending
                </button>
              )}
            </div>
          </div>
        )}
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
            onClick={() => setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-cyan-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
            title="Toggle date order"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
            <span>{sortDirection === 'asc' ? 'Date: 1-12 → 2-12' : 'Date: Latest First'}</span>
          </button>

          {(fromDate || toDate) && (
            <button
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
          Showing <strong className="text-white">{filteredItems.length}</strong> ledger records
        </div>
      </div>

      {/* Primary Financial Ledger Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Delivery & Equipment Invoices
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            {filteredItems.length} Entries
          </span>
        </div>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/50">
                <th className="py-4 px-6">Date</th>
                <th className="py-4 px-6">Vehicle No</th>
                <th className="py-4 px-6">Client / Equipment</th>
                <th className="py-4 px-6">Grade / Category</th>
                <th className="py-4 px-6">Volume</th>
                <th className="py-4 px-6">Payment Status</th>
                <th className="py-4 px-6">Amount</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-slate-500 font-sans">
                    No records found for this site in the selected date range.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#0e1728] transition-colors group">
                    <td className="py-4 px-6 text-slate-300 font-bold">
                      {formatDateDDMMYYYY(item.date)}
                    </td>
                    <td className="py-4 px-6 text-amber-400 font-black text-sm">
                      {item.vehicleNo}
                    </td>
                    <td className="py-4 px-6 font-sans font-bold text-cyan-300">
                      {item.clientName}
                    </td>
                    <td className="py-4 px-6 text-cyan-400">{item.mixGrade}</td>
                    <td className="py-4 px-6 font-bold">{item.type === 'INVOICE' ? `${item.volumeM3} m³` : '-'}</td>
                    <td className="py-4 px-6">
                      <button
                        type="button"
                        onClick={() => handleOpenPaymentModal(item)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                          item.paymentStatus === 'CLEARED'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                            : item.paymentStatus === 'HALF_PAID'
                              ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                        }`}
                        title="Click to clear full amount or enter advance amount"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>
                          {item.paymentStatus === 'CLEARED'
                            ? 'Cleared'
                            : item.paymentStatus === 'HALF_PAID'
                              ? 'Advance / Half Paid'
                              : 'Pending'}
                        </span>
                      </button>
                      {item.paymentStatus === 'HALF_PAID' && (
                        <div className="text-[10px] text-slate-400 mt-1">
                          Paid: ₹{item.paidAmount.toLocaleString('en-IN')} • Bal: <strong className="text-amber-300">₹{item.pendingAmount.toLocaleString('en-IN')}</strong>
                        </div>
                      )}
                      {item.paymentStatus === 'PENDING' && item.grandTotal > 0 && (
                        <div className="text-[10px] text-amber-400/90 mt-1">
                          Due: ₹{item.pendingAmount.toLocaleString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-extrabold">
                      ₹{item.grandTotal.toLocaleString('en-IN')}
                    </td>
                    <td className="py-4 px-6 text-right">
                      {item.type === 'HAULAGE' ? (
                        canEditOrDelete ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditModal(item)}
                              title="Edit Rental Record"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteHaulageTrip(item)}
                              title="Delete Rental Record"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[10px] inline-flex items-center gap-1 font-mono">
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Only</span>
                          </span>
                        )
                      ) : (
                        <span className="text-slate-600 text-[10px]">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* AT-SITE QUALITY ASSURANCE & CONCRETE TESTS REPORT IN DETAIL */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                Detailed At-Site Concrete Quality Testing Report
              </h3>
              <p className="text-[10px] text-slate-400 font-sans">
                Field slump & cube compressive verification as per IS 456 / IS 1199 specifications
              </p>
            </div>
          </div>
          <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-2.5 py-1 rounded-full font-bold uppercase">
            Quality Telemetry
          </span>
        </div>

        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/50">
                <th className="py-4 px-6">Test ID</th>
                <th className="py-4 px-6">Test Date</th>
                <th className="py-4 px-6">TM Truck #</th>
                <th className="py-4 px-6">Mix Grade</th>
                <th className="py-4 px-6">Slump (mm)</th>
                <th className="py-4 px-6">Temp (°C)</th>
                <th className="py-4 px-6">7d Strength</th>
                <th className="py-4 px-6">28d Strength</th>
                <th className="py-4 px-6 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredTests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500 font-sans">
                    No concrete quality test logs recorded for this site.
                  </td>
                </tr>
              ) : (
                filteredTests.map((test) => (
                  <tr key={test.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-4 px-6 font-bold text-white whitespace-nowrap">
                      {test.id}
                    </td>
                    <td className="py-4 px-6 text-slate-300">
                      {formatDateDDMMYYYY(test.testDate)}
                    </td>
                    <td className="py-4 px-6 text-amber-400 font-black">
                      {test.batchVehicleNo}
                    </td>
                    <td className="py-4 px-6">
                      <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                        {test.mixGrade}
                      </span>
                    </td>
                    <td className="py-4 px-6 font-bold text-cyan-300">
                      {test.slumpMm} mm
                    </td>
                    <td className="py-4 px-6 text-slate-300">
                      {test.concreteTempC}°C
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-bold">
                      {test.cube7DayMpa ? `${test.cube7DayMpa} MPa` : '—'}
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-bold">
                      {test.cube28DayMpa ? `${test.cube28DayMpa} MPa` : 'Pending'}
                    </td>
                    <td className="py-4 px-6 text-center">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        test.testStatus === 'PASSED'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                          : test.testStatus === 'PENDING'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                            : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                      }`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                        {test.testStatus}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Status Modal (Clear Amount / Advance Given / Half Paid / Pending) */}
      {paymentModalItem && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans">
          <div className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-white font-bold text-base">Clear Amount / Advance Given</h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {paymentModalItem.clientName} • Bill Total: ₹{paymentModalItem.grandTotal.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalItem(null)}
                className="text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePaymentStatus} className="p-6 space-y-4 text-xs font-mono">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('CLEARED')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'CLEARED'
                      ? 'bg-emerald-600/25 border-emerald-400 text-emerald-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Clear Full
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('HALF_PAID')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'HALF_PAID'
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Half Paid
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('PENDING')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'PENDING'
                      ? 'bg-amber-600/25 border-amber-400 text-amber-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Pending
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Advance / Received Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={paymentModalItem.grandTotal}
                  placeholder="Write advance amount given..."
                  value={draftPaidAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftPaidAmount(val);
                    const num = Math.max(0, Number(val) || 0);
                    if (num >= paymentModalItem.grandTotal && paymentModalItem.grandTotal > 0) {
                      setDraftPaymentStatus('CLEARED');
                    } else if (num > 0) {
                      setDraftPaymentStatus('HALF_PAID');
                    } else {
                      setDraftPaymentStatus('PENDING');
                    }
                  }}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-emerald-300 font-bold text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-[#0b1322] border border-[#1e293b] rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-slate-400">
                  <span>Bill Amount:</span>
                  <span className="text-white font-bold">₹{paymentModalItem.grandTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Advance / Paid Amount:</span>
                  <span className="font-bold">
                    ₹{Math.min(Math.max(0, Number(draftPaidAmount) || 0), paymentModalItem.grandTotal).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300 border-t border-[#1e293b] pt-1.5 font-bold">
                  <span>Balance To Give / Pending:</span>
                  <span>
                    ₹{Math.max(
                      0,
                      paymentModalItem.grandTotal -
                        Math.min(Math.max(0, Number(draftPaidAmount) || 0), paymentModalItem.grandTotal)
                    ).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentModalItem(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Payment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log / Edit Haulage Trips Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans animate-in fade-in">
          <div className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl relative">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-3">
                <div className="bg-cyan-500/10 p-2 rounded-xl text-cyan-400">
                  <Plus className="w-5 h-5" />
                </div>
                <h3 className="text-white font-semibold text-lg">
                  {editingTripId ? 'Edit Boom Pump / Rental Record' : 'Log Total Day Haulage Trips'}
                </h3>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Trip Date *</label>
                <input 
                  type="date"
                  value={tripData.trip_date}
                  onChange={(e) => setTripData({...tripData, trip_date: e.target.value})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Pump Type *</label>
                <select 
                  value={tripData.pump_type}
                  onChange={(e) => setTripData({...tripData, pump_type: e.target.value})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-amber-400 font-medium text-sm outline-none focus:border-cyan-500"
                >
                  <option value="Boom Pump">Boom Pump</option>
                  <option value="Stationary Pump">Stationary Pump</option>
                  <option value="Transit Mixer">Transit Mixer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Vehicle Details *</label>
                <select 
                  value={tripData.vehicle_number}
                  onChange={(e) => handleVehicleChange(e.target.value)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-cyan-500"
                >
                  <option value="">Select Concrete Pump / Vehicle No</option>
                  {vehicleOptions.map((v, idx) => (
                    <option key={idx} value={v.vehicleNo}>
                      {v.vehicleNo} ({v.equipmentType || 'Pump/Mixer'} {v.rent !== undefined ? `- ₹${v.rent}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Rent (₹) *</label>
                <input 
                  type="number"
                  value={tripData.rent}
                  onChange={(e) => setTripData({...tripData, rent: Number(e.target.value)})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-cyan-400 font-medium text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-[#0b1322] border border-[#1e293b] rounded-xl p-4 flex items-center justify-between font-mono">
                <div>
                  <span className="text-xs text-slate-400 block font-medium">Total Day Amount:</span>
                  <span className="text-xs text-slate-500">(Auto-linked from selected vehicle record)</span>
                </div>
                <div className="text-amber-400 font-bold text-lg">
                  ₹{tripData.rent.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#1e293b] bg-[#0b0f17]/50">
              <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-xl text-sm text-slate-300 hover:text-white transition cursor-pointer">
                Cancel
              </button>
              <button onClick={handleSaveTripRecord} className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-5 py-2 rounded-xl text-sm shadow-lg shadow-blue-600/30 transition cursor-pointer">
                {editingTripId ? 'Update Record' : 'Save Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TotalBillPage;import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, 
  RotateCcw, 
  Printer, 
  Plus, 
  X, 
  Trash2, 
  Edit3, 
  Eye, 
  FlaskConical,
  ArrowUpDown,
  Wallet,
  Check,
  CheckCircle2
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

type PaymentStatusType = 'CLEARED' | 'HALF_PAID' | 'PENDING';

interface PaymentRecord {
  paidAmount: number;
  status: PaymentStatusType;
  updatedAt?: string;
}

interface LedgerItem {
  id: string;
  type: 'INVOICE' | 'HAULAGE';
  vehicleNo: string;
  invoiceNo: string;
  date: string;
  clientName: string;
  mixGrade: string;
  volumeM3: number;
  grandTotal: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus: PaymentStatusType;
  applyGst?: boolean;
  originalData?: any;
}

interface VehicleItem {
  id?: string;
  vehicleNo: string;
  equipmentType: string;
  rent?: number;
  tariff?: number;
}

export interface ConcreteSiteTest {
  id: string;
  testDate: string;
  siteKey: string;
  mixGrade: string;
  batchVehicleNo: string;
  slumpMm: number;
  concreteTempC: number;
  cube7DayMpa?: number;
  cube28DayMpa?: number;
  testStatus: 'PASSED' | 'PENDING' | 'FAILED';
  testedBy: string;
  remarks?: string;
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return '';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const isOwnerBrassOnlyTrip = (trip: any): boolean => {
  const idStr = String(trip?.id || '');
  const vehStr = String(trip?.vehicle || trip?.vehicle_number || trip?.vehicleNumber || '')
    .trim()
    .toUpperCase();
  const srcStr = String(trip?.purchasedFrom || trip?.purchased_from || '')
    .trim()
    .toUpperCase();
  return (
    idStr.startsWith('BILL-') ||
    idStr.startsWith('AUTO-REPORT-') ||
    vehStr === 'BRASS-HAULAGE' ||
    srcStr.startsWith('BILL ') ||
    srcStr === 'AUTO SITE REPORT'
  );
};

const readInvoicesForSite = (siteKey: string): any[] => {
  const target = extractCleanSiteName(siteKey);
  if (!target) return [];

  try {
    const directRaw = localStorage.getItem(`concrete360_site_invoices_${target}`);
    if (directRaw) {
      const parsed = JSON.parse(directRaw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }

    const merged = new Map<string, any>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('concrete360_site_invoices_')) continue;
      const suffixSite = extractCleanSiteName(k.replace('concrete360_site_invoices_', ''));
      if (suffixSite === target) {
        const arr = JSON.parse(localStorage.getItem(k) || '[]');
        if (Array.isArray(arr)) {
          arr.forEach((inv: any, idx: number) => {
            const keyId = String(inv?.id || inv?.invoiceNo || `${suffixSite}-${idx}`);
            merged.set(keyId, inv);
          });
        }
      }
    }
    return Array.from(merged.values());
  } catch {
    return [];
  }
};

const formatDateDDMMYYYY = (dateStr: string) => {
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

const sortByDateField = <T extends { date?: string; testDate?: string; id?: string }>(
  list: T[],
  direction: 'asc' | 'desc' = 'asc'
): T[] => {
  return [...list].sort((a, b) => {
    const rawA = a.date ?? a.testDate ?? '';
    const rawB = b.date ?? b.testDate ?? '';
    const diff = parseComparableDate(rawA) - parseComparableDate(rawB);
    if (diff !== 0) {
      return direction === 'asc' ? diff : -diff;
    }
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
};

const resolvePaymentState = (
  grandTotal: number,
  saved?: PaymentRecord
): { paidAmount: number; pendingAmount: number; paymentStatus: PaymentStatusType } => {
  const total = Math.max(0, Number(grandTotal) || 0);
  if (!saved) {
    return { paidAmount: 0, pendingAmount: total, paymentStatus: 'PENDING' };
  }

  if (saved.status === 'CLEARED') {
    return { paidAmount: total, pendingAmount: 0, paymentStatus: 'CLEARED' };
  }

  const paid = Math.min(Math.max(0, Number(saved.paidAmount) || 0), total);
  const pending = Math.max(0, total - paid);

  if (paid <= 0) {
    return { paidAmount: 0, pendingAmount: total, paymentStatus: 'PENDING' };
  }
  if (pending <= 0) {
    return { paidAmount: total, pendingAmount: 0, paymentStatus: 'CLEARED' };
  }
  return {
    paidAmount: paid,
    pendingAmount: pending,
    paymentStatus: 'HALF_PAID'
  };
};

export const TotalBillPage: React.FC = () => {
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
    return '';
  };

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(getActiveSiteKey());
  const [ledgerItems, setLedgerItems] = useState<LedgerItem[]>([]);
  const [siteTests, setSiteTests] = useState<ConcreteSiteTest[]>([]);
  const [vehicleOptions, setVehicleOptions] = useState<VehicleItem[]>([]);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTripId, setEditingTripId] = useState<string | null>(null);
  const [tripData, setTripData] = useState({
    trip_date: new Date().toISOString().split('T')[0],
    vehicle_number: '',
    pump_type: 'Boom Pump',
    rent: 5000
  });

  // Quick Advance / Settlement Bar Input
  const [advanceInput, setAdvanceInput] = useState<string>('');

  // Payment Status Modal State
  const [paymentModalItem, setPaymentModalItem] = useState<LedgerItem | null>(null);
  const [draftPaidAmount, setDraftPaidAmount] = useState<string>('0');
  const [draftPaymentStatus, setDraftPaymentStatus] = useState<PaymentStatusType>('PENDING');

  const loadData = () => {
    const siteKey = getActiveSiteKey();
    setCurrentSiteKey(siteKey);
    try {
      let paymentMap: Record<string, PaymentRecord> = {};
      try {
        const payRaw = localStorage.getItem(`concrete360_site_payments_${siteKey}`);
        if (payRaw) paymentMap = JSON.parse(payRaw) || {};
      } catch {}

      // 1. Invoices
      const parsedInvoices = readInvoicesForSite(siteKey);
      const invoiceLedger: LedgerItem[] = Array.isArray(parsedInvoices)
        ? parsedInvoices.map((inv: any) => {
            const total = Number(inv.grandTotalINR || inv.grandTotal) || 0;
            const pay = resolvePaymentState(total, paymentMap[inv.id]);
            return {
              id: inv.id,
              type: 'INVOICE',
              vehicleNo: inv.vehicleNo || 'N/A',
              invoiceNo: inv.invoiceNo || inv.id,
              date: inv.date,
              clientName: inv.clientName || siteKey,
              mixGrade: inv.mixGrade || 'M25',
              volumeM3: Number(inv.volumeM3) || 0,
              grandTotal: total,
              paidAmount: pay.paidAmount,
              pendingAmount: pay.pendingAmount,
              paymentStatus: pay.paymentStatus,
              applyGst: inv.applyGst ?? true
            };
          })
        : [];

      // 2. Haulage / Rental Trips (exclude owner-only brass haulage entries)
      const savedTrips = localStorage.getItem(`concrete360_site_haulage_trips_${siteKey}`);
      const parsedTrips = savedTrips ? JSON.parse(savedTrips) : [];
      const haulageLedger: LedgerItem[] = Array.isArray(parsedTrips)
        ? parsedTrips
            .filter((trip: any) => !isOwnerBrassOnlyTrip(trip))
            .map((trip: any) => {
              const total = Number(trip.totalAmount || trip.rentAmount || trip.rent) || 0;
              const pay = resolvePaymentState(total, paymentMap[trip.id]);
              return {
                id: trip.id,
                type: 'HAULAGE',
                vehicleNo: trip.vehicle || trip.vehicle_number || trip.vehicleNumber || 'PUMP',
                invoiceNo: `RENT-${trip.vehicle || trip.vehicle_number || trip.vehicleNumber || 'PUMP'}`,
                date: trip.date || trip.tripDate,
                clientName: `${trip.pumpType || trip.rawMaterial || 'Pump'}`,
                mixGrade: 'Vehicle Rental & Haulage',
                volumeM3: 0,
                grandTotal: total,
                paidAmount: pay.paidAmount,
                pendingAmount: pay.pendingAmount,
                paymentStatus: pay.paymentStatus,
                originalData: trip
              };
            })
        : [];

      setLedgerItems(sortByDateField([...invoiceLedger, ...haulageLedger], sortDirection));

      // 3. QA / QC Concrete Tests
      const savedTests = localStorage.getItem(`concrete360_site_tests_${siteKey}`);
      if (savedTests) {
        const parsedT = JSON.parse(savedTests);
        if (Array.isArray(parsedT)) setSiteTests(sortByDateField(parsedT, sortDirection));
      } else {
        setSiteTests([]);
      }

      // 4. Vehicles
      const savedVehicles = localStorage.getItem(`concrete360_transit_mixers_${siteKey}`) || localStorage.getItem('concrete360_transit_mixers');
      if (savedVehicles) {
        const parsedV = JSON.parse(savedVehicles);
        if (Array.isArray(parsedV)) setVehicleOptions(parsedV);
      }
    } catch {
      setLedgerItems([]);
      setSiteTests([]);
    }
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    loadData();
    const handleSync = () => loadData();
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_transit_mixer_updated', handleSync);
    window.addEventListener('concrete360_site_tests_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_transit_mixer_updated', handleSync);
      window.removeEventListener('concrete360_site_tests_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, [sortDirection, fromDate, toDate]);

  const persistPaymentMap = (nextMap: Record<string, PaymentRecord>) => {
    try {
      const payKey = `concrete360_site_payments_${currentSiteKey}`;
      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(payKey, JSON.stringify(nextMap));
      });
    } catch {}
  };

  const applySettlementToItems = (
    itemsToUpdate: LedgerItem[],
    totalAdvanceToAllocate: number,
    forceClearAll = false
  ) => {
    const payKey = `concrete360_site_payments_${currentSiteKey}`;
    let existingMap: Record<string, PaymentRecord> = {};
    try {
      const raw = localStorage.getItem(payKey);
      if (raw) existingMap = JSON.parse(raw) || {};
    } catch {}

    let remainingAdvance = Math.max(0, totalAdvanceToAllocate);
    const updatedIds = new Set(itemsToUpdate.map(it => it.id));

    const nextList = ledgerItems.map(row => {
      if (!updatedIds.has(row.id)) return row;
      const total = Math.max(0, Number(row.grandTotal) || 0);

      let paid = 0;
      if (forceClearAll) {
        paid = total;
      } else {
        paid = Math.min(total, remainingAdvance);
        remainingAdvance = Math.max(0, remainingAdvance - paid);
      }

      const pending = Math.max(0, total - paid);
      const status: PaymentStatusType =
        paid >= total && total > 0 ? 'CLEARED' : paid > 0 ? 'HALF_PAID' : 'PENDING';

      existingMap[row.id] = {
        paidAmount: paid,
        status,
        updatedAt: new Date().toISOString()
      };

      return {
        ...row,
        paidAmount: paid,
        pendingAmount: pending,
        paymentStatus: status
      };
    });

    persistPaymentMap(existingMap);
    setLedgerItems(nextList);
  };

  const handleOpenPaymentModal = (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN or EMPLOYEE accounts can update payment status.');
      return;
    }
    setPaymentModalItem(item);
    setDraftPaymentStatus(item.paymentStatus);
    setDraftPaidAmount(String(item.paidAmount));
  };

  const handleQuickPresetStatus = (preset: PaymentStatusType) => {
    if (!paymentModalItem) return;
    const total = paymentModalItem.grandTotal;
    setDraftPaymentStatus(preset);
    if (preset === 'CLEARED') {
      setDraftPaidAmount(String(total));
    } else if (preset === 'HALF_PAID') {
      setDraftPaidAmount(String(Math.round(total / 2)));
    } else {
      setDraftPaidAmount('0');
    }
  };

  const handleSavePaymentStatus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalItem) return;

    const total = Math.max(0, Number(paymentModalItem.grandTotal) || 0);
    let paid = Math.min(Math.max(0, Number(draftPaidAmount) || 0), total);
    let finalStatus: PaymentStatusType = draftPaymentStatus;

    if (draftPaymentStatus === 'CLEARED') {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (draftPaymentStatus === 'PENDING' && paid <= 0) {
      paid = 0;
      finalStatus = 'PENDING';
    } else if (paid >= total && total > 0) {
      paid = total;
      finalStatus = 'CLEARED';
    } else if (paid > 0) {
      finalStatus = 'HALF_PAID';
    } else {
      paid = 0;
      finalStatus = 'PENDING';
    }

    const pending = Math.max(0, total - paid);

    const payKey = `concrete360_site_payments_${currentSiteKey}`;
    let existingMap: Record<string, PaymentRecord> = {};
    try {
      const existingRaw = localStorage.getItem(payKey);
      existingMap = existingRaw ? JSON.parse(existingRaw) || {} : {};
    } catch {}
    existingMap[paymentModalItem.id] = {
      paidAmount: paid,
      status: finalStatus,
      updatedAt: new Date().toISOString()
    };
    persistPaymentMap(existingMap);

    setLedgerItems(prev =>
      prev.map(row =>
        row.id === paymentModalItem.id
          ? {
              ...row,
              paidAmount: paid,
              pendingAmount: pending,
              paymentStatus: finalStatus
            }
          : row
      )
    );
    setPaymentModalItem(null);
  };

  const handleVehicleChange = (selectedVehicleNo: string) => {
    const found = vehicleOptions.find(v => v.vehicleNo === selectedVehicleNo);
    if (found) {
      setTripData(prev => ({
        ...prev,
        vehicle_number: found.vehicleNo,
        pump_type: found.equipmentType || prev.pump_type,
        rent: Number(found.rent || found.tariff || prev.rent || 0)
      }));
    } else {
      setTripData(prev => ({ ...prev, vehicle_number: selectedVehicleNo }));
    }
  };

  const handleOpenAddModal = () => {
    if (!canCreate) {
      alert('Permission Denied: Read-Only accounts cannot log trips.');
      return;
    }
    setEditingTripId(null);
    setTripData({
      trip_date: new Date().toISOString().split('T')[0],
      vehicle_number: '',
      pump_type: 'Boom Pump',
      rent: 5000
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit records.');
      return;
    }
    if (item.type !== 'HAULAGE' || !item.originalData) return;
    const trip = item.originalData;
    setEditingTripId(trip.id);
    setTripData({
      trip_date: trip.date || trip.tripDate || new Date().toISOString().split('T')[0],
      vehicle_number: trip.vehicle || trip.vehicle_number || trip.vehicleNumber || '',
      pump_type: trip.pumpType || 'Boom Pump',
      rent: Number(trip.totalAmount || trip.rentAmount || trip.rent || 5000)
    });
    setIsModalOpen(true);
  };

  const handleDeleteHaulageTrip = async (item: LedgerItem) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can delete records.');
      return;
    }
    if (item.type !== 'HAULAGE') return;
    if (!window.confirm(`Are you sure you want to delete rental record for vehicle ${item.vehicleNo}?`)) return;

    try {
      const targetId = item.id || item.originalData?.id;
      const savedTrips = JSON.parse(localStorage.getItem(`concrete360_site_haulage_trips_${currentSiteKey}`) || '[]');
      const updatedTrips = savedTrips.filter((t: any) => t.id !== item.id && t.id !== item.originalData?.id);
      cloudStorage.runWithoutCloudQueue(() => {
        localStorage.setItem(`concrete360_site_haulage_trips_${currentSiteKey}`, JSON.stringify(updatedTrips));
      });
      
      if (supabase && targetId) {
        await (supabase as any).from('haulage_trips').delete().eq('id', targetId);
        await cloudStorage.pullFromCloud();
      }

      loadData();
    } catch {}
  };

  const handleSaveTripRecord = async () => {
    if (!canCreate) return;
    if (editingTripId && !canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can modify records.');
      return;
    }

    const totalAmount = tripData.rent;
    const selectedVehicleNo = tripData.vehicle_number || 'KA-28-EX-0000';
    const savedTrips = JSON.parse(localStorage.getItem(`concrete360_site_haulage_trips_${currentSiteKey}`) || '[]');

    let updatedTrips;
    let targetTrip: any;
    if (editingTripId) {
      updatedTrips = savedTrips.map((t: any) => {
        if (t.id === editingTripId) {
          targetTrip = {
            ...t,
            date: tripData.trip_date,
            tripDate: tripData.trip_date,
            vehicle: selectedVehicleNo,
            vehicleNumber: selectedVehicleNo,
            pumpType: tripData.pump_type,
            materialName: tripData.pump_type || 'Pump Rental',
            rentAmount: tripData.rent,
            totalAmount: totalAmount
          };
          return targetTrip;
        }
        return t;
      });
    } else {
      targetTrip = {
        id: 'TRIP-' + Date.now(),
        date: tripData.trip_date,
        tripDate: tripData.trip_date,
        vehicle: selectedVehicleNo,
        vehicleNumber: selectedVehicleNo,
        rawMaterial: 'Pump Rental',
        materialName: tripData.pump_type || 'Pump Rental',
        pumpType: tripData.pump_type,
        rentAmount: tripData.rent,
        totalAmount: totalAmount
      };
      updatedTrips = [targetTrip, ...savedTrips];
    }

    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem(`concrete360_site_haulage_trips_${currentSiteKey}`, JSON.stringify(updatedTrips));
    });

    if (supabase && targetTrip) {
      await (supabase as any).from('haulage_trips').upsert({
        id: targetTrip.id,
        site_name: currentSiteKey,
        trip_date: targetTrip.date,
        vehicle_number: targetTrip.vehicle,
        material_name: targetTrip.pumpType || 'Pump Rental',
        purchased_from: 'RENTAL FLEET',
        day_trips: 1,
        brass_per_trip: 0,
        rate_per_brass: targetTrip.rentAmount,
        total_amount: targetTrip.totalAmount,
        raw_data: targetTrip,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      await cloudStorage.pullFromCloud();
    }

    loadData();
    setIsModalOpen(false);
  };

  // Filtered & Date-Sorted Ledger Items
  const filteredItems = useMemo(() => {
    const fromMs = fromDate ? parseComparableDate(fromDate) : 0;
    const toMs = toDate ? parseComparableDate(toDate) : 0;

    const matching = ledgerItems.filter(item => {
      const itemMs = parseComparableDate(item.date);
      if (!itemMs) return true;
      if (fromMs && itemMs < fromMs) return false;
      if (toMs && itemMs > toMs) return false;
      return true;
    });
    return sortByDateField(matching, sortDirection);
  }, [ledgerItems, fromDate, toDate, sortDirection]);

  // Filtered & Date-Sorted Quality Tests
  const filteredTests = useMemo(() => {
    const fromMs = fromDate ? parseComparableDate(fromDate) : 0;
    const toMs = toDate ? parseComparableDate(toDate) : 0;

    const matching = siteTests.filter(t => {
      const tMs = parseComparableDate(t.testDate);
      if (!tMs) return true;
      if (fromMs && tMs < fromMs) return false;
      if (toMs && tMs > toMs) return false;
      return true;
    });
    return sortByDateField(matching, sortDirection);
  }, [siteTests, fromDate, toDate, sortDirection]);

  const totalBillSum = filteredItems.reduce((sum, item) => sum + (Number(item.grandTotal) || 0), 0);
  const totalPaidSum = filteredItems.reduce((sum, item) => sum + (Number(item.paidAmount) || 0), 0);
  const totalPendingSum = filteredItems.reduce((sum, item) => sum + (Number(item.pendingAmount) || 0), 0);
  const totalVolDelivered = filteredItems.reduce((sum, item) => sum + (Number(item.volumeM3) || 0), 0);
  const hasAnyNonGstInvoice = filteredItems.some(
    item => item.type === 'INVOICE' && item.applyGst === false
  );

  const handlePrintSummary = () => {
    if (!canPrint) {
      alert('Permission Denied: Read-Only accounts cannot print records.');
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const invoiceRows = filteredItems.filter(item => item.type === 'INVOICE');
    const isNonGstReport = invoiceRows.some(inv => inv.applyGst === false);
    const isGstBill = !isNonGstReport;

    const totalTaxableAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? amt / 1.18 : amt);
    }, 0);

    const totalCgstAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? (amt - amt / 1.18) / 2 : 0);
    }, 0);

    const totalSgstAmount = filteredItems.reduce((sum, item) => {
      const amt = Number(item.grandTotal) || 0;
      const itemHasGst = item.type === 'INVOICE' ? item.applyGst !== false : false;
      return sum + (itemHasGst ? (amt - amt / 1.18) / 2 : 0);
    }, 0);

    let compProfile: Record<string, any> = {
      name: 'BILGI BUILDCON RMC',
      gstin: '29ABWFM2721J1ZA',
      address: 'SY NO 118/13 AINAPUR GRAM BURNAPUR ROAD, VIJAYAPURA-586104',
      division: 'Commercial Ready-Mix Concrete Batching & Supply Division',
      phonePrimary: '',
      phoneSecondary: '',
      bankName: 'KOTAK MAHINDRA BANK',
      accountName: 'M/s MOHAMMED JAFAR BASHEER AHMED BILGI',
      accountNo: '9449817122',
      accountNumber: '9449817122',
      ifscSwift: 'KKBK0008234',
      ifsc: 'KKBK0008234',
      branch: 'KOTAK MAHINDRA BANK LTD GROUND FLOOR, JALNAGAR, VIJAYAPURA-586101',
      nonGstBankName: '',
      nonGstAccountName: '',
      nonGstAccountNo: '',
      nonGstIfscSwift: '',
      nonGstBranch: ''
    };

    try {
      const savedProf = localStorage.getItem('concrete360_company_profile');
      const savedPhones = localStorage.getItem('concrete360_company_phones');
      const savedNonGstRaw = localStorage.getItem('concrete360_non_gst_bank');
      const parsedP = savedProf ? JSON.parse(savedProf) : {};
      const parsedPhones = savedPhones ? JSON.parse(savedPhones) : {};
      const parsedNonGst = savedNonGstRaw ? JSON.parse(savedNonGstRaw) : {};

      compProfile = {
        ...compProfile,
        ...parsedP,
        phonePrimary:
          parsedP.phonePrimary ||
          parsedP.phone_primary ||
          parsedPhones.phonePrimary ||
          '',
        phoneSecondary:
          parsedP.phoneSecondary ||
          parsedP.phone_secondary ||
          parsedPhones.phoneSecondary ||
          '',
        nonGstBankName:
          parsedP.nonGstBankName ||
          parsedP.non_gst_bank_name ||
          parsedNonGst.nonGstBankName ||
          '',
        nonGstAccountName:
          parsedP.nonGstAccountName ||
          parsedP.non_gst_account_name ||
          parsedNonGst.nonGstAccountName ||
          '',
        nonGstAccountNo:
          parsedP.nonGstAccountNo ||
          parsedP.non_gst_account_no ||
          parsedNonGst.nonGstAccountNo ||
          '',
        nonGstIfscSwift:
          parsedP.nonGstIfscSwift ||
          parsedP.non_gst_ifsc_swift ||
          parsedNonGst.nonGstIfscSwift ||
          '',
        nonGstBranch:
          parsedP.nonGstBranch ||
          parsedP.non_gst_branch ||
          parsedNonGst.nonGstBranch ||
          ''
      };
    } catch {}

    const companyContactNumbers = [compProfile.phonePrimary, compProfile.phoneSecondary]
      .map(n => String(n || '').trim())
      .filter(Boolean)
      .join(' / ');

    const activeBank = isGstBill
      ? {
          title: 'COMPANY REMITTANCE BANK ACCOUNT:',
          bankName: compProfile.bankName,
          accountName: compProfile.accountName,
          accountNo: compProfile.accountNo || compProfile.accountNumber || '',
          ifscSwift: compProfile.ifscSwift || compProfile.ifsc || '',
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

    const headerGstinAndContact = [
      isGstBill && compProfile.gstin ? `Company GSTIN: <strong>${compProfile.gstin}</strong>` : '',
      companyContactNumbers ? `Contact: <strong>${companyContactNumbers}</strong>` : ''
    ].filter(Boolean).join('  |  ');

    printWindow.document.write(`
      <html>
        <head>
          <title>${isNonGstReport ? 'ESTIMATED ' : ''}TOTAL BILL & SITE SUMMARY - ${currentSiteKey}</title>
          <style>
            @page {
              size: auto;
              margin: 5mm;
            }
            body { font-family: Helvetica, Arial, sans-serif; padding: 15px; color: #111; font-size: 11px; line-height: 1.4; margin: 0; }
            .top-header { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 8px; }
            .brand h1 { font-size: 20px; font-weight: 900; color: #0f172a; margin: 0; }
            .brand p { font-size: 9px; color: #475569; margin: 3px 0 0 0; }
            .doc-badge {
              display: inline-block;
              margin-top: 2px;
              font-size: 7.5px;
              font-weight: 500;
              letter-spacing: 0.8px;
              color: #94a3b8;
              background: transparent;
              border: none;
              padding: 0;
            }
            .orange-bar { border-bottom: 2px solid #f97316; margin-top: 10px; margin-bottom: 15px; }
            .parties { display: flex; justify-content: space-between; border: 1px solid #cbd5e1; margin-bottom: 15px; background: #f8fafc; }
            .party-box { width: 50%; padding: 10px; }
            .party-box:first-child { border-right: 1px solid #cbd5e1; }
            .party-title { font-weight: bold; font-size: 10px; color: #0f172a; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
            th { background: #0f172a; color: #ffffff; font-size: 9px; font-weight: bold; text-transform: uppercase; padding: 6px 8px; text-align: left; border: 1px solid #0f172a; }
            td { padding: 6px 8px; border: 1px solid #cbd5e1; font-size: 10px; }
            .text-right { text-align: right; }
            .text-center { text-align: center; }
            .bottom-section { display: flex; justify-content: ${hasRemittanceBank ? 'space-between' : 'flex-end'}; align-items: flex-start; gap: 20px; margin-top: 15px; }
            .bank-box { width: 55%; border: 1px solid #cbd5e1; padding: 10px; background: #f8fafc; font-size: 10px; }
            .totals-box { width: 42%; border: 1px solid #cbd5e1; }
            .totals-row { display: flex; justify-content: space-between; padding: 6px 10px; border-bottom: 1px solid #cbd5e1; font-size: 10px; }
            .totals-row:last-child { border-bottom: none; font-weight: bold; background: #f1f5f9; font-size: 11px; color: #0f172a; }
          </style>
        </head>
        <body>
          <div class="top-header">
            <div class="brand">
              <h1>${compProfile.name}</h1>
              ${isNonGstReport ? `<div class="doc-badge">ESTIMATED</div>` : ''}
              <p>${compProfile.division}<br/>
              Corporate Office: ${compProfile.address}${headerGstinAndContact ? `<br/>${headerGstinAndContact}` : ''}</p>
            </div>
            <div style="text-align: right; font-size: 10px;">
              Date: <strong>${formatDateDDMMYYYY(new Date().toISOString().split('T')[0])}</strong>
            </div>
          </div>
          <div class="orange-bar"></div>

          <div class="parties">
            <div class="party-box">
              <div class="party-title">BILLED TO (BUYER DETAILS):</div>
              <div><strong>${currentSiteKey}</strong></div>
              <div>Site Location: AINAPUR</div>
            </div>
            <div class="party-box">
              <div class="party-title">DISPATCH DESTINATION:</div>
              <div><strong>Project Site:</strong> ${currentSiteKey}</div>
              <div><strong>Total Ledger Entries:</strong> ${filteredItems.length} records</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 5%;">#</th>
                <th style="width: 15%;">Date</th>
                <th style="width: 20%;">Vehicle No</th>
                <th style="width: 30%;">Client / Equipment</th>
                <th style="width: 15%;">Volume</th>
                <th style="width: 15%;" class="text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${filteredItems.length === 0 ? `
                <tr><td colspan="6" style="text-align: center; padding: 15px;">No records found for this range.</td></tr>
              ` : filteredItems.map((item, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td>${formatDateDDMMYYYY(item.date)}</td>
                  <td><strong>${item.vehicleNo}</strong></td>
                  <td>${item.clientName}</td>
                  <td>${item.type === 'INVOICE' ? `${item.volumeM3} m³` : 'Rental'}</td>
                  <td class="text-right">₹${item.grandTotal.toLocaleString('en-IN')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="bottom-section">
            ${hasRemittanceBank ? `
              <div class="bank-box">
                <div style="font-weight: bold; font-size: 10px; color: #0f172a; text-transform: uppercase; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px;">${activeBank.title}</div>
                ${activeBank.bankName ? `<div>Bank Name: <strong>${activeBank.bankName}</strong></div>` : ''}
                ${activeBank.accountName ? `<div>Account Name: <strong>${activeBank.accountName}</strong></div>` : ''}
                ${activeBank.accountNo ? `<div>Account Number: <strong>${activeBank.accountNo}</strong></div>` : ''}
                ${(activeBank.ifscSwift || activeBank.branch) ? `<div>${activeBank.ifscSwift ? `IFSC / Swift: <strong>${activeBank.ifscSwift}</strong>` : ''}${(activeBank.ifscSwift && activeBank.branch) ? ' | ' : ''}${activeBank.branch ? `Branch: ${activeBank.branch}` : ''}</div>` : ''}
              </div>
            ` : ''}

            <div class="totals-box">
              <div class="totals-row"><span>Total Concrete Volume:</span><span>${totalVolDelivered.toFixed(2)} m³</span></div>
              ${isGstBill ? `
                <div class="totals-row"><span>Taxable Amount:</span><span>₹${Math.round(totalTaxableAmount).toLocaleString('en-IN')}</span></div>
                <div class="totals-row"><span>CGST (9%):</span><span>₹${Math.round(totalCgstAmount).toLocaleString('en-IN')}</span></div>
                <div class="totals-row"><span>SGST (9%):</span><span>₹${Math.round(totalSgstAmount).toLocaleString('en-IN')}</span></div>
              ` : ''}
              <div class="totals-row"><span>Cleared Amount:</span><span>₹${totalPaidSum.toLocaleString('en-IN')}</span></div>
              <div class="totals-row"><span>Pending Amount:</span><span>₹${totalPendingSum.toLocaleString('en-IN')}</span></div>
              <div class="totals-row"><span>TOTAL SITE FINANCIAL LEDGER:</span><span>₹${totalBillSum.toLocaleString('en-IN')}</span></div>
            </div>
          </div>

          <script>window.print();</script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
            SITE FINANCIAL LEDGER ({currentSiteKey})
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2 flex-wrap">
            <span>Total Bill & Site QA Summary</span>
            {hasAnyNonGstInvoice && (
              <span className="text-[10px] font-mono font-medium uppercase tracking-wider text-slate-500">
                ESTIMATED
              </span>
            )}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {canCreate && (
            <button
              onClick={handleOpenAddModal}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer rounded-xl shadow-lg shadow-blue-600/25 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>Log Haulage Trips</span>
            </button>
          )}

          {canPrint && (
            <button
              onClick={handlePrintSummary}
              className="px-4 py-2 bg-[#121d2f] hover:bg-[#1a2847] border border-[#1E293B] text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer rounded-xl transition"
            >
              <Printer className="w-4 h-4 text-cyan-400" />
              <span>Print QA Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Card Banner */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl shadow-xl space-y-5 font-mono">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
                Total Ledger ({currentSiteKey})
              </span>
              <div className="text-2xl font-black text-white mt-0.5">
                ₹{totalBillSum.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          <div className="border-t sm:border-t-0 sm:border-l border-[#17253d] pt-4 sm:pt-0 sm:pl-6">
            <span className="text-[10px] text-emerald-400 uppercase tracking-wider block font-bold">
              Cleared Amount
            </span>
            <div className="text-2xl font-black text-emerald-400 mt-0.5">
              ₹{totalPaidSum.toLocaleString('en-IN')}
            </div>
          </div>

          <div className="border-t lg:border-t-0 lg:border-l border-[#17253d] pt-4 lg:pt-0 lg:pl-6">
            <span className="text-[10px] text-amber-400 uppercase tracking-wider block font-bold">
              Pending / Balance Amount
            </span>
            <div className="text-2xl font-black text-amber-400 mt-0.5">
              ₹{totalPendingSum.toLocaleString('en-IN')}
            </div>
          </div>

          <div className="border-t sm:border-t-0 sm:border-l border-[#17253d] pt-4 sm:pt-0 sm:pl-6 text-left sm:text-right">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-bold">
              Total Billed Concrete Volume
            </span>
            <div className="text-xl font-black text-cyan-400 mt-0.5">
              {totalVolDelivered.toFixed(2)} <span className="text-xs text-slate-400 font-sans">m³</span>
            </div>
          </div>
        </div>

        {/* Quick Clear Full Amount or Enter Advance Given */}
        {canEditOrDelete && filteredItems.length > 0 && (
          <div className="pt-4 border-t border-[#17253d] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400 font-bold uppercase text-[10px]">Advance Given (₹):</span>
              <input
                type="number"
                min={0}
                placeholder="Enter advance amount..."
                value={advanceInput}
                onChange={(e) => setAdvanceInput(e.target.value)}
                className="w-44 px-3 py-1.5 bg-[#070d1a] border border-[#1b273d] focus:border-cyan-500 rounded-xl text-cyan-300 font-bold outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const amt = Math.max(0, Number(advanceInput) || 0);
                  applySettlementToItems(filteredItems, amt, false);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 font-bold transition cursor-pointer flex items-center gap-1.5"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Apply Advance</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setAdvanceInput(String(totalBillSum));
                  applySettlementToItems(filteredItems, totalBillSum, true);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition cursor-pointer flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Clear Full Amount (₹{totalBillSum.toLocaleString('en-IN')})</span>
              </button>

              {totalPaidSum > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAdvanceInput('0');
                    applySettlementToItems(filteredItems, 0, false);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-slate-300 hover:text-white font-bold transition cursor-pointer"
                >
                  Reset Pending
                </button>
              )}
            </div>
          </div>
        )}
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
            onClick={() => setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'))}
            className="px-3 py-2 bg-[#070d1a] hover:bg-[#121c2d] border border-[#1b273d] text-cyan-300 hover:text-white rounded-xl transition cursor-pointer flex items-center gap-1.5"
            title="Toggle date order"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
            <span>{sortDirection === 'asc' ? 'Date: 1-12 → 2-12' : 'Date: Latest First'}</span>
          </button>

          {(fromDate || toDate) && (
            <button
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
          Showing <strong className="text-white">{filteredItems.length}</strong> ledger records
        </div>
      </div>

      {/* Primary Financial Ledger Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Delivery & Equipment Invoices
          </span>
          <span className="text-[11px] text-slate-500 font-mono">
            {filteredItems.length} Entries
          </span>
        </div>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/50">
                <th className="py-4 px-6">Date</th>
                <th className="py-4 px-6">Vehicle No</th>
                <th className="py-4 px-6">Client / Equipment</th>
                <th className="py-4 px-6">Grade / Category</th>
                <th className="py-4 px-6">Volume</th>
                <th className="py-4 px-6">Payment Status</th>
                <th className="py-4 px-6">Amount</th>
                <th className="py-4 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-slate-500 font-sans">
                    No records found for this site in the selected date range.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#0e1728] transition-colors group">
                    <td className="py-4 px-6 text-slate-300 font-bold">
                      {formatDateDDMMYYYY(item.date)}
                    </td>
                    <td className="py-4 px-6 text-amber-400 font-black text-sm">
                      {item.vehicleNo}
                    </td>
                    <td className="py-4 px-6 font-sans font-bold text-cyan-300">
                      {item.clientName}
                    </td>
                    <td className="py-4 px-6 text-cyan-400">{item.mixGrade}</td>
                    <td className="py-4 px-6 font-bold">{item.type === 'INVOICE' ? `${item.volumeM3} m³` : '-'}</td>
                    <td className="py-4 px-6">
                      <button
                        type="button"
                        onClick={() => handleOpenPaymentModal(item)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer ${
                          item.paymentStatus === 'CLEARED'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                            : item.paymentStatus === 'HALF_PAID'
                              ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20'
                        }`}
                        title="Click to clear full amount or enter advance amount"
                      >
                        <Wallet className="w-3 h-3" />
                        <span>
                          {item.paymentStatus === 'CLEARED'
                            ? 'Cleared'
                            : item.paymentStatus === 'HALF_PAID'
                              ? 'Advance / Half Paid'
                              : 'Pending'}
                        </span>
                      </button>
                      {item.paymentStatus === 'HALF_PAID' && (
                        <div className="text-[10px] text-slate-400 mt-1">
                          Paid: ₹{item.paidAmount.toLocaleString('en-IN')} • Bal: <strong className="text-amber-300">₹{item.pendingAmount.toLocaleString('en-IN')}</strong>
                        </div>
                      )}
                      {item.paymentStatus === 'PENDING' && item.grandTotal > 0 && (
                        <div className="text-[10px] text-amber-400/90 mt-1">
                          Due: ₹{item.pendingAmount.toLocaleString('en-IN')}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-extrabold">
                      ₹{item.grandTotal.toLocaleString('en-IN')}
                    </td>
                    <td className="py-4 px-6 text-right">
                      {item.type === 'HAULAGE' ? (
                        canEditOrDelete ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => handleOpenEditModal(item)}
                              title="Edit Rental Record"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-blue-600/20 text-blue-400 transition cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteHaulageTrip(item)}
                              title="Delete Rental Record"
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[10px] inline-flex items-center gap-1 font-mono">
                            <Eye className="w-3.5 h-3.5" />
                            <span>View Only</span>
                          </span>
                        )
                      ) : (
                        <span className="text-slate-600 text-[10px]">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* AT-SITE QUALITY ASSURANCE & CONCRETE TESTS REPORT IN DETAIL */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl w-full font-mono">
        <div className="px-6 py-4 border-b border-[#1b273d] bg-[#070d1a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                Detailed At-Site Concrete Quality Testing Report
              </h3>
              <p className="text-[10px] text-slate-400 font-sans">
                Field slump & cube compressive verification as per IS 456 / IS 1199 specifications
              </p>
            </div>
          </div>
          <span className="text-[10px] bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-2.5 py-1 rounded-full font-bold uppercase">
            Quality Telemetry
          </span>
        </div>

        <div className="overflow-x-auto w-full">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/50">
                <th className="py-4 px-6">Test ID</th>
                <th className="py-4 px-6">Test Date</th>
                <th className="py-4 px-6">TM Truck #</th>
                <th className="py-4 px-6">Mix Grade</th>
                <th className="py-4 px-6">Slump (mm)</th>
                <th className="py-4 px-6">Temp (°C)</th>
                <th className="py-4 px-6">7d Strength</th>
                <th className="py-4 px-6">28d Strength</th>
                <th className="py-4 px-6 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredTests.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-500 font-sans">
                    No concrete quality test logs recorded for this site.
                  </td>
                </tr>
              ) : (
                filteredTests.map((test) => (
                  <tr key={test.id} className="hover:bg-[#0e1728] transition-colors">
                    <td className="py-4 px-6 font-bold text-white whitespace-nowrap">
                      {test.id}
                    </td>
                    <td className="py-4 px-6 text-slate-300">
                      {formatDateDDMMYYYY(test.testDate)}
                    </td>
                    <td className="py-4 px-6 text-amber-400 font-black">
                      {test.batchVehicleNo}
                    </td>
                    <td className="py-4 px-6">
                      <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                        {test.mixGrade}
                      </span>
                    </td>
                    <td className="py-4 px-6 font-bold text-cyan-300">
                      {test.slumpMm} mm
                    </td>
                    <td className="py-4 px-6 text-slate-300">
                      {test.concreteTempC}°C
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-bold">
                      {test.cube7DayMpa ? `${test.cube7DayMpa} MPa` : '—'}
                    </td>
                    <td className="py-4 px-6 text-emerald-400 font-bold">
                      {test.cube28DayMpa ? `${test.cube28DayMpa} MPa` : 'Pending'}
                    </td>
                    <td className="py-4 px-6 text-center">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        test.testStatus === 'PASSED'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                          : test.testStatus === 'PENDING'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                            : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                      }`}>
                        <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                        {test.testStatus}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Status Modal (Clear Amount / Advance Given / Half Paid / Pending) */}
      {paymentModalItem && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans">
          <div className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-2.5">
                <Wallet className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-white font-bold text-base">Clear Amount / Advance Given</h3>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {paymentModalItem.clientName} • Bill Total: ₹{paymentModalItem.grandTotal.toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalItem(null)}
                className="text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePaymentStatus} className="p-6 space-y-4 text-xs font-mono">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('CLEARED')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'CLEARED'
                      ? 'bg-emerald-600/25 border-emerald-400 text-emerald-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Clear Full
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('HALF_PAID')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'HALF_PAID'
                      ? 'bg-cyan-600/25 border-cyan-400 text-cyan-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Half Paid
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickPresetStatus('PENDING')}
                  className={`py-2.5 px-2 rounded-xl border font-bold cursor-pointer transition ${
                    draftPaymentStatus === 'PENDING'
                      ? 'bg-amber-600/25 border-amber-400 text-amber-300'
                      : 'bg-[#0b0f17] border-[#2a374a] text-slate-400 hover:text-white'
                  }`}
                >
                  Pending
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                  Advance / Received Amount (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  max={paymentModalItem.grandTotal}
                  placeholder="Write advance amount given..."
                  value={draftPaidAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftPaidAmount(val);
                    const num = Math.max(0, Number(val) || 0);
                    if (num >= paymentModalItem.grandTotal && paymentModalItem.grandTotal > 0) {
                      setDraftPaymentStatus('CLEARED');
                    } else if (num > 0) {
                      setDraftPaymentStatus('HALF_PAID');
                    } else {
                      setDraftPaymentStatus('PENDING');
                    }
                  }}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-emerald-300 font-bold text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-[#0b1322] border border-[#1e293b] rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-slate-400">
                  <span>Bill Amount:</span>
                  <span className="text-white font-bold">₹{paymentModalItem.grandTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Advance / Paid Amount:</span>
                  <span className="font-bold">
                    ₹{Math.min(Math.max(0, Number(draftPaidAmount) || 0), paymentModalItem.grandTotal).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between text-amber-300 border-t border-[#1e293b] pt-1.5 font-bold">
                  <span>Balance To Give / Pending:</span>
                  <span>
                    ₹{Math.max(
                      0,
                      paymentModalItem.grandTotal -
                        Math.min(Math.max(0, Number(draftPaidAmount) || 0), paymentModalItem.grandTotal)
                    ).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentModalItem(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-[#0b0f17] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Payment</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log / Edit Haulage Trips Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4 font-sans animate-in fade-in">
          <div className="bg-[#121824] border border-[#1e293b] rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl relative">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1e293b]">
              <div className="flex items-center gap-3">
                <div className="bg-cyan-500/10 p-2 rounded-xl text-cyan-400">
                  <Plus className="w-5 h-5" />
                </div>
                <h3 className="text-white font-semibold text-lg">
                  {editingTripId ? 'Edit Boom Pump / Rental Record' : 'Log Total Day Haulage Trips'}
                </h3>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Trip Date *</label>
                <input 
                  type="date"
                  value={tripData.trip_date}
                  onChange={(e) => setTripData({...tripData, trip_date: e.target.value})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Pump Type *</label>
                <select 
                  value={tripData.pump_type}
                  onChange={(e) => setTripData({...tripData, pump_type: e.target.value})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-amber-400 font-medium text-sm outline-none focus:border-cyan-500"
                >
                  <option value="Boom Pump">Boom Pump</option>
                  <option value="Stationary Pump">Stationary Pump</option>
                  <option value="Transit Mixer">Transit Mixer</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Vehicle Details *</label>
                <select 
                  value={tripData.vehicle_number}
                  onChange={(e) => handleVehicleChange(e.target.value)}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-white text-sm outline-none focus:border-cyan-500"
                >
                  <option value="">Select Concrete Pump / Vehicle No</option>
                  {vehicleOptions.map((v, idx) => (
                    <option key={idx} value={v.vehicleNo}>
                      {v.vehicleNo} ({v.equipmentType || 'Pump/Mixer'} {v.rent !== undefined ? `- ₹${v.rent}` : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1">Rent (₹) *</label>
                <input 
                  type="number"
                  value={tripData.rent}
                  onChange={(e) => setTripData({...tripData, rent: Number(e.target.value)})}
                  className="w-full bg-[#0b0f17] border border-[#2a374a] rounded-xl px-4 py-2.5 text-cyan-400 font-medium text-sm outline-none focus:border-cyan-500"
                />
              </div>

              <div className="bg-[#0b1322] border border-[#1e293b] rounded-xl p-4 flex items-center justify-between font-mono">
                <div>
                  <span className="text-xs text-slate-400 block font-medium">Total Day Amount:</span>
                  <span className="text-xs text-slate-500">(Auto-linked from selected vehicle record)</span>
                </div>
                <div className="text-amber-400 font-bold text-lg">
                  ₹{tripData.rent.toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#1e293b] bg-[#0b0f17]/50">
              <button onClick={() => setIsModalOpen(false)} className="px-4 py-2 rounded-xl text-sm text-slate-300 hover:text-white transition cursor-pointer">
                Cancel
              </button>
              <button onClick={handleSaveTripRecord} className="bg-blue-600 hover:bg-blue-500 text-white font-medium px-5 py-2 rounded-xl text-sm shadow-lg shadow-blue-600/30 transition cursor-pointer">
                {editingTripId ? 'Update Record' : 'Save Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TotalBillPage;
