import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

type StatusListener = (status: SyncStatus, message?: string) => void;

// Dedicated tables manage these keys — app_data_store MUST NOT overwrite them
const DEDICATED_STORAGE_KEYS = new Set([
  'concrete360_sites',
  'concrete360_ongoing_sites',
  'concrete360_company_profile',
  'concrete360_transit_mixers',
  'concrete360_users',
  'concrete360_theme',
  'concrete360_selected_site',
  'concrete360_active_site',
  'concrete360_grades',
  'concrete360_raw_materials',
  'concrete360_mix_designs',
  'concrete360_mixes_GGBS',
  'concrete360_silo_inward_entries',
  'concrete360_aggregate_sieve_reports',
  'concrete360_msand_sieve_reports',
  'concrete360_aiv_test_reports',
  'concrete360_trial_mix_designs',
  'CONSTRUCTION_PRO_FLEET_VEHICLES_V1'
]);

const isDedicatedPrefixKey = (key: string): boolean =>
  DEDICATED_STORAGE_KEYS.has(key) ||
  key.startsWith('concrete360_site_invoices_') ||
  key.startsWith('concrete360_site_haulage_trips_') ||
  key.startsWith('concrete360_haul_trips_') ||
  key.startsWith('concrete360_site_tests_') ||
  key.startsWith('concrete360_advanced_measurements_') ||
  key.startsWith('concrete360_site_quotations_') ||
  key.startsWith('concrete360_manual_batch_reports_') ||
  key.startsWith('concrete360_rmc_batch_mix_designs_') ||
  key.startsWith('concrete360_mix_designs_') ||
  key.startsWith('concrete360_mixes_') ||
  key.startsWith('concrete360_transit_mixers_') ||
  key.startsWith('concrete360_transit_mixer_fleet_') ||
  key.startsWith('concrete360_site_vouchers_') ||
  key.startsWith('concrete360_owner_expenses_') ||
  key.startsWith('concrete360_site_payments_') ||
  key.startsWith('concrete360_grades_') ||
  key.startsWith('concrete360_material_categories_') ||
  key.startsWith('concrete360_raw_materials_');

class CloudStorageService {
  private status: SyncStatus = 'offline';
  private listeners: Set<StatusListener> = new Set();
  private pendingUploads: Map<string, any> = new Map();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private realtimeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized = false;
  private isApplyingRemoteUpdate = false;
  private isPulling = false;
  private lastPullAt = 0;
  private lastLocalWriteAt = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      this.status = isSupabaseConfigured ? 'synced' : 'offline';
    }
  }

  public getStatus(): SyncStatus {
    return this.status;
  }

  public onStatusChange(listener: StatusListener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: SyncStatus, message?: string) {
    this.status = status;
    this.listeners.forEach((fn) => fn(status, message));
  }

  public markLocalWrite() {
    this.lastLocalWriteAt = Date.now();
  }

  public async setCompanyId(_companyId: string) {
    await this.pullFromCloud({ force: true });
  }

  public async init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    this.installInterceptor();

    const client = supabase;
    if (!client || !isSupabaseConfigured) {
      this.setStatus('offline', 'Supabase credentials not configured');
      return;
    }

    // Purge any colliding cache keys from app_data_store once on startup
    try {
      void (client as any)
        .from('app_data_store')
        .delete()
        .in('storage_key', ['concrete360_sites', 'concrete360_ongoing_sites', 'concrete360_selected_site']);
    } catch {}

    await this.pullFromCloud({ force: true, silent: true });
    this.subscribeRealtime();
    this.startActivePolling();
  }

  /**
   * Active polling and focus triggers guarantee cross-device sync
   * even when WebSockets sleep on mobile phones or background tabs.
   */
  private startActivePolling() {
    if (typeof window === 'undefined') return;

    // Gentle background safety poll every 60s only when tab is visible
    setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.pullFromCloud({ silent: true });
      }
    }, 60000);

    // Sync quietly when tab/window receives focus
    window.addEventListener('focus', () => {
      void this.pullFromCloud({ silent: true });
    });

    // Handle mobile screen wake / tab switching
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.pullFromCloud({ silent: true });
      }
    });

    window.addEventListener('online', () => {
      void this.pullFromCloud({ force: true, silent: true });
    });
  }

  /**
   * Pulls all records from dedicated relational tables first (Sole Source of Truth).
   * Writes to localStorage & dispatches UI refresh events ONLY when values actually changed,
   * eliminating unnecessary re-renders or sync flicker loops.
   */
  public async pullFromCloud(options?: { force?: boolean; silent?: boolean }) {
    const client = supabase;
    if (!client || !isSupabaseConfigured) return;
    if (this.isPulling) return;

    const force = Boolean(options?.force);
    const silent = Boolean(options?.silent);
    const now = Date.now();
    if (!force && now - this.lastPullAt < 4000) {
      return;
    }

    this.isPulling = true;
    this.lastPullAt = now;
    const changedEvents = new Set<string>();

    const writeIfChanged = (key: string, serialized: string, eventName?: string): boolean => {
      try {
        const prev = window.localStorage.getItem(key);
        if (prev === serialized) return false;
        window.localStorage.setItem(key, serialized);
        if (eventName) changedEvents.add(eventName);
        changedEvents.add('concrete360_cloud_synced');
        return true;
      } catch {
        return false;
      }
    };

    try {
      this.isApplyingRemoteUpdate = true;

      // 1. PULL DEDICATED SITES TABLE (Sole Authority for Sites)
      const { data: sitesData, error: sitesErr } = await (client as any)
        .from('sites')
        .select('*')
        .order('name');

      const allKnownSiteNames = new Set<string>();

      if (!sitesErr && Array.isArray(sitesData)) {
        let localLocReg: Record<string, string[]> = {};
        try {
          const regRaw = window.localStorage.getItem('concrete360_site_locations_registry');
          if (regRaw) localLocReg = JSON.parse(regRaw) || {};
        } catch {}

        // Also read any locations already stored in local ongoing_sites/sites so they are never lost
        const localSiteLocsByKey: Record<string, string[]> = {};
        const addToLocalKey = (rawKey: any, val: any) => {
          const upper = String(rawKey || '').trim().toUpperCase();
          if (!upper) return;
          if (!localSiteLocsByKey[upper]) localSiteLocsByKey[upper] = [];
          const pushVal = (v: any) => {
            const rawStr = String(v || '').trim();
            if (!rawStr) return;
            rawStr.split(/\s*(?:\||,|;)\s*/).forEach((p) => {
              const c = p.trim();
              if (c && !localSiteLocsByKey[upper].some((x) => x.toLowerCase() === c.toLowerCase())) {
                localSiteLocsByKey[upper].push(c);
              }
            });
          };
          if (Array.isArray(val)) val.forEach(pushVal);
          else pushVal(val);
        };

        Object.entries(localLocReg).forEach(([k, v]) => addToLocalKey(k, v));
        try {
          const existingSitesRaw =
            window.localStorage.getItem('concrete360_ongoing_sites') ||
            window.localStorage.getItem('concrete360_sites');
          if (existingSitesRaw) {
            const parsedExisting = JSON.parse(existingSitesRaw);
            if (Array.isArray(parsedExisting)) {
              parsedExisting.forEach((es: any) => {
                const k = es?.name || es?.siteName || es?.id;
                addToLocalKey(k, es?.locations);
                addToLocalKey(k, es?.location);
              });
            }
          }
        } catch {}

        const mergedLocReg: Record<string, string[]> = {};
        const sitesNeedingRemoteLocSync: any[] = [];

        const formattedSites = sitesData.map((s: any) => {
          const sName = (s.name || s.site_name || s.id || '').trim();
          const upperKey = sName.toUpperCase();
          if (sName) allKnownSiteNames.add(upperKey);

          const remoteLocs: string[] = [];
          const locsList: string[] = [];
          const pushInto = (arr: string[], val: any) => {
            const rawStr = String(val || '').trim();
            if (!rawStr) return;
            rawStr.split(/\s*(?:\||,|;)\s*/).forEach((part) => {
              const clean = part.trim();
              if (clean && !arr.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                arr.push(clean);
              }
            });
          };

          if (Array.isArray(s.locations)) {
            s.locations.forEach((l: any) => {
              pushInto(remoteLocs, l);
              pushInto(locsList, l);
            });
          } else if (typeof s.locations === 'string' && s.locations.trim().startsWith('[')) {
            try {
              const parsedLocs = JSON.parse(s.locations);
              if (Array.isArray(parsedLocs)) {
                parsedLocs.forEach((l: any) => {
                  pushInto(remoteLocs, l);
                  pushInto(locsList, l);
                });
              }
            } catch {}
          }
          pushInto(remoteLocs, s.location);
          pushInto(locsList, s.location);

          if (Array.isArray(localSiteLocsByKey[upperKey])) {
            localSiteLocsByKey[upperKey].forEach((l) => pushInto(locsList, l));
          }

          if (upperKey && locsList.length > 0) {
            mergedLocReg[upperKey] = locsList;
          }

          // If this device knows extra locations that Supabase doesn't have yet, queue an upload
          if (locsList.length > remoteLocs.length) {
            sitesNeedingRemoteLocSync.push({
              id: s.id,
              site_id: s.site_id || 'S-01',
              name: s.name,
              site_name: s.site_name || s.name,
              category: s.category || 'Building',
              location: locsList[0] || '',
              locations: locsList,
              supervisor: s.supervisor || 'adminbilgi',
              client_name: s.client_name || s.name,
              phone: s.phone || '',
              gstin: s.gstin || '29UNREGISTERED',
              scope: s.scope || 'G + 3 Floors',
              assigned_fleet: Number(s.assigned_fleet || 4),
              status: s.status || 'active',
              updated_at: new Date().toISOString()
            });
          }

          return {
            id: s.id,
            siteId: s.site_id || 'S-01',
            name: s.name,
            siteName: s.site_name || s.name,
            category: s.category || 'Building',
            location: locsList[0] || '',
            locations: locsList,
            supervisor: s.supervisor || 'adminbilgi',
            clientName: s.client_name || s.name,
            phone: s.phone || '',
            phoneNumber: s.phone || '',
            gstin: s.gstin || '29UNREGISTERED',
            detail: s.scope || 'G + 3 Floors',
            structureScope: s.scope || 'G + 3 Floors',
            assignedFleet: s.assigned_fleet || 4,
            status: s.status || 'active'
          };
        });

        // Write directly to both storage keys only when changed
        writeIfChanged('concrete360_sites', JSON.stringify(formattedSites));
        writeIfChanged('concrete360_ongoing_sites', JSON.stringify(formattedSites));
        if (Object.keys(mergedLocReg).length > 0) {
          writeIfChanged('concrete360_site_locations_registry', JSON.stringify(mergedLocReg));
        }

        // Automatically promote any locally-added multi-locations up to Supabase
        if (sitesNeedingRemoteLocSync.length > 0) {
          this.lastLocalWriteAt = Date.now();
          void (async () => {
            try {
              if (Object.keys(mergedLocReg).length > 0) {
                await (client as any).from('app_data_store').upsert({
                  storage_key: 'concrete360_site_locations_registry',
                  data: mergedLocReg,
                  updated_at: new Date().toISOString()
                }, { onConflict: 'storage_key' });
              }
              const { error: promoteErr } = await (client as any)
                .from('sites')
                .upsert(sitesNeedingRemoteLocSync, { onConflict: 'id' });
              if (promoteErr) {
                const fallbackPromote = sitesNeedingRemoteLocSync.map(({ locations, ...rest }: any) => ({
                  ...rest,
                  location: Array.isArray(locations) && locations.length > 0 ? locations.join(' | ') : rest.location
                }));
                await (client as any).from('sites').upsert(fallbackPromote, { onConflict: 'id' });
              }
            } catch {}
          })();
        }
      }

      // Collect all local site names from existing storage keys
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (!k) continue;
        if (k.startsWith('concrete360_site_invoices_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_invoices_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_site_haulage_trips_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_haulage_trips_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_site_tests_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_tests_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_advanced_measurements_')) {
          allKnownSiteNames.add(k.replace('concrete360_advanced_measurements_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_site_quotations_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_quotations_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_site_vouchers_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_vouchers_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_owner_expenses_')) {
          allKnownSiteNames.add(k.replace('concrete360_owner_expenses_', '').trim().toUpperCase());
        } else if (k.startsWith('concrete360_site_payments_')) {
          allKnownSiteNames.add(k.replace('concrete360_site_payments_', '').trim().toUpperCase());
        } else if (
          k.startsWith('concrete360_manual_batch_reports_') &&
          !k.startsWith('concrete360_manual_batch_reports_backup_')
        ) {
          allKnownSiteNames.add(k.replace('concrete360_manual_batch_reports_', '').trim().toUpperCase());
        }
      }

      // 2. PULL DEDICATED INVOICES TABLE (Clean Slate ensures deletions reflect everywhere)
      const { data: invoicesData, error: invoicesErr } = await (client as any)
        .from('invoices')
        .select('*');

      if (!invoicesErr && Array.isArray(invoicesData)) {
        const invoicesBySite: Record<string, any[]> = {};
        allKnownSiteNames.forEach(s => { invoicesBySite[s] = []; });

        invoicesData.forEach((inv: any) => {
          const sName = (inv.site_name || '').trim().toUpperCase();
          if (!sName) return;
          if (!invoicesBySite[sName]) invoicesBySite[sName] = [];
          invoicesBySite[sName].push(inv.raw_data && typeof inv.raw_data === 'object' && Object.keys(inv.raw_data).length > 0 ? inv.raw_data : {
            id: inv.id,
            invoiceNo: inv.invoice_no,
            date: inv.date,
            customerName: inv.customer_name,
            customerGst: inv.customer_gst,
            mixGrade: inv.mix_grade,
            volumeM3: Number(inv.volume_m3 || 0),
            ratePerM3: Number(inv.rate_per_m3 || 0),
            basicAmount: Number(inv.basic_amount || 0),
            cgstAmount: Number(inv.cgst_amount || 0),
            sgstAmount: Number(inv.sgst_amount || 0),
            totalTax: Number(inv.total_tax || 0),
            totalAmount: Number(inv.total_amount || 0),
            grandTotal: Number(inv.total_amount || 0),
            vehicleNo: inv.vehicle_no || '',
            paymentMode: inv.payment_mode || 'PENDING',
            paymentStatus: inv.payment_status || 'UNPAID'
          });
        });

        Object.entries(invoicesBySite).forEach(([sName, list]) => {
          writeIfChanged(`concrete360_site_invoices_${sName}`, JSON.stringify(list), 'concrete360_invoices_updated');
        });
      }

      // 3. PULL DEDICATED HAULAGE TRIPS TABLE
      const { data: tripsData, error: tripsErr } = await (client as any)
        .from('haulage_trips')
        .select('*');

      if (!tripsErr && Array.isArray(tripsData)) {
        const tripsBySite: Record<string, any[]> = {};
        allKnownSiteNames.forEach(s => { tripsBySite[s] = []; });

        tripsData.forEach((t: any) => {
          const sName = (t.site_name || '').trim().toUpperCase();
          if (!sName) return;
          if (!tripsBySite[sName]) tripsBySite[sName] = [];
          const raw = t.raw_data && typeof t.raw_data === 'object' ? t.raw_data : {};
          tripsBySite[sName].push({
            ...raw,
            id: t.id,
            siteName: t.site_name,
            tripDate: raw.tripDate || t.trip_date,
            date: raw.date || t.trip_date,
            vehicleNumber: raw.vehicleNumber || t.vehicle_number,
            vehicle: raw.vehicle || t.vehicle_number,
            materialName: raw.materialName || t.material_name,
            purchasedFrom: raw.purchasedFrom || t.purchased_from,
            dayTrips: Number(raw.dayTrips ?? t.day_trips ?? 1),
            brassPerTrip: Number(raw.brassPerTrip ?? t.brass_per_trip ?? 0),
            ratePerBrass: Number(raw.ratePerBrass ?? t.rate_per_brass ?? 0),
            totalAmount: Number(raw.totalAmount ?? t.total_amount ?? 0)
          });
        });

        Object.entries(tripsBySite).forEach(([sName, list]) => {
          writeIfChanged(`concrete360_site_haulage_trips_${sName}`, JSON.stringify(list), 'concrete360_trips_updated');
        });
      }

      // 3b. PULL DEDICATED HAULAGE VEHICLES TABLE
      try {
        const { data: vehData, error: vehErr } = await (client as any)
          .from('haulage_vehicles')
          .select('*')
          .order('created_at', { ascending: false });

        if (!vehErr && Array.isArray(vehData)) {
          const formattedVeh = vehData.map((v: any) => ({
            id: v.id,
            vehicleNumber: v.vehicle_number,
            vehicleType: v.vehicle_type || 'Tipper / Dump Truck',
            category: v.category || 'Haulage',
            metricType: v.metric_type || 'KM',
            ownershipType: v.ownership_type === 'rented' ? 'rented' : 'company',
            rentalRateType: v.rental_rate_type || 'per_trip',
            rentalAmount: Number(v.rental_amount || 0)
          }));
          writeIfChanged('CONSTRUCTION_PRO_FLEET_VEHICLES_V1', JSON.stringify(formattedVeh), 'concrete360_fleet_updated');
        }
      } catch {}

      // 4. PULL DEDICATED SITE TESTS TABLE
      const { data: testsData, error: testsErr } = await (client as any)
        .from('site_tests')
        .select('*');

      if (!testsErr && Array.isArray(testsData)) {
        const testsBySite: Record<string, any[]> = {};
        allKnownSiteNames.forEach(s => { testsBySite[s] = []; });

        testsData.forEach((st: any) => {
          const sName = (st.site_name || '').trim().toUpperCase();
          if (!sName) return;
          if (!testsBySite[sName]) testsBySite[sName] = [];
          const raw = st.raw_data && typeof st.raw_data === 'object' ? st.raw_data : {};
          const parsedCubes =
            Array.isArray(raw.cubes) && raw.cubes.length > 0
              ? raw.cubes
              : Array.isArray(st.cubes) && st.cubes.length > 0
                ? st.cubes
                : undefined;

          testsBySite[sName].push({
            ...raw,
            id: st.id,
            reportRef: raw.reportRef || st.report_ref || '',
            siteName: st.site_name,
            siteKey: st.site_name,
            testDate: raw.testDate || st.test_date,
            castingDate: raw.castingDate || st.casting_date || raw.testDate || st.test_date,
            structureElement: raw.structureElement || st.structure_element || '',
            mixDesignBatch: raw.mixDesignBatch || st.mix_design_batch || '',
            cubeSizeArea: raw.cubeSizeArea || st.cube_size_area || '150 x 150 x 150 mm (22,500 mm²)',
            mixGrade: raw.mixGrade || st.mix_grade,
            ageDays: Number(raw.ageDays ?? st.age_days ?? 28),
            ...(parsedCubes ? { cubes: parsedCubes } : {}),
            cubeMark: raw.cubeMark || st.batch_vehicle_no || 'C-1',
            batchVehicleNo: raw.batchVehicleNo || st.batch_vehicle_no || '',
            slumpMm: Number(raw.slumpMm ?? st.slump_mm ?? 0),
            concreteTempC: Number(raw.concreteTempC ?? st.concrete_temp_c ?? 0),
            cubeWeightKg:
              raw.cubeWeightKg ??
              (st.cube_weight_kg !== null && st.cube_weight_kg !== undefined ? Number(st.cube_weight_kg) : undefined),
            failureLoadKn:
              raw.failureLoadKn ??
              (st.failure_load_kn !== null && st.failure_load_kn !== undefined ? Number(st.failure_load_kn) : undefined),
            compStrengthMpa:
              raw.compStrengthMpa ??
              (st.comp_strength_mpa !== null && st.comp_strength_mpa !== undefined ? Number(st.comp_strength_mpa) : undefined),
            cube7DayMpa:
              raw.cube7DayMpa ??
              (st.cube_7day_mpa !== null && st.cube_7day_mpa !== undefined ? Number(st.cube_7day_mpa) : undefined),
            cube28DayMpa:
              raw.cube28DayMpa ??
              (st.cube_28day_mpa !== null && st.cube_28day_mpa !== undefined ? Number(st.cube_28day_mpa) : undefined),
            photoBefore: raw.photoBefore ?? st.photo_before ?? undefined,
            photoAfter: raw.photoAfter ?? st.photo_after ?? undefined,
            videoUrl: raw.videoUrl ?? st.video_url ?? undefined,
            testStatus: raw.testStatus || st.test_status || 'PENDING',
            testedBy: raw.testedBy || st.tested_by || 'QC Engineer',
            checkedBy: raw.checkedBy || st.checked_by || '',
            approvedBy: raw.approvedBy || st.approved_by || '',
            remarks: raw.remarks || st.remarks || ''
          });
        });

        Object.entries(testsBySite).forEach(([sName, list]) => {
          let mergedList = list;
          try {
            const localRaw = window.localStorage.getItem(`concrete360_site_tests_${sName}`);
            if (localRaw) {
              const localParsed = JSON.parse(localRaw);
              if (Array.isArray(localParsed) && localParsed.length > 0) {
                const localById = new Map(localParsed.map((item: any) => [String(item?.id || ''), item]));
                mergedList = list.map((item: any) => {
                  const prev = localById.get(String(item?.id || ''));
                  if (!prev) return item;
                  const prevCubes = Array.isArray(prev.cubes) ? prev.cubes : [];
                  const incomingCubes = Array.isArray(item.cubes) ? item.cubes : [];
                  const nextCubes =
                    incomingCubes.length > 0
                      ? incomingCubes.map((c: any, idx: number) => {
                          const matched =
                            prevCubes.find((pc: any) => pc?.id === c?.id || pc?.cubeMark === c?.cubeMark) ||
                            prevCubes[idx];
                          return {
                            ...c,
                            photoBefore: c?.photoBefore || matched?.photoBefore,
                            photoAfter: c?.photoAfter || matched?.photoAfter,
                            videoUrl: c?.videoUrl || matched?.videoUrl,
                            videoName: c?.videoName || matched?.videoName,
                            videoStoragePath: c?.videoStoragePath || matched?.videoStoragePath
                          };
                        })
                      : prevCubes.length > 0
                        ? prevCubes
                        : undefined;
                  return {
                    ...item,
                    ...(nextCubes ? { cubes: nextCubes } : {}),
                    photoBefore: item.photoBefore || nextCubes?.[0]?.photoBefore || prev.photoBefore,
                    photoAfter: item.photoAfter || nextCubes?.[0]?.photoAfter || prev.photoAfter,
                    videoUrl: item.videoUrl || nextCubes?.[0]?.videoUrl || prev.videoUrl
                  };
                });
              }
            }
          } catch {}
          writeIfChanged(`concrete360_site_tests_${sName}`, JSON.stringify(mergedList), 'concrete360_site_tests_updated');
        });
      }

      // 4b. PULL AGGREGATE SIEVE REPORTS
      try {
        const { data: aggData, error: aggErr } = await (client as any)
          .from('aggregate_sieve_reports')
          .select('*')
          .order('created_at', { ascending: false });

        if (!aggErr && Array.isArray(aggData)) {
          const aggList = aggData.map((r: any) => {
            const raw = r.raw_data && typeof r.raw_data === 'object' ? r.raw_data : {};
            return {
              ...raw,
              id: r.id,
              testDate: raw.testDate || r.test_date || '',
              sourceQuarry: raw.sourceQuarry ?? r.source_quarry ?? '',
              condition: raw.condition ?? r.condition ?? 'Oven Dried / Dry',
              weights20: raw.weights20 || r.weights_20 || {},
              weights10: raw.weights10 || r.weights_10 || {},
              observations: raw.observations ?? r.observations ?? '',
              testedBy: raw.testedBy ?? r.tested_by ?? 'Lab Technician / QC Officer',
              checkedBy: raw.checkedBy ?? r.checked_by ?? 'Quality Control Engineer',
              approvedBy: raw.approvedBy ?? r.approved_by ?? 'Resident Engineer / QA Head'
            };
          });
          writeIfChanged('concrete360_aggregate_sieve_reports', JSON.stringify(aggList), 'concrete360_lab_reports_updated');
        }
      } catch (e) {
        console.warn('[CloudStorage] aggregate_sieve_reports pull warning:', e);
      }

      // 4c. PULL M-SAND SIEVE REPORTS
      try {
        const { data: msandData, error: msandErr } = await (client as any)
          .from('msand_sieve_reports')
          .select('*')
          .order('created_at', { ascending: false });

        if (!msandErr && Array.isArray(msandData)) {
          const msandList = msandData.map((r: any) => {
            const raw = r.raw_data && typeof r.raw_data === 'object' ? r.raw_data : {};
            return {
              ...raw,
              id: r.id,
              testDate: raw.testDate || r.test_date || '',
              sourceQuarry: raw.sourceQuarry ?? r.source_quarry ?? '',
              weights: raw.weights || r.weights || {},
              observations: raw.observations ?? r.observations ?? '',
              testedBy: raw.testedBy ?? r.tested_by ?? 'Lab Technician / QC Officer',
              checkedBy: raw.checkedBy ?? r.checked_by ?? 'Quality Control Engineer',
              approvedBy: raw.approvedBy ?? r.approved_by ?? 'Quality Head / Plant Incharge'
            };
          });
          writeIfChanged('concrete360_msand_sieve_reports', JSON.stringify(msandList), 'concrete360_lab_reports_updated');
        }
      } catch (e) {
        console.warn('[CloudStorage] msand_sieve_reports pull warning:', e);
      }

      // 4d. PULL AIV TEST REPORTS
      try {
        const { data: aivData, error: aivErr } = await (client as any)
          .from('aiv_test_reports')
          .select('*')
          .order('created_at', { ascending: false });

        if (!aivErr && Array.isArray(aivData)) {
          const aivList = aivData.map((r: any) => {
            const raw = r.raw_data && typeof r.raw_data === 'object' ? r.raw_data : {};
            return {
              ...raw,
              id: r.id,
              reportRef: raw.reportRef ?? r.report_ref ?? '',
              testDate: raw.testDate || r.test_date || '',
              sourceQuarry: raw.sourceQuarry ?? r.source_quarry ?? '',
              aggregateType: raw.aggregateType ?? r.aggregate_type ?? '20 mm',
              testFraction: raw.testFraction ?? r.test_fraction ?? 'Passing 22.5 mm & Retained on 20 mm',
              sampleCondition: raw.sampleCondition ?? r.sample_condition ?? 'Oven Dried (100-110°C for 4 hrs)',
              hammerBlows: raw.hammerBlows ?? r.hammer_blows ?? '15 Blows (Drop Height: 380 ± 5 mm)',
              appType: (raw.appType || r.app_type) === 'wearing' ? 'wearing' : 'general',
              trials: Array.isArray(raw.trials) ? raw.trials : Array.isArray(r.trials) ? r.trials : [],
              observations: raw.observations ?? r.observations ?? '',
              testedBy: raw.testedBy ?? r.tested_by ?? 'Lab Technician / QC Officer',
              checkedBy: raw.checkedBy ?? r.checked_by ?? 'Quality Control Engineer',
              approvedBy: raw.approvedBy ?? r.approved_by ?? 'Quality Head / Plant Incharge'
            };
          });
          writeIfChanged('concrete360_aiv_test_reports', JSON.stringify(aivList), 'concrete360_lab_reports_updated');
        }
      } catch (e) {
        console.warn('[CloudStorage] aiv_test_reports pull warning:', e);
      }

      // 4e. PULL TRIAL MIX DESIGNS (6-Cube Trial Mixes)
      try {
        const { data: trialData, error: trialErr } = await (client as any)
          .from('trial_mix_designs')
          .select('*')
          .order('created_at', { ascending: false });

        if (!trialErr && Array.isArray(trialData)) {
          const trialList = trialData.map((r: any) => {
            const raw = r.raw_data && typeof r.raw_data === 'object' ? r.raw_data : {};
            return {
              ...raw,
              id: r.id,
              trialName: raw.trialName ?? r.trial_name ?? '',
              date: raw.date || r.date || '',
              siteKey: raw.siteKey ?? r.site_name ?? 'BILGI',
              grade: raw.grade ?? r.grade ?? 'M25',
              binderType: (raw.binderType || r.binder_type) === 'FLY_ASH' ? 'FLY_ASH' : 'GGBS',
              targetDensity: Number(raw.targetDensity ?? r.target_density ?? 2400),
              actualDensity: Number(raw.actualDensity ?? r.actual_density ?? 2400),
              cubeCount: Number(raw.cubeCount ?? r.cube_count ?? 6),
              wastagePct: Number(raw.wastagePct ?? r.wastage_pct ?? 0),
              trialVolumeM3: Number(raw.trialVolumeM3 ?? r.trial_volume_m3 ?? 0.02025),
              cementKg: Number(raw.cementKg ?? r.cement_kg ?? 0),
              mineralAdmixtureKg: Number(raw.mineralAdmixtureKg ?? r.mineral_admixture_kg ?? 0),
              waterLitres: Number(raw.waterLitres ?? r.water_litres ?? 0),
              mSandKg: Number(raw.mSandKg ?? r.m_sand_kg ?? 0),
              agg20mmKg: Number(raw.agg20mmKg ?? r.agg_20mm_kg ?? 0),
              agg10mmKg: Number(raw.agg10mmKg ?? r.agg_10mm_kg ?? 0),
              admixtureKg: Number(raw.admixtureKg ?? r.admixture_kg ?? 0),
              remarks: raw.remarks ?? r.remarks ?? '',
              createdAt: raw.createdAt || r.created_at || new Date().toISOString()
            };
          });
          writeIfChanged('concrete360_trial_mix_designs', JSON.stringify(trialList), 'concrete360_trial_mixes_updated');
        }
      } catch (e) {
        console.warn('[CloudStorage] trial_mix_designs pull warning:', e);
      }

      // 5. PULL DEDICATED TRANSIT MIXERS & PUMPS TABLE
      const { data: mixersData, error: mixersErr } = await (client as any)
        .from('transit_mixers')
        .select('*');

      if (!mixersErr && Array.isArray(mixersData)) {
        const formattedMixers = mixersData.map((tm: any) => {
          let parsedRent = Number(tm.rent || 0);
          if (!parsedRent && typeof tm.notes === 'string' && tm.notes.includes('Rent:')) {
            const digits = tm.notes.replace(/[^\d.]/g, '');
            if (digits) parsedRent = Number(digits) || 0;
          }
          return {
            id: tm.id,
            vehicleNo: tm.vehicle_no,
            truckNumber: tm.vehicle_no,
            equipmentType: tm.equipment_type || 'Transit Mixer (TM)',
            capacityM3: Number(tm.capacity_m3 ?? 6),
            rent: parsedRent,
            driverName: tm.driver_name || '',
            driverPhone: tm.driver_phone || '',
            status: tm.status || 'Active on Site',
            ownership: tm.ownership || 'Company',
            isActive: tm.is_active !== false,
            siteKey: tm.site_key || '',
            notes: tm.notes || ''
          };
        });

        const serializedMixers = JSON.stringify(formattedMixers);
        writeIfChanged('concrete360_transit_mixers', serializedMixers, 'concrete360_transit_mixer_updated');
        allKnownSiteNames.forEach(sName => {
          writeIfChanged(`concrete360_transit_mixers_${sName}`, serializedMixers, 'concrete360_transit_mixer_updated');
          writeIfChanged(`concrete360_transit_mixer_fleet_${sName}`, serializedMixers, 'concrete360_transit_mixer_updated');
        });
      }

      // 6. PULL DEDICATED COMPANY PROFILE TABLE
      const { data: companyData } = await (client as any)
        .from('company_profile')
        .select('*')
        .eq('id', 'primary_company')
        .maybeSingle();

      if (companyData) {
        const phonePrimary = companyData.phone_primary || companyData.phone || '';
        const phoneSecondary = companyData.phone_secondary || '';
        const nonGstBankName = companyData.non_gst_bank_name || '';
        const nonGstAccountName = companyData.non_gst_account_name || '';
        const nonGstAccountNo = companyData.non_gst_account_no || '';
        const nonGstIfscSwift = companyData.non_gst_ifsc_swift || '';
        const nonGstBranch = companyData.non_gst_branch || '';

        writeIfChanged(
          'concrete360_company_profile',
          JSON.stringify({
            name: companyData.name,
            gstin: companyData.gstin,
            address: companyData.address,
            division: companyData.division,
            phonePrimary,
            phoneSecondary,
            bankName: companyData.bank_name,
            accountName: companyData.account_name,
            accountNo: companyData.account_no,
            ifscSwift: companyData.ifsc_swift,
            branch: companyData.branch,
            nonGstBankName,
            nonGstAccountName,
            nonGstAccountNo,
            nonGstIfscSwift,
            nonGstBranch
          }),
          'concrete360_company_profile_updated'
        );
        writeIfChanged(
          'concrete360_company_phones',
          JSON.stringify({ phonePrimary, phoneSecondary }),
          'concrete360_company_profile_updated'
        );
        writeIfChanged(
          'concrete360_non_gst_bank',
          JSON.stringify({
            nonGstBankName,
            nonGstAccountName,
            nonGstAccountNo,
            nonGstIfscSwift,
            nonGstBranch
          }),
          'concrete360_company_profile_updated'
        );
      }

      // 7. PULL DEDICATED SITE MEASUREMENTS TABLE
      const { data: measurementsData, error: measErr } = await (client as any)
        .from('site_measurements')
        .select('*');

      if (!measErr && Array.isArray(measurementsData)) {
        const measurementsBySite: Record<string, any[]> = {};
        allKnownSiteNames.forEach(s => { measurementsBySite[s] = []; });

        measurementsData.forEach((m: any) => {
          const sName = (m.site_name || '').trim().toUpperCase();
          if (!sName) return;
          if (!measurementsBySite[sName]) measurementsBySite[sName] = [];
          const raw = m.raw_data && typeof m.raw_data === 'object' ? m.raw_data : {};
          measurementsBySite[sName].push({
            ...raw,
            id: m.id,
            siteKey: sName,
            elementName: m.element_name,
            label: raw.label || m.element_name,
            mixGrade: raw.mixGrade || m.mix_grade || 'M25',
            lengthM: Number(m.length_m || 0),
            widthM: Number(m.width_m || 0),
            depthM: Number(m.depth_m || 0),
            quantity: Number(m.quantity || 1),
            volumeM3: Number(raw.volumeM3 ?? m.volume_m3 ?? 0),
            volumeCft: Number(raw.volumeCft ?? Number(m.volume_m3 || 0) * 35.3146667),
            breakdownText: raw.breakdownText || m.remarks || '',
            remarks: m.remarks || '',
            date: raw.date || m.date || new Date().toISOString().split('T')[0]
          });
        });

        Object.entries(measurementsBySite).forEach(([sName, list]) => {
          writeIfChanged(`concrete360_advanced_measurements_${sName}`, JSON.stringify(list), 'concrete360_measurement_updated');
        });
      }

      // 8. PULL DEDICATED MATERIAL CATEGORIES TABLE (Strictly Per-Site)
      try {
        const { data: categoriesData, error: catErr } = await (client as any)
          .from('material_categories')
          .select('*');

        if (!catErr && Array.isArray(categoriesData)) {
          const gradesBySite: Record<string, any[]> = {};
          const rawBySite: Record<string, any[]> = {};

          const stripSitePrefix = (rawId: string, sName: string): string => {
            const upperPrefix = `${sName}_`;
            return sName && rawId.toUpperCase().startsWith(upperPrefix)
              ? rawId.slice(upperPrefix.length)
              : rawId;
          };

          const mapConcreteRow = (c: any, sName: string) => {
            const cleanId = stripSitePrefix(String(c.id || ''), sName);
            return {
              id: cleanId,
              code: c.code,
              type: c.name || c.code,
              targetStrength: c.target_strength || `${String(c.code || '').replace(/\D/g, '')} N/mm²`,
              slump: c.slump || '120 ± 25 mm',
              ratePerM3: Number(c.rate || 0),
              status: c.status || 'Active'
            };
          };

          const mapRawRow = (c: any, sName: string) => {
            const cleanId = stripSitePrefix(String(c.id || ''), sName);
            return {
              id: cleanId,
              code: c.code || cleanId,
              name: c.name || c.code,
              ratePerBrass: Number(c.rate || 0),
              status: c.status || 'Active'
            };
          };

          categoriesData.forEach((c: any) => {
            const sName = String(c.site_name || 'BILGI')
              .split('(')[0]
              .trim()
              .toUpperCase() || 'BILGI';
            if (!gradesBySite[sName]) gradesBySite[sName] = [];
            if (!rawBySite[sName]) rawBySite[sName] = [];

            if (c.category_type === 'raw') {
              rawBySite[sName].push(mapRawRow(c, sName));
            } else {
              gradesBySite[sName].push(mapConcreteRow(c, sName));
            }
          });

          // Remove legacy mixed global rate keys so new/unmodified sites never inherit another site's custom rates
          ['concrete360_grades', 'concrete360_raw_materials', 'concrete360_material_categories'].forEach((globalKey) => {
            if (window.localStorage.getItem(globalKey) !== null) {
              window.localStorage.removeItem(globalKey);
              changedEvents.add('concrete360_material_categories_updated');
            }
          });

          const categorySites = new Set<string>([
            ...Array.from(allKnownSiteNames),
            ...Object.keys(gradesBySite),
            ...Object.keys(rawBySite)
          ]);

          const canClearMissingLocal = Date.now() - this.lastLocalWriteAt > 4000;

          categorySites.forEach((sName) => {
            const siteGrades = gradesBySite[sName] || [];
            if (siteGrades.length > 0) {
              writeIfChanged(`concrete360_grades_${sName}`, JSON.stringify(siteGrades), 'concrete360_material_categories_updated');
              const activeSiteGrades = siteGrades.filter((g: any) => g.status !== 'Deleted');
              writeIfChanged(
                `concrete360_material_categories_${sName}`,
                JSON.stringify(
                  activeSiteGrades.map((g: any) => ({
                    id: g.id,
                    grade: g.code,
                    code: g.code,
                    name: g.type,
                    rate: g.ratePerM3,
                    ratePerM3: g.ratePerM3,
                    status: g.status || 'Active'
                  }))
                ),
                'concrete360_material_categories_updated'
              );
            } else if (canClearMissingLocal) {
              const hadGrades =
                window.localStorage.getItem(`concrete360_grades_${sName}`) !== null ||
                window.localStorage.getItem(`concrete360_material_categories_${sName}`) !== null;
              if (hadGrades) {
                window.localStorage.removeItem(`concrete360_grades_${sName}`);
                window.localStorage.removeItem(`concrete360_material_categories_${sName}`);
                changedEvents.add('concrete360_material_categories_updated');
              }
            }

            const siteRaw = rawBySite[sName] || [];
            if (siteRaw.length > 0) {
              writeIfChanged(`concrete360_raw_materials_${sName}`, JSON.stringify(siteRaw), 'concrete360_material_categories_updated');
            } else if (canClearMissingLocal && window.localStorage.getItem(`concrete360_raw_materials_${sName}`) !== null) {
              window.localStorage.removeItem(`concrete360_raw_materials_${sName}`);
              changedEvents.add('concrete360_material_categories_updated');
            }
          });
        }
      } catch {}

      // 9. PULL DEDICATED MIX DESIGNS TABLE (Global + Per-Site)
      try {
        const { data: mixData, error: mixErr } = await (client as any)
          .from('mix_designs')
          .select('*');

        if (!mixErr && Array.isArray(mixData)) {
          const arr = mixData.map((m: any) => ({
            id: m.id,
            siteKey: (m.site_name || 'DEFAULT').trim().toUpperCase(),
            grade: m.grade,
            code: m.grade,
            targetMpa: Number(m.target_mpa || 0),
            wcr: Number(m.wcr || 0),
            cementKg: Number(m.cement_kg || 0),
            cementKgPerM3: Number(m.cement_kg || 0),
            mineralAdmixtureKg: Number(m.mineral_admixture_kg || 0),
            flyAshKgPerM3: m.mode === 'FLY_ASH' ? Number(m.mineral_admixture_kg || 0) : 0,
            ggbsKgPerM3: m.mode !== 'FLY_ASH' ? Number(m.mineral_admixture_kg || 0) : 0,
            waterLitres: Number(m.water_litres || 0),
            waterLitresPerM3: Number(m.water_litres || 0),
            mSandKg: Number(m.m_sand_kg || 0),
            mSandKgPerM3: Number(m.m_sand_kg || 0),
            agg20mmKg: Number(m.agg_20mm_kg || 0),
            agg20mmKgPerM3: Number(m.agg_20mm_kg || 0),
            agg10mmKg: Number(m.agg_10mm_kg || 0),
            agg10mmKgPerM3: Number(m.agg_10mm_kg || 0),
            admixtureKg: Number(m.admixture_kg || 0),
            admixtureKgPerM3: Number(m.admixture_kg || 0),
            totalDensity: Number(m.total_density || 2400),
            mode: m.mode || 'GGBS'
          }));
          writeIfChanged('concrete360_mix_designs', JSON.stringify(arr), 'concrete360_mix_designs_updated');

          const mixesBySite: Record<string, Record<string, any>> = {};
          arr.forEach((m: any) => {
            const sKey = m.siteKey || 'DEFAULT';
            if (!mixesBySite[sKey]) mixesBySite[sKey] = {};
            mixesBySite[sKey][m.grade] = {
              grade: m.grade,
              targetMpa: m.targetMpa,
              wcr: m.wcr,
              cementKg: m.cementKg,
              mineralAdmixtureKg: m.mineralAdmixtureKg,
              waterLitres: m.waterLitres,
              mSandKg: m.mSandKg,
              agg20mmKg: m.agg20mmKg,
              agg10mmKg: m.agg10mmKg,
              admixtureKg: m.admixtureKg,
              totalDensity: m.totalDensity
            };
          });
          Object.entries(mixesBySite).forEach(([sKey, map]) => {
            if (sKey === 'DEFAULT') {
              writeIfChanged('concrete360_mixes_GGBS', JSON.stringify(map), 'concrete360_mix_designs_updated');
            } else {
              writeIfChanged(`concrete360_mixes_${sKey}_GGBS`, JSON.stringify(map), 'concrete360_mix_designs_updated');
            }
          });
        }
      } catch {}

      // 10. PULL DEDICATED APP USERS TABLE
      try {
        const { data: usersData, error: usersErr } = await (client as any)
          .from('app_users')
          .select('*');

        if (!usersErr && Array.isArray(usersData)) {
          const formattedUsers = usersData.map((u: any) => ({
            id: u.id,
            username: u.username,
            name: u.name || u.username,
            password: u.password || '',
            role: u.role,
            pageAccess: Array.isArray(u.page_access) ? u.page_access : [],
            active: u.active !== false,
            expires_at: u.expires_at,
            created_at: u.created_at
          }));
          writeIfChanged('concrete360_users', JSON.stringify(formattedUsers), 'concrete360_user_updated');
        } else if (usersErr) {
          const { data: storeUserRow } = await (client as any)
            .from('app_data_store')
            .select('data')
            .eq('storage_key', 'concrete360_users')
            .maybeSingle();

          if (storeUserRow?.data && Array.isArray(storeUserRow.data)) {
            writeIfChanged('concrete360_users', JSON.stringify(storeUserRow.data), 'concrete360_user_updated');
          }
        }
      } catch (e) {
        console.warn('[CloudStorage] app_users pull fallback warning:', e);
      }

      // 11. PULL DEDICATED SILO INWARD ENTRIES TABLE
      try {
        const { data: siloData, error: siloErr } = await (client as any)
          .from('silo_inward_entries')
          .select('*')
          .order('date', { ascending: false });

        if (!siloErr && Array.isArray(siloData)) {
          let formattedSilo = siloData.map((s: any) => {
            const raw = s.raw_data && typeof s.raw_data === 'object' ? s.raw_data : {};
            const qty = Number(raw.quantityKg ?? s.quantity_kg ?? 0);
            const entryType =
              raw.entryType ||
              s.entry_type ||
              (qty < 0 ? 'DEDUCT' : 'ADD');
            return {
              ...raw,
              id: s.id,
              date: raw.date || s.date,
              silo: raw.silo || s.silo,
              entryType,
              supplierName: raw.supplierName ?? s.supplier_name ?? '',
              vehicleOrChallanNo: raw.vehicleOrChallanNo ?? s.vehicle_or_challan_no ?? '',
              quantityKg: qty,
              ratePerKg: Number(raw.ratePerKg ?? s.rate_per_kg ?? 0),
              totalAmount: Number(raw.totalAmount ?? s.total_amount ?? 0),
              remarks: raw.remarks ?? s.remarks ?? ''
            };
          });

          // If silo_inward_entries is empty, check legacy app_data_store backup before clearing localStorage
          if (formattedSilo.length === 0) {
            const { data: legacySiloRow } = await (client as any)
              .from('app_data_store')
              .select('data')
              .eq('storage_key', 'concrete360_silo_inward_entries')
              .maybeSingle();

            if (legacySiloRow?.data && Array.isArray(legacySiloRow.data) && legacySiloRow.data.length > 0) {
              formattedSilo = legacySiloRow.data;
              await this.syncToRelationalTable('concrete360_silo_inward_entries', formattedSilo);
            }
          }

          writeIfChanged('concrete360_silo_inward_entries', JSON.stringify(formattedSilo), 'concrete360_silo_updated');
        }
      } catch (e) {
        console.warn('[CloudStorage] silo_inward_entries pull warning:', e);
      }

      // 12. PULL DEDICATED QUOTATIONS TABLE
      try {
        const { data: quoteData, error: quoteErr } = await (client as any)
          .from('quotations')
          .select('*')
          .order('created_at', { ascending: false });

        if (!quoteErr && Array.isArray(quoteData)) {
          const quotesBySite: Record<string, any[]> = {};
          allKnownSiteNames.forEach(s => { quotesBySite[s] = []; });

          quoteData.forEach((q: any) => {
            const sName = (q.site_name || '').trim().toUpperCase();
            if (!sName) return;
            if (!quotesBySite[sName]) quotesBySite[sName] = [];
            quotesBySite[sName].push(q.raw_data && typeof q.raw_data === 'object' && Object.keys(q.raw_data).length > 0 ? q.raw_data : {
              id: q.id,
              quoteNo: q.quote_no,
              date: q.date,
              validUntil: q.valid_until,
              clientName: q.client_name,
              clientAddress: q.client_address,
              clientGstin: q.client_gstin,
              clientPhone: q.client_phone,
              projectSite: q.site_name,
              mixGrade: q.mix_grade,
              gradeItems: q.grade_items || [],
              estimatedQtyM3: Number(q.estimated_qty_m3 || 0),
              unitRate: Number(q.unit_rate || 0),
              includePump: Boolean(q.include_pump),
              pumpRentPerShift: Number(q.pump_rent_per_shift || 0),
              pumpShifts: Number(q.pump_shifts || 1),
              applyGst: q.apply_gst !== false,
              grandTotal: Number(q.grand_total || 0),
              status: q.status || 'DRAFT',
              remarks: q.remarks || '',
              termsList: q.terms_list || [],
              measurementLines: q.measurement_lines || []
            });
          });

          Object.entries(quotesBySite).forEach(([sName, list]) => {
            writeIfChanged(`concrete360_site_quotations_${sName}`, JSON.stringify(list), 'concrete360_quotations_updated');
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] quotations pull warning:', e);
      }

      // 13. PULL DEDICATED RMC BATCH REPORTS TABLE
      try {
        const { data: batchData, error: batchErr } = await (client as any)
          .from('batch_reports')
          .select('*')
          .order('created_at', { ascending: false });

        if (!batchErr && Array.isArray(batchData)) {
          const batchesBySite: Record<string, any[]> = {};
          allKnownSiteNames.forEach(s => { batchesBySite[s] = []; });

          batchData.forEach((b: any) => {
            const sName = (b.site_name || '').trim().toUpperCase();
            if (!sName) return;
            if (!batchesBySite[sName]) batchesBySite[sName] = [];
            const raw = b.raw_data && typeof b.raw_data === 'object' ? b.raw_data : {};
            batchesBySite[sName].push({
              ...raw,
              id: b.id,
              indentNo: raw.indentNo || b.indent_no,
              invoiceNo: raw.invoiceNo || b.invoice_no,
              date: raw.date || b.date,
              siteName: sName,
              clientName: raw.clientName || b.client_name || sName,
              vehicleNo: raw.vehicleNo || b.vehicle_no || '',
              mixGrade: raw.mixGrade || b.mix_grade || 'M25',
              volumeM3: Number(raw.volumeM3 ?? b.volume_m3 ?? 0),
              totalOrderQtyM3: Number(raw.totalOrderQtyM3 ?? b.total_order_qty_m3 ?? raw.volumeM3 ?? b.volume_m3 ?? 0),
              slumpMm: Number(raw.slumpMm ?? b.slump_mm ?? 120),
              startTime: raw.startTime || b.start_time || '',
              endTime: raw.endTime || b.end_time || ''
            });
          });

          Object.entries(batchesBySite).forEach(([sName, list]) => {
            const serialized = JSON.stringify(list);
            writeIfChanged(`concrete360_manual_batch_reports_${sName}`, serialized, 'concrete360_batch_reports_updated');
            writeIfChanged(`concrete360_manual_batch_reports_backup_${sName}`, serialized, 'concrete360_batch_reports_updated');
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] batch_reports pull warning:', e);
      }

      // 13b. PULL DEDICATED RMC PLANT BATCH MIX DESIGNS TABLE
      try {
        const { data: batchMixData, error: batchMixErr } = await (client as any)
          .from('batch_mix_designs')
          .select('*');

        if (!batchMixErr && Array.isArray(batchMixData)) {
          const mixBySite: Record<string, Record<string, any>> = {};
          allKnownSiteNames.forEach(s => { mixBySite[s] = {}; });

          batchMixData.forEach((m: any) => {
            const sName = (m.site_name || '').trim().toUpperCase();
            const grade = String(m.grade || '').trim().toUpperCase();
            if (!sName || !grade) return;
            if (!mixBySite[sName]) mixBySite[sName] = {};
            mixBySite[sName][grade] = {
              cementKg: Number(m.cement_kg ?? 0),
              mineralAdmixtureKg: Number(m.mineral_admixture_kg ?? 0),
              mSandKg: Number(m.m_sand_kg ?? 0),
              agg20mmKg: Number(m.agg_20mm_kg ?? 0),
              agg10mmKg: Number(m.agg_10mm_kg ?? 0),
              waterLitres: Number(m.water_litres ?? 0),
              admixtureGm: Number(m.admixture_gm ?? 0)
            };
          });

          Object.entries(mixBySite).forEach(([sName, map]) => {
            if (Object.keys(map).length > 0) {
              writeIfChanged(`concrete360_rmc_batch_mix_designs_${sName}`, JSON.stringify(map), 'concrete360_batch_mix_designs_updated');
            }
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] batch_mix_designs pull warning:', e);
      }

      // 13c. PULL DEDICATED VOUCHERS TABLE (VoucherPage)
      try {
        const { data: voucherData, error: voucherErr } = await (client as any)
          .from('vouchers')
          .select('*')
          .order('created_at', { ascending: false });

        if (!voucherErr && Array.isArray(voucherData)) {
          const vouchersBySite: Record<string, any[]> = {};
          allKnownSiteNames.forEach(s => { vouchersBySite[s] = []; });

          voucherData.forEach((v: any) => {
            const sName = String(v.site_name || '').trim().toUpperCase();
            if (!sName) return;
            if (!vouchersBySite[sName]) vouchersBySite[sName] = [];
            const raw = v.raw_data && typeof v.raw_data === 'object' ? v.raw_data : {};
            vouchersBySite[sName].push({
              ...raw,
              id: v.id,
              voucherNo: raw.voucherNo || v.voucher_no,
              date: raw.date || v.date,
              siteKey: sName,
              siteLocation: raw.siteLocation ?? (v.site_location || undefined),
              direction: raw.direction || v.direction || 'GIVEN',
              category: raw.category || v.category || 'OTHER',
              partyName: raw.partyName ?? v.party_name ?? '',
              amount: Number(raw.amount ?? v.amount ?? 0),
              referenceNo: raw.referenceNo ?? v.reference_no ?? '',
              notes: raw.notes ?? v.notes ?? '',
              linkedExpenseId: raw.linkedExpenseId ?? (v.linked_expense_id || undefined)
            });
          });

          Object.entries(vouchersBySite).forEach(([sName, list]) => {
            writeIfChanged(`concrete360_site_vouchers_${sName}`, JSON.stringify(list), 'concrete360_vouchers_updated');
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] vouchers pull warning:', e);
      }

      // 13d. PULL DEDICATED OWNER EXPENSES TABLE (OwnerViewPage)
      try {
        const { data: expData, error: expErr } = await (client as any)
          .from('owner_expenses')
          .select('*')
          .order('created_at', { ascending: false });

        if (!expErr && Array.isArray(expData)) {
          const expBySite: Record<string, any[]> = {};
          allKnownSiteNames.forEach(s => { expBySite[s] = []; });

          expData.forEach((eRow: any) => {
            const sName = String(eRow.site_name || '').trim().toUpperCase();
            if (!sName) return;
            if (!expBySite[sName]) expBySite[sName] = [];
            const raw = eRow.raw_data && typeof eRow.raw_data === 'object' ? eRow.raw_data : {};
            expBySite[sName].push({
              ...raw,
              id: eRow.id,
              date: raw.date || eRow.date,
              siteKey: sName,
              category: raw.category || eRow.category || 'OTHER',
              title: raw.title ?? eRow.title ?? '',
              amount: Number(raw.amount ?? eRow.amount ?? 0),
              paymentMode: raw.paymentMode || eRow.payment_mode || 'UPI',
              notes: raw.notes ?? eRow.notes ?? ''
            });
          });

          Object.entries(expBySite).forEach(([sName, list]) => {
            writeIfChanged(`concrete360_owner_expenses_${sName}`, JSON.stringify(list), 'concrete360_owner_expenses_updated');
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] owner_expenses pull warning:', e);
      }

      // 13e. PULL DEDICATED SITE PAYMENTS TABLE (TotalBillPage & TotalWorkDonePage)
      try {
        const { data: payData, error: payErr } = await (client as any)
          .from('site_payments')
          .select('*');

        if (!payErr && Array.isArray(payData)) {
          const payBySite: Record<string, Record<string, any>> = {};
          allKnownSiteNames.forEach(s => { payBySite[s] = {}; });

          payData.forEach((p: any) => {
            const sName = String(p.site_name || '').trim().toUpperCase();
            const bId = String(p.bill_id || '').trim();
            if (!sName || !bId) return;
            if (!payBySite[sName]) payBySite[sName] = {};
            payBySite[sName][bId] = {
              paidAmount: Number(p.paid_amount ?? 0),
              status: p.status || 'PENDING',
              updatedAt: p.updated_at || new Date().toISOString()
            };
          });

          Object.entries(payBySite).forEach(([sName, map]) => {
            writeIfChanged(`concrete360_site_payments_${sName}`, JSON.stringify(map), 'concrete360_payments_updated');
          });
        }
      } catch (e) {
        console.warn('[CloudStorage] site_payments pull warning:', e);
      }

      // 14. PULL APP DATA STORE (Auxiliary Keys ONLY, NEVER overwrite dedicated table keys)
      const { data: storeData } = await (client as any)
        .from('app_data_store')
        .select('storage_key, data');

      if (storeData && Array.isArray(storeData)) {
        storeData.forEach((row: any) => {
          const k = row.storage_key;
          if (k === 'concrete360_site_locations_registry' && row.data && typeof row.data === 'object') {
            try {
              const curRaw = window.localStorage.getItem(k);
              const curMap: Record<string, string[]> = curRaw ? JSON.parse(curRaw) || {} : {};
              const remoteMap = row.data as Record<string, any>;
              const combined: Record<string, string[]> = { ...curMap };
              Object.entries(remoteMap).forEach(([siteK, locsVal]) => {
                const list: string[] = Array.isArray(combined[siteK]) ? [...combined[siteK]] : [];
                if (Array.isArray(locsVal)) {
                  locsVal.forEach((l) => {
                    const clean = String(l || '').trim();
                    if (clean && !list.some((x) => x.toLowerCase() === clean.toLowerCase())) {
                      list.push(clean);
                    }
                  });
                }
                if (list.length > 0) combined[siteK] = list;
              });
              writeIfChanged(k, JSON.stringify(combined));
            } catch {
              writeIfChanged(k, JSON.stringify(row.data));
            }
          } else if (k === 'concrete360_cube_alerts_checked') {
            try {
              const curRaw = window.localStorage.getItem(k);
              const curArr = curRaw ? JSON.parse(curRaw) : [];
              const remoteArr = Array.isArray(row.data) ? row.data : [];
              const merged = Array.from(
                new Set([
                  ...(Array.isArray(curArr) ? curArr.map(String) : []),
                  ...remoteArr.map(String)
                ])
              );
              writeIfChanged(k, JSON.stringify(merged), 'concrete360_cube_alerts_updated');
            } catch {
              writeIfChanged(k, JSON.stringify(row.data), 'concrete360_cube_alerts_updated');
            }
          } else if (k && !isDedicatedPrefixKey(k)) {
            const serialized = typeof row.data === 'string' ? row.data : JSON.stringify(row.data);
            writeIfChanged(k, serialized);
          }
        });
      }

      this.isApplyingRemoteUpdate = false;

      // Broadcast synchronized state ONLY for collections that actually changed
      if (changedEvents.size > 0 || force) {
        if (changedEvents.size === 0 && force) {
          changedEvents.add('concrete360_cloud_synced');
        }
        changedEvents.forEach((evt) => {
          if (evt === 'concrete360_user_updated') {
            window.dispatchEvent(new Event('concrete360_user_updated'));
          } else {
            window.dispatchEvent(new CustomEvent(evt));
          }
        });
      }

      if (!silent || this.status !== 'synced') {
        this.setStatus('synced', 'Live synced with Supabase');
      }
    } catch (err: any) {
      this.isApplyingRemoteUpdate = false;
      console.error('[CloudStorage] Pull error:', err);
      this.setStatus('error', err?.message || 'Sync failed');
    } finally {
      this.isPulling = false;
    }
  }

  private isSyncableKey(key: string): boolean {
    if (!key) return false;
    if (
      key === 'CONSTRUCTION_PRO_FLEET_VEHICLES_V1' ||
      key === 'CONSTRUCTION_PRO_DIESEL_LOGS_V1' ||
      key === 'CONSTRUCTION_PRO_VENDOR_ADVANCES_V1'
    ) {
      return true;
    }
    return (
      key.startsWith('concrete360_') &&
      !key.includes('theme') &&
      !key.includes('selected_site') &&
      !key.includes('active_site') &&
      !key.includes('active_tab') &&
      key !== 'concrete360_user'
    );
  }

  public runWithoutCloudQueue(fn: () => void) {
    const prev = this.isApplyingRemoteUpdate;
    this.isApplyingRemoteUpdate = true;
    try {
      fn();
    } finally {
      this.isApplyingRemoteUpdate = prev;
    }
  }

  /**
   * Pushes all local storage collections to dedicated Supabase tables
   */
  public async pushAllLocalToCloud() {
    const client = supabase;
    if (!client || !isSupabaseConfigured) return;

    this.setStatus('syncing', 'Pushing to cloud tables...');
    try {
      const storePayload: { storage_key: string; data: any; updated_at: string }[] = [];

      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key && this.isSyncableKey(key)) {
          try {
            const rawVal = window.localStorage.getItem(key);
            if (rawVal) {
              const parsedVal = JSON.parse(rawVal);

              // Auxiliary keys to app_data_store
              if (!isDedicatedPrefixKey(key)) {
                storePayload.push({
                  storage_key: key,
                  data: parsedVal,
                  updated_at: new Date().toISOString()
                });
              }

              // Dedicated relational tables
              await this.syncToRelationalTable(key, parsedVal);
            }
          } catch {}
        }
      }

      if (storePayload.length > 0) {
        await (client as any)
          .from('app_data_store')
          .upsert(storePayload, { onConflict: 'storage_key' });
      }

      this.setStatus('synced', 'All records pushed to Supabase tables');
    } catch (err: any) {
      console.error('[CloudStorage] Push error:', err);
      this.setStatus('error', err?.message || 'Upload failed');
    }
  }

  public queueCloudSave(key: string, value: any) {
    if (this.isApplyingRemoteUpdate) return;
    const client = supabase;
    if (!client || !isSupabaseConfigured) return;

    this.pendingUploads.set(key, value);
    this.setStatus('syncing', 'Saving changes to cloud...');

    const isCritical =
      key.includes('site') ||
      key.includes('invoice') ||
      key.includes('trip') ||
      key.includes('test') ||
      key.includes('user') ||
      key.includes('mixer') ||
      key.includes('silo') ||
      key.includes('quote') ||
      key.includes('batch') ||
      key.includes('plant_mixer_cap') ||
      key.includes('cube_alerts') ||
      key.includes('FLEET');

    if (isCritical) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      void this.flushPendingUploads();
      return;
    }

    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.flushPendingUploads();
    }, 400);
  }

  private async flushPendingUploads() {
    const client = supabase;
    if (this.pendingUploads.size === 0 || !client) return;

    const items = Array.from(this.pendingUploads.entries());
    this.pendingUploads.clear();
    this.lastLocalWriteAt = Date.now();

    const storePayload = items
      .filter(([key]) => !isDedicatedPrefixKey(key))
      .map(([key, val]) => ({
        storage_key: key,
        data: val,
        updated_at: new Date().toISOString()
      }));

    try {
      if (storePayload.length > 0) {
        await (client as any)
          .from('app_data_store')
          .upsert(storePayload, { onConflict: 'storage_key' });
      }

      // Sync dedicated relational tables
      for (const [key, val] of items) {
        await this.syncToRelationalTable(key, val);
      }

      this.setStatus('synced', 'Saved to Supabase database');
    } catch (err: any) {
      console.error('[CloudStorage] Save error:', err);
      this.setStatus('error', err?.message || 'Save error');
    }
  }

  /**
   * Translates application keys into clean SQL rows in dedicated tables
   */
  private async syncToRelationalTable(key: string, data: any) {
    const client = supabase;
    if (!client) return;

    try {
      // SITES TABLE
      if (key === 'concrete360_sites' || key === 'concrete360_ongoing_sites') {
        if (Array.isArray(data)) {
          const siteRows = data.map((s: any) => {
            const locs = Array.isArray(s.locations) && s.locations.length > 0
              ? s.locations
              : (s.location ? [s.location] : []);
            return {
              id: s.name || s.siteName || s.id,
              site_id: s.siteId || 'S-01',
              name: s.name || s.siteName,
              site_name: s.siteName || s.name,
              category: s.category || 'Building',
              location: s.location || locs[0] || '',
              locations: locs,
              supervisor: s.supervisor || 'adminbilgi',
              client_name: s.clientName || '',
              phone: s.phone || s.phoneNumber || '',
              gstin: s.gstin || '29UNREGISTERED',
              scope: s.detail || s.structureScope || 'G + 3 Floors',
              assigned_fleet: Number(s.assignedFleet || 4),
              status: s.status || 'active',
              updated_at: new Date().toISOString()
            };
          });

          if (siteRows.length > 0) {
            const { error: siteUpsertErr } = await (client as any)
              .from('sites')
              .upsert(siteRows, { onConflict: 'id' });
            if (siteUpsertErr) {
              const fallbackSiteRows = siteRows.map(({ locations, ...rest }: any) => ({
                ...rest,
                location: Array.isArray(locations) && locations.length > 0 ? locations.join(' | ') : rest.location
              }));
              await (client as any)
                .from('sites')
                .upsert(fallbackSiteRows, { onConflict: 'id' });
            }
          }
        }
      }

      // INVOICES TABLE
      else if (key.startsWith('concrete360_site_invoices_')) {
        const siteName = key.replace('concrete360_site_invoices_', '');
        if (Array.isArray(data)) {
          const invoiceRows = data.map((inv: any) => ({
            id: String(inv.id || `${siteName}-${inv.invoiceNo || Date.now()}`),
            site_name: siteName,
            invoice_no: String(inv.invoiceNo || inv.id || 'INV-001'),
            date: inv.date || new Date().toISOString().split('T')[0],
            customer_name: inv.customerName || inv.clientName || siteName,
            customer_gst: inv.customerGst || inv.clientGstin || '',
            mix_grade: inv.mixGrade || 'M25',
            volume_m3: Number(inv.volumeM3 || 0),
            rate_per_m3: Number(inv.ratePerM3 ?? inv.unitRate ?? 0),
            basic_amount: Number(inv.basicAmount || 0),
            cgst_amount: Number(inv.cgstAmount || 0),
            sgst_amount: Number(inv.sgstAmount || 0),
            total_tax: Number(inv.totalTax || 0),
            total_amount: Number(inv.totalAmount ?? inv.grandTotal ?? 0),
            vehicle_no: inv.vehicleNo || '',
            payment_mode: inv.paymentMode || 'PENDING',
            payment_status: inv.paymentStatus || 'UNPAID',
            raw_data: inv,
            updated_at: new Date().toISOString()
          }));

          if (invoiceRows.length > 0) {
            await (client as any)
              .from('invoices')
              .upsert(invoiceRows, { onConflict: 'id' });
          }
        }
      }

      // HAULAGE TRIPS TABLE
      else if (key.startsWith('concrete360_site_haulage_trips_') || key.startsWith('concrete360_haul_trips_')) {
        const siteName = key.replace('concrete360_site_haulage_trips_', '').replace('concrete360_haul_trips_', '');
        if (Array.isArray(data)) {
          const tripRows = data.map((t: any) => ({
            id: String(t.id || `trip-${Date.now()}`),
            site_name: siteName,
            trip_date: t.tripDate || t.date || new Date().toISOString().split('T')[0],
            vehicle_number: t.vehicleNumber || t.vehicle || '',
            material_name: t.materialName || t.pumpType || t.rawMaterial || 'Aggregate',
            purchased_from: t.purchasedFrom || 'RAW MATERIAL CATALOG',
            day_trips: Number(t.dayTrips || 1),
            brass_per_trip: Number(t.brassPerTrip || 0),
            rate_per_brass: Number(t.ratePerBrass ?? t.rentAmount ?? 0),
            total_amount: Number(t.totalAmount || 0),
            raw_data: t,
            updated_at: new Date().toISOString()
          }));

          if (tripRows.length > 0) {
            await (client as any)
              .from('haulage_trips')
              .upsert(tripRows, { onConflict: 'id' });
          }
        }
      }

      // HAULAGE FLEET VEHICLES TABLE
      else if (key === 'CONSTRUCTION_PRO_FLEET_VEHICLES_V1') {
        if (Array.isArray(data)) {
          const vehRows = data.map((v: any) => ({
            id: String(v.id || `v-${Date.now()}`),
            vehicle_number: String(v.vehicleNumber || '').trim().toUpperCase(),
            vehicle_type: v.vehicleType || 'Tipper / Dump Truck',
            category: v.category || 'Haulage',
            metric_type: v.metricType || 'KM',
            ownership_type: v.ownershipType === 'rented' ? 'rented' : 'company',
            rental_rate_type: v.rentalRateType || 'per_trip',
            rental_amount: Number(v.rentalAmount || 0),
            updated_at: new Date().toISOString()
          }));

          if (vehRows.length > 0) {
            await (client as any)
              .from('haulage_vehicles')
              .upsert(vehRows, { onConflict: 'id' });
          }
        }
      }

      // SITE TESTS TABLE
      else if (key.startsWith('concrete360_site_tests_')) {
        const siteName = key.replace('concrete360_site_tests_', '').trim().toUpperCase();
        if (Array.isArray(data)) {
          const testRows = data.map((st: any) => ({
            id: String(st.id || `test-${Date.now()}`),
            site_name: siteName,
            report_ref: st.reportRef || '',
            test_date: st.testDate || new Date().toISOString().split('T')[0],
            casting_date: st.castingDate || st.testDate || '',
            structure_element: st.structureElement || '',
            mix_design_batch: st.mixDesignBatch || '',
            cube_size_area: st.cubeSizeArea || '150 x 150 x 150 mm (22,500 mm²)',
            mix_grade: st.mixGrade || 'M25',
            age_days: Number(st.ageDays ?? 28),
            cubes: Array.isArray(st.cubes) ? st.cubes : [],
            batch_vehicle_no: st.batchVehicleNo || st.cubeMark || '',
            slump_mm: Number(st.slumpMm || 0),
            concrete_temp_c: Number(st.concreteTempC || 0),
            cube_weight_kg: st.cubeWeightKg !== undefined && st.cubeWeightKg !== null && st.cubeWeightKg !== '' ? Number(st.cubeWeightKg) : null,
            failure_load_kn: st.failureLoadKn !== undefined && st.failureLoadKn !== null && st.failureLoadKn !== '' ? Number(st.failureLoadKn) : null,
            comp_strength_mpa: st.compStrengthMpa !== undefined && st.compStrengthMpa !== null && st.compStrengthMpa !== '' ? Number(st.compStrengthMpa) : null,
            cube_7day_mpa: st.cube7DayMpa !== undefined && st.cube7DayMpa !== null && st.cube7DayMpa !== '' ? Number(st.cube7DayMpa) : null,
            cube_28day_mpa: st.cube28DayMpa !== undefined && st.cube28DayMpa !== null && st.cube28DayMpa !== '' ? Number(st.cube28DayMpa) : null,
            photo_before: st.photoBefore || null,
            photo_after: st.photoAfter || null,
            video_url: st.videoUrl || null,
            test_status: st.testStatus || 'PASSED',
            tested_by: st.testedBy || 'QC Engineer',
            checked_by: st.checkedBy || '',
            approved_by: st.approvedBy || '',
            remarks: st.remarks || '',
            raw_data: st,
            updated_at: new Date().toISOString()
          }));

          if (testRows.length > 0) {
            const { error: upsertErr } = await (client as any)
              .from('site_tests')
              .upsert(testRows, { onConflict: 'id' });
            if (upsertErr) {
              const fallbackRows = testRows.map((r: any) => ({
                id: r.id,
                site_name: r.site_name,
                test_date: r.test_date,
                mix_grade: r.mix_grade,
                batch_vehicle_no: r.batch_vehicle_no,
                slump_mm: r.slump_mm,
                concrete_temp_c: r.concrete_temp_c,
                cube_7day_mpa: r.cube_7day_mpa,
                cube_28day_mpa: r.cube_28day_mpa,
                test_status: r.test_status,
                tested_by: r.tested_by,
                remarks: r.remarks,
                updated_at: r.updated_at
              }));
              await (client as any).from('site_tests').upsert(fallbackRows, { onConflict: 'id' });
            }
          }
        }
      }

      // AGGREGATE SIEVE REPORTS TABLE
      else if (key === 'concrete360_aggregate_sieve_reports') {
        if (Array.isArray(data)) {
          const rows = data.map((r: any) => ({
            id: String(r.id || `AGG-${Date.now()}`),
            test_date: r.testDate || new Date().toISOString().split('T')[0],
            source_quarry: r.sourceQuarry || '',
            condition: r.condition || 'Oven Dried / Dry',
            weights_20: r.weights20 || {},
            weights_10: r.weights10 || {},
            observations: r.observations || '',
            tested_by: r.testedBy || '',
            checked_by: r.checkedBy || '',
            approved_by: r.approvedBy || '',
            raw_data: r,
            updated_at: new Date().toISOString()
          }));
          if (rows.length > 0) {
            await (client as any).from('aggregate_sieve_reports').upsert(rows, { onConflict: 'id' });
          }
        }
      }

      // M-SAND SIEVE REPORTS TABLE
      else if (key === 'concrete360_msand_sieve_reports') {
        if (Array.isArray(data)) {
          const rows = data.map((r: any) => ({
            id: String(r.id || `MSAND-${Date.now()}`),
            test_date: r.testDate || new Date().toISOString().split('T')[0],
            source_quarry: r.sourceQuarry || '',
            weights: r.weights || {},
            observations: r.observations || '',
            tested_by: r.testedBy || '',
            checked_by: r.checkedBy || '',
            approved_by: r.approvedBy || '',
            raw_data: r,
            updated_at: new Date().toISOString()
          }));
          if (rows.length > 0) {
            await (client as any).from('msand_sieve_reports').upsert(rows, { onConflict: 'id' });
          }
        }
      }

      // AIV TEST REPORTS TABLE
      else if (key === 'concrete360_aiv_test_reports') {
        if (Array.isArray(data)) {
          const rows = data.map((r: any) => ({
            id: String(r.id || `AIV-${Date.now()}`),
            report_ref: r.reportRef || '',
            test_date: r.testDate || new Date().toISOString().split('T')[0],
            source_quarry: r.sourceQuarry || '',
            aggregate_type: r.aggregateType || '20 mm',
            test_fraction: r.testFraction || '',
            sample_condition: r.sampleCondition || '',
            hammer_blows: r.hammerBlows || '',
            app_type: r.appType || 'general',
            trials: Array.isArray(r.trials) ? r.trials : [],
            observations: r.observations || '',
            tested_by: r.testedBy || '',
            checked_by: r.checkedBy || '',
            approved_by: r.approvedBy || '',
            raw_data: r,
            updated_at: new Date().toISOString()
          }));
          if (rows.length > 0) {
            await (client as any).from('aiv_test_reports').upsert(rows, { onConflict: 'id' });
          }
        }
      }

      // TRIAL MIX DESIGNS TABLE
      else if (key === 'concrete360_trial_mix_designs') {
        if (Array.isArray(data)) {
          const rows = data.map((r: any) => ({
            id: String(r.id || `TRIAL-${Date.now()}`),
            trial_name: r.trialName || '',
            date: r.date || new Date().toISOString().split('T')[0],
            site_name: r.siteKey || 'BILGI',
            grade: r.grade || 'M25',
            binder_type: r.binderType || 'GGBS',
            target_density: Number(r.targetDensity ?? 2400),
            actual_density: Number(r.actualDensity ?? 2400),
            cube_count: Number(r.cubeCount ?? 6),
            wastage_pct: Number(r.wastagePct ?? 0),
            trial_volume_m3: Number(r.trialVolumeM3 ?? 0.02025),
            cement_kg: Number(r.cementKg ?? 0),
            mineral_admixture_kg: Number(r.mineralAdmixtureKg ?? 0),
            water_litres: Number(r.waterLitres ?? 0),
            m_sand_kg: Number(r.mSandKg ?? 0),
            agg_20mm_kg: Number(r.agg20mmKg ?? 0),
            agg_10mm_kg: Number(r.agg10mmKg ?? 0),
            admixture_kg: Number(r.admixtureKg ?? 0),
            remarks: r.remarks || '',
            raw_data: r,
            updated_at: new Date().toISOString()
          }));
          if (rows.length > 0) {
            await (client as any).from('trial_mix_designs').upsert(rows, { onConflict: 'id' });
          }
        }
      }

      // TRANSIT MIXER FLEET & PUMPS
      else if (
        key === 'concrete360_transit_mixers' ||
        key.startsWith('concrete360_transit_mixers_') ||
        key.startsWith('concrete360_transit_mixer_fleet_')
      ) {
        if (Array.isArray(data)) {
          const mixerRows = data.map((tm: any) => ({
            id: String(tm.id || tm.vehicleNo),
            vehicle_no: tm.vehicleNo || tm.truckNumber || 'KA-01',
            equipment_type: tm.equipmentType || 'Transit Mixer (TM)',
            capacity_m3: Number(tm.capacityM3 ?? 6),
            rent: Number(tm.rent || 0),
            driver_name: tm.driverName || '',
            driver_phone: tm.driverPhone || '',
            status: tm.status || 'Active on Site',
            ownership: tm.ownership || 'Company',
            is_active: tm.isActive !== false,
            site_key: tm.siteKey || '',
            notes: tm.notes || (tm.rent ? `Rent: ₹${tm.rent}` : ''),
            updated_at: new Date().toISOString()
          }));

          if (mixerRows.length > 0) {
            await (client as any)
              .from('transit_mixers')
              .upsert(mixerRows, { onConflict: 'id' });
          }
        }
      }

      // COMPANY PROFILE
      else if (key === 'concrete360_company_profile') {
        const payload: Record<string, any> = {
          id: 'primary_company',
          name: data.name || 'BILGI BUILDCON RMC',
          gstin: data.gstin || '29ABWFM2721J1ZA',
          address: data.address || '',
          division: data.division || '',
          phone_primary: data.phonePrimary || null,
          phone_secondary: data.phoneSecondary || null,
          bank_name: data.bankName || '',
          account_name: data.accountName || '',
          account_no: data.accountNo || '',
          ifsc_swift: data.ifscSwift || '',
          branch: data.branch || '',
          non_gst_bank_name: data.nonGstBankName || null,
          non_gst_account_name: data.nonGstAccountName || null,
          non_gst_account_no: data.nonGstAccountNo || null,
          non_gst_ifsc_swift: data.nonGstIfscSwift || null,
          non_gst_branch: data.nonGstBranch || null,
          updated_at: new Date().toISOString()
        };

        await (client as any)
          .from('company_profile')
          .upsert(payload, { onConflict: 'id' });
      }

      // SITE MEASUREMENTS
      else if (key.startsWith('concrete360_advanced_measurements_')) {
        const siteName = key.replace('concrete360_advanced_measurements_', '');
        if (Array.isArray(data)) {
          const measurementRows = data.map((m: any) => ({
            id: String(m.id || `MEAS-${Date.now()}`),
            site_name: siteName,
            element_name: m.label || m.elementName || m.name || 'Structural Element',
            mix_grade: m.mixGrade || 'M25',
            length_m: Number(m.lengthM || 0),
            width_m: Number(m.widthM || 0),
            depth_m: Number(m.depthM || 0),
            quantity: Number(m.quantity || 1),
            volume_m3: Number(m.volumeM3 || 0),
            remarks: m.breakdownText || m.remarks || '',
            date: m.date || new Date().toISOString().split('T')[0],
            raw_data: m,
            updated_at: new Date().toISOString()
          }));

          if (measurementRows.length > 0) {
            await (client as any)
              .from('site_measurements')
              .upsert(measurementRows, { onConflict: 'id' });
          }
        }
      }

      // MATERIAL CATEGORIES (PER-SITE CONCRETE GRADES)
      else if (key === 'concrete360_grades' || key.startsWith('concrete360_grades_')) {
        const siteFromKey = key.startsWith('concrete360_grades_')
          ? key.replace('concrete360_grades_', '').split('(')[0].trim().toUpperCase()
          : '';
        if (siteFromKey && Array.isArray(data)) {
          const categoryRows = data.map((g: any) => {
            const rawId = String(g.id || `c-${g.code || Date.now()}`);
            const rowId = rawId.toUpperCase().startsWith(`${siteFromKey}_`)
              ? rawId
              : `${siteFromKey}_${rawId}`;
            return {
              id: rowId,
              site_name: siteFromKey,
              category_type: 'concrete',
              code: g.code || 'M20',
              name: g.type || g.name || g.code,
              unit: 'm³',
              rate: Number(g.ratePerM3 || g.rate || 0),
              target_strength: g.targetStrength || `${String(g.code || 'M20').replace(/\D/g, '')} N/mm²`,
              slump: g.slump || '120 ± 25 mm',
              status: g.status || 'Active',
              updated_at: new Date().toISOString()
            };
          });
          if (categoryRows.length > 0) {
            await (client as any)
              .from('material_categories')
              .upsert(categoryRows, { onConflict: 'id' });
          }
        }
      }

      // RAW MATERIALS (PER-SITE)
      else if (key === 'concrete360_raw_materials' || key.startsWith('concrete360_raw_materials_')) {
        const siteFromKey = key.startsWith('concrete360_raw_materials_')
          ? key.replace('concrete360_raw_materials_', '').split('(')[0].trim().toUpperCase()
          : '';
        if (siteFromKey && Array.isArray(data)) {
          const rawRows = data.map((r: any) => {
            const rawId = String(r.id || `RM-${Date.now()}`);
            const rowId = rawId.toUpperCase().startsWith(`${siteFromKey}_`)
              ? rawId
              : `${siteFromKey}_${rawId}`;
            return {
              id: rowId,
              site_name: siteFromKey,
              category_type: 'raw',
              code: r.code || rawId,
              name: r.name,
              unit: 'Brass',
              rate: Number(r.ratePerBrass || r.rate || 0),
              status: r.status || 'Active',
              updated_at: new Date().toISOString()
            };
          });
          if (rawRows.length > 0) {
            await (client as any)
              .from('material_categories')
              .upsert(rawRows, { onConflict: 'id' });
          }
        }
      }

      // MIX DESIGNS
      else if (key === 'concrete360_mix_designs' || key.startsWith('concrete360_mix_designs_')) {
        const siteFromKey = key.startsWith('concrete360_mix_designs_')
          ? key.replace('concrete360_mix_designs_', '').trim().toUpperCase()
          : 'DEFAULT';
        if (Array.isArray(data)) {
          const mixRows = data.map((m: any) => {
            const sKey = (m.siteKey || siteFromKey || 'DEFAULT').trim().toUpperCase();
            const grade = m.grade || m.code;
            return {
              id: m.id || `${sKey}_${grade}`,
              site_name: sKey,
              grade,
              target_mpa: Number(m.targetMpa || 0),
              wcr: Number(m.wcr || 0),
              cement_kg: Number(m.cementKg || m.cementKgPerM3 || 0),
              mineral_admixture_kg: Number(m.mineralAdmixtureKg || m.flyAshKgPerM3 || m.ggbsKgPerM3 || 0),
              water_litres: Number(m.waterLitres || m.waterLitresPerM3 || 0),
              m_sand_kg: Number(m.mSandKg || m.mSandKgPerM3 || 0),
              agg_20mm_kg: Number(m.agg20mmKg || m.agg20mmKgPerM3 || 0),
              agg_10mm_kg: Number(m.agg10mmKg || m.agg10mmKgPerM3 || 0),
              admixture_kg: Number(m.admixtureKg || m.admixtureKgPerM3 || 0),
              total_density: Number(m.totalDensity || 2400),
              mode: m.admixtureMode || m.mode || 'GGBS',
              updated_at: new Date().toISOString()
            };
          });
          if (mixRows.length > 0) {
            await (client as any)
              .from('mix_designs')
              .upsert(mixRows, { onConflict: 'id' });
          }
        }
      }

      // APP USERS
      else if (key === 'concrete360_users') {
        if (Array.isArray(data)) {
          const userRows = data.map((u: any) => ({
            id: String(u.id || `u-${Date.now()}`),
            username: String(u.username || '').trim(),
            name: u.name || u.username,
            password: u.password || '',
            role: u.role || 'EMPLOYEE',
            page_access: Array.isArray(u.pageAccess) ? u.pageAccess : (Array.isArray(u.page_access) ? u.page_access : []),
            active: u.active !== false,
            expires_at: u.expires_at || null,
            updated_at: new Date().toISOString()
          })).filter((u: any) => u.username.length > 0);

          if (userRows.length > 0) {
            try {
              await (client as any)
                .from('app_users')
                .upsert(userRows, { onConflict: 'username' });
            } catch (err) {
              console.warn('[CloudStorage] app_users upsert warning, backing up to app_data_store:', err);
            }
          }
        }
      }

      // SILO INWARD ENTRIES
      else if (key === 'concrete360_silo_inward_entries') {
        if (Array.isArray(data)) {
          const siloRows = data.map((entry: any) => ({
            id: String(entry.id || `silo-${Date.now()}`),
            date: entry.date || new Date().toISOString().split('T')[0],
            silo: entry.silo || 'SILO_1_CEMENT',
            entry_type: entry.entryType || (Number(entry.quantityKg || 0) < 0 ? 'DEDUCT' : 'ADD'),
            supplier_name: entry.supplierName || '',
            vehicle_or_challan_no: entry.vehicleOrChallanNo || '',
            quantity_kg: Number(entry.quantityKg || 0),
            rate_per_kg: Number(entry.ratePerKg || 0),
            total_amount: Number(entry.totalAmount || 0),
            remarks: entry.remarks || '',
            raw_data: entry,
            updated_at: new Date().toISOString()
          }));
          if (siloRows.length > 0) {
            const { error: siloUpsertErr } = await (client as any)
              .from('silo_inward_entries')
              .upsert(siloRows, { onConflict: 'id' });
            if (siloUpsertErr) {
              const fallbackRows = siloRows.map(({ entry_type: _et, raw_data: _rd, ...rest }) => rest);
              await (client as any)
                .from('silo_inward_entries')
                .upsert(fallbackRows, { onConflict: 'id' });
            }
          }
        }
      }

      // ESTIMATE / QUOTATIONS TABLE
      else if (key.startsWith('concrete360_site_quotations_')) {
        const siteName = key.replace('concrete360_site_quotations_', '').trim().toUpperCase();
        if (Array.isArray(data)) {
          const quoteRows = data.map((q: any) => ({
            id: String(q.id || `quote-${Date.now()}`),
            quote_no: String(q.quoteNo || q.id),
            site_name: siteName,
            date: q.date || new Date().toISOString().split('T')[0],
            valid_until: q.validUntil || '',
            client_name: q.clientName || '',
            client_address: q.clientAddress || '',
            client_gstin: q.clientGstin || '',
            client_phone: q.clientPhone || '',
            mix_grade: q.mixGrade || 'M25',
            grade_items: q.gradeItems || [],
            estimated_qty_m3: Number(q.estimatedQtyM3 || 0),
            unit_rate: Number(q.unitRate || 0),
            include_pump: Boolean(q.includePump),
            pump_rent_per_shift: Number(q.pumpRentPerShift || 0),
            pump_shifts: Number(q.pumpShifts || 1),
            apply_gst: q.applyGst !== false,
            grand_total: Number(q.grandTotal || 0),
            status: q.status || 'DRAFT',
            remarks: q.remarks || '',
            terms_list: q.termsList || [],
            measurement_lines: q.measurementLines || [],
            raw_data: q,
            updated_at: new Date().toISOString()
          }));
          if (quoteRows.length > 0) {
            await (client as any)
              .from('quotations')
              .upsert(quoteRows, { onConflict: 'id' });
          }
        }
      }

      // RMC BATCH REPORTS TABLE
      else if (
        key.startsWith('concrete360_manual_batch_reports_') &&
        !key.startsWith('concrete360_manual_batch_reports_backup_')
      ) {
        const siteName = key.replace('concrete360_manual_batch_reports_', '').trim().toUpperCase();
        if (Array.isArray(data)) {
          const batchRows = data.map((b: any) => ({
            id: String(b.id || `MANUAL-${Date.now()}`),
            site_name: siteName,
            indent_no: b.indentNo || '',
            invoice_no: b.invoiceNo || '',
            date: b.date || new Date().toISOString().split('T')[0],
            client_name: b.clientName || siteName,
            vehicle_no: b.vehicleNo || '',
            mix_grade: b.mixGrade || 'M25',
            volume_m3: Number(b.volumeM3 || 0),
            total_order_qty_m3: Number(b.totalOrderQtyM3 ?? b.volumeM3 ?? 0),
            slump_mm: Number(b.slumpMm || 120),
            start_time: b.startTime || '',
            end_time: b.endTime || '',
            raw_data: b,
            updated_at: new Date().toISOString()
          }));
          if (batchRows.length > 0) {
            await (client as any)
              .from('batch_reports')
              .upsert(batchRows, { onConflict: 'id' });
          }
        }
      }

      // RMC PLANT BATCH MIX DESIGNS TABLE
      else if (key.startsWith('concrete360_rmc_batch_mix_designs_')) {
        const siteName = key.replace('concrete360_rmc_batch_mix_designs_', '').trim().toUpperCase();
        if (data && typeof data === 'object') {
          const rows = Object.entries(data).map(([gradeKey, m]: [string, any]) => {
            const grade = gradeKey.trim().toUpperCase();
            return {
              id: `${siteName}_${grade}`,
              site_name: siteName,
              grade,
              cement_kg: Number(m?.cementKg ?? 0),
              mineral_admixture_kg: Number(m?.mineralAdmixtureKg ?? 0),
              m_sand_kg: Number(m?.mSandKg ?? 0),
              agg_20mm_kg: Number(m?.agg20mmKg ?? 0),
              agg_10mm_kg: Number(m?.agg10mmKg ?? 0),
              water_litres: Number(m?.waterLitres ?? 0),
              admixture_gm: Number(m?.admixtureGm ?? 0),
              updated_at: new Date().toISOString()
            };
          });
          if (rows.length > 0) {
            await (client as any)
              .from('batch_mix_designs')
              .upsert(rows, { onConflict: 'id' });
          }
        }
      }

      // VOUCHERS TABLE
      else if (key.startsWith('concrete360_site_vouchers_')) {
        const siteName = key.replace('concrete360_site_vouchers_', '').trim().toUpperCase();
        if (Array.isArray(data)) {
          const voucherRows = data.map((v: any) => ({
            id: String(v.id || `VCH-${Date.now()}`),
            site_name: siteName,
            voucher_no: String(v.voucherNo || v.id || ''),
            date: v.date || new Date().toISOString().split('T')[0],
            site_location: v.siteLocation || '',
            direction: v.direction || 'GIVEN',
            category: v.category || 'OTHER',
            party_name: v.partyName || '',
            amount: Number(v.amount || 0),
            reference_no: v.referenceNo || '',
            notes: v.notes || '',
            linked_expense_id: v.linkedExpenseId || '',
            raw_data: v,
            updated_at: new Date().toISOString()
          }));
          if (voucherRows.length > 0) {
            await (client as any)
              .from('vouchers')
              .upsert(voucherRows, { onConflict: 'id' });
          }
        }
      }

      // OWNER EXPENSES TABLE
      else if (key.startsWith('concrete360_owner_expenses_')) {
        const siteName = key.replace('concrete360_owner_expenses_', '').trim().toUpperCase();
        if (Array.isArray(data)) {
          const expRows = data.map((ex: any) => ({
            id: String(ex.id || `EXP-${Date.now()}`),
            site_name: siteName,
            date: ex.date || new Date().toISOString().split('T')[0],
            category: ex.category || 'OTHER',
            title: ex.title || '',
            amount: Number(ex.amount || 0),
            payment_mode: ex.paymentMode || 'UPI',
            notes: ex.notes || '',
            source_voucher_id: String(ex.id || '').startsWith('VCH-EXP-') ? String(ex.id).replace('VCH-EXP-', '') : '',
            raw_data: ex,
            updated_at: new Date().toISOString()
          }));
          if (expRows.length > 0) {
            await (client as any)
              .from('owner_expenses')
              .upsert(expRows, { onConflict: 'id' });
          }
        }
      }

      // SITE PAYMENTS TABLE
      else if (key.startsWith('concrete360_site_payments_')) {
        const siteName = key.replace('concrete360_site_payments_', '').trim().toUpperCase();
        if (data && typeof data === 'object') {
          const payRows = Object.entries(data).map(([billId, rec]: [string, any]) => ({
            id: `${siteName}__${billId}`,
            site_name: siteName,
            bill_id: billId,
            paid_amount: Number(rec?.paidAmount ?? 0),
            status: rec?.status || 'PENDING',
            updated_at: rec?.updatedAt || new Date().toISOString()
          }));
          if (payRows.length > 0) {
            await (client as any)
              .from('site_payments')
              .upsert(payRows, { onConflict: 'id' });
          }
        }
      }
    } catch (e) {
      console.warn('[CloudStorage] Relational sync warning:', e);
    }
  }

  private installInterceptor() {
    const originalSetItem = window.localStorage.setItem.bind(window.localStorage);
    const originalRemoveItem = window.localStorage.removeItem.bind(window.localStorage);

    window.localStorage.setItem = (key: string, value: string) => {
      const prev = window.localStorage.getItem(key);
      originalSetItem(key, value);

      // Value didn't actually change — skip queuing cloud save to prevent recursive sync loops
      if (prev === value) return;

      if (this.isSyncableKey(key) && !this.isApplyingRemoteUpdate) {
        try {
          const parsed = JSON.parse(value);
          this.queueCloudSave(key, parsed);
        } catch {
          this.queueCloudSave(key, value);
        }
      }
    };

    window.localStorage.removeItem = (key: string) => {
      originalRemoveItem(key);

      const client = supabase;
      if (this.isSyncableKey(key) && !this.isApplyingRemoteUpdate && client) {
        void (client as any)
          .from('app_data_store')
          .delete()
          .eq('storage_key', key);
      }
    };
  }

  /**
   * Debounces realtime bursts so multiple table changes collapse into one clean pull,
   * and suppresses echoes triggered right after our own local writes.
   */
  public schedulePullFromCloud(delay = 800) {
    if (Date.now() - this.lastLocalWriteAt < 2000) return;
    if (this.realtimeDebounceTimer) clearTimeout(this.realtimeDebounceTimer);
    this.realtimeDebounceTimer = setTimeout(() => {
      void this.pullFromCloud({ silent: true });
    }, delay);
  }

  /**
   * Realtime subscription for cross-device live sync
   */
  private subscribeRealtime() {
    const client = supabase;
    if (!client) return;

    try {
      client
        .channel('schema_sync_realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sites' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'haulage_trips' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'haulage_vehicles' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_tests' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'aggregate_sieve_reports' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'msand_sieve_reports' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'aiv_test_reports' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'trial_mix_designs' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transit_mixers' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_measurements' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'company_profile' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'material_categories' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'mix_designs' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'silo_inward_entries' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'batch_reports' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'batch_mix_designs' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'vouchers' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'owner_expenses' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_payments' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'app_users' }, () => this.schedulePullFromCloud())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'app_data_store' }, () => this.schedulePullFromCloud())
        .subscribe();
    } catch (e) {
      console.warn('[CloudStorage] Realtime subscription warning:', e);
    }
  }
}

export const cloudStorage = new CloudStorageService();
