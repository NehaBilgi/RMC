import React, { useState, useEffect, useRef } from 'react';
import { 
  Building2, 
  MapPin, 
  Plus, 
  Trash2, 
  Edit2, 
  Truck, 
  X, 
  Signpost, 
  ArrowRight, 
  AlertTriangle, 
  Phone 
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { cloudStorage } from '../../services/cloudStorage';

const extractCleanSiteName = (name: string): string => {
  if (!name) return '';
  let clean = String(name).trim();
  if (clean.includes('(')) {
    clean = clean.split('(')[0].trim();
  }
  return clean.toUpperCase();
};

const DEFAULT_SITES = [
  {
    id: 'BASVARAJ',
    siteId: 'S-01',
    category: 'Building',
    name: 'BASVARAJ',
    siteName: 'BASVARAJ (G + 3 Floors)',
    location: 'Ainapur Site',
    locations: ['Ainapur Site'],
    supervisor: 'adminbilgi',
    phone: '',
    clientName: 'BASVARAJ',
    gstin: '29UNREGISTERED',
    detail: 'G + 3 Floors',
    assignedFleet: 4
  },
  {
    id: 'CC',
    siteId: 'S-02',
    category: 'Road',
    name: 'CC',
    siteName: 'CC',
    location: 'Highway Corridor',
    locations: ['Highway Corridor'],
    supervisor: 'adminbilgi',
    phone: '',
    clientName: 'CC',
    gstin: '',
    detail: 'Km 0 to 12.5',
    assignedFleet: 4
  }
];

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
    rawLoc
      .split(/\s*(?:\||,|;)\s*/)
      .forEach(addUnique);
  }
  if (Array.isArray(extraList)) {
    extraList.forEach(addUnique);
  } else if (typeof extraList === 'string' && extraList.trim()) {
    extraList
      .split(/\s*(?:\||,|;)\s*/)
      .forEach(addUnique);
  }
  return collected;
};

export const OngoingSiteTransfer: React.FC = () => {
  const getUserRole = (): 'ADMIN' | 'EMPLOYEE' | 'READ_ONLY' => {
    try {
      const userRaw = localStorage.getItem('concrete360_user') || sessionStorage.getItem('concrete360_user');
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
  const canModify = userRole === 'ADMIN' || userRole === 'EMPLOYEE';
  const canDelete = userRole === 'ADMIN';

  const getPhoneRegistry = (): Record<string, string> => {
    try {
      const raw = localStorage.getItem('concrete360_site_phone_registry');
      return raw ? JSON.parse(raw) : {};
    } catch {}
    return {};
  };

  const getLocationsRegistry = (): Record<string, string[]> => {
    try {
      const raw = localStorage.getItem('concrete360_site_locations_registry');
      return raw ? JSON.parse(raw) : {};
    } catch {}
    return {};
  };

  const persistPhoneMap = (cleanKey: string, phoneNumber: string, previousKey?: string | null) => {
    try {
      const map = getPhoneRegistry();
      if (previousKey && previousKey !== cleanKey) {
        delete map[previousKey];
      }
      map[cleanKey] = phoneNumber;
      localStorage.setItem('concrete360_site_phone_registry', JSON.stringify(map));
    } catch {}
  };

  const persistLocationsMap = (cleanKey: string, locs: string[], previousKey?: string | null) => {
    try {
      const map = getLocationsRegistry();
      if (previousKey && previousKey !== cleanKey) {
        delete map[previousKey];
      }
      map[cleanKey] = locs;
      localStorage.setItem('concrete360_site_locations_registry', JSON.stringify(map));
    } catch {}
  };

  const getSitesFromStorage = (): any[] => {
    try {
      const ongoingRaw = localStorage.getItem('concrete360_ongoing_sites');
      const legacyRaw = localStorage.getItem('concrete360_sites');
      const phoneMap = getPhoneRegistry();
      const locMap = getLocationsRegistry();

      const ongoingArr = ongoingRaw ? JSON.parse(ongoingRaw) : [];
      const legacyArr = legacyRaw ? JSON.parse(legacyRaw) : [];

      const mergedMap = new Map<string, any>();

      [...(Array.isArray(legacyArr) ? legacyArr : []), ...(Array.isArray(ongoingArr) ? ongoingArr : [])].forEach((s: any, idx: number) => {
        const cleanKey = extractCleanSiteName(s.name || s.siteName || s.id);
        if (!cleanKey) return;
        const prev = mergedMap.get(cleanKey);
        const resolvedPhone =
          s.phone || s.phoneNumber || s.contactNo || prev?.phone || phoneMap[cleanKey] || '';
        const locs = parseLocationsList(
          s.location,
          [...(prev?.locations || []), ...(Array.isArray(s.locations) ? s.locations : []), ...(locMap[cleanKey] || [])]
        );
        mergedMap.set(cleanKey, {
          ...(prev || {}),
          ...s,
          id: cleanKey,
          siteId: s.siteId || prev?.siteId || (idx + 1 < 10 ? `S-0${idx + 1}` : `S-${idx + 1}`),
          name: cleanKey,
          location: locs[0] || s.location || prev?.location || '',
          locations: locs,
          phone: resolvedPhone,
          phoneNumber: resolvedPhone
        });
      });

      const result = Array.from(mergedMap.values());
      if (result.length > 0) return result;
    } catch {}
    return DEFAULT_SITES;
  };

  const [sites, setSites] = useState<any[]>(() => getSitesFromStorage());
  const [selectedClientFilter, setSelectedClientFilter] = useState<string>('ALL');

  const [currentActiveKey, setCurrentActiveKey] = useState<string>(() => {
    try {
      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        const parsed = JSON.parse(activeRaw);
        return extractCleanSiteName(parsed.name || parsed.siteName || parsed.id);
      }
    } catch {}
    return 'BASVARAJ';
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingOriginalKey, setEditingOriginalKey] = useState<string | null>(null);
  const editingOriginalKeyRef = useRef<string | null>(null);
  const hasAutoSyncedLocsRef = useRef(false);
  const [siteToDelete, setSiteToDelete] = useState<any | null>(null);

  // Form Fields
  const [category, setCategory] = useState<'Road' | 'Building'>('Building');
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [newLocationInput, setNewLocationInput] = useState('');
  const [extraLocationsList, setExtraLocationsList] = useState<string[]>([]);
  const [supervisor, setSupervisor] = useState('adminbilgi');
  const [phone, setPhone] = useState('');
  const [clientName, setClientName] = useState('');
  const [gstin, setGstin] = useState('');
  const [floorScope, setFloorScope] = useState('G + 3 Floors');

  useEffect(() => {
    editingOriginalKeyRef.current = editingOriginalKey;
  }, [editingOriginalKey]);

  useEffect(() => {
    if (hasAutoSyncedLocsRef.current || !supabase) return;
    hasAutoSyncedLocsRef.current = true;
    const pushExistingMultiLocations = async () => {
      try {
        const localSites = getSitesFromStorage();
        const regMap = getLocationsRegistry();
        const combinedReg: Record<string, string[]> = { ...regMap };
        const multiSites: any[] = [];

        localSites.forEach((s: any) => {
          const cleanKey = extractCleanSiteName(s.name || s.siteName || s.id);
          const locs = parseLocationsList(s.location, [...(s.locations || []), ...(regMap[cleanKey] || [])]);
          if (cleanKey && locs.length > 0) {
            combinedReg[cleanKey] = locs;
          }
          if (cleanKey && locs.length > 1) {
            multiSites.push({ ...s, id: cleanKey, name: cleanKey, locs });
          }
        });

        if (multiSites.length === 0) return;

        cloudStorage.markLocalWrite();
        await (supabase as any).from('app_data_store').upsert({
          storage_key: 'concrete360_site_locations_registry',
          data: combinedReg,
          updated_at: new Date().toISOString()
        }, { onConflict: 'storage_key' });

        for (const s of multiSites) {
          const basePayload = {
            id: s.id,
            site_id: s.siteId || 'S-01',
            name: s.name,
            site_name: s.siteName || s.name,
            category: s.category || 'Building',
            location: s.locs[0] || s.location || '',
            supervisor: s.supervisor || 'adminbilgi',
            client_name: s.clientName || s.name,
            phone: s.phone || s.phoneNumber || '',
            gstin: s.gstin || '29UNREGISTERED',
            scope: s.detail || 'G + 3 Floors',
            assigned_fleet: s.assignedFleet || 4,
            status: 'active',
            updated_at: new Date().toISOString()
          };
          const { error } = await (supabase as any)
            .from('sites')
            .upsert({ ...basePayload, locations: s.locs }, { onConflict: 'id' });
          if (error) {
            await (supabase as any)
              .from('sites')
              .upsert({ ...basePayload, location: s.locs.join(' | ') }, { onConflict: 'id' });
          }
        }
      } catch {}
    };
    void pushExistingMultiLocations();
  }, []);

  useEffect(() => {
    const handleSync = () => {
      if (isModalOpen) return;
      const stored = getSitesFromStorage();
      setSites(stored);

      const activeRaw = localStorage.getItem('concrete360_active_site');
      if (activeRaw) {
        try {
          const parsed = JSON.parse(activeRaw);
          setCurrentActiveKey(extractCleanSiteName(parsed.name || parsed.siteName || parsed.id));
        } catch {}
      }
    };

    window.addEventListener('concrete360_site_switched', handleSync);
    window.addEventListener('concrete360_cloud_synced', handleSync);
    return () => {
      window.removeEventListener('concrete360_site_switched', handleSync);
      window.removeEventListener('concrete360_cloud_synced', handleSync);
    };
  }, [isModalOpen]);

  const handleSelectActiveSite = (site: any, overrideLocation?: string) => {
    if (!site) return;
    const cleanSiteKey = extractCleanSiteName(site.name || site.siteName);
    const resolvedPhone = site.phone || site.phoneNumber || site.contactNo || getPhoneRegistry()[cleanSiteKey] || '';
    const locs = parseLocationsList(site.location, [...(site.locations || []), ...(getLocationsRegistry()[cleanSiteKey] || [])]);
    const activeLoc = overrideLocation || locs[0] || site.location || '';

    const sitePayload = {
      id: site.id || cleanSiteKey,
      siteId: site.siteId || 'S-01',
      name: cleanSiteKey,
      displayName: site.siteName || cleanSiteKey,
      clientName: site.clientName || cleanSiteKey,
      location: activeLoc,
      locations: locs.length > 0 ? locs : activeLoc ? [activeLoc] : [],
      phone: resolvedPhone,
      phoneNumber: resolvedPhone,
      scope: site.detail || site.structureScope || 'G + 3 Floors',
      gstin: site.gstin || ''
    };

    localStorage.setItem('concrete360_active_site', JSON.stringify(sitePayload));
    localStorage.setItem('concrete360_selected_site', cleanSiteKey);
    sessionStorage.setItem('concrete360_selected_site', cleanSiteKey);
    setCurrentActiveKey(cleanSiteKey);

    if (overrideLocation) {
      setSites((prev) => {
        const next = prev.map((s) =>
          extractCleanSiteName(s.name || s.siteName || s.id) === cleanSiteKey
            ? { ...s, location: overrideLocation, locations: locs }
            : s
        );
        cloudStorage.runWithoutCloudQueue(() => {
          localStorage.setItem('concrete360_ongoing_sites', JSON.stringify(next));
          localStorage.setItem('concrete360_sites', JSON.stringify(next));
        });
        return next;
      });
    }

    window.dispatchEvent(new CustomEvent('concrete360_site_switched', { detail: cleanSiteKey }));
  };

  const migrateLocalSiteData = (oldKey: string, newKey: string) => {
    if (!oldKey || !newKey || oldKey === newKey) return;

    const arrayPrefixes = [
      'concrete360_site_invoices_',
      'concrete360_site_quotations_',
      'concrete360_site_haulage_trips_',
      'concrete360_haul_trips_',
      'concrete360_site_tests_',
      'concrete360_advanced_measurements_',
      'concrete360_transit_mixers_',
      'concrete360_transit_mixer_fleet_',
      'concrete360_mix_designs_',
      'concrete360_manual_batch_reports_',
      'concrete360_manual_batch_reports_backup_',
      'concrete360_moved_batch_bills_',
      'concrete360_grades_',
      'concrete360_material_categories_',
      'concrete360_raw_materials_'
    ];

    const scalarOrObjectPrefixes = [
      'concrete360_dimensions_backup_',
      'concrete360_wastage_percent_',
      'concrete360_site_wastage_',
      'concrete360_wastage_',
      'concrete360_active_mix_grade_',
      'concrete360_admixture_mode_',
      'concrete360_rmc_batch_mix_designs_',
      'concrete360_batch_timings_',
      'concrete360_plant_mixer_cap_',
      'concrete360_batch_order_qty_'
    ];

    cloudStorage.runWithoutCloudQueue(() => {
      try {
        arrayPrefixes.forEach((prefix) => {
          const oldStorageKey = `${prefix}${oldKey}`;
          const newStorageKey = `${prefix}${newKey}`;
          const oldRaw = localStorage.getItem(oldStorageKey);
          if (oldRaw === null) return;

          try {
            const oldArr = JSON.parse(oldRaw);
            const newRaw = localStorage.getItem(newStorageKey);
            const newArr = newRaw ? JSON.parse(newRaw) : [];

            if (Array.isArray(oldArr)) {
              const mergedMap = new Map<string, any>();
              const combined = [...oldArr, ...(Array.isArray(newArr) ? newArr : [])];
              const primitives: any[] = [];

              combined.forEach((item: any, idx: number) => {
                if (item && typeof item === 'object') {
                  const patched = {
                    ...item,
                    ...(item.siteName !== undefined ? { siteName: newKey } : {}),
                    ...(item.projectSite !== undefined ? { projectSite: newKey } : {}),
                    ...(item.siteKey !== undefined ? { siteKey: newKey } : {})
                  };
                  const itemKey = String(patched.id || `${idx}`);
                  if (!mergedMap.has(itemKey)) mergedMap.set(itemKey, patched);
                } else if (item !== undefined && !primitives.includes(item)) {
                  primitives.push(item);
                }
              });

              const finalArr = mergedMap.size > 0 ? Array.from(mergedMap.values()) : primitives;
              localStorage.setItem(newStorageKey, JSON.stringify(finalArr));
            }
          } catch {}

          localStorage.removeItem(oldStorageKey);
        });

        scalarOrObjectPrefixes.forEach((prefix) => {
          const oldStorageKey = `${prefix}${oldKey}`;
          const newStorageKey = `${prefix}${newKey}`;
          const oldRaw = localStorage.getItem(oldStorageKey);
          if (oldRaw !== null) {
            if (localStorage.getItem(newStorageKey) === null) {
              localStorage.setItem(newStorageKey, oldRaw);
            }
            localStorage.removeItem(oldStorageKey);
          }
        });

        const oldMixKey = `concrete360_mixes_${oldKey}_GGBS`;
        const newMixKey = `concrete360_mixes_${newKey}_GGBS`;
        const oldMixRaw = localStorage.getItem(oldMixKey);
        if (oldMixRaw !== null) {
          if (localStorage.getItem(newMixKey) === null) {
            localStorage.setItem(newMixKey, oldMixRaw);
          }
          localStorage.removeItem(oldMixKey);
        }
      } catch {}
    });
  };

  const handleAddExtraLocation = () => {
    const parts = newLocationInput
      .split(/\s*(?:\||,|;)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;

    setExtraLocationsList((prev) => {
      const next = [...prev];
      parts.forEach((p) => {
        const isPrimary = p.toLowerCase() === location.trim().toLowerCase();
        const exists = next.some((x) => x.toLowerCase() === p.toLowerCase());
        if (!isPrimary && !exists) {
          next.push(p);
        }
      });
      return next;
    });
    setNewLocationInput('');
  };

  const handleRemoveExtraLocation = (locToRemove: string) => {
    setExtraLocationsList((prev) =>
      prev.filter((l) => l.toLowerCase() !== locToRemove.toLowerCase())
    );
  };

  const handleOpenAddModal = () => {
    setEditingOriginalKey(null);
    editingOriginalKeyRef.current = null;
    setCategory('Building');
    setName('');
    setLocation('');
    setNewLocationInput('');
    setExtraLocationsList([]);
    setSupervisor('adminbilgi');
    setPhone('');
    setClientName('');
    setGstin('');
    setFloorScope('G + 3 Floors');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (site: any, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (!canModify) {
      alert('Permission Denied: Read-only accounts cannot modify sites.');
      return;
    }

    const cleanKey = extractCleanSiteName(site.name || site.siteName || site.id);
    const cat = site.category === 'Road' ? 'Road' : 'Building';
    const sitePhone = site.phone || site.phoneNumber || site.contactNo || getPhoneRegistry()[cleanKey] || '';
    const locs = parseLocationsList(site.location, [...(site.locations || []), ...(getLocationsRegistry()[cleanKey] || [])]);

    setEditingOriginalKey(cleanKey);
    editingOriginalKeyRef.current = cleanKey;
    setCategory(cat);
    setName(cleanKey);
    setLocation(locs[0] || site.location || '');
    setExtraLocationsList(locs.slice(1));
    setNewLocationInput('');
    setSupervisor(site.supervisor || 'adminbilgi');
    setPhone(sitePhone);
    setClientName(site.clientName || '');
    setGstin(site.gstin || '');
    setFloorScope(site.detail || site.structureScope || (cat === 'Road' ? 'Km 0 to 12.5' : 'G + 3 Floors'));
    setIsModalOpen(true);
  };

  const syncSiteToSupabase = async (siteObj: any, previousKey?: string | null) => {
    if (!supabase) return;
    try {
      if (previousKey && previousKey !== siteObj.id) {
        let rpcSucceeded = false;
        try {
          const { error: rpcErr } = await (supabase as any).rpc('rename_site_data', {
            old_key: previousKey,
            new_key: siteObj.id
          });
          if (!rpcErr) rpcSucceeded = true;
        } catch {}

        if (!rpcSucceeded) {
          await Promise.allSettled([
            (supabase as any).from('invoices').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('quotations').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('haulage_trips').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('site_tests').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('site_measurements').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('batch_reports').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('batch_mix_designs').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('mix_designs').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('material_categories').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('vouchers').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('owner_expenses').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('site_payments').update({ site_name: siteObj.id, updated_at: new Date().toISOString() }).eq('site_name', previousKey),
            (supabase as any).from('transit_mixers').update({ site_key: siteObj.id, updated_at: new Date().toISOString() }).eq('site_key', previousKey)
          ]);
        }

        await (supabase as any).from('sites').delete().eq('id', previousKey);
        await (supabase as any).from('sites').delete().eq('name', previousKey);
      }

      const resolvedLocs = Array.isArray(siteObj.locations) && siteObj.locations.length > 0
        ? siteObj.locations
        : (siteObj.location ? [siteObj.location] : []);

      cloudStorage.markLocalWrite();
      try {
        const latestReg = getLocationsRegistry();
        if (Object.keys(latestReg).length > 0) {
          await (supabase as any).from('app_data_store').upsert({
            storage_key: 'concrete360_site_locations_registry',
            data: latestReg,
            updated_at: new Date().toISOString()
          }, { onConflict: 'storage_key' });
        }
      } catch {}

      const sitePayloadBase = {
        id: siteObj.id,
        site_id: siteObj.siteId,
        name: siteObj.name,
        site_name: siteObj.siteName,
        category: siteObj.category,
        location: siteObj.location || resolvedLocs[0] || '',
        supervisor: siteObj.supervisor,
        client_name: siteObj.clientName,
        phone: siteObj.phone || '',
        gstin: siteObj.gstin,
        scope: siteObj.detail,
        assigned_fleet: siteObj.assignedFleet || 4,
        status: 'active',
        updated_at: new Date().toISOString()
      };

      const { error: siteErr } = await (supabase as any)
        .from('sites')
        .upsert({ ...sitePayloadBase, locations: resolvedLocs }, { onConflict: 'id' });

      if (siteErr) {
        await (supabase as any)
          .from('sites')
          .upsert({
            ...sitePayloadBase,
            location: resolvedLocs.length > 1 ? resolvedLocs.join(' | ') : sitePayloadBase.location
          }, { onConflict: 'id' });
      }
      await cloudStorage.pullFromCloud({ force: true });
    } catch (err) {
      console.warn('Supabase site upsert skipped:', err);
    }
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const latestList = getSitesFromStorage();
    const originalKey = editingOriginalKeyRef.current || editingOriginalKey;
    const cleanKey = extractCleanSiteName(name) || originalKey || '';
    if (!cleanKey) return;

    const detail = category === 'Road' 
      ? (floorScope.includes('Km') ? floorScope : 'Km 0 to 12.5') 
      : (floorScope || 'G + 3 Floors');

    const siteTitle = category === 'Building' ? `${cleanKey} (${detail})` : cleanKey;
    const cleanPhone = phone.trim();
    const primaryLoc = location.trim() || (category === 'Road' ? 'Highway Corridor' : 'Ainapur Site');

    // Commit both already-added extra locations AND any pending text still typed in newLocationInput
    const pendingParts = newLocationInput
      .split(/\s*(?:\||,|;)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedLocs = parseLocationsList(primaryLoc, [...extraLocationsList, ...pendingParts]);

    persistPhoneMap(cleanKey, cleanPhone, originalKey);
    persistLocationsMap(cleanKey, mergedLocs, originalKey);

    let updatedList: any[] = [];
    let savedSiteObj: any = null;

    if (originalKey) {
      const editIndex = latestList.findIndex(
        s => extractCleanSiteName(s.name || s.siteName || s.id) === originalKey
      );
      const existing = editIndex >= 0 ? latestList[editIndex] : null;

      savedSiteObj = {
        ...(existing || {}),
        id: cleanKey,
        siteId: existing?.siteId || (editIndex >= 0 && editIndex + 1 < 10 ? `S-0${editIndex + 1}` : `S-${(editIndex >= 0 ? editIndex : latestList.length) + 1}`),
        name: cleanKey,
        category,
        siteName: siteTitle,
        location: mergedLocs[0] || primaryLoc,
        locations: mergedLocs,
        supervisor: supervisor.trim() || 'adminbilgi',
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        clientName: clientName.trim() || cleanKey,
        gstin: gstin.trim().toUpperCase(),
        detail,
        assignedFleet: existing?.assignedFleet || 4
      };

      updatedList = latestList
        .map((s, idx) => {
          const sKey = extractCleanSiteName(s.name || s.siteName || s.id);
          if (sKey === originalKey) return savedSiteObj;
          if (sKey === cleanKey && idx !== editIndex) return null;
          return s;
        })
        .filter(Boolean);

      if (editIndex < 0) {
        updatedList = [savedSiteObj, ...updatedList];
      }
    } else {
      const existingMatchIndex = latestList.findIndex(
        s => extractCleanSiteName(s.name || s.siteName || s.id) === cleanKey
      );
      const existingMatch = existingMatchIndex >= 0 ? latestList[existingMatchIndex] : null;
      const nextNumber = existingMatchIndex >= 0 ? existingMatchIndex + 1 : latestList.length + 1;
      const formattedSiteId = existingMatch?.siteId || (nextNumber < 10 ? `S-0${nextNumber}` : `S-${nextNumber}`);

      savedSiteObj = {
        ...(existingMatch || {}),
        id: cleanKey,
        siteId: formattedSiteId,
        category,
        name: cleanKey,
        siteName: siteTitle,
        location: mergedLocs[0] || primaryLoc,
        locations: mergedLocs,
        supervisor: supervisor.trim() || 'adminbilgi',
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        clientName: clientName.trim() || cleanKey,
        gstin: gstin.trim().toUpperCase(),
        detail,
        assignedFleet: existingMatch?.assignedFleet || 4
      };

      if (existingMatchIndex >= 0) {
        updatedList = latestList.map((s, idx) => (idx === existingMatchIndex ? savedSiteObj : s));
      } else {
        updatedList = [...latestList, savedSiteObj];
      }
    }

    if (originalKey && originalKey !== cleanKey) {
      migrateLocalSiteData(originalKey, cleanKey);
    }

    setSites(updatedList);
    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem('concrete360_ongoing_sites', JSON.stringify(updatedList));
      localStorage.setItem('concrete360_sites', JSON.stringify(updatedList));
    });

    if (!originalKey || currentActiveKey === originalKey || currentActiveKey === cleanKey) {
      handleSelectActiveSite(savedSiteObj);
    }

    setIsModalOpen(false);
    setNewLocationInput('');
    setEditingOriginalKey(null);
    editingOriginalKeyRef.current = null;

    await syncSiteToSupabase(savedSiteObj, originalKey);
  };

  const confirmDeleteExecution = async () => {
    if (!siteToDelete) return;

    const latestList = getSitesFromStorage();
    const targetName = extractCleanSiteName(siteToDelete.name || siteToDelete.siteName || siteToDelete.id);
    const updated = latestList.filter(s => extractCleanSiteName(s.name || s.siteName || s.id) !== targetName);

    setSites(updated);
    cloudStorage.runWithoutCloudQueue(() => {
      localStorage.setItem('concrete360_ongoing_sites', JSON.stringify(updated));
      localStorage.setItem('concrete360_sites', JSON.stringify(updated));
    });

    if (supabase) {
      try {
        await (supabase as any).from('sites').delete().eq('id', targetName);
        await (supabase as any).from('sites').delete().eq('name', targetName);
        await cloudStorage.pullFromCloud();
      } catch {}
    }

    setSiteToDelete(null);

    if (updated.length > 0) {
      handleSelectActiveSite(updated[0]);
    } else {
      localStorage.removeItem('concrete360_active_site');
      localStorage.removeItem('concrete360_selected_site');
      setCurrentActiveKey('');
      window.dispatchEvent(new CustomEvent('concrete360_site_switched', { detail: '' }));
    }
  };

  const uniqueClients = Array.from(
    new Set(sites.map((s) => String(s.clientName || '').trim()).filter(Boolean))
  );

  const visibleSites =
    selectedClientFilter === 'ALL'
      ? sites
      : sites.filter(
          (s) => String(s.clientName || '').trim().toLowerCase() === selectedClientFilter.toLowerCase()
        );

  return (
    <div className="space-y-6 font-sans text-slate-100 w-full max-w-full">
      {/* Top Banner Header */}
      <div className="bg-[#0b1322] border border-[#1b273d] p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono font-bold uppercase tracking-wider">
                ACTIVE SITE MANAGEMENT
              </span>
              <span className="text-xs font-mono text-slate-400">{sites.length} Registered Sections</span>
              {uniqueClients.length > 0 && (
                <select
                  value={selectedClientFilter}
                  onChange={(e) => setSelectedClientFilter(e.target.value)}
                  aria-label="Filter sites by client"
                  className="bg-[#070d1a] border border-cyan-500/40 text-cyan-200 text-[11px] font-mono font-bold px-2.5 py-1 rounded-lg outline-none cursor-pointer"
                >
                  <option value="ALL">All Clients ({sites.length})</option>
                  {uniqueClients.map((c) => (
                    <option key={c} value={c}>
                      Client: {c}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <h2 className="text-xl font-black text-white mt-1 tracking-tight">
              Building & Road Site Corridor Management
            </h2>
          </div>
        </div>

        {canModify && (
          <button
            type="button"
            onClick={handleOpenAddModal}
            className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-lg shadow-blue-600/30 transition shrink-0 cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>+ Add Ongoing Site Section</span>
          </button>
        )}
      </div>

      {/* Sites Grid */}
      {visibleSites.length === 0 ? (
        <div className="bg-[#0b1322] border border-[#1b273d] rounded-3xl p-12 text-center">
          <p className="text-slate-400 text-sm font-mono">No active site sections found.</p>
          {canModify && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="mt-4 px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-lg shadow-blue-600/30 cursor-pointer"
            >
              + Add First Site
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleSites.map((site, index) => {
            const cleanKey = extractCleanSiteName(site.name || site.siteName);
            const isCurrentlyActive = cleanKey === currentActiveKey;
            const displayPhone = site.phone || site.phoneNumber || site.contactNo || '';
            const locsList = parseLocationsList(site.location, site.locations);

            return (
              <div
                key={`${cleanKey}-${index}`}
                onClick={() => handleSelectActiveSite(site)}
                className={`bg-[#0b1322] border rounded-3xl p-5 shadow-xl cursor-pointer transition relative flex flex-col justify-between group ${
                  isCurrentlyActive 
                    ? 'border-blue-500 ring-2 ring-blue-500/20' 
                    : 'border-[#1b273d] hover:border-blue-500/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                      site.category === 'Road' 
                        ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30' 
                        : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    }`}>
                      {(site.category || 'Building').toUpperCase()} SITE
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono text-slate-500 mr-1">
                        {site.siteId || (index + 1 < 10 ? `S-0${index + 1}` : `S-${index + 1}`)}
                      </span>
                      
                      {canModify && (
                        <button
                          type="button"
                          onClick={(e) => handleOpenEditModal(site, e)}
                          className="p-1.5 text-slate-400 hover:text-blue-400 hover:bg-blue-500/10 rounded-lg transition cursor-pointer"
                          title="Edit Site Details"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setSiteToDelete(site);
                          }}
                          className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition cursor-pointer"
                          title="Delete Site"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="text-base font-black text-white mt-3 tracking-wide group-hover:text-blue-300 transition-colors">
                    {cleanKey}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span>{site.location}</span>
                    </span>
                    {locsList.length > 1 && (
                      <select
                        value={site.location || locsList[0]}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          e.stopPropagation();
                          handleSelectActiveSite(site, e.target.value);
                        }}
                        aria-label={`Switch location for ${cleanKey}`}
                        className="bg-[#070d1a] border border-cyan-500/40 text-cyan-200 text-[10px] px-2 py-0.5 rounded-lg outline-none cursor-pointer"
                      >
                        {locsList.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="mt-4 bg-[#0d1627] border border-[#17253e] rounded-xl p-3 space-y-1.5 text-xs font-mono">
                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">Supervisor:</span>
                      <span className="font-bold text-white">{site.supervisor}</span>
                    </div>
                    {displayPhone && (
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="text-slate-400">Phone:</span>
                        <span className="font-bold text-emerald-400 flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          <span>{displayPhone}</span>
                        </span>
                      </div>
                    )}
                    {site.clientName && (
                      <div className="flex justify-between items-center text-slate-300">
                        <span className="text-slate-400">Client:</span>
                        <span className="font-bold text-blue-400 truncate max-w-[140px]">{site.clientName}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center text-slate-300">
                      <span className="text-slate-400">{site.category === 'Road' ? 'Chainage Range:' : 'Structure Scope:'}</span>
                      <span className="font-extrabold text-emerald-400">{site.detail}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#172439] flex items-center justify-between text-xs font-mono">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 text-blue-400" />
                    {site.assignedFleet || 4} Assigned Fleet
                  </span>
                  
                  {isCurrentlyActive ? (
                    <span className="text-blue-400 font-bold flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse" />
                      Active Selection
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectActiveSite(site);
                      }}
                      className="text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1 group-hover:translate-x-0.5 transition-transform cursor-pointer"
                    >
                      <span>Launch Site</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {siteToDelete && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0b1322] border border-[#22334f] rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 font-mono">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white uppercase font-sans">Confirm Delete</h4>
                <p className="text-xs text-slate-400">Section and references will be removed.</p>
              </div>
            </div>
            
            <p className="text-xs text-slate-300 bg-[#121d2f] p-3 rounded-xl border border-[#1b273d]">
              Are you sure you want to delete section <span className="text-rose-400 font-bold">{siteToDelete.siteName || siteToDelete.name}</span>?
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSiteToDelete(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-400 hover:text-white bg-[#121c2d] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteExecution}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 shadow-lg shadow-rose-600/20 cursor-pointer"
              >
                Delete Section
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP MODAL: ADD / EDIT ONGOING SECTION (LARGE) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="bg-white text-slate-800 rounded-3xl w-full max-w-3xl p-8 shadow-2xl relative max-h-[94vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-5 border-b border-slate-100">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#e6fbf4] border border-[#a4eed6] text-[#00a86b] flex items-center justify-center">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 tracking-tight uppercase">
                    {editingOriginalKey ? `EDIT ONGOING ${category.toUpperCase()} SECTION` : `ADD ONGOING ${category.toUpperCase()} SECTION`}
                  </h3>
                  <p className="text-xs text-slate-500 font-sans">
                    Configure site details, client name, and multiple site locations.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false);
                  setEditingOriginalKey(null);
                  editingOriginalKeyRef.current = null;
                }}
                className="text-slate-400 hover:text-slate-700 p-2 rounded-xl cursor-pointer transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <form onSubmit={handleSaveSite} className="space-y-5 pt-5 font-mono text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    CONSTRUCTION CATEGORY *
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('Road');
                        if (floorScope === 'G + 3 Floors') setFloorScope('Km 0 to 12.5');
                      }}
                      className={`py-3.5 rounded-2xl font-bold flex items-center justify-center gap-2 transition cursor-pointer text-xs border ${
                        category === 'Road'
                          ? 'bg-[#d8f5ec] border-[#00a86b] text-[#008f5a]'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Signpost className="w-4 h-4" />
                      <span>Road</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCategory('Building');
                        if (floorScope === 'Km 0 to 12.5') setFloorScope('G + 3 Floors');
                      }}
                      className={`py-3.5 rounded-2xl font-bold flex items-center justify-center gap-2 transition cursor-pointer text-xs border ${
                        category === 'Building'
                          ? 'bg-[#d8f5ec] border-[#00a86b] text-[#008f5a]'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Building2 className="w-4 h-4" />
                      <span>Building</span>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    {category === 'Road' ? 'ROAD CORRIDOR NAME *' : 'BUILDING / TOWER PROJECT NAME *'}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={category === 'Road' ? 'E.G. HIGHWAY CORRIDOR' : 'E.G. BILGI HEIGHTS TOWER-A'}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs uppercase font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    CLIENT NAME (OPTIONAL)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Buildwell Ltd."
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs font-sans"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    GSTIN NUMBER (OPTIONAL)
                  </label>
                  <input
                    type="text"
                    placeholder="E.G. 29AAACB..."
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs uppercase font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    PRIMARY SITE LOCATION / CAMPUS
                  </label>
                  <input
                    type="text"
                    placeholder={category === 'Road' ? 'e.g. Tikota Road / Highway Corridor' : 'e.g. Sukoon Layout'}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs font-sans"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    ADD SECOND / OTHER SITE LOCATION
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="e.g. Site 2 - Vijayapura"
                      value={newLocationInput}
                      onChange={(e) => setNewLocationInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddExtraLocation();
                        }
                      }}
                      className="flex-1 bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs font-sans"
                    />
                    <button
                      type="button"
                      onClick={handleAddExtraLocation}
                      className="px-4 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-2xl text-xs flex items-center gap-1.5 shrink-0 cursor-pointer transition shadow-sm"
                    >
                      <Plus className="w-4 h-4 stroke-[3]" />
                      <span>Add</span>
                    </button>
                  </div>

                  {extraLocationsList.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      {extraLocationsList.map((locItem) => (
                        <span
                          key={locItem}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-sans font-semibold"
                        >
                          <MapPin className="w-3 h-3 text-emerald-600" />
                          <span>{locItem}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveExtraLocation(locItem)}
                            className="text-emerald-600 hover:text-rose-600 cursor-pointer"
                            title="Remove location"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    SITE SUPERVISOR
                  </label>
                  <input
                    type="text"
                    value={supervisor}
                    onChange={(e) => setSupervisor(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs font-sans"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    PHONE NO:
                  </label>
                  <input
                    type="tel"
                    placeholder="e.g. +91 94498 17122"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-2">
                    {category === 'Road' ? 'CHAINAGE RANGE' : 'BUILDING STRUCTURE / FLOOR SCOPE'}
                  </label>
                  <input
                    type="text"
                    value={floorScope}
                    onChange={(e) => setFloorScope(e.target.value)}
                    placeholder={category === 'Road' ? 'Km 0 to 12.5' : 'G + 3 Floors'}
                    className="w-full bg-white border border-slate-200 rounded-2xl px-4 py-3.5 text-slate-900 font-bold focus:outline-none focus:border-blue-500 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingOriginalKey(null);
                    editingOriginalKeyRef.current = null;
                  }}
                  className="px-5 py-3 text-slate-600 hover:text-slate-900 font-semibold text-xs cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-7 py-3.5 bg-[#2d588f] hover:bg-[#234570] text-white font-bold rounded-2xl text-xs transition shadow-md shadow-blue-900/20 cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default OngoingSiteTransfer;
