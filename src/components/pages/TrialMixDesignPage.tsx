import React, { useState, useEffect, useMemo } from 'react';
import {
  Beaker,
  Printer,
  Save,
  Trash2,
  RotateCcw,
  Check,
  Scale,
  Layers,
  Plus,
  Copy
} from 'lucide-react';
import { BILGI_QA_REV2_GGBS, MixRecipe } from './MixDesignModule';
import { canCreateRecords, getSessionUser, isAdminUser } from '../../utils/accessControl';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

export interface SavedTrialMix {
  id: string;
  trialName: string;
  date: string;
  siteKey: string;
  grade: string;
  binderType: 'GGBS' | 'FLY_ASH';
  targetDensity: number;
  actualDensity: number;
  cubeCount: number;
  wastagePct: number;
  trialVolumeM3: number;
  cementKg: number;
  mineralAdmixtureKg: number;
  waterLitres: number;
  mSandKg: number;
  agg20mmKg: number;
  agg10mmKg: number;
  admixtureKg: number;
  remarks?: string;
  createdAt: string;
}

const TRIAL_MIX_STORAGE_KEY = 'concrete360_trial_mix_designs';
const SINGLE_CUBE_VOLUME_M3 = 0.15 * 0.15 * 0.15; // 0.003375 m³ per 150x150x150 mm cube
const DENSITY_PRESETS = [2400, 2445, 2550] as const;

const todayIso = () => new Date().toISOString().split('T')[0];

const cleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) clean = clean.split('(')[0].trim();
  return clean.toUpperCase();
};

const getActiveSiteKey = (): string => {
  try {
    const activeRaw = localStorage.getItem('concrete360_active_site');
    if (activeRaw) {
      try {
        const parsed = JSON.parse(activeRaw);
        return cleanSiteName(parsed.name || parsed.siteName || parsed.id);
      } catch {
        return cleanSiteName(activeRaw);
      }
    }
    const selected =
      sessionStorage.getItem('concrete360_selected_site') ||
      localStorage.getItem('concrete360_selected_site');
    if (selected) return cleanSiteName(selected);
  } catch {}
  return 'BILGI';
};

const loadSiteOrDefaultRecipe = (siteKey: string, grade: string): MixRecipe => {
  const gKey = String(grade || 'M25').toUpperCase();
  const base = BILGI_QA_REV2_GGBS[gKey] || BILGI_QA_REV2_GGBS.M25;
  try {
    const raw = localStorage.getItem(`concrete360_mixes_${cleanSiteName(siteKey)}_GGBS`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.[gKey]) {
        return { ...base, ...parsed[gKey], grade: gKey };
      }
    }
  } catch {}
  return { ...base };
};

const loadSavedTrialMixes = (): SavedTrialMix[] => {
  try {
    const raw = localStorage.getItem(TRIAL_MIX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const round2 = (n: number) => Number(n.toFixed(2));
const round3 = (n: number) => Number(n.toFixed(3));

export const TrialMixDesignPage: React.FC = () => {
  const sessionUser = getSessionUser();
  const canCreate = canCreateRecords(sessionUser);
  const canDelete = isAdminUser(sessionUser);

  const [siteKey, setSiteKey] = useState<string>(getActiveSiteKey);
  const [grade, setGrade] = useState<string>('M25');
  const [customGradeName, setCustomGradeName] = useState<string>('');
  const [binderType, setBinderType] = useState<'GGBS' | 'FLY_ASH'>('GGBS');
  const [trialName, setTrialName] = useState<string>('Trial Mix #1 (6 Cubes)');
  const [trialDate, setTrialDate] = useState<string>(todayIso);
  const [remarks, setRemarks] = useState<string>('');

  const [targetDensity, setTargetDensity] = useState<number>(2400);
  const [customDensityInput, setCustomDensityInput] = useState<string>('2400');
  const [scaleMode, setScaleMode] = useState<'AGGREGATES_ONLY' | 'PROPORTIONAL_ALL'>('AGGREGATES_ONLY');

  const [cubeCount, setCubeCount] = useState<number>(6);
  const [wastagePct, setWastagePct] = useState<number>(0);

  const [recipe1M3, setRecipe1M3] = useState<Omit<MixRecipe, 'grade' | 'targetMpa' | 'wcr' | 'totalDensity' | 'effectiveDate'>>(() => {
    const init = loadSiteOrDefaultRecipe(getActiveSiteKey(), 'M25');
    return {
      cementKg: init.cementKg,
      mineralAdmixtureKg: init.mineralAdmixtureKg,
      waterLitres: init.waterLitres,
      mSandKg: init.mSandKg,
      agg20mmKg: init.agg20mmKg,
      agg10mmKg: init.agg10mmKg,
      admixtureKg: init.admixtureKg
    };
  });

  const [savedTrials, setSavedTrials] = useState<SavedTrialMix[]>(loadSavedTrialMixes);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    void cloudStorage.pullFromCloud({ silent: true });
    const handleSync = () => {
      setSiteKey(getActiveSiteKey());
      setSavedTrials(loadSavedTrialMixes());
    };
    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    window.addEventListener('concrete360_trial_mixes_updated', handleSync);
    window.addEventListener('storage', handleSync);
    window.addEventListener('focus', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
      window.removeEventListener('concrete360_trial_mixes_updated', handleSync);
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  const actualDensity1M3 = useMemo(() => {
    return round2(
      (Number(recipe1M3.cementKg) || 0) +
        (Number(recipe1M3.mineralAdmixtureKg) || 0) +
        (Number(recipe1M3.waterLitres) || 0) +
        (Number(recipe1M3.mSandKg) || 0) +
        (Number(recipe1M3.agg20mmKg) || 0) +
        (Number(recipe1M3.agg10mmKg) || 0) +
        (Number(recipe1M3.admixtureKg) || 0)
    );
  }, [recipe1M3]);

  const totalBinderKg = useMemo(
    () => round2((Number(recipe1M3.cementKg) || 0) + (Number(recipe1M3.mineralAdmixtureKg) || 0)),
    [recipe1M3.cementKg, recipe1M3.mineralAdmixtureKg]
  );

  const wcr = useMemo(() => {
    if (totalBinderKg <= 0) return 0;
    return Number(((Number(recipe1M3.waterLitres) || 0) / totalBinderKg).toFixed(2));
  }, [recipe1M3.waterLitres, totalBinderKg]);

  const safeCubeCount = Math.max(1, Number(cubeCount) || 6);
  const netVolumeM3 = useMemo(() => safeCubeCount * SINGLE_CUBE_VOLUME_M3, [safeCubeCount]);
  const trialVolumeM3 = useMemo(
    () => netVolumeM3 * (1 + Math.max(0, Number(wastagePct) || 0) / 100),
    [netVolumeM3, wastagePct]
  );

  const applyTargetDensityToRecipe = (
    nextDensity: number,
    mode: 'AGGREGATES_ONLY' | 'PROPORTIONAL_ALL' = scaleMode,
    sourceRecipe = recipe1M3
  ) => {
    if (!Number.isFinite(nextDensity) || nextDensity <= 0) return;

    const c = Number(sourceRecipe.cementKg) || 0;
    const g = Number(sourceRecipe.mineralAdmixtureKg) || 0;
    const w = Number(sourceRecipe.waterLitres) || 0;
    const sand = Number(sourceRecipe.mSandKg) || 0;
    const a20 = Number(sourceRecipe.agg20mmKg) || 0;
    const a10 = Number(sourceRecipe.agg10mmKg) || 0;
    const adm = Number(sourceRecipe.admixtureKg) || 0;

    if (mode === 'PROPORTIONAL_ALL') {
      const currentTotal = c + g + w + sand + a20 + a10 + adm;
      if (currentTotal <= 0) return;
      const ratio = nextDensity / currentTotal;
      setRecipe1M3({
        cementKg: round2(c * ratio),
        mineralAdmixtureKg: round2(g * ratio),
        waterLitres: round2(w * ratio),
        mSandKg: round2(sand * ratio),
        agg20mmKg: round2(a20 * ratio),
        agg10mmKg: round2(a10 * ratio),
        admixtureKg: round2(adm * ratio)
      });
      return;
    }

    // AGGREGATES_ONLY: keep binder, water, w/b, and admixture fixed; scale fine + coarse aggregates to match 1 m³ target density
    const fixedPaste = c + g + w + adm;
    const remainingAggTarget = Math.max(0, nextDensity - fixedPaste);
    const currentAggSum = sand + a20 + a10;

    if (currentAggSum <= 0) {
      setRecipe1M3({
        ...sourceRecipe,
        mSandKg: round2(remainingAggTarget * 0.515),
        agg20mmKg: round2(remainingAggTarget * 0.29),
        agg10mmKg: round2(remainingAggTarget * 0.195)
      });
      return;
    }

    const aggRatio = remainingAggTarget / currentAggSum;
    const nextSand = round2(sand * aggRatio);
    const next20 = round2(a20 * aggRatio);
    const next10 = round2(Math.max(0, remainingAggTarget - nextSand - next20));

    setRecipe1M3({
      ...sourceRecipe,
      mSandKg: nextSand,
      agg20mmKg: next20,
      agg10mmKg: next10
    });
  };

  const handleSelectGrade = (nextGrade: string) => {
    setGrade(nextGrade);
    if (nextGrade !== 'CUSTOM') {
      const base = loadSiteOrDefaultRecipe(siteKey, nextGrade);
      const baseSlice = {
        cementKg: base.cementKg,
        mineralAdmixtureKg: base.mineralAdmixtureKg,
        waterLitres: base.waterLitres,
        mSandKg: base.mSandKg,
        agg20mmKg: base.agg20mmKg,
        agg10mmKg: base.agg10mmKg,
        admixtureKg: base.admixtureKg
      };
      applyTargetDensityToRecipe(targetDensity, scaleMode, baseSlice);
    }
  };

  const handleSelectDensityPreset = (density: number) => {
    setTargetDensity(density);
    setCustomDensityInput(String(density));
    applyTargetDensityToRecipe(density, scaleMode);
  };

  const handleCustomDensityChange = (val: string) => {
    setCustomDensityInput(val);
    const parsed = parseFloat(val);
    if (Number.isFinite(parsed) && parsed >= 500) {
      setTargetDensity(parsed);
      applyTargetDensityToRecipe(parsed, scaleMode);
    }
  };

  const handleScaleModeChange = (nextMode: 'AGGREGATES_ONLY' | 'PROPORTIONAL_ALL') => {
    setScaleMode(nextMode);
    applyTargetDensityToRecipe(targetDensity, nextMode);
  };

  const handleLoadQaFromMixDesign = () => {
    const activeGrade = grade === 'CUSTOM' ? 'M25' : grade;
    const base = loadSiteOrDefaultRecipe(siteKey, activeGrade);
    const baseSlice = {
      cementKg: base.cementKg,
      mineralAdmixtureKg: base.mineralAdmixtureKg,
      waterLitres: base.waterLitres,
      mSandKg: base.mSandKg,
      agg20mmKg: base.agg20mmKg,
      agg10mmKg: base.agg10mmKg,
      admixtureKg: base.admixtureKg
    };
    applyTargetDensityToRecipe(targetDensity, scaleMode, baseSlice);
    showToast(`Loaded ${activeGrade} proportions & scaled to ${targetDensity} kg/m³`);
  };

  const updateIngredient = (
    key: keyof typeof recipe1M3,
    val: string
  ) => {
    const num = parseFloat(val);
    setRecipe1M3((prev) => ({
      ...prev,
      [key]: Number.isFinite(num) && num >= 0 ? num : 0
    }));
  };

  const materialRows = useMemo(() => {
    const rows = [
      {
        key: 'cementKg' as const,
        label: 'OPC 53 Cement (Silo 1)',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g',
        perM3: Number(recipe1M3.cementKg) || 0,
        accent: 'text-blue-400'
      },
      {
        key: 'mineralAdmixtureKg' as const,
        label: binderType === 'GGBS' ? 'GGBS (Silo 2)' : 'Fly Ash (Silo 2)',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g',
        perM3: Number(recipe1M3.mineralAdmixtureKg) || 0,
        accent: 'text-purple-400'
      },
      {
        key: 'waterLitres' as const,
        label: 'Free Water (Potable)',
        unit1M3: 'L/m³',
        unitBatch: 'L / kg',
        subUnit: 'ml / g',
        perM3: Number(recipe1M3.waterLitres) || 0,
        accent: 'text-cyan-300'
      },
      {
        key: 'mSandKg' as const,
        label: 'M-Sand (Fine Aggregate)',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g',
        perM3: Number(recipe1M3.mSandKg) || 0,
        accent: 'text-amber-300'
      },
      {
        key: 'agg20mmKg' as const,
        label: '20 mm Coarse Aggregate',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g',
        perM3: Number(recipe1M3.agg20mmKg) || 0,
        accent: 'text-emerald-400'
      },
      {
        key: 'agg10mmKg' as const,
        label: '10 mm Coarse Aggregate',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g',
        perM3: Number(recipe1M3.agg10mmKg) || 0,
        accent: 'text-emerald-300'
      },
      {
        key: 'admixtureKg' as const,
        label: 'Chemical Admixture (PCE)',
        unit1M3: 'kg/m³',
        unitBatch: 'kg',
        subUnit: 'g / ml',
        perM3: Number(recipe1M3.admixtureKg) || 0,
        accent: 'text-rose-300'
      }
    ];

    return rows.map((r) => {
      const batchKg = r.perM3 * trialVolumeM3;
      const batchGrams = batchKg * 1000;
      const sharePct = actualDensity1M3 > 0 ? (r.perM3 / actualDensity1M3) * 100 : 0;
      return {
        ...r,
        batchKg: round3(batchKg),
        batchGrams: Number(batchGrams.toFixed(1)),
        sharePct: round2(sharePct)
      };
    });
  }, [recipe1M3, binderType, trialVolumeM3, actualDensity1M3]);

  const totalTrialBatchKg = useMemo(
    () => round3(materialRows.reduce((s, r) => s + r.batchKg, 0)),
    [materialRows]
  );

  const effectiveGradeLabel =
    grade === 'CUSTOM' ? (customGradeName.trim().toUpperCase() || 'CUSTOM') : grade;

  const handleSaveTrialMix = async () => {
    if (!canCreate) return;
    const item: SavedTrialMix = {
      id: `TRIAL-${Date.now()}`,
      trialName: trialName.trim() || `${effectiveGradeLabel} Trial (${safeCubeCount} Cubes)`,
      date: trialDate || todayIso(),
      siteKey,
      grade: effectiveGradeLabel,
      binderType,
      targetDensity,
      actualDensity: actualDensity1M3,
      cubeCount: safeCubeCount,
      wastagePct,
      trialVolumeM3: Number(trialVolumeM3.toFixed(5)),
      cementKg: round2(Number(recipe1M3.cementKg) || 0),
      mineralAdmixtureKg: round2(Number(recipe1M3.mineralAdmixtureKg) || 0),
      waterLitres: round2(Number(recipe1M3.waterLitres) || 0),
      mSandKg: round2(Number(recipe1M3.mSandKg) || 0),
      agg20mmKg: round2(Number(recipe1M3.agg20mmKg) || 0),
      agg10mmKg: round2(Number(recipe1M3.agg10mmKg) || 0),
      admixtureKg: round2(Number(recipe1M3.admixtureKg) || 0),
      remarks: remarks.trim(),
      createdAt: new Date().toISOString()
    };

    const nextList = [item, ...savedTrials];
    setSavedTrials(nextList);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(TRIAL_MIX_STORAGE_KEY, JSON.stringify(nextList));
        window.dispatchEvent(new CustomEvent('concrete360_trial_mixes_updated', { detail: nextList }));
      } catch {}
    });
    cloudStorage.markLocalWrite();

    if (supabase) {
      const { error: upsertErr } = await (supabase as any)
        .from('trial_mix_designs')
        .upsert(
          {
            id: item.id,
            trial_name: item.trialName,
            date: item.date,
            site_name: item.siteKey,
            grade: item.grade,
            binder_type: item.binderType,
            target_density: item.targetDensity,
            actual_density: item.actualDensity,
            cube_count: item.cubeCount,
            wastage_pct: item.wastagePct,
            trial_volume_m3: item.trialVolumeM3,
            cement_kg: item.cementKg,
            mineral_admixture_kg: item.mineralAdmixtureKg,
            water_litres: item.waterLitres,
            m_sand_kg: item.mSandKg,
            agg_20mm_kg: item.agg20mmKg,
            agg_10mm_kg: item.agg10mmKg,
            admixture_kg: item.admixtureKg,
            remarks: item.remarks || '',
            raw_data: item,
            updated_at: new Date().toISOString()
          },
          { onConflict: 'id' }
        );

      if (upsertErr) {
        console.warn('[TrialMixDesignPage] trial_mix_designs upsert fallback to app_data_store:', upsertErr);
        await (supabase as any)
          .from('app_data_store')
          .upsert(
            [
              {
                storage_key: TRIAL_MIX_STORAGE_KEY,
                data: nextList,
                updated_at: new Date().toISOString()
              }
            ],
            { onConflict: 'storage_key' }
          );
      }
      cloudStorage.markLocalWrite();
    }

    showToast(`Saved "${item.trialName}" to Supabase (${item.actualDensity} kg/m³ → ${safeCubeCount} Cubes)`);
  };

  const handleLoadTrialIntoCalculator = (item: SavedTrialMix) => {
    const standardGrades = Object.keys(BILGI_QA_REV2_GGBS);
    if (standardGrades.includes(item.grade)) {
      setGrade(item.grade);
      setCustomGradeName('');
    } else {
      setGrade('CUSTOM');
      setCustomGradeName(item.grade);
    }
    setBinderType(item.binderType || 'GGBS');
    setTrialName(item.trialName);
    setTrialDate(item.date || todayIso());
    setTargetDensity(item.targetDensity || item.actualDensity || 2400);
    setCustomDensityInput(String(item.targetDensity || item.actualDensity || 2400));
    setCubeCount(item.cubeCount || 6);
    setWastagePct(item.wastagePct ?? 0);
    setRemarks(item.remarks || '');
    setRecipe1M3({
      cementKg: item.cementKg,
      mineralAdmixtureKg: item.mineralAdmixtureKg,
      waterLitres: item.waterLitres,
      mSandKg: item.mSandKg,
      agg20mmKg: item.agg20mmKg,
      agg10mmKg: item.agg10mmKg,
      admixtureKg: item.admixtureKg
    });
    showToast(`Loaded "${item.trialName}" into calculator`);
  };

  const handleDeleteTrialMix = async (id: string) => {
    if (!canDelete) return;
    if (!window.confirm('Delete this saved trial mix design?')) return;
    const nextList = savedTrials.filter((t) => t.id !== id);
    setSavedTrials(nextList);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(TRIAL_MIX_STORAGE_KEY, JSON.stringify(nextList));
        window.dispatchEvent(new CustomEvent('concrete360_trial_mixes_updated', { detail: nextList }));
      } catch {}
    });
    cloudStorage.markLocalWrite();

    if (supabase) {
      await (supabase as any).from('trial_mix_designs').delete().eq('id', id);
      if (nextList.length === 0) {
        await (supabase as any)
          .from('app_data_store')
          .delete()
          .eq('storage_key', TRIAL_MIX_STORAGE_KEY);
      }
      cloudStorage.markLocalWrite();
    }
  };

  const handlePrintTrialSheet = () => {
    const win = window.open('', '_blank');
    if (!win) return;

    const rowsHtml = materialRows
      .map(
        (r) => `
          <tr>
            <td><strong>${r.label}</strong></td>
            <td class="right">${r.perM3.toFixed(2)} ${r.unit1M3}</td>
            <td class="right">${r.sharePct.toFixed(1)}%</td>
            <td class="right"><strong>${r.batchKg.toFixed(3)} ${r.unitBatch}</strong></td>
            <td class="right">${r.batchGrams.toLocaleString('en-IN')} ${r.subUnit}</td>
          </tr>
        `
      )
      .join('');

    win.document.write(`
      <html>
        <head>
          <title>Trial Mix Design (${safeCubeCount} Cubes) - ${effectiveGradeLabel}</title>
          <style>
            @page { size: A4; margin: 14mm; }
            body { font-family: Helvetica, Arial, sans-serif; color: #0f172a; font-size: 11px; line-height: 1.45; }
            .header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; }
            .header h1 { margin: 0; font-size: 17px; font-weight: 900; }
            .sub { margin: 3px 0 0; font-size: 10px; color: #475569; }
            .meta-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 14px; }
            .meta-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 7px 10px; background: #f8fafc; }
            .meta-lbl { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: bold; }
            .meta-val { font-size: 12px; font-weight: bold; color: #0f172a; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; margin-top: 8px; }
            th { background: #0f172a; color: #fff; padding: 7px 9px; text-align: left; font-size: 9.5px; text-transform: uppercase; }
            td { border: 1px solid #cbd5e1; padding: 7px 9px; font-size: 10.5px; }
            .total-row td { background: #e2e8f0; font-weight: bold; border-top: 2px solid #0f172a; }
            .right { text-align: right; }
            .sign-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin-top: 38px; text-align: center; }
            .sign-line { border-top: 1px solid #334155; padding-top: 5px; font-size: 10px; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1>LABORATORY TRIAL MIX DESIGN BATCH SHEET</h1>
              <p class="sub">${trialName} • Site: ${siteKey} • IS: 10262 & IS: 516 (150×150×150 mm Cubes)</p>
            </div>
            <div style="text-align:right;font-size:10px;">
              <div><strong>Date:</strong> ${trialDate}</div>
              <div><strong>Grade:</strong> ${effectiveGradeLabel} (${binderType === 'GGBS' ? 'GGBS Blend' : 'Fly Ash Blend'})</div>
            </div>
          </div>

          <div class="meta-grid">
            <div class="meta-box">
              <div class="meta-lbl">1 m³ Design Density</div>
              <div class="meta-val">${actualDensity1M3.toFixed(2)} kg/m³</div>
            </div>
            <div class="meta-box">
              <div class="meta-lbl">Trial Volume (${safeCubeCount} Cubes${wastagePct > 0 ? ` + ${wastagePct}%` : ''})</div>
              <div class="meta-val">${trialVolumeM3.toFixed(5)} m³ (${(trialVolumeM3 * 1000).toFixed(2)} L)</div>
            </div>
            <div class="meta-box">
              <div class="meta-lbl">Water / Binder Ratio (w/b)</div>
              <div class="meta-val">${wcr.toFixed(2)} (${totalBinderKg.toFixed(1)} kg Binder)</div>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>Material Ingredient</th>
                <th class="right">1 m³ Design Qty</th>
                <th class="right">Weight Share</th>
                <th class="right">${safeCubeCount}-Cube Trial Qty (kg)</th>
                <th class="right">Weigh Scale (Grams / ml)</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr class="total-row">
                <td>Total Concrete Batch Weight</td>
                <td class="right">${actualDensity1M3.toFixed(2)} kg/m³</td>
                <td class="right">100.0%</td>
                <td class="right">${totalTrialBatchKg.toFixed(3)} kg</td>
                <td class="right">${Math.round(totalTrialBatchKg * 1000).toLocaleString('en-IN')} g</td>
              </tr>
            </tbody>
          </table>

          ${remarks ? `<p style="margin-top:12px;"><strong>Remarks:</strong> ${remarks}</p>` : ''}

          <div class="sign-grid">
            <div class="sign-line">Lab Technician</div>
            <div class="sign-line">QC Engineer</div>
            <div class="sign-line">Plant Incharge / Client</div>
          </div>
          <script>window.print();</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Card */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Beaker className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 rounded-full">
                1 m³ → {safeCubeCount} CUBE TRIAL BATCH CONVERTER ({(netVolumeM3 * 1000).toFixed(2)} L)
              </span>
              <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 bg-cyan-500/10 border border-cyan-500/30 px-2.5 py-0.5 rounded-full">
                150 × 150 × 150 mm Moulds
              </span>
            </div>
            <h2 className="text-xl font-black text-white mt-1.5">
              Trial Mix Design Calculator (6 Cubes &amp; Custom Density)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter or load your 1 m³ mix proportions, choose 1 m³ density (2400, 2445, 2550 kg/m³ or custom), and get exact lab batch weights for {safeCubeCount} test cubes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLoadQaFromMixDesign}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-amber-300 hover:text-white bg-amber-500/10 hover:bg-amber-600/30 border border-amber-500/30 transition flex items-center gap-1.5 cursor-pointer"
            title="Reload standard proportions from Mix Design and scale to current target density"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Load Grade Mix</span>
          </button>

          <button
            type="button"
            onClick={handlePrintTrialSheet}
            className="px-3.5 py-2 rounded-xl text-xs font-mono font-bold text-cyan-300 hover:text-white bg-cyan-500/10 hover:bg-cyan-600/30 border border-cyan-500/30 transition flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Lab Sheet</span>
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => void handleSaveTrialMix()}
              className="px-4 py-2 rounded-xl text-xs font-mono font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-lg shadow-emerald-600/25 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Trial Mix</span>
            </button>
          )}
        </div>
      </div>

      {toastMsg && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 px-4 py-3 rounded-2xl text-xs font-mono flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Controls: Grade + 1 m³ Density Presets + Cube Count / Wastage */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Trial Metadata & Grade */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5" />
              <span>1. Grade &amp; Trial Info</span>
            </span>
            <div className="inline-flex bg-[#070d1a] border border-[#1b273d] rounded-lg p-0.5 text-[10px] font-mono">
              {(['GGBS', 'FLY_ASH'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBinderType(m)}
                  className={`px-2 py-0.5 rounded-md font-bold cursor-pointer transition ${
                    binderType === m ? 'bg-purple-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {m === 'GGBS' ? 'GGBS' : 'Fly Ash'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Concrete Grade
              </label>
              <select
                value={grade}
                onChange={(e) => handleSelectGrade(e.target.value)}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-300 font-bold outline-none cursor-pointer"
              >
                {Object.keys(BILGI_QA_REV2_GGBS).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
                <option value="CUSTOM">Custom Grade</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Trial Date
              </label>
              <input
                type="date"
                value={trialDate}
                onChange={(e) => setTrialDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-mono outline-none"
              />
            </div>
          </div>

          {grade === 'CUSTOM' && (
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Custom Grade Name
              </label>
              <input
                type="text"
                placeholder="e.g. M60 or PQC M40"
                value={customGradeName}
                onChange={(e) => setCustomGradeName(e.target.value)}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-bold outline-none focus:border-cyan-500 text-xs"
              />
            </div>
          )}

          <div>
            <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
              Trial Name / Reference
            </label>
            <input
              type="text"
              value={trialName}
              onChange={(e) => setTrialName(e.target.value)}
              placeholder="e.g. Trial Mix #1 (6 Cubes)"
              className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white outline-none focus:border-cyan-500 text-xs"
            />
          </div>
        </div>

        {/* 2. 1 m³ Target Density Presets */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
              <Scale className="w-3.5 h-3.5" />
              <span>2. 1 m³ Density (kg/m³)</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              Current Sum: <strong className="text-cyan-300">{actualDensity1M3} kg/m³</strong>
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 font-mono">
            {DENSITY_PRESETS.map((preset) => {
              const active = targetDensity === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSelectDensityPreset(preset)}
                  className={`py-2.5 px-2 rounded-xl border text-xs font-black cursor-pointer transition ${
                    active
                      ? 'bg-blue-600 border-blue-400 text-white shadow-md shadow-blue-600/25'
                      : 'bg-[#070d1a] border-[#1b273d] text-slate-300 hover:border-cyan-500/40'
                  }`}
                >
                  {preset}
                  <span className="block text-[9px] font-normal opacity-80">kg/m³</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Custom 1 m³ Density
              </label>
              <input
                type="number"
                min="500"
                step="1"
                value={customDensityInput}
                onChange={(e) => handleCustomDensityChange(e.target.value)}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-amber-300 font-mono font-bold outline-none focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Density Adjust Mode
              </label>
              <select
                value={scaleMode}
                onChange={(e) =>
                  handleScaleModeChange(e.target.value as 'AGGREGATES_ONLY' | 'PROPORTIONAL_ALL')
                }
                className="w-full px-2.5 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-slate-200 font-mono text-[11px] font-bold outline-none cursor-pointer"
              >
                <option value="AGGREGATES_ONLY">Scale Aggregates (Keep w/b)</option>
                <option value="PROPORTIONAL_ALL">Scale All Materials</option>
              </select>
            </div>
          </div>
        </div>

        {/* 3. Cube Count & Trial Volume */}
        <div className="bg-[#0b1322] border border-[#1b273d] p-5 rounded-3xl space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              <span>3. Cube Mould Batch Size</span>
            </span>
            <span className="text-[10px] font-mono text-emerald-300 font-bold">
              {trialVolumeM3.toFixed(5)} m³ ({(trialVolumeM3 * 1000).toFixed(2)} L)
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2 font-mono">
            {[3, 6, 9, 12].map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setCubeCount(cnt)}
                className={`py-2 rounded-xl border text-xs font-black cursor-pointer transition ${
                  cubeCount === cnt
                    ? 'bg-emerald-600 border-emerald-400 text-white shadow-md shadow-emerald-600/25'
                    : 'bg-[#070d1a] border-[#1b273d] text-slate-300 hover:border-emerald-500/40'
                }`}
              >
                {cnt} Cubes
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                No. of Cubes (150 mm)
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={cubeCount}
                onChange={(e) => setCubeCount(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full px-3 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-white font-mono font-bold outline-none focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-mono font-bold uppercase text-slate-400 mb-1">
                Lab Wastage Allowance
              </label>
              <select
                value={wastagePct}
                onChange={(e) => setWastagePct(Number(e.target.value) || 0)}
                className="w-full px-2.5 py-2 bg-[#070d1a] border border-[#1b273d] rounded-xl text-cyan-200 font-mono font-bold outline-none cursor-pointer text-[11px]"
              >
                <option value={0}>0% (Exact Net: {(netVolumeM3 * 1000).toFixed(2)} L)</option>
                <option value={10}>+10% Lab Wastage</option>
                <option value={15}>+15% Lab Wastage</option>
                <option value={20}>+20% Lab Wastage</option>
                <option value={25}>+25% Lab Wastage</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Table: Editable 1 m³ Mix Inputs -> Converted 6-Cube Batch Quantities */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black text-white uppercase tracking-wide">
              {effectiveGradeLabel} Trial Mix Conversion (1 m³ @ {actualDensity1M3} kg/m³ → {safeCubeCount} Cubes)
            </h3>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              Edit any 1 m³ material value below — {safeCubeCount}-cube batch weights update live in kg &amp; grams • w/b Ratio:{' '}
              <strong className="text-emerald-400">{wcr.toFixed(2)}</strong> • Total Binder:{' '}
              <strong className="text-white">{totalBinderKg} kg/m³</strong>
            </p>
          </div>

          {Math.abs(actualDensity1M3 - targetDensity) >= 0.5 && (
            <button
              type="button"
              onClick={() => applyTargetDensityToRecipe(targetDensity, scaleMode)}
              className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[11px] font-mono font-bold cursor-pointer transition"
            >
              Balance Sum ({actualDensity1M3}) → {targetDensity} kg/m³
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse font-mono">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-6">Material Ingredient</th>
                <th className="py-3.5 px-4">1 m³ Design Qty (Editable)</th>
                <th className="py-3.5 px-4 text-right">Share (%)</th>
                <th className="py-3.5 px-5 text-right text-emerald-300">
                  {safeCubeCount}-Cube Batch (kg)
                </th>
                <th className="py-3.5 px-6 text-right text-cyan-300">
                  Weigh Scale (Grams / ml)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {materialRows.map((row) => (
                <tr key={row.key} className="hover:bg-[#0e1728] transition-colors">
                  <td className="py-3 px-6 font-sans">
                    <strong className={`font-bold ${row.accent}`}>{row.label}</strong>
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="inline-flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={recipe1M3[row.key]}
                        onChange={(e) => updateIngredient(row.key, e.target.value)}
                        className="w-28 px-3 py-1.5 bg-[#070d1a] border border-[#243450] rounded-xl text-white font-bold outline-none focus:border-cyan-500 text-right"
                      />
                      <span className="text-[11px] text-slate-400">{row.unit1M3}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right text-slate-400">
                    {row.sharePct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-5 text-right">
                    <span className="text-sm font-black text-emerald-400">
                      {row.batchKg.toFixed(3)} {row.unitBatch}
                    </span>
                  </td>
                  <td className="py-3 px-6 text-right">
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-cyan-300 font-bold">
                      {row.batchGrams.toLocaleString('en-IN')} {row.subUnit}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#070d1a] border-t-2 border-[#1b273d] font-bold">
                <td className="py-4 px-6 font-sans text-white uppercase text-xs">
                  Total Concrete Weight
                </td>
                <td className="py-4 px-4 text-cyan-300 text-sm">
                  {actualDensity1M3.toFixed(2)} kg/m³
                </td>
                <td className="py-4 px-4 text-right text-slate-400">100.0%</td>
                <td className="py-4 px-5 text-right text-emerald-300 text-base font-black">
                  {totalTrialBatchKg.toFixed(3)} kg
                </td>
                <td className="py-4 px-6 text-right text-cyan-300 text-sm font-black">
                  {Math.round(totalTrialBatchKg * 1000).toLocaleString('en-IN')} g
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div className="px-6 py-3.5 bg-[#070d1a]/60 border-t border-[#1b273d] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <input
            type="text"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Optional lab remarks (e.g. target slump, aggregate moisture %, admixture dosage %)..."
            className="flex-1 bg-[#0b1322] border border-[#1b273d] rounded-xl px-3.5 py-2 text-slate-200 outline-none focus:border-cyan-500"
          />
          <span className="text-[11px] font-mono text-slate-400 shrink-0">
            Formula: 1 Cube (150 mm) = 0.003375 m³ • {safeCubeCount} Cubes ={' '}
            <strong className="text-white">{netVolumeM3.toFixed(5)} m³</strong>
            {wastagePct > 0 ? ` (+${wastagePct}% = ${trialVolumeM3.toFixed(5)} m³)` : ''}
          </span>
        </div>
      </div>

      {/* Saved Trial Mixes Table */}
      <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-xl font-mono">
        <div className="px-6 py-4 bg-[#070d1a] border-b border-[#1b273d] flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            Saved Trial Mix Designs ({savedTrials.length})
          </span>
          <span className="text-[11px] text-slate-400">
            Synced across devices
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1b273d] text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-[#070d1a]/60">
                <th className="py-3.5 px-5">Trial Name</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-4">Grade</th>
                <th className="py-3.5 px-4">1 m³ Density</th>
                <th className="py-3.5 px-4">Cubes / Vol</th>
                <th className="py-3.5 px-4">6-Cube Summary (kg)</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#121c2d] text-slate-200">
              {savedTrials.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 font-sans">
                    No saved trial mix designs yet. Configure 1 m³ density &amp; proportions above and click &quot;Save Trial Mix&quot;.
                  </td>
                </tr>
              ) : (
                savedTrials.map((item) => {
                  const vol = item.trialVolumeM3 || item.cubeCount * SINGLE_CUBE_VOLUME_M3;
                  return (
                    <tr key={item.id} className="hover:bg-[#0e1728] transition-colors">
                      <td className="py-3.5 px-5 font-sans">
                        <strong className="text-white block">{item.trialName}</strong>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {item.siteKey} • {item.binderType === 'GGBS' ? 'GGBS' : 'Fly Ash'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-300 whitespace-nowrap">{item.date}</td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-bold">
                          {item.grade}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-amber-300 whitespace-nowrap">
                        {item.actualDensity} kg/m³
                      </td>
                      <td className="py-3.5 px-4 text-cyan-300 whitespace-nowrap">
                        {item.cubeCount} Cubes ({vol.toFixed(5)} m³)
                      </td>
                      <td className="py-3.5 px-4 text-[11px] text-slate-300">
                        Cem: <strong className="text-blue-300">{(item.cementKg * vol).toFixed(2)}</strong> •{' '}
                        {item.binderType === 'GGBS' ? 'GGBS' : 'FA'}:{' '}
                        <strong className="text-purple-300">{(item.mineralAdmixtureKg * vol).toFixed(2)}</strong> •{' '}
                        W: <strong className="text-cyan-300">{(item.waterLitres * vol).toFixed(2)}</strong> •{' '}
                        Sand: <strong>{(item.mSandKg * vol).toFixed(2)}</strong> •{' '}
                        20mm: <strong>{(item.agg20mmKg * vol).toFixed(2)}</strong> •{' '}
                        10mm: <strong>{(item.agg10mmKg * vol).toFixed(2)}</strong>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLoadTrialIntoCalculator(item)}
                            className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                            title="Load into calculator"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Load</span>
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteTrialMix(item.id)}
                              className="p-1.5 rounded-lg bg-[#121d2f] hover:bg-rose-600/20 text-rose-400 cursor-pointer transition"
                              title="Delete Trial Mix"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
    </div>
  );
};

export default TrialMixDesignPage;
