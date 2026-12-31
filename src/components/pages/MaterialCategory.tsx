import React, { useState, useEffect } from 'react';
import { 
  Package, 
  Layers, 
  Plus, 
  ShieldCheck, 
  Boxes, 
  Trash2, 
  Edit3, 
  X,
  Eye,
  Lock
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

export const DEFAULT_CONCRETE_GRADES = [
  { id: 'c-1', code: 'M20', type: 'Standard (PCC & Footings)', targetStrength: '20 N/mm²', slump: '100 ± 25 mm', ratePerM3: 4200, status: 'Active' },
  { id: 'c-2', code: 'M25', type: 'Standard (Beams & Slabs)', targetStrength: '25 N/mm²', slump: '120 ± 25 mm', ratePerM3: 4500, status: 'Active' },
  { id: 'c-3', code: 'M30', type: 'Structural RCC', targetStrength: '30 N/mm²', slump: '120 ± 25 mm', ratePerM3: 4750, status: 'Active' },
  { id: 'c-4', code: 'M35', type: 'High-Rise Columns & Slabs', targetStrength: '35 N/mm²', slump: '150 ± 25 mm', ratePerM3: 5050, status: 'Active' },
  { id: 'c-5', code: 'M40', type: 'Heavy Commercial Structure', targetStrength: '40 N/mm²', slump: '150 ± 25 mm', ratePerM3: 5350, status: 'Active' },
  { id: 'c-6', code: 'M45', type: 'High-Performance Bridge Piles', targetStrength: '45 N/mm²', slump: '150 ± 25 mm', ratePerM3: 5700, status: 'Active' },
  { id: 'c-7', code: 'M50', type: 'High-Strength Infrastructure', targetStrength: '50 N/mm²', slump: '175 ± 25 mm', ratePerM3: 6100, status: 'Active' },
  { id: 'c-8', code: 'M55', type: 'Ultra High-Strength Piers', targetStrength: '55 N/mm²', slump: '175 ± 25 mm', ratePerM3: 6500, status: 'Active' },
  { id: 'c-9', code: 'M60', type: 'Long-Span Girders', targetStrength: '60 N/mm²', slump: '175 ± 25 mm', ratePerM3: 7000, status: 'Active' },
  { id: 'c-10', code: 'M65', type: 'Specialized Skyscraper Core', targetStrength: '65 N/mm²', slump: '175 ± 25 mm', ratePerM3: 7500, status: 'Active' },
  { id: 'c-11', code: 'M70', type: 'Massive Structural Columns', targetStrength: '70 N/mm²', slump: '200 ± 25 mm', ratePerM3: 8100, status: 'Active' },
  { id: 'c-12', code: 'M75', type: 'Extreme High-Performance RMC', targetStrength: '75 N/mm²', slump: '200 ± 25 mm', ratePerM3: 8800, status: 'Active' },
];

export const DEFAULT_RAW_MATERIALS = [
  { id: 'RM-01', name: 'Manufactured Sand (M-Sand)', ratePerBrass: 1150 },
  { id: 'RM-02', name: 'Coarse Aggregate (20mm)', ratePerBrass: 1250 },
  { id: 'RM-03', name: 'Coarse Aggregate (10mm)', ratePerBrass: 1350 },
  { id: 'RM-04', name: 'GSB (Granular Sub-Base)', ratePerBrass: 1500 },
  { id: 'RM-05', name: 'WMM (Wet Mix Macadam)', ratePerBrass: 1500 },
  { id: 'RM-06', name: 'DBM (Dense Bituminous Macadam)', ratePerBrass: 5500 }
];

const extractCleanSiteName = (name: string): string => {
  if (!name) return 'BILGI';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase() || 'BILGI';
};

const getActiveSiteKey = (): string => {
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
    const selected =
      sessionStorage.getItem('concrete360_selected_site') ||
      localStorage.getItem('concrete360_selected_site');
    if (selected) return extractCleanSiteName(selected);
  } catch {}
  return 'BILGI';
};

const buildSiteGrades = (siteKey: string): any[] => {
  const defaults = DEFAULT_CONCRETE_GRADES.map(g => ({ ...g }));
  try {
    const saved = localStorage.getItem(`concrete360_grades_${siteKey}`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const map = new Map<string, any>();
        defaults.forEach(d => map.set(d.code.toUpperCase(), d));
        parsed.forEach((item: any) => {
          const codeKey = String(item.code || item.grade || '').trim().toUpperCase();
          const mapKey = codeKey || String(item.id || '');
          if (!mapKey) return;
          if (item.status === 'Deleted') {
            map.delete(mapKey);
            return;
          }
          const base = map.get(codeKey);
          const customRate = Number(item.ratePerM3 ?? item.rate);
          map.set(mapKey, {
            ...(base || {}),
            ...item,
            id: item.id || base?.id || `c-${mapKey}-${siteKey}`,
            code: codeKey || item.code,
            ratePerM3:
              Number.isFinite(customRate) && customRate > 0
                ? customRate
                : (base ? base.ratePerM3 : 4500),
          });
        });
        return Array.from(map.values());
      }
    }
  } catch {}
  return defaults;
};

const readRawGradeOverrides = (siteKey: string): any[] => {
  try {
    const saved = localStorage.getItem(`concrete360_grades_${siteKey}`);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const normalizeRawNameKey = (name: string): string =>
  String(name || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

const buildSiteRawMaterials = (siteKey: string): any[] => {
  const defaults = DEFAULT_RAW_MATERIALS.map(r => ({ ...r }));
  try {
    const saved = localStorage.getItem(`concrete360_raw_materials_${siteKey}`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const list = [...defaults];
        const deletedKeys = new Set<string>();

        parsed.forEach((item: any) => {
          const rawId = String(item?.id || '').trim();
          const normName = normalizeRawNameKey(item?.name || '');
          if (item?.status === 'Deleted') {
            if (rawId) deletedKeys.add(rawId);
            if (normName) deletedKeys.add(normName);
            return;
          }

          const customRate = Number(item?.ratePerBrass ?? item?.rate);
          const matchIdx = list.findIndex(
            existing =>
              (rawId && existing.id === rawId) ||
              (normName && normalizeRawNameKey(existing.name) === normName)
          );

          if (matchIdx >= 0) {
            list[matchIdx] = {
              ...list[matchIdx],
              ...item,
              id: list[matchIdx].id,
              ratePerBrass:
                Number.isFinite(customRate) && customRate >= 0
                  ? customRate
                  : list[matchIdx].ratePerBrass,
            };
          } else {
            list.unshift({
              ...item,
              id: rawId || `RM-${Date.now()}`,
              name: String(item?.name || rawId || 'Raw Material').trim(),
              ratePerBrass: Number.isFinite(customRate) && customRate >= 0 ? customRate : 0,
            });
          }
        });

        return list.filter(
          item =>
            !deletedKeys.has(String(item.id || '').trim()) &&
            !deletedKeys.has(normalizeRawNameKey(item.name))
        );
      }
    }
  } catch {}
  return defaults;
};

const readRawMaterialOverrides = (siteKey: string): any[] => {
  try {
    const saved = localStorage.getItem(`concrete360_raw_materials_${siteKey}`);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const MaterialCategory: React.FC = () => {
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
  const canEditOrDelete = userRole === 'ADMIN';

  const [currentSiteKey, setCurrentSiteKey] = useState<string>(() => getActiveSiteKey());
  const [activeTab, setActiveTab] = useState<'concrete' | 'raw'>('concrete');

  const [concreteGrades, setConcreteGrades] = useState<any[]>(() =>
    buildSiteGrades(getActiveSiteKey())
  );
  const [rawMaterials, setRawMaterials] = useState<any[]>(() =>
    buildSiteRawMaterials(getActiveSiteKey())
  );

  const reloadForSite = (targetSite?: string) => {
    const siteKey = extractCleanSiteName(targetSite || getActiveSiteKey());
    setCurrentSiteKey(prevSite => {
      if (prevSite !== siteKey) {
        setIsConcreteModalOpen(false);
        setEditingConcrete(null);
        setIsRawModalOpen(false);
        setEditingRaw(null);
      }
      return siteKey;
    });
    setConcreteGrades(buildSiteGrades(siteKey));
    setRawMaterials(buildSiteRawMaterials(siteKey));
  };

  useEffect(() => {
    void cloudStorage.pullFromCloud();
    reloadForSite();

    const handleSiteSwitch = (e?: any) => {
      const detail = e?.detail;
      const nextSite =
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object'
            ? (detail.name || detail.siteName || detail.id)
            : undefined;
      reloadForSite(nextSite);
    };

    const handleSyncRefresh = () => {
      reloadForSite();
    };

    window.addEventListener('concrete360_site_switched', handleSiteSwitch);
    window.addEventListener('concrete360_cloud_synced', handleSyncRefresh);
    window.addEventListener('concrete360_material_categories_updated', handleSyncRefresh);
    window.addEventListener('storage', handleSyncRefresh);
    window.addEventListener('focus', handleSyncRefresh);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSiteSwitch);
      window.removeEventListener('concrete360_cloud_synced', handleSyncRefresh);
      window.removeEventListener('concrete360_material_categories_updated', handleSyncRefresh);
      window.removeEventListener('storage', handleSyncRefresh);
      window.removeEventListener('focus', handleSyncRefresh);
    };
  }, []);

  const persistSiteGrades = (siteKey: string, nextGrades: any[]) => {
    const cleanSite = extractCleanSiteName(siteKey);
    const activeGrades = nextGrades.filter(g => g?.status !== 'Deleted');
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_grades_${cleanSite}`, JSON.stringify(nextGrades));
        localStorage.setItem(
          `concrete360_material_categories_${cleanSite}`,
          JSON.stringify(
            activeGrades.map(g => ({
              id: g.id,
              grade: g.code,
              code: g.code,
              name: g.type,
              rate: g.ratePerM3,
              ratePerM3: g.ratePerM3,
            }))
          )
        );
      } catch {}
    });
    window.dispatchEvent(new Event('concrete360_material_categories_updated'));
  };

  const persistSiteRawMaterials = (siteKey: string, nextRaw: any[]) => {
    const cleanSite = extractCleanSiteName(siteKey);
    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.setItem(`concrete360_raw_materials_${cleanSite}`, JSON.stringify(nextRaw));
      } catch {}
    });
    window.dispatchEvent(new Event('concrete360_material_categories_updated'));
  };

  // Modal States
  const [isConcreteModalOpen, setIsConcreteModalOpen] = useState(false);
  const [isRawModalOpen, setIsRawModalOpen] = useState(false);
  const [editingConcrete, setEditingConcrete] = useState<any | null>(null);
  const [editingRaw, setEditingRaw] = useState<any | null>(null);

  // Form Fields for Concrete Grade
  const [code, setCode] = useState('M50');
  const [type, setType] = useState('High-Strength Infrastructure');
  const [targetStrength, setTargetStrength] = useState('50 N/mm²');
  const [slump, setSlump] = useState('175 ± 25 mm');
  const [ratePerM3, setRatePerM3] = useState<number>(6100);

  // Form Fields for Raw Material (Only Name and Rate per Brass)
  const [rawName, setRawName] = useState('');
  const [ratePerBrass, setRatePerBrass] = useState<number>(1200);

  const handleOpenAddConcrete = () => {
    if (!canCreate) {
      alert('Permission Denied: Read-Only accounts cannot add concrete grades.');
      return;
    }
    setEditingConcrete(null);
    setCode('M80');
    setType('Special High-Performance RMC');
    setTargetStrength('80 N/mm²');
    setSlump('200 ± 25 mm');
    setRatePerM3(9500);
    setIsConcreteModalOpen(true);
  };

  const handleOpenEditConcrete = (item: any) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit concrete grades.');
      return;
    }
    const latestFromList =
      concreteGrades.find(
        g => g.id === item.id || String(g.code).toUpperCase() === String(item.code || '').toUpperCase()
      ) || item;
    const defaultMatch = DEFAULT_CONCRETE_GRADES.find(
      d => d.code.toUpperCase() === String(latestFromList.code || '').toUpperCase()
    );
    setEditingConcrete(latestFromList);
    setCode(latestFromList.code);
    setType(latestFromList.type);
    setTargetStrength(latestFromList.targetStrength);
    setSlump(latestFromList.slump);
    setRatePerM3(Number(latestFromList.ratePerM3 ?? defaultMatch?.ratePerM3 ?? 4500));
    setIsConcreteModalOpen(true);
  };

  const handleSaveConcrete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    if (!code.trim()) return;

    const cleanCode = code.trim().toUpperCase();
    const defaultMatch = DEFAULT_CONCRETE_GRADES.find(d => d.code.toUpperCase() === cleanCode);
    const resolvedRate =
      Number.isFinite(Number(ratePerM3)) && Number(ratePerM3) > 0
        ? Number(ratePerM3)
        : (editingConcrete?.ratePerM3 ?? defaultMatch?.ratePerM3 ?? 4500);

    let targetItem: any;
    let updated: any[];

    if (editingConcrete) {
      if (!canEditOrDelete) {
        alert('Permission Denied: Only ADMIN accounts can edit concrete grades.');
        return;
      }
      targetItem = {
        ...editingConcrete,
        code: cleanCode,
        type,
        targetStrength,
        slump,
        ratePerM3: resolvedRate
      };
      updated = concreteGrades.map(item =>
        item.id === editingConcrete.id || String(item.code).toUpperCase() === cleanCode
          ? targetItem
          : item
      );
    } else {
      targetItem = {
        id: `c-${cleanCode}-${currentSiteKey}`,
        code: cleanCode,
        type,
        targetStrength,
        slump,
        ratePerM3: resolvedRate,
        status: 'Active'
      };
      updated = [...concreteGrades, targetItem];
    }

    const preservedDeleted = readRawGradeOverrides(currentSiteKey).filter(
      x => x?.status === 'Deleted' && String(x.code || '').trim().toUpperCase() !== cleanCode && x.id !== targetItem.id
    );
    setConcreteGrades(updated);
    persistSiteGrades(currentSiteKey, [...updated, ...preservedDeleted]);
    setIsConcreteModalOpen(false);
    setEditingConcrete(null);

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        await (supabase as any).from('material_categories').upsert({
          id: `${currentSiteKey}_${targetItem.id}`,
          site_name: currentSiteKey,
          category_type: 'concrete',
          code: targetItem.code,
          name: targetItem.type,
          unit: 'm³',
          rate: targetItem.ratePerM3,
          target_strength: targetItem.targetStrength,
          slump: targetItem.slump,
          status: targetItem.status || 'Active',
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      } catch {}
    }
  };

  const handleDeleteConcrete = async (id: string) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can delete concrete grades.');
      return;
    }
    const targetGrade = concreteGrades.find(c => c.id === id);
    if (!window.confirm(`Are you sure you want to delete this concrete grade for ${currentSiteKey}?`)) return;

    const cleanCode = String(targetGrade?.code || '').trim().toUpperCase();
    const isDefaultGrade = DEFAULT_CONCRETE_GRADES.some(
      d => d.id === id || d.code.toUpperCase() === cleanCode
    );

    const existingStored = readRawGradeOverrides(currentSiteKey);
    const updatedVisible = concreteGrades.filter(c => c.id !== id);
    const mergedStored = isDefaultGrade
      ? [
          ...existingStored.filter(
            x => x.id !== id && String(x.code || '').trim().toUpperCase() !== cleanCode
          ),
          {
            ...(targetGrade || { id, code: cleanCode }),
            id,
            code: cleanCode,
            status: 'Deleted'
          }
        ]
      : updatedVisible.concat(existingStored.filter(x => x?.status === 'Deleted'));

    setConcreteGrades(updatedVisible);
    persistSiteGrades(currentSiteKey, mergedStored);

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        if (isDefaultGrade) {
          await (supabase as any).from('material_categories').upsert({
            id: `${currentSiteKey}_${id}`,
            site_name: currentSiteKey,
            category_type: 'concrete',
            code: cleanCode || id,
            name: targetGrade?.type || cleanCode,
            unit: 'm³',
            rate: Number(targetGrade?.ratePerM3 || 0),
            target_strength: targetGrade?.targetStrength || '',
            slump: targetGrade?.slump || '',
            status: 'Deleted',
            updated_at: new Date().toISOString()
          }, { onConflict: 'id' });
        } else {
          await (supabase as any).from('material_categories').delete().eq('id', `${currentSiteKey}_${id}`);
          await (supabase as any).from('material_categories').delete().eq('id', id);
        }
      } catch {}
    }
  };

  const handleOpenAddRaw = () => {
    if (!canCreate) {
      alert('Permission Denied: Read-Only accounts cannot add raw material stocks.');
      return;
    }
    setEditingRaw(null);
    setRawName('');
    setRatePerBrass(1200);
    setIsRawModalOpen(true);
  };

  const handleOpenEditRaw = (item: any) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit raw material rates.');
      return;
    }
    const latestFromList =
      rawMaterials.find(
        r => r.id === item.id || normalizeRawNameKey(r.name) === normalizeRawNameKey(item.name)
      ) || item;
    setEditingRaw(latestFromList);
    setRawName(latestFromList.name || '');
    setRatePerBrass(Number(latestFromList.ratePerBrass ?? 1200));
    setIsRawModalOpen(true);
  };

  const handleSaveRawMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) return;
    if (!rawName.trim()) return;

    if (editingRaw && !canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can edit raw material rates.');
      return;
    }

    const cleanName = rawName.trim();
    const resolvedRate = Number.isFinite(Number(ratePerBrass)) && Number(ratePerBrass) >= 0 ? Number(ratePerBrass) : 0;

    const targetItem = editingRaw
      ? {
          ...editingRaw,
          id: editingRaw.id,
          name: cleanName,
          ratePerBrass: resolvedRate,
          status: 'Active'
        }
      : {
          id: `RM-${cleanName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}-${currentSiteKey}`,
          name: cleanName,
          ratePerBrass: resolvedRate,
          status: 'Active'
        };

    const existingStored = readRawMaterialOverrides(currentSiteKey).filter(
      r => r.id !== targetItem.id && normalizeRawNameKey(r.name) !== normalizeRawNameKey(targetItem.name)
    );
    const updatedVisible = editingRaw
      ? rawMaterials.map(r => (r.id === editingRaw.id ? targetItem : r))
      : [targetItem, ...rawMaterials.filter(r => r.id !== targetItem.id)];
    const updatedStored = [targetItem, ...existingStored];

    setRawMaterials(updatedVisible);
    persistSiteRawMaterials(currentSiteKey, updatedStored);
    setIsRawModalOpen(false);
    setEditingRaw(null);
    setRawName('');
    setRatePerBrass(1200);

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        await (supabase as any).from('material_categories').upsert({
          id: `${currentSiteKey}_${targetItem.id}`,
          site_name: currentSiteKey,
          category_type: 'raw',
          code: targetItem.id,
          name: targetItem.name,
          unit: 'Brass',
          rate: targetItem.ratePerBrass,
          status: 'Active',
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });
      } catch {}
    }
  };

  const handleDeleteRawMaterial = async (id: string) => {
    if (!canEditOrDelete) {
      alert('Permission Denied: Only ADMIN accounts can delete raw material stocks.');
      return;
    }
    const targetRaw = rawMaterials.find(r => r.id === id);
    if (!window.confirm(`Are you sure you want to delete this raw material for ${currentSiteKey}?`)) return;

    const isDefaultRaw = DEFAULT_RAW_MATERIALS.some(
      d => d.id === id || normalizeRawNameKey(d.name) === normalizeRawNameKey(targetRaw?.name || '')
    );

    const existingStored = readRawMaterialOverrides(currentSiteKey).filter(
      r => r.id !== id && normalizeRawNameKey(r.name) !== normalizeRawNameKey(targetRaw?.name || '')
    );
    const updatedVisible = rawMaterials.filter(r => r.id !== id);
    const updatedStored = isDefaultRaw
      ? [
          ...existingStored,
          {
            ...(targetRaw || { id, name: id }),
            id,
            status: 'Deleted'
          }
        ]
      : existingStored;

    setRawMaterials(updatedVisible);
    persistSiteRawMaterials(currentSiteKey, updatedStored);

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        if (isDefaultRaw) {
          await (supabase as any).from('material_categories').upsert({
            id: `${currentSiteKey}_${id}`,
            site_name: currentSiteKey,
            category_type: 'raw',
            code: id,
            name: targetRaw?.name || id,
            unit: 'Brass',
            rate: Number(targetRaw?.ratePerBrass || 0),
            status: 'Deleted',
            updated_at: new Date().toISOString()
          }, { onConflict: 'id' });
        } else {
          await (supabase as any).from('material_categories').delete().eq('id', `${currentSiteKey}_${id}`);
          await (supabase as any).from('material_categories').delete().eq('id', id);
        }
      } catch {}
    }
  };

  const hasCustomSiteRates =
    readRawGradeOverrides(currentSiteKey).length > 0 ||
    readRawMaterialOverrides(currentSiteKey).length > 0;

  const handleResetSiteDefaults = async () => {
    if (!canEditOrDelete) return;
    if (
      !window.confirm(
        `Reset all Concrete Grade and Raw Material rates for ${currentSiteKey} back to standard default rates?`
      )
    ) {
      return;
    }

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        localStorage.removeItem(`concrete360_grades_${currentSiteKey}`);
        localStorage.removeItem(`concrete360_material_categories_${currentSiteKey}`);
        localStorage.removeItem(`concrete360_raw_materials_${currentSiteKey}`);
      } catch {}
    });

    setConcreteGrades(DEFAULT_CONCRETE_GRADES.map(g => ({ ...g })));
    setRawMaterials(DEFAULT_RAW_MATERIALS.map(r => ({ ...r })));
    window.dispatchEvent(new Event('concrete360_material_categories_updated'));

    if (supabase) {
      try {
        cloudStorage.markLocalWrite();
        await (supabase as any)
          .from('material_categories')
          .delete()
          .eq('site_name', currentSiteKey);
      } catch {}
    }
  };

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Header Banner */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
                MATERIAL & MIX SPECIFICATION CATALOG ({currentSiteKey})
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${
                  hasCustomSiteRates
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-slate-800/80 text-slate-300 border-slate-700'
                }`}
              >
                {hasCustomSiteRates ? 'Custom Site Rates' : 'Default Rates Active'}
              </span>
            </div>
            <h2 className="text-xl font-black text-white mt-1 tracking-tight">
              Ready-Mix Concrete Grades & Raw Stock Inventory
            </h2>
          </div>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-3">
            {canEditOrDelete && hasCustomSiteRates && (
              <button
                onClick={handleResetSiteDefaults}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold rounded-xl text-xs transition shrink-0 cursor-pointer active:scale-95"
                title={`Reset ${currentSiteKey} back to standard default rates`}
              >
                Reset to Defaults
              </button>
            )}
            {activeTab === 'concrete' ? (
              <button
                onClick={handleOpenAddConcrete}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition shrink-0 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>+ Add Concrete Grade</span>
              </button>
            ) : (
              <button
                onClick={handleOpenAddRaw}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition shrink-0 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>+ Add Raw Material Stock</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tab Selectors */}
      <div className="flex gap-2 border-b border-[#1b273d] pb-3">
        <button
          onClick={() => setActiveTab('concrete')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer ${
            activeTab === 'concrete'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
              : 'bg-[#0b1322] text-slate-400 hover:text-white border border-[#1b273d]'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>Concrete Mix Grades (M20 - M75)</span>
        </button>
        <button
          onClick={() => setActiveTab('raw')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition cursor-pointer ${
            activeTab === 'raw'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
              : 'bg-[#0b1322] text-slate-400 hover:text-white border border-[#1b273d]'
          }`}
        >
          <Boxes className="w-4 h-4" />
          <span>Raw Materials (Per Brass Rates)</span>
        </button>
      </div>

      {/* TAB 1: CONCRETE GRADES GRID */}
      {activeTab === 'concrete' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {concreteGrades.map((grade) => (
            <div key={grade.id} className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-5 shadow-xl flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-xl bg-blue-500/20 text-blue-400 border border-blue-500/30 text-xs font-mono font-black">
                    {grade.code} GRADE
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canEditOrDelete ? (
                      <>
                        <button
                          onClick={() => handleOpenEditConcrete(grade)}
                          className="p-1.5 text-slate-400 hover:text-white bg-[#121c2d] hover:bg-blue-600 rounded-lg transition cursor-pointer"
                          title="Edit Grade & Rate"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteConcrete(grade.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#121c2d] hover:bg-rose-500/10 rounded-lg transition cursor-pointer"
                          title="Delete Grade"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-500 text-[10px] inline-flex items-center gap-1 font-mono">
                        <Lock className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </div>
                </div>

                <h3 className="text-sm font-bold text-white mt-3">{grade.type}</h3>

                <div className="mt-4 bg-[#0d1627] border border-[#17253e] rounded-xl p-3 space-y-2 text-xs font-mono">
                  <div className="flex justify-between text-slate-300">
                    <span className="text-slate-400">Target Strength:</span>
                    <strong className="text-white">{grade.targetStrength}</strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span className="text-slate-400">Design Slump:</span>
                    <strong className="text-emerald-400">{grade.slump}</strong>
                  </div>
                  <div className="flex justify-between text-slate-300 pt-1 border-t border-[#17253e]">
                    <span className="text-slate-400">Rate per m³:</span>
                    <strong className="text-blue-400 font-extrabold">₹{Number(grade.ratePerM3 || 0).toLocaleString('en-IN')}</strong>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-[#172439] flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span className="flex items-center gap-1 text-blue-400">
                  <ShieldCheck className="w-3.5 h-3.5" /> IS 456 Compliant
                </span>
                {!canEditOrDelete && (
                  <span className="text-slate-500 text-[10px]">Read-Only Catalog</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: RAW MATERIALS TABLE (PER BRASS) */}
      {activeTab === 'raw' && (
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl overflow-hidden shadow-xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[#070d1a] border-b border-[#1b273d] text-slate-400 uppercase tracking-wider text-[10px] font-bold">
                <tr>
                  <th className="py-4 px-6">Material ID</th>
                  <th className="py-4 px-6">Material Name</th>
                  <th className="py-4 px-6">Rate per Brass (₹)</th>
                  <th className="py-4 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152238] text-slate-200">
                {rawMaterials.map(mat => (
                  <tr key={mat.id} className="hover:bg-[#0f192c] transition">
                    <td className="py-3.5 px-6 font-bold text-blue-400">{mat.id}</td>
                    <td className="py-3.5 px-6 font-bold text-white">{mat.name}</td>
                    <td className="py-3.5 px-6 font-extrabold text-emerald-400">
                      ₹{Number(mat.ratePerBrass || 0).toLocaleString('en-IN')} <span className="text-[10px] text-slate-400 font-normal">/ Brass</span>
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {canEditOrDelete ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenEditRaw(mat)}
                            className="p-1.5 text-slate-400 hover:text-white bg-[#121c2d] hover:bg-blue-600 rounded-lg transition cursor-pointer"
                            title="Edit Material & Rate"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteRawMaterial(mat.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#121c2d] hover:bg-rose-500/10 rounded-lg transition cursor-pointer"
                            title="Delete Material"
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT CONCRETE GRADE */}
      {isConcreteModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-lg p-6 shadow-2xl relative">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  <Layers className="w-5 h-5" />
                </div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  {editingConcrete ? `Edit Grade Rate (${currentSiteKey})` : `Add Concrete Grade (${currentSiteKey})`}
                </h3>
              </div>
              <button
                onClick={() => setIsConcreteModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveConcrete} className="space-y-4 text-xs font-mono">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-bold">GRADE CODE *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. M40"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold">RATE PER m³ (₹) *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    placeholder="e.g. 5200"
                    value={ratePerM3}
                    onChange={(e) => setRatePerM3(parseFloat(e.target.value) || 0)}
                    className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-blue-400 font-extrabold focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-300 block mb-1 font-bold">STRUCTURAL APPLICATION TYPE</label>
                <input
                  type="text"
                  placeholder="e.g. High-Rise Columns & Slabs"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-white focus:outline-none focus:border-blue-500 font-sans text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 block mb-1 font-bold">TARGET STRENGTH</label>
                  <input
                    type="text"
                    placeholder="e.g. 40 N/mm²"
                    value={targetStrength}
                    onChange={(e) => setTargetStrength(e.target.value)}
                    className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-slate-300 block mb-1 font-bold">DESIGN SLUMP</label>
                  <input
                    type="text"
                    placeholder="e.g. 150 ± 25 mm"
                    value={slump}
                    onChange={(e) => setSlump(e.target.value)}
                    className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-emerald-400 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#1a273b]">
                <button
                  type="button"
                  onClick={() => setIsConcreteModalOpen(false)}
                  className="px-5 py-3 text-slate-400 hover:text-white font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl shadow-xl shadow-blue-600/30 text-xs transition cursor-pointer"
                >
                  {editingConcrete ? 'Update Concrete Grade' : 'Save Concrete Grade'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD RAW MATERIAL (ONLY NAME AND RATE PER BRASS) */}
      {isRawModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-[#0b1322] border border-[#1e2d46] rounded-3xl w-full max-w-lg p-6 shadow-2xl relative">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  <Package className="w-5 h-5" />
                </div>
                <h3 className="text-base font-black text-white uppercase tracking-wider">
                  {editingRaw ? `Edit Raw Material (${currentSiteKey})` : `Add Raw Material (${currentSiteKey})`}
                </h3>
              </div>
              <button
                onClick={() => setIsRawModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg bg-[#121c2d] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRawMaterial} className="space-y-4 text-xs font-mono">
              <div>
                <label className="text-slate-300 block mb-1 font-bold">MATERIAL NAME *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. M-Sand / GSB / WMM"
                  value={rawName}
                  onChange={(e) => setRawName(e.target.value)}
                  className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 font-sans text-sm"
                />
              </div>

              <div>
                <label className="text-slate-300 block mb-1 font-bold">RATE PER BRASS (₹) *</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={ratePerBrass}
                  onChange={(e) => setRatePerBrass(parseFloat(e.target.value) || 0)}
                  className="w-full bg-[#121d2f] border border-[#22334f] rounded-2xl px-4 py-3 text-emerald-400 font-extrabold focus:outline-none focus:border-blue-500 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#1a273b]">
                <button
                  type="button"
                  onClick={() => setIsRawModalOpen(false)}
                  className="px-5 py-3 text-slate-400 hover:text-white font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-2xl shadow-xl shadow-blue-600/30 text-xs transition cursor-pointer"
                >
                  {editingRaw ? 'Update Material Rate' : 'Save Material Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MaterialCategory;
