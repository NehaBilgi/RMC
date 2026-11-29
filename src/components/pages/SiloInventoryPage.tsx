import React, { useState, useEffect, useMemo } from 'react';
import {
  Database,
  Plus,
  Minus,
  Trash2,
  Pencil,
  Printer,
  IndianRupee,
  AlertTriangle,
  CheckCircle2,
  X,
  TrendingDown,
  PackagePlus,
  Calendar,
  Cpu,
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import { supabase } from '../../lib/supabase';
import { BILGI_QA_REV2_GGBS } from './MixDesignModule';

export interface SiloInwardEntry {
  id: string;
  date: string;
  silo: 'SILO_1_CEMENT' | 'SILO_2_GGBS';
  supplierName: string;
  vehicleOrChallanNo: string;
  quantityKg: number;
  ratePerKg: number;
  totalAmount: number;
  remarks?: string;
  deviceId?: string;
  siteName?: string;
  entryType?: 'INWARD' | 'DEDUCTION';
}

const SILO_ENTRIES_STORAGE_KEY = 'concrete360_silo_inward_entries';
const DEVICE_ID_STORAGE_KEY = 'concrete360_device_id';

const getOrCreateDeviceId = (): string => {
  try {
    let devId = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!devId) {
      const platform =
        (navigator as any).userAgentData?.platform ||
        navigator.platform ||
        'DEVICE';
      const shortTag =
        String(platform)
          .replace(/[^a-zA-Z0-9]/g, '')
          .toUpperCase()
          .slice(0, 8) || 'DEV';
      const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
      devId = `${shortTag}-${rand}`;
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, devId);
    }
    return devId;
  } catch {
    return 'DEVICE-LOCAL';
  }
};

const detectActiveSiteName = (): string => {
  try {
    const candidateKeys = [
      'concrete360_active_site',
      'concrete360_current_site',
      'concrete360_selected_site',
      'concrete360_site_name',
      'activeSite',
    ];
    for (const k of candidateKeys) {
      const val = localStorage.getItem(k);
      if (val && val.trim()) {
        try {
          const parsed = JSON.parse(val);
          if (typeof parsed === 'string' && parsed.trim()) return parsed.trim();
          if (parsed?.name) return String(parsed.name).trim();
          if (parsed?.siteName) return String(parsed.siteName).trim();
        } catch {
          return val.trim();
        }
      }
    }
  } catch {}
  return '';
};

const formatDateDDMMYYYY = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : dateStr;
};

export const SiloInventoryPage: React.FC = () => {
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [activeSiteName, setActiveSiteName] = useState<string>(() => detectActiveSiteName());
  const [calculationScope, setCalculationScope] = useState<'DEVICE_SEPARATE' | 'ALL_SITES'>('DEVICE_SEPARATE');

  const [inwardEntries, setInwardEntries] = useState<SiloInwardEntry[]>(() => {
    try {
      const saved = localStorage.getItem(SILO_ENTRIES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'INWARD' | 'DEDUCTION'>('INWARD');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [filterSilo, setFilterSilo] = useState<'ALL' | 'SILO_1_CEMENT' | 'SILO_2_GGBS'>('ALL');
  const [refreshTick, setRefreshTick] = useState(0);

  // Modal form state
  const [date, setDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [silo, setSilo] = useState<'SILO_1_CEMENT' | 'SILO_2_GGBS'>('SILO_1_CEMENT');
  const [supplierName, setSupplierName] = useState<string>('');
  const [vehicleOrChallanNo, setVehicleOrChallanNo] = useState<string>('');
  const [quantityMT, setQuantityMT] = useState<string | number>(30);
  const [ratePerTon, setRatePerTon] = useState<string | number>(6800);
  const [remarks, setRemarks] = useState<string>('');

  const [silo1CapacityKg] = useState<number>(60000);
  const [silo2CapacityKg] = useState<number>(60000);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    const handleSync = () => {
      setActiveSiteName(detectActiveSiteName());
      try {
        const saved = localStorage.getItem(SILO_ENTRIES_STORAGE_KEY);
        if (saved !== null) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setInwardEntries(parsed);
        }
      } catch {}
      setRefreshTick((t) => t + 1);
    };
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_silo_updated', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_silo_updated', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const handleSiloTypeChange = (selected: 'SILO_1_CEMENT' | 'SILO_2_GGBS') => {
    setSilo(selected);
    if (!editingEntryId) {
      if (selected === 'SILO_1_CEMENT') {
        setQuantityMT(modalMode === 'DEDUCTION' ? 1 : 30);
        setRatePerTon(6800);
      } else {
        setQuantityMT(modalMode === 'DEDUCTION' ? 1 : 30);
        setRatePerTon(3800);
      }
    }
  };

  const handleOpenAddModal = (mode: 'INWARD' | 'DEDUCTION' = 'INWARD') => {
    setModalMode(mode);
    setEditingEntryId(null);
    setDate(new Date().toISOString().split('T')[0]);
    setSilo('SILO_1_CEMENT');
    setSupplierName(mode === 'DEDUCTION' ? 'Site / Batch Usage Reduction' : '');
    setVehicleOrChallanNo('');
    setQuantityMT(mode === 'DEDUCTION' ? 1 : 30);
    setRatePerTon(6800);
    setRemarks('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (entry: SiloInwardEntry) => {
    const isDeduction = entry.entryType === 'DEDUCTION' || Number(entry.quantityKg) < 0;
    setModalMode(isDeduction ? 'DEDUCTION' : 'INWARD');
    setEditingEntryId(entry.id);
    setDate(entry.date || new Date().toISOString().split('T')[0]);
    setSilo(entry.silo);
    setSupplierName(entry.supplierName || '');
    setVehicleOrChallanNo(entry.vehicleOrChallanNo === 'N/A' ? '' : (entry.vehicleOrChallanNo || ''));
    setQuantityMT(Number((Math.abs(Number(entry.quantityKg) || 0) / 1000).toFixed(2)));
    const derivedRatePerTon =
      Number(entry.ratePerKg) > 0
        ? Math.round(Number(entry.ratePerKg) * 1000)
        : Math.abs(Number(entry.quantityKg)) > 0
          ? Math.round((Math.abs(Number(entry.totalAmount) || 0) / Math.abs(Number(entry.quantityKg))) * 1000)
          : entry.silo === 'SILO_1_CEMENT'
            ? 6800
            : 3800;
    setRatePerTon(derivedRatePerTon);
    setRemarks(entry.remarks || '');
    setIsModalOpen(true);
  };

  const scopedInwardEntries = useMemo(() => {
    if (calculationScope === 'ALL_SITES') return inwardEntries;
    const exactDevice = inwardEntries.filter((e) => e.deviceId === deviceId);
    if (exactDevice.length > 0) return exactDevice;
    return inwardEntries.filter((e) => !e.deviceId);
  }, [inwardEntries, calculationScope, deviceId]);

  const inwardSummary = useMemo(() => {
    let silo1InwardKg = 0;
    let silo1PurchaseExpense = 0;
    let silo1ManualDeductedKg = 0;
    let silo2InwardKg = 0;
    let silo2PurchaseExpense = 0;
    let silo2ManualDeductedKg = 0;

    scopedInwardEntries.forEach((entry) => {
      const rawKg = Number(entry.quantityKg) || 0;
      const amt = Number(entry.totalAmount) || 0;
      const isDed = entry.entryType === 'DEDUCTION' || rawKg < 0;

      if (entry.silo === 'SILO_1_CEMENT') {
        if (isDed) {
          silo1ManualDeductedKg += Math.abs(rawKg);
        } else {
          silo1InwardKg += rawKg;
          silo1PurchaseExpense += amt;
        }
      } else {
        if (isDed) {
          silo2ManualDeductedKg += Math.abs(rawKg);
        } else {
          silo2InwardKg += rawKg;
          silo2PurchaseExpense += amt;
        }
      }
    });

    const avgSilo1RatePerKg = silo1InwardKg > 0 ? silo1PurchaseExpense / silo1InwardKg : 6.0;
    const avgSilo2RatePerKg = silo2InwardKg > 0 ? silo2PurchaseExpense / silo2InwardKg : 4.0;

    return {
      silo1InwardKg,
      silo1PurchaseExpense: Math.round(silo1PurchaseExpense),
      silo1ManualDeductedKg: Math.round(silo1ManualDeductedKg),
      avgSilo1RatePerKg,
      silo2InwardKg,
      silo2PurchaseExpense: Math.round(silo2PurchaseExpense),
      silo2ManualDeductedKg: Math.round(silo2ManualDeductedKg),
      avgSilo2RatePerKg,
      totalPurchaseExpense: Math.round(silo1PurchaseExpense + silo2PurchaseExpense),
    };
  }, [scopedInwardEntries]);

  const consumptionSummary = useMemo(() => {
    let invoiceCementUsedKg = 0;
    let invoiceGgbsUsedKg = 0;
    let totalBatchedVolumeM3 = 0;

    const separateUnits: Record<
      string,
      {
        label: string;
        deviceId: string;
        siteKey: string;
        volumeM3: number;
        cementKg: number;
        ggbsKg: number;
        cost: number;
      }
    > = {};

    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('concrete360_site_invoices_')) {
          const siteKey = key.replace('concrete360_site_invoices_', '');
          const invoices = JSON.parse(localStorage.getItem(key) || '[]');
          const customMixes = JSON.parse(localStorage.getItem(`concrete360_mixes_${siteKey}_GGBS`) || '{}');

          if (Array.isArray(invoices)) {
            invoices.forEach((inv: any) => {
              const vol = Number(inv.volumeM3) || 0;
              const gradeKey = String(inv.mixGrade || 'M25').substring(0, 3).toUpperCase();
              const qaFallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M25'];
              const customMix = customMixes[gradeKey];

              const cementPerM3 = customMix ? Number(customMix.cementKg) : qaFallback.cementKg;
              const ggbsPerM3 = customMix ? Number(customMix.mineralAdmixtureKg) : qaFallback.mineralAdmixtureKg;

              const usedC = vol * cementPerM3;
              const usedG = vol * ggbsPerM3;
              const invDevice = String(inv.deviceId || inv.device_id || 'UNASSIGNED-DEVICE');
              const unitKey = `${invDevice}__${siteKey}`;

              const includeInScope =
                calculationScope === 'ALL_SITES' ||
                invDevice === deviceId ||
                invDevice === 'UNASSIGNED-DEVICE' ||
                (activeSiteName &&
                  siteKey.trim().toLowerCase() === activeSiteName.trim().toLowerCase());

              if (includeInScope) {
                totalBatchedVolumeM3 += vol;
                invoiceCementUsedKg += usedC;
                invoiceGgbsUsedKg += usedG;
              }

              if (!separateUnits[unitKey]) {
                separateUnits[unitKey] = {
                  label: `${siteKey} • ${invDevice}`,
                  deviceId: invDevice,
                  siteKey,
                  volumeM3: 0,
                  cementKg: 0,
                  ggbsKg: 0,
                  cost: 0,
                };
              }
              separateUnits[unitKey].volumeM3 += vol;
              separateUnits[unitKey].cementKg += usedC;
              separateUnits[unitKey].ggbsKg += usedG;
              separateUnits[unitKey].cost += Math.round(
                usedC * inwardSummary.avgSilo1RatePerKg + usedG * inwardSummary.avgSilo2RatePerKg
              );
            });
          }
        }
      }
    } catch {}

    const cementUsedRounded = Math.round(invoiceCementUsedKg + inwardSummary.silo1ManualDeductedKg);
    const ggbsUsedRounded = Math.round(invoiceGgbsUsedKg + inwardSummary.silo2ManualDeductedKg);

    const silo1LeftKg = inwardSummary.silo1InwardKg - cementUsedRounded;
    const silo2LeftKg = inwardSummary.silo2InwardKg - ggbsUsedRounded;

    const cementConsumedCost = Math.round(cementUsedRounded * inwardSummary.avgSilo1RatePerKg);
    const ggbsConsumedCost = Math.round(ggbsUsedRounded * inwardSummary.avgSilo2RatePerKg);

    return {
      totalBatchedVolumeM3: Number(totalBatchedVolumeM3.toFixed(2)),
      cementUsedKg: cementUsedRounded,
      ggbsUsedKg: ggbsUsedRounded,
      silo1LeftKg,
      silo2LeftKg,
      cementConsumedCost,
      ggbsConsumedCost,
      totalConsumedCost: cementConsumedCost + ggbsConsumedCost,
      separateUnitsList: Object.values(separateUnits),
    };
  }, [inwardSummary, refreshTick, calculationScope, deviceId, activeSiteName]);

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const absQtyKg = Math.round((Number(quantityMT) || 0) * 1000);
    const rateTon = Number(ratePerTon) || 0;
    const rateKg = rateTon / 1000;
    const absAmt = Math.round((Number(quantityMT) || 0) * rateTon);

    if (absQtyKg <= 0) return;

    const isDeduction = modalMode === 'DEDUCTION';
    const signedQtyKg = isDeduction ? -absQtyKg : absQtyKg;
    const signedAmt = isDeduction ? 0 : absAmt;

    const existingEntry = editingEntryId
      ? inwardEntries.find((i) => String(i.id) === String(editingEntryId))
      : undefined;

    const recordId = editingEntryId || `SILO-${Date.now()}`;
    const entryPayload: SiloInwardEntry = {
      id: recordId,
      date,
      silo,
      supplierName:
        supplierName.trim() ||
        (isDeduction
          ? 'Manual Usage Reduction'
          : silo === 'SILO_1_CEMENT'
            ? 'OPC 53 Bulker Supply'
            : 'JSW / Local GGBS Supply'),
      vehicleOrChallanNo: vehicleOrChallanNo.trim().toUpperCase() || 'N/A',
      quantityKg: signedQtyKg,
      ratePerKg: Number(rateKg.toFixed(2)),
      totalAmount: signedAmt,
      remarks: remarks.trim(),
      deviceId: existingEntry?.deviceId || deviceId,
      siteName: existingEntry?.siteName || activeSiteName || undefined,
      entryType: isDeduction ? 'DEDUCTION' : 'INWARD',
    };

    const updated = editingEntryId
      ? inwardEntries.map((item) => (String(item.id) === String(editingEntryId) ? entryPayload : item))
      : [entryPayload, ...inwardEntries];

    setInwardEntries(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem(SILO_ENTRIES_STORAGE_KEY, JSON.stringify(updated));
    });
    window.dispatchEvent(new CustomEvent('concrete360_silo_updated'));

    if (supabase) {
      await (supabase as any)
        .from('silo_inward_entries')
        .upsert(
          {
            id: entryPayload.id,
            date: entryPayload.date,
            silo: entryPayload.silo,
            supplier_name: entryPayload.supplierName,
            vehicle_or_challan_no: entryPayload.vehicleOrChallanNo,
            quantity_kg: entryPayload.quantityKg,
            rate_per_kg: entryPayload.ratePerKg,
            total_amount: entryPayload.totalAmount,
            remarks: entryPayload.remarks || '',
            device_id: entryPayload.deviceId,
            site_name: entryPayload.siteName || '',
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      await cloudStorage.pullFromCloud();
    }

    setIsModalOpen(false);
    setEditingEntryId(null);
    setSupplierName('');
    setVehicleOrChallanNo('');
    setRemarks('');
    showToast(
      `${isDeduction ? 'Reduced' : editingEntryId ? 'Updated' : 'Added'} ${(absQtyKg / 1000).toFixed(2)} MT ${
        isDeduction ? 'from' : 'in'
      } ${silo === 'SILO_1_CEMENT' ? 'Silo 1 (OPC 53 Cement)' : 'Silo 2 (GGBS)'}`
    );
  };

  const handleDeleteEntry = async (id: string, fallbackIndex?: number) => {
    const updated = inwardEntries.filter((item, idx) => {
      if (item.id && String(item.id) === String(id)) return false;
      if (!item.id && fallbackIndex !== undefined && idx === fallbackIndex) return false;
      return true;
    });

    setInwardEntries(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem(SILO_ENTRIES_STORAGE_KEY, JSON.stringify(updated));
    });
    window.dispatchEvent(new CustomEvent('concrete360_silo_updated'));

    if (supabase && id) {
      await (supabase as any)
        .from('silo_inward_entries')
        .delete()
        .eq('id', id);
      await cloudStorage.pullFromCloud();
    }

    showToast('Deleted silo entry');
  };

  const filteredEntries = useMemo(() => {
    if (filterSilo === 'ALL') return scopedInwardEntries;
    return scopedInwardEntries.filter((e) => e.silo === filterSilo);
  }, [scopedInwardEntries, filterSilo]);

  const handlePrintSiloReport = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const scopeLabel =
      calculationScope === 'DEVICE_SEPARATE'
        ? `Separate Device / Site (${deviceId}${activeSiteName ? ` • ${activeSiteName}` : ''})`
        : 'All Sites Combined';

    const unitRows = consumptionSummary.separateUnitsList
      .map(
        (u) => `
        <tr>
          <td><strong>${u.siteKey}</strong></td>
          <td>${u.deviceId}</td>
          <td class="right">${u.volumeM3.toFixed(2)} m³</td>
          <td class="right">${Math.round(u.cementKg).toLocaleString('en-IN')} kg</td>
          <td class="right">${Math.round(u.ggbsKg).toLocaleString('en-IN')} kg</td>
          <td class="right">₹${u.cost.toLocaleString('en-IN')}</td>
        </tr>
      `
      )
      .join('');

    const ledgerRows = filteredEntries
      .map((entry, i) => {
        const isDed = entry.entryType === 'DEDUCTION' || Number(entry.quantityKg) < 0;
        const absKg = Math.abs(Number(entry.quantityKg) || 0);
        return `
          <tr>
            <td>${i + 1}</td>
            <td>${formatDateDDMMYYYY(entry.date)}</td>
            <td><strong>${entry.silo === 'SILO_1_CEMENT' ? 'Silo 1 (OPC 53 Cement)' : 'Silo 2 (GGBS)'}</strong></td>
            <td>${entry.supplierName}</td>
            <td>${entry.vehicleOrChallanNo}</td>
            <td>${entry.deviceId || deviceId}</td>
            <td class="right">${isDed ? '−' : '+'}${(absKg / 1000).toFixed(2)} MT (${absKg.toLocaleString('en-IN')} kg)</td>
            <td class="right">₹${(entry.ratePerKg * 1000).toLocaleString('en-IN')} / MT</td>
            <td class="right"><strong>₹${entry.totalAmount.toLocaleString('en-IN')}</strong></td>
          </tr>
        `;
      })
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Silo 1 & Silo 2 Stock & Expense Statement - BILGI BUILDCON RMC</title>
          <style>
            @page { size: A4; margin: 14mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.4; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; display: flex; justify-content: space-between; }
            .header h1 { margin: 0; font-size: 18px; font-weight: 900; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
            th { background: #0f172a; color: #fff; padding: 6px 8px; text-align: left; font-size: 9px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 10px; }
            .right { text-align: right; }
            .section-title { font-size: 11px; font-weight: bold; text-transform: uppercase; margin: 14px 0 6px 0; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>BILGI BUILDCON RMC</h1>
              <div style="font-size:10px;color:#475569;">CONMAT Batching Plant • Scope: <strong>${scopeLabel}</strong></div>
            </div>
            <div style="text-align:right;font-size:10px;">
              Generated: <strong>${formatDateDDMMYYYY(new Date().toISOString().split('T')[0])}</strong>
            </div>
          </div>

          <div class="section-title">1. Silo Balance & Expense Summary (${scopeLabel})</div>
          <table>
            <thead>
              <tr>
                <th>Storage Silo</th>
                <th class="right">Total Inward Stock</th>
                <th class="right">Total Used / Reduced</th>
                <th class="right">Balance Left in Silo</th>
                <th class="right">Total Inward Expense</th>
                <th class="right">Consumed Material Cost</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Silo 1 — OPC 53 Cement</strong></td>
                <td class="right">${(inwardSummary.silo1InwardKg / 1000).toFixed(2)} MT</td>
                <td class="right">${(consumptionSummary.cementUsedKg / 1000).toFixed(2)} MT (${consumptionSummary.cementUsedKg.toLocaleString('en-IN')} kg)</td>
                <td class="right"><strong>${(consumptionSummary.silo1LeftKg / 1000).toFixed(2)} MT (${consumptionSummary.silo1LeftKg.toLocaleString('en-IN')} kg)</strong></td>
                <td class="right">₹${inwardSummary.silo1PurchaseExpense.toLocaleString('en-IN')}</td>
                <td class="right">₹${consumptionSummary.cementConsumedCost.toLocaleString('en-IN')}</td>
              </tr>
              <tr>
                <td><strong>Silo 2 — GGBS (IS 16714)</strong></td>
                <td class="right">${(inwardSummary.silo2InwardKg / 1000).toFixed(2)} MT</td>
                <td class="right">${(consumptionSummary.ggbsUsedKg / 1000).toFixed(2)} MT (${consumptionSummary.ggbsUsedKg.toLocaleString('en-IN')} kg)</td>
                <td class="right"><strong>${(consumptionSummary.silo2LeftKg / 1000).toFixed(2)} MT (${consumptionSummary.silo2LeftKg.toLocaleString('en-IN')} kg)</strong></td>
                <td class="right">₹${inwardSummary.silo2PurchaseExpense.toLocaleString('en-IN')}</td>
                <td class="right">₹${consumptionSummary.ggbsConsumedCost.toLocaleString('en-IN')}</td>
              </tr>
            </tbody>
          </table>

          ${
            unitRows
              ? `<div class="section-title">2. Separate Calculation by Device & Site</div>
                 <table>
                   <thead>
                     <tr>
                       <th>Site Name</th>
                       <th>Device ID</th>
                       <th class="right">Billed Concrete Vol</th>
                       <th class="right">OPC 53 Cement Used</th>
                       <th class="right">GGBS Used</th>
                       <th class="right">Binder Cost</th>
                     </tr>
                   </thead>
                   <tbody>${unitRows}</tbody>
                 </table>`
              : ''
          }

          <div class="section-title">3. Silo Stock & Reduction Ledger</div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Silo</th>
                <th>Supplier / Reason</th>
                <th>Vehicle / Challan</th>
                <th>Device ID</th>
                <th class="right">Quantity</th>
                <th class="right">Rate</th>
                <th class="right">Expense (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${ledgerRows || '<tr><td colspan="9" style="text-align:center;">No entries recorded.</td></tr>'}
            </tbody>
          </table>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const silo1FillPct = Math.max(0, Math.min(100, Math.round((consumptionSummary.silo1LeftKg / silo1CapacityKg) * 100)));
  const silo2FillPct = Math.max(0, Math.min(100, Math.round((consumptionSummary.silo2LeftKg / silo2CapacityKg) * 100)));

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-0.5 rounded-full">
            CONMAT BATCHING PLANT • SILO 1 & SILO 2 INVENTORY & EXPENSE
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2">
            <Database className="w-6 h-6 text-cyan-400" />
            <span>Silo 1 (OPC 53 Cement) & Silo 2 (GGBS) Stock Ledger</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center bg-[#070d1a] border border-[#1b273d] rounded-xl p-1 text-xs font-mono">
            <button
              type="button"
              onClick={() => setCalculationScope('DEVICE_SEPARATE')}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition ${
                calculationScope === 'DEVICE_SEPARATE'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
              title={`Separate calculation for ${deviceId}${activeSiteName ? ` (${activeSiteName})` : ''}`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>This Device{activeSiteName ? ` (${activeSiteName})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={() => setCalculationScope('ALL_SITES')}
              className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition ${
                calculationScope === 'ALL_SITES'
                  ? 'bg-cyan-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              All Sites
            </button>
          </div>

          <button
            type="button"
            onClick={handlePrintSiloReport}
            className="px-4 py-2.5 bg-[#0b1322] hover:bg-[#121c2d] border border-[#1b273d] text-slate-200 font-bold text-xs rounded-xl flex items-center gap-2 cursor-pointer transition"
          >
            <Printer className="w-4 h-4 text-cyan-400" />
            <span>Print Report</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAddModal('DEDUCTION')}
            className="px-4 py-2.5 bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer transition"
          >
            <Minus className="w-4 h-4 stroke-[3]" />
            <span>Reduce Usage</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenAddModal('INWARD')}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center gap-2 cursor-pointer transition active:scale-95"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>+ Add Silo Stock / Expense</span>
          </button>
        </div>
      </div>

      {toastMsg && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-2xl text-xs font-mono flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Top Silo 1 & Silo 2 Balance + Expense Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 font-mono">
        {/* SILO 1: OPC 53 CEMENT */}
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">SILO 1 • OPC 53 GRADE CEMENT</span>
              <h3 className={`text-2xl font-black mt-1 ${consumptionSummary.silo1LeftKg < 0 ? 'text-rose-400' : 'text-white'}`}>
                {(consumptionSummary.silo1LeftKg / 1000).toFixed(2)} MT
                <span className="text-xs font-normal text-slate-400 ml-2">
                  ({consumptionSummary.silo1LeftKg.toLocaleString('en-IN')} kg left)
                </span>
              </h3>
            </div>
            {consumptionSummary.silo1LeftKg < 5000 && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[10px] font-bold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> {consumptionSummary.silo1LeftKg < 0 ? 'Shortage' : 'Low Stock'}
              </span>
            )}
          </div>

          <div className="w-full bg-[#070d1a] h-2.5 rounded-full overflow-hidden border border-[#1b273d]">
            <div
              className={`h-full transition-all ${consumptionSummary.silo1LeftKg < 5000 ? 'bg-rose-500' : 'bg-blue-500'}`}
              style={{ width: `${silo1FillPct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1b273d] text-xs">
            <div>
              <span className="text-slate-400 text-[10px] block">INWARD − USED</span>
              <span className="text-slate-200 font-bold">
                {(inwardSummary.silo1InwardKg / 1000).toFixed(2)} MT
              </span>{' '}
              − <span className="text-amber-400 font-bold">{(consumptionSummary.cementUsedKg / 1000).toFixed(2)} MT</span>
            </div>
            <div className="text-right">
              <span className="text-slate-400 text-[10px] block">EXPENSE (INWARD / USED)</span>
              <span className="text-emerald-400 font-bold">₹{inwardSummary.silo1PurchaseExpense.toLocaleString('en-IN')}</span>
              <span className="text-[10px] text-slate-400 block">
                Used Cost: ₹{consumptionSummary.cementConsumedCost.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        {/* SILO 2: GGBS */}
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-purple-400">SILO 2 • GGBS (IS 16714)</span>
              <h3 className={`text-2xl font-black mt-1 ${consumptionSummary.silo2LeftKg < 0 ? 'text-rose-400' : 'text-white'}`}>
                {(consumptionSummary.silo2LeftKg / 1000).toFixed(2)} MT
                <span className="text-xs font-normal text-slate-400 ml-2">
                  ({consumptionSummary.silo2LeftKg.toLocaleString('en-IN')} kg left)
                </span>
              </h3>
            </div>
            {consumptionSummary.silo2LeftKg < 3000 && (
              <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-[10px] font-bold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> {consumptionSummary.silo2LeftKg < 0 ? 'Shortage' : 'Low Stock'}
              </span>
            )}
          </div>

          <div className="w-full bg-[#070d1a] h-2.5 rounded-full overflow-hidden border border-[#1b273d]">
            <div
              className={`h-full transition-all ${consumptionSummary.silo2LeftKg < 3000 ? 'bg-rose-500' : 'bg-purple-500'}`}
              style={{ width: `${silo2FillPct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#1b273d] text-xs">
            <div>
              <span className="text-slate-400 text-[10px] block">INWARD − USED</span>
              <span className="text-slate-200 font-bold">
                {(inwardSummary.silo2InwardKg / 1000).toFixed(2)} MT
              </span>{' '}
              − <span className="text-amber-400 font-bold">{(consumptionSummary.ggbsUsedKg / 1000).toFixed(2)} MT</span>
            </div>
            <div className="text-right">
              <span className="text-slate-400 text-[10px] block">EXPENSE (INWARD / USED)</span>
              <span className="text-emerald-400 font-bold">₹{inwardSummary.silo2PurchaseExpense.toLocaleString('en-IN')}</span>
              <span className="text-[10px] text-slate-400 block">
                Used Cost: ₹{consumptionSummary.ggbsConsumedCost.toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        {/* TOTAL BINDER EXPENSE & BATCH SUMMARY */}
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-6 shadow-2xl flex flex-col justify-between space-y-4">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1">
              <IndianRupee className="w-3.5 h-3.5" />
              <span>TOTAL SILO PURCHASE EXPENSE</span>
            </span>
            <h3 className="text-2xl font-black text-emerald-400 mt-1">
              ₹{inwardSummary.totalPurchaseExpense.toLocaleString('en-IN')}
            </h3>
            <p className="text-[11px] text-slate-400 mt-1">
              Consumed Binder Value: <strong className="text-white">₹{consumptionSummary.totalConsumedCost.toLocaleString('en-IN')}</strong> across{' '}
              <strong className="text-cyan-300">{consumptionSummary.totalBatchedVolumeM3} m³</strong> billed RMC
            </p>
          </div>

          <div className="bg-[#070d1a] border border-[#1b273d] rounded-2xl p-3 text-[11px] space-y-1">
            <div className="flex justify-between text-slate-400">
              <span>Remaining Stock Value:</span>
              <strong className="text-cyan-300">
                ₹{(inwardSummary.totalPurchaseExpense - consumptionSummary.totalConsumedCost).toLocaleString('en-IN')}
              </strong>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Cement Bags Equiv. Left:</span>
              <strong className="text-white">{Math.round(consumptionSummary.silo1LeftKg / 50)} Bags</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Separate Calculation Breakdown by Device & Site */}
      {consumptionSummary.separateUnitsList.length > 0 && (
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl font-mono">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-amber-400 mb-3">
            <div className="flex items-center gap-2">
              <TrendingDown className="w-4 h-4" />
              <span>Separate Calculation by Device & Site</span>
            </div>
            <span className="text-[10px] text-slate-400">Active Device: {deviceId}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {consumptionSummary.separateUnitsList.map((unit) => {
              const isCurrentDeviceUnit =
                unit.deviceId === deviceId &&
                (!activeSiteName ||
                  unit.siteKey.trim().toLowerCase() === activeSiteName.trim().toLowerCase());
              return (
                <div
                  key={unit.label}
                  className={`bg-[#070d1a] border rounded-2xl p-3.5 text-xs space-y-1.5 ${
                    isCurrentDeviceUnit ? 'border-cyan-500/60' : 'border-[#1b273d]'
                  }`}
                >
                  <div className="flex justify-between items-center gap-2">
                    <strong className="text-white truncate">{unit.siteKey}</strong>
                    <span className="text-cyan-400 font-bold shrink-0">{unit.volumeM3.toFixed(2)} m³</span>
                  </div>
                  <div className="text-[10px] text-slate-400 flex items-center justify-between">
                    <span>Device: {unit.deviceId}</span>
                    <span className="text-emerald-400 font-bold">₹{unit.cost.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 flex justify-between pt-1 border-t border-[#142033]">
                    <span>Silo 1: <strong className="text-blue-300">{Math.round(unit.cementKg).toLocaleString('en-IN')} kg</strong></span>
                    <span>Silo 2: <strong className="text-purple-300">{Math.round(unit.ggbsKg).toLocaleString('en-IN')} kg</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Tabs & Ledger Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl font-mono">
        <div className="p-4 border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3 bg-[#070d1a]">
          <div className="flex items-center gap-2">
            {(['ALL', 'SILO_1_CEMENT', 'SILO_2_GGBS'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterSilo(tab)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                  filterSilo === tab
                    ? 'bg-blue-600 text-white'
                    : 'bg-[#0b1322] text-slate-400 hover:text-white border border-[#1b273d]'
                }`}
              >
                {tab === 'ALL' ? 'All Silo Entries' : tab === 'SILO_1_CEMENT' ? 'Silo 1 (OPC 53)' : 'Silo 2 (GGBS)'}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-400">
            Showing <strong className="text-white">{filteredEntries.length}</strong> entries ({calculationScope === 'DEVICE_SEPARATE' ? deviceId : 'All Sites'})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]">
                <th className="py-4 px-5">Date</th>
                <th className="py-4 px-5">Silo / Material</th>
                <th className="py-4 px-5">Supplier / Reason & Challan</th>
                <th className="py-4 px-5">Qty Change</th>
                <th className="py-4 px-5">Rate / MT</th>
                <th className="py-4 px-5">Total Expense</th>
                <th className="py-4 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-14 text-center text-slate-500 font-sans">
                    No silo entries recorded yet. Click "+ Add Silo Stock / Expense" or "Reduce Usage".
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry, idx) => {
                  const isDed = entry.entryType === 'DEDUCTION' || Number(entry.quantityKg) < 0;
                  const absKg = Math.abs(Number(entry.quantityKg) || 0);
                  return (
                    <tr key={entry.id || `silo-row-${idx}`} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-4 px-5 font-bold text-slate-300">{formatDateDDMMYYYY(entry.date)}</td>
                      <td className="py-4 px-5">
                        <span
                          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                            entry.silo === 'SILO_1_CEMENT'
                              ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30'
                              : 'bg-purple-500/10 text-purple-400 border border-purple-500/30'
                          }`}
                        >
                          {entry.silo === 'SILO_1_CEMENT' ? 'SILO 1 • OPC 53 CEMENT' : 'SILO 2 • GGBS'}
                        </span>
                      </td>
                      <td className="py-4 px-5 font-sans">
                        <div className="font-bold text-white">{entry.supplierName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          Challan / Bulker: {entry.vehicleOrChallanNo} • Device: {entry.deviceId || deviceId}
                          {entry.remarks ? ` • ${entry.remarks}` : ''}
                        </div>
                      </td>
                      <td className={`py-4 px-5 font-bold ${isDed ? 'text-amber-400' : 'text-cyan-300'}`}>
                        {isDed ? '−' : '+'}{(absKg / 1000).toFixed(2)} MT{' '}
                        <span className="text-[10px] text-slate-400">({absKg.toLocaleString('en-IN')} kg)</span>
                      </td>
                      <td className="py-4 px-5">₹{(entry.ratePerKg * 1000).toLocaleString('en-IN')}</td>
                      <td className="py-4 px-5 font-extrabold text-emerald-400">
                        ₹{entry.totalAmount.toLocaleString('en-IN')}
                      </td>
                      <td className="py-4 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(entry)}
                            className="text-slate-400 hover:text-cyan-400 p-1.5 transition cursor-pointer"
                            title="Edit Entry"
                            aria-label={`Edit ${entry.supplierName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(entry.id, idx)}
                            className="text-slate-400 hover:text-rose-400 p-1.5 transition cursor-pointer"
                            title="Delete Entry"
                            aria-label={`Delete ${entry.supplierName}`}
                          >
                            <Trash2 className="w-4 h-4" />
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

      {/* Add / Reduce Silo Stock Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
          <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl w-full max-w-md shadow-2xl p-6 space-y-5 font-mono">
            <div className="flex items-center justify-between border-b border-[#1b273d] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  {modalMode === 'DEDUCTION' ? (
                    <Minus className="w-4 h-4 text-amber-400" />
                  ) : editingEntryId ? (
                    <Pencil className="w-4 h-4 text-cyan-400" />
                  ) : (
                    <PackagePlus className="w-4 h-4" />
                  )}
                </div>
                <h3 className="text-sm font-black text-white uppercase font-sans">
                  {modalMode === 'DEDUCTION'
                    ? 'Reduce Silo Cement / GGBS Usage'
                    : editingEntryId
                      ? 'Edit Silo Stock & Expense'
                      : 'Log Silo Stock & Expense'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingEntryId(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEntry} className="space-y-4 text-xs">
              {!editingEntryId && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setModalMode('INWARD')}
                    className={`py-2 px-3 rounded-xl border font-bold cursor-pointer transition ${
                      modalMode === 'INWARD'
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#070d1a] border-[#1b273d] text-slate-400'
                    }`}
                  >
                    + Add Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalMode('DEDUCTION')}
                    className={`py-2 px-3 rounded-xl border font-bold cursor-pointer transition ${
                      modalMode === 'DEDUCTION'
                        ? 'bg-amber-600/20 border-amber-500 text-amber-300'
                        : 'bg-[#070d1a] border-[#1b273d] text-slate-400'
                    }`}
                  >
                    − Reduce / Deduct Usage
                  </button>
                </div>
              )}

              <div>
                <label className="text-slate-300 font-bold uppercase text-[10px] block mb-1.5">Select Target Silo</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleSiloTypeChange('SILO_1_CEMENT')}
                    className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                      silo === 'SILO_1_CEMENT'
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-[#070d1a] border-[#1b273d] text-slate-400'
                    }`}
                  >
                    Silo 1 (OPC 53 Cement)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSiloTypeChange('SILO_2_GGBS')}
                    className={`py-2.5 px-3 rounded-xl border font-bold cursor-pointer transition ${
                      silo === 'SILO_2_GGBS'
                        ? 'bg-purple-600/20 border-purple-500 text-purple-300'
                        : 'bg-[#070d1a] border-[#1b273d] text-slate-400'
                    }`}
                  >
                    Silo 2 (GGBS)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 font-bold uppercase text-[10px] flex items-center gap-1 mb-1">
                    <Calendar className="w-3 h-3 text-cyan-400" />
                    <span>Date</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none"
                  />
                </div>
                <div>
                  <label className="text-slate-300 font-bold uppercase text-[10px] block mb-1">Bulker / Challan / Ref</label>
                  <input
                    type="text"
                    placeholder="e.g. KA28B1234"
                    value={vehicleOrChallanNo}
                    onChange={(e) => setVehicleOrChallanNo(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-amber-400 font-bold outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-300 font-bold uppercase text-[10px] block mb-1">
                  {modalMode === 'DEDUCTION' ? 'Reason / Site Name' : 'Supplier / Brand Name'}
                </label>
                <input
                  type="text"
                  placeholder={
                    modalMode === 'DEDUCTION'
                      ? 'e.g. Batching Adjustment / Site Usage'
                      : silo === 'SILO_1_CEMENT'
                        ? 'e.g. UltraTech / Dalmia OPC 53'
                        : 'e.g. JSW GGBS'
                  }
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none font-sans"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 font-bold uppercase text-[10px] block mb-1">Quantity (MT / Tons)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={quantityMT}
                    onChange={(e) => setQuantityMT(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-300 font-bold outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    = {Math.round((Number(quantityMT) || 0) * 1000).toLocaleString('en-IN')} kg
                  </span>
                </div>
                <div>
                  <label className="text-slate-300 font-bold uppercase text-[10px] block mb-1">Rate (₹ / MT)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={ratePerTon}
                    onChange={(e) => setRatePerTon(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3 py-2.5 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none"
                  />
                  <span className="text-[10px] text-slate-400 mt-0.5 block">
                    = ₹{((Number(ratePerTon) || 0) / 1000).toFixed(2)} / kg
                  </span>
                </div>
              </div>

              <div className="bg-[#070d1a] border border-[#1b273d] p-3.5 rounded-2xl flex items-center justify-between">
                <span className="text-slate-400 font-bold">
                  {modalMode === 'DEDUCTION' ? 'Stock Reduction:' : 'Total Purchase Expense:'}
                </span>
                <span className={`text-base font-black ${modalMode === 'DEDUCTION' ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {modalMode === 'DEDUCTION'
                    ? `−${(Number(quantityMT) || 0).toFixed(2)} MT (${Math.round((Number(quantityMT) || 0) * 1000).toLocaleString('en-IN')} kg)`
                    : `₹${Math.round((Number(quantityMT) || 0) * (Number(ratePerTon) || 0)).toLocaleString('en-IN')}`}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#1b273d]">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingEntryId(null);
                  }}
                  className="px-4 py-2.5 bg-[#070d1a] text-slate-300 font-bold rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2.5 text-white font-bold rounded-xl shadow-lg cursor-pointer ${
                    modalMode === 'DEDUCTION'
                      ? 'bg-amber-600 hover:bg-amber-500 shadow-amber-600/30'
                      : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/30'
                  }`}
                >
                  {modalMode === 'DEDUCTION'
                    ? 'Confirm Reduction'
                    : editingEntryId
                      ? 'Update Silo Entry'
                      : 'Save Silo Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SiloInventoryPage;
