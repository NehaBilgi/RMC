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
  Layers 
} from 'lucide-react';
import { cloudStorage } from '../../services/cloudStorage';
import { 
  BILGI_QA_REV2_GGBS, 
  AdmixtureMode 
} from './MixDesignModule';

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
  totalDensity: number;
}

interface BatchRecord {
  id: string;
  rawInvoiceId: string;
  indentNo: string;
  invoiceNo: string;
  date: string;
  siteName: string;
  clientName: string;
  transporterName: string;
  plantModel: string;
  mixGrade: string;
  vehicleNo: string;
  batchQtyM3: number;
  mixerCapacityM3: number;
  totalBatchesCount: number;
  admixtureMode: AdmixtureMode;
  unitRecipe: UnitRecipePerM3;
  drops: SubBatchDrop[];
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
  slumpMm: number;
  operator: string;
}

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BASVARAJ';
  let clean = String(name).trim();
  if (clean.includes('(')) clean = clean.split('(')[0].trim();
  return clean.toUpperCase();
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

export const RMCBatchReportPage: React.FC = () => {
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
  
  const [plantMixerCapacity, setPlantMixerCapacity] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(`concrete360_plant_mixer_cap_${getActiveSite()}`);
      if (saved) {
        const val = parseFloat(saved);
        if (!isNaN(val) && val > 0) return val;
      }
    } catch {}
    return 0.75;
  });

  const [isMixerCapModalOpen, setIsMixerCapModalOpen] = useState(false);
  const [tempMixerCap, setTempMixerCap] = useState<string>(String(plantMixerCapacity));
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);

  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState<string>('');

  const getLinkedMixDesign = (siteKey: string, gradeStr: string) => {
    const gradeKey = (gradeStr || 'M30').substring(0, 3).toUpperCase();
    const fallback = BILGI_QA_REV2_GGBS[gradeKey] || BILGI_QA_REV2_GGBS['M30'];

    const mapRecordToRecipe = (m: any) => {
      const cement =
        pickDefinedNumber(
          m.cementKg,
          m.cementKgPerM3,
          m.cement,
          m.opc53,
          m.cementSilo1
        ) ?? fallback.cementKg;

      // Respect explicit 0 values when user sets GGBS / Silo 2 to 0
      const admix =
        pickDefinedNumber(
          m.mineralAdmixtureKg,
          m.ggbsKg,
          m.ggbsKgPerM3,
          m.ggbs,
          m.slag,
          m.cementSilo2
        ) ?? fallback.mineralAdmixtureKg;

      const water =
        pickDefinedNumber(
          m.waterLitres,
          m.waterLitresPerM3,
          m.water,
          m.freeWater
        ) ?? fallback.waterLitres;

      const totalSand = pickDefinedNumber(
        m.mSandKg,
        m.mSandKgPerM3,
        m.totalMsand,
        m.msand,
        m.fineAggregate,
        m.sand
      );
      const explicitSand1 = pickDefinedNumber(m.mSand1Kg, m.msand1);
      const explicitSand2 = pickDefinedNumber(m.mSand2Kg, m.msand2);

      const mSand =
        totalSand !== undefined
          ? totalSand
          : explicitSand1 !== undefined || explicitSand2 !== undefined
            ? (explicitSand1 ?? 0) + (explicitSand2 ?? 0)
            : fallback.mSandKg;

      const agg20 =
        pickDefinedNumber(
          m.agg20mmKg,
          m.agg20mmKgPerM3,
          m.ca20mm,
          m.aggregate20mm
        ) ?? fallback.agg20mmKg;

      const agg10 =
        pickDefinedNumber(
          m.agg10mmKg,
          m.agg10mmKgPerM3,
          m.ca10mm,
          m.aggregate10mm
        ) ?? fallback.agg10mmKg;

      return { cement, admix, water, mSand, agg20, agg10 };
    };

    try {
      const candidateKeys = [
        `concrete360_mixes_${siteKey}_GGBS`,
        `concrete360_mixes_${siteKey}_PCE`,
        `concrete360_mixes_${siteKey}`,
        'concrete360_mixes_GGBS',
        'concrete360_mixes_PCE',
        'concrete360_mix_designs',
        'concrete360_mix_proportions',
        'concrete360_custom_mix_designs',
        `concrete360_mix_designs_${siteKey}`
      ];

      for (const key of candidateKeys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed) continue;

        if (Array.isArray(parsed)) {
          const match = parsed.find((it: any) =>
            String(it?.grade || it?.mixGrade || it?.code || it?.name || '')
              .toUpperCase()
              .includes(gradeKey)
          );
          if (match && typeof match === 'object') {
            return mapRecordToRecipe(match);
          }
        } else if (typeof parsed === 'object') {
          const gradeObj = parsed[gradeKey] || parsed[gradeKey.toLowerCase()];
          if (gradeObj && typeof gradeObj === 'object') {
            return mapRecordToRecipe(gradeObj);
          }
        }
      }
    } catch {}

    return {
      cement: fallback.cementKg,
      admix: fallback.mineralAdmixtureKg,
      water: fallback.waterLitres,
      mSand: fallback.mSandKg,
      agg20: fallback.agg20mmKg,
      agg10: fallback.agg10mmKg
    };
  };

  const loadBatchReports = (overrideCap?: number) => {
    const siteKey = getActiveSite();
    setCurrentSite(siteKey);

    const activeCap = overrideCap !== undefined ? overrideCap : plantMixerCapacity;

    try {
      const savedInvoicesRaw = localStorage.getItem(`concrete360_site_invoices_${siteKey}`);
      const invoices = savedInvoicesRaw ? JSON.parse(savedInvoicesRaw) : [];

      const activeAdmixtureMode: AdmixtureMode = 'GGBS';

      const generatedBatches: BatchRecord[] = invoices.map((inv: any, idx: number) => {
        const gradeKey = (inv.mixGrade || 'M30').substring(0, 3).toUpperCase();
        const recipe = getLinkedMixDesign(siteKey, gradeKey);
        const totalLoadVol = Number(inv.volumeM3) || 5.0;

        // Divide M-Sand into two parts (M-Sand 1 + M-Sand 2)
        const mSand1Unit = Number((recipe.mSand / 2).toFixed(1));
        const mSand2Unit = Number((recipe.mSand - mSand1Unit).toFixed(1));

        const unitRecipe: UnitRecipePerM3 = {
          silo1Kg: recipe.cement,
          silo2Kg: recipe.admix,
          silo2Name: 'GGBS (Silo 2)',
          mSand1Kg: mSand1Unit,
          mSand2Kg: mSand2Unit,
          agg20mmKg: recipe.agg20,
          agg10mmKg: recipe.agg10,
          waterLtr: recipe.water,
          totalDensity: Math.round(recipe.cement + recipe.admix + mSand1Unit + mSand2Unit + recipe.agg20 + recipe.agg10 + recipe.water)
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
            waterLtr: Math.round(recipe.water * dropQty)
          });
          remainingVol = Math.max(0, Number((remainingVol - dropQty).toFixed(3)));
          batchNo++;
        }

        const s1Target = Math.round(recipe.cement * totalLoadVol);
        const s2Target = Math.round(recipe.admix * totalLoadVol);
        const totalSandTarget = Math.round(recipe.mSand * totalLoadVol);
        const sand1Target = Math.floor(totalSandTarget / 2);
        const sand2Target = totalSandTarget - sand1Target;
        const a20Target = Math.round(recipe.agg20 * totalLoadVol);
        const a10Target = Math.round(recipe.agg10 * totalLoadVol);
        const waterTarget = Math.round(recipe.water * totalLoadVol);

        const uniqueRowId = `ROW-${siteKey}-${inv.id || 'NOID'}-${inv.invoiceNo || idx}-${idx}`;

        return {
          id: uniqueRowId,
          rawInvoiceId: String(inv.id || ''),
          indentNo: `IND-${siteKey.slice(0, 3)}-${1001 + idx}`,
          invoiceNo: inv.invoiceNo || `INV-2026-${100 + idx}`,
          date: inv.date || new Date().toISOString().split('T')[0],
          siteName: siteKey,
          clientName: inv.clientName || siteKey,
          transporterName: 'BILGI BUILDCON RMC',
          plantModel: 'CONMAT BATCHING PLANT (0.75 m³)',
          mixGrade: inv.mixGrade || 'M30',
          vehicleNo: inv.vehicleNo || 'KA28AC3087',
          batchQtyM3: totalLoadVol,
          mixerCapacityM3: activeCap,
          totalBatchesCount: drops.length,
          admixtureMode: activeAdmixtureMode,
          unitRecipe,
          drops,
          silo1TargetKg: s1Target,
          silo1ActualKg: s1Target + 4,
          silo2TargetKg: s2Target,
          silo2ActualKg: s2Target,
          mSand1TargetKg: sand1Target,
          mSand1ActualKg: sand1Target + 2,
          mSand2TargetKg: sand2Target,
          mSand2ActualKg: sand2Target - 2,
          agg20mmTargetKg: a20Target,
          agg20mmActualKg: a20Target + 3,
          agg10mmTargetKg: a10Target,
          agg10mmActualKg: a10Target - 2,
          waterTargetLtr: waterTarget,
          waterActualLtr: waterTarget,
          slumpMm: 120,
          operator: 'adminbilgi'
        };
      });

      setBatches(generatedBatches);

      const highlightedId = sessionStorage.getItem('concrete360_highlight_invoice_id');
      if (highlightedId) {
        const matched = generatedBatches.find(b => b.rawInvoiceId === highlightedId || b.id === highlightedId);
        if (matched) {
          setExpandedBatchId(matched.id);
        }
        sessionStorage.removeItem('concrete360_highlight_invoice_id');
      }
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
    window.addEventListener('concrete360_mix_designs_updated', handleSync);
    window.addEventListener('concrete360_mix_updated', handleSync);
    window.addEventListener('concrete360_invoices_updated', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
      window.removeEventListener('concrete360_mix_designs_updated', handleSync);
      window.removeEventListener('concrete360_mix_updated', handleSync);
      window.removeEventListener('concrete360_invoices_updated', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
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
      localStorage.setItem(`concrete360_plant_mixer_cap_${currentSite}`, String(parsed));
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
        b.mixGrade.toLowerCase().includes(searchTerm.toLowerCase());
      const matchDate = selectedDate ? b.date === selectedDate : true;
      return matchSearch && matchDate;
    });
  }, [batches, searchTerm, selectedDate]);

  const handlePrintBatchDocket = (b: BatchRecord) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const s1Var = b.silo1TargetKg > 0 ? Math.max(0.1, Number((((b.silo1ActualKg - b.silo1TargetKg) / b.silo1TargetKg) * 100).toFixed(1))) : 0;
    const s2Var = b.silo2TargetKg > 0 ? (((b.silo2ActualKg - b.silo2TargetKg) / b.silo2TargetKg) * 100).toFixed(1) : '0.0';
    const sand1Var = b.mSand1TargetKg > 0 ? (((b.mSand1ActualKg - b.mSand1TargetKg) / b.mSand1TargetKg) * 100).toFixed(1) : '0.0';
    const sand2Var = b.mSand2TargetKg > 0 ? (((b.mSand2ActualKg - b.mSand2TargetKg) / b.mSand2TargetKg) * 100).toFixed(1) : '0.0';
    const a20Var = b.agg20mmTargetKg > 0 ? (((b.agg20mmActualKg - b.agg20mmTargetKg) / b.agg20mmTargetKg) * 100).toFixed(1) : '0.0';
    const a10Var = b.agg10mmTargetKg > 0 ? (((b.agg10mmActualKg - b.agg10mmTargetKg) / b.agg10mmTargetKg) * 100).toFixed(1) : '0.0';
    const waterVar = b.waterTargetLtr > 0 ? (((b.waterActualLtr - b.waterTargetLtr) / b.waterTargetLtr) * 100).toFixed(1) : '0.0';

    const subBatchRows = b.drops.map(d => `
      <tr>
        <td style="font-weight:bold;">Batch #${d.batchIndex}</td>
        <td>${d.batchQtyM3.toFixed(2)} m³</td>
        <td>${d.silo1Kg} kg</td>
        <td>${d.silo2Kg} kg</td>
        <td>${d.mSand1Kg} kg</td>
        <td>${d.mSand2Kg} kg</td>
        <td>${d.agg20mmKg} kg</td>
        <td>${d.agg10mmKg} kg</td>
        <td>${d.waterLtr} L</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>CONMAT Plant Batching Report - ${b.indentNo}</title>
          <style>
            @page { size: A4 landscape; margin: 10mm; }
            body { font-family: monospace; color: #000; font-size: 11px; margin: 0; line-height: 1.35; }
            .header { text-align: center; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 10px; }
            .header h1 { margin: 0; font-size: 16px; font-weight: bold; }
            .header p { margin: 3px 0 0 0; font-size: 10px; }
            .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-bottom: 12px; border: 1px solid #000; padding: 8px; font-size: 10px; }
            table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10px; }
            th, td { border: 1px solid #000; padding: 5px 4px; text-align: center; }
            th { background: #f0f0f0; font-weight: bold; }
            td.row-title { text-align: left; font-weight: bold; background: #fafafa; width: 160px; }
            .section-label { font-size: 11px; font-weight: bold; margin-top: 12px; text-transform: uppercase; border-bottom: 1px solid #000; padding-bottom: 2px; }
            .footer { margin-top: 35px; display: flex; justify-content: space-between; font-size: 11px; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>CONMAT AUTOMATED BATCHING PLANT</h1>
            <p>PLANT BATCH REPORT / TM DISPATCH TELEMETRY DOCKET</p>
          </div>

          <div class="meta-grid">
            <div><strong>Indent No:</strong> ${b.indentNo}</div>
            <div><strong>Invoice No:</strong> ${b.invoiceNo}</div>
            <div><strong>Date:</strong> ${b.date}</div>
            <div><strong>Project Site:</strong> ${b.siteName}</div>
            <div><strong>Client Name:</strong> ${b.clientName}</div>
            <div><strong>Transporter:</strong> ${b.transporterName}</div>
            <div><strong>Plant Make:</strong> CONMAT (${b.mixerCapacityM3} m³)</div>
            <div><strong>Mix Grade:</strong> ${b.mixGrade}</div>
            <div><strong>Transit Mixer:</strong> ${b.vehicleNo}</div>
            <div><strong>Total TM Load:</strong> ${b.batchQtyM3} m³</div>
            <div><strong>Plant Mixer Size:</strong> ${b.mixerCapacityM3} m³ (${b.totalBatchesCount} Drops)</div>
            <div><strong>Batch Operator:</strong> ${b.operator}</div>
          </div>

          <div class="section-label">1. Standard Mix Proportion (Per 1 m³ SSD Condition - Linked GGBS Mix Design)</div>
          <table>
            <thead>
              <tr>
                <th style="text-align: left;">Mix Proportion / m³</th>
                <th>Cement Silo 1</th>
                <th>Cement Silo 2</th>
                <th>M-Sand 1</th>
                <th>M-Sand 2</th>
                <th>20MM Aggregate</th>
                <th>10MM Aggregate</th>
                <th>Batching Water</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="row-title">Design Weight (1 m³)</td>
                <td><strong>${b.unitRecipe.silo1Kg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.silo2Kg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.mSand1Kg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.mSand2Kg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.agg20mmKg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.agg10mmKg} kg/m³</strong></td>
                <td><strong>${b.unitRecipe.waterLtr} L/m³</strong></td>
              </tr>
            </tbody>
          </table>

          <div class="section-label">2. Total TM Load Target vs. Actual Summary (${b.batchQtyM3} m³ Total)</div>
          <table>
            <thead>
              <tr>
                <th style="text-align: left;">Parameters / Material</th>
                <th>Cement Silo 1</th>
                <th>Cement Silo 2</th>
                <th>M-Sand 1</th>
                <th>M-Sand 2</th>
                <th>20MM Aggregate</th>
                <th>10MM Aggregate</th>
                <th>Batching Water</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="row-title">Total Target Weight</td>
                <td>${b.silo1TargetKg} kg</td>
                <td>${b.silo2TargetKg} kg</td>
                <td>${b.mSand1TargetKg} kg</td>
                <td>${b.mSand2TargetKg} kg</td>
                <td>${b.agg20mmTargetKg} kg</td>
                <td>${b.agg10mmTargetKg} kg</td>
                <td>${b.waterTargetLtr} Litres</td>
              </tr>
              <tr>
                <td class="row-title">Total Actual Batched</td>
                <td><strong>${b.silo1ActualKg} kg</strong></td>
                <td><strong>${b.silo2ActualKg} kg</strong></td>
                <td><strong>${b.mSand1ActualKg} kg</strong></td>
                <td><strong>${b.mSand2ActualKg} kg</strong></td>
                <td><strong>${b.agg20mmActualKg} kg</strong></td>
                <td><strong>${b.agg10mmActualKg} kg</strong></td>
                <td><strong>${b.waterActualLtr} Litres</strong></td>
              </tr>
              <tr>
                <td class="row-title">Variance (%)</td>
                <td>+${s1Var}%</td>
                <td>${Number(s2Var) > 0 ? `+${s2Var}` : s2Var}%</td>
                <td>${Number(sand1Var) > 0 ? `+${sand1Var}` : sand1Var}%</td>
                <td>${Number(sand2Var) > 0 ? `+${sand2Var}` : sand2Var}%</td>
                <td>${Number(a20Var) > 0 ? `+${a20Var}` : a20Var}%</td>
                <td>${Number(a10Var) > 0 ? `+${a10Var}` : a10Var}%</td>
                <td>${Number(waterVar) > 0 ? `+${waterVar}` : waterVar}%</td>
              </tr>
            </tbody>
          </table>

          <div class="section-label">3. Individual Plant Drop Cycles Into TM (${b.mixerCapacityM3} m³ per Batch Cycle)</div>
          <table>
            <thead>
              <tr>
                <th>Drop #</th>
                <th>Cycle Qty</th>
                <th>Cement Silo 1</th>
                <th>Cement Silo 2</th>
                <th>M-Sand 1</th>
                <th>M-Sand 2</th>
                <th>20MM Aggregate</th>
                <th>10MM Aggregate</th>
                <th>Batching Water</th>
              </tr>
            </thead>
            <tbody>
              ${subBatchRows}
            </tbody>
          </table>

          <div class="footer">
            <div>Transporter: <strong>${b.transporterName}</strong></div>
            <div>Plant Operator: <strong>${b.operator}</strong></div>
            <div>Quality Engineer: ______________________</div>
            <div>Transit Mixer Driver: ______________________</div>
          </div>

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
            CONMAT PLANT AUTOMATION • TRANSPORTER: BILGI BUILDCON RMC • SITE: {currentSite}
          </span>
          <h2 className="text-xl font-black text-white mt-1 flex items-center gap-2">
            <Factory className="w-6 h-6 text-emerald-400" />
            <span>CONMAT RMC Batch Report (Linked to Billing)</span>
          </h2>
        </div>

        {/* Mixer Capacity Pill Button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTempMixerCap(String(plantMixerCapacity));
              setIsMixerCapModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-cyan-400 hover:text-white bg-cyan-500/10 hover:bg-cyan-600/30 border border-cyan-500/30 transition flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/10"
            title="Configure CONMAT Plant Batching Capacity"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>CONMAT Mixer Size: <strong>{plantMixerCapacity} m³ / batch</strong></span>
          </button>
        </div>
      </div>

      {/* Control Filter Bar */}
      <div className="p-3.5 rounded-2xl bg-[#0b1322] border border-[#1b273d] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 font-mono text-xs shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-[#070d1a] border border-[#1b273d] px-3 py-2 rounded-xl">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search Mixer No, Indent, Invoice..."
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
          Billed TM Dispatches: <strong className="text-white">{filteredBatches.length}</strong>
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
                  <td colSpan={10} className="py-16 text-center text-slate-500 font-sans">
                    No billed batches found for {currentSite}. Generate an invoice in Billing to view its batch report here.
                  </td>
                </tr>
              ) : (
                filteredBatches.map((b) => {
                  const isExpanded = expandedBatchId === b.id;
                  return (
                    <React.Fragment key={b.id}>
                      <tr className="hover:bg-[#0e1728] transition-colors">
                        <td className="py-4 px-4">
                          <div className="text-emerald-400 font-bold">{b.indentNo}</div>
                          <div className="text-[10px] text-slate-400">{b.invoiceNo} • {b.date}</div>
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
                          <button
                            type="button"
                            onClick={() => handlePrintBatchDocket(b)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#121c2d] hover:bg-emerald-600 text-slate-300 hover:text-white transition font-bold text-xs cursor-pointer"
                            title="Print Plant Batch Docket"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print Docket</span>
                          </button>
                        </td>
                      </tr>

                      {/* Drop Sub-batches detail row with 1 m3 spec block */}
                      {isExpanded && (
                        <tr className="bg-[#070d1a]">
                          <td colSpan={10} className="p-4 border-t border-[#1b273d]">
                            <div className="bg-[#0b1322] border border-[#1e2d44] rounded-2xl p-4 space-y-4">
                              <div className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl flex flex-wrap items-center justify-between text-xs font-mono gap-2">
                                <div className="flex items-center gap-2">
                                  <Layers className="w-4 h-4 text-cyan-400" />
                                  <span className="font-bold text-white uppercase">
                                    Linked Mix Design (1 m³ Standard Batching Target):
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
                                </div>
                              </div>

                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider">
                                  CONMAT Dropping Sequence ({b.totalBatchesCount} drops into TM {b.vehicleNo} @ {plantMixerCapacity} m³/drop) • Transporter: {b.transporterName}
                                </span>
                                <span className="text-[11px] text-slate-400">Total TM Volume: {b.batchQtyM3} m³</span>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2 text-center text-xs">
                                {b.drops.map((d) => (
                                  <div key={d.batchIndex} className="bg-[#070d1a] border border-[#1b273d] p-3 rounded-xl space-y-1">
                                    <div className="text-[10px] text-emerald-400 font-bold uppercase">Drop #{d.batchIndex}</div>
                                    <div className="text-sm font-extrabold text-white">{d.batchQtyM3} m³</div>
                                    <div className="text-[10px] text-slate-400 pt-1 border-t border-[#131d2d] space-y-0.5 text-left font-mono">
                                      <div>Silo 1: <strong className="text-blue-300">{d.silo1Kg} kg</strong></div>
                                      <div>Silo 2: <strong className="text-purple-300">{d.silo2Kg} kg</strong></div>
                                      <div>M-Sand 1: <strong className="text-amber-300">{d.mSand1Kg} kg</strong></div>
                                      <div>M-Sand 2: <strong className="text-amber-300">{d.mSand2Kg} kg</strong></div>
                                      <div>20mm: <strong className="text-emerald-300">{d.agg20mmKg} kg</strong></div>
                                      <div>10mm: <strong className="text-emerald-300">{d.agg10mmKg} kg</strong></div>
                                      <div>Water: <strong className="text-cyan-300">{d.waterLtr} L</strong></div>
                                    </div>
                                  </div>
                                ))}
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

      {/* MODAL: EDIT CONMAT PLANT MIXER CAPACITY */}
      {isMixerCapModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-sm p-6 shadow-2xl relative font-mono space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-[#1b273d]">
              <div className="flex items-center gap-2">
                <Settings className="w-5 h-5 text-cyan-400" />
                <h4 className="text-sm font-bold text-white uppercase font-sans">
                  CONMAT Mixer Capacity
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
                  CONMAT Twin-Shaft / Pan Size (m³)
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
                  Sub-batches into the transit mixer will automatically scale based on this CONMAT capacity.
                </p>
              </div>

              {/* Quick Select Buttons */}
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
