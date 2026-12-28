export const PAGE_ACCESS_OPTIONS = [
  {
    section: 'Site Operations',
    pages: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'ongoing_site', label: 'Ongoing Site' },
      { id: 'quotation', label: 'Estimate / Quotation' },
      { id: 'billing', label: 'Billing' },
      { id: 'total_bill', label: 'Total Bill of Site' },
      { id: 'total_work_done', label: 'Total Work Done' },
      { id: 'voucher', label: 'Voucher' },
      { id: 'site_tests', label: 'At-Site Tests' },
      { id: 'trips', label: 'Trips' }
    ]
  },
  {
    section: 'Engineering',
    pages: [
      { id: 'material_category', label: 'Category of Material' },
      { id: 'transit_mixer', label: 'Transit Mixer' },
      { id: 'concrete_pumps', label: 'Concrete Pumps' },
      { id: 'mix_design', label: 'Mix Design' },
      { id: 'trial_mix_design', label: 'Trial Mix Design (6 Cubes)' },
      { id: 'rate_calculator', label: 'Rate Calculator (1 m³)' },
      { id: 'silo_inventory', label: 'Silo 1 & 2 Stock' },
      { id: 'rmc_batch_report', label: 'RMC Batch Report (Plant)' },
      { id: 'site_report', label: 'Report / Material Used' },
      { id: 'measurements', label: 'Site Inventory Measurements' }
    ]
  },
  {
    section: 'Configuration',
    pages: [
      { id: 'company_details', label: 'Company Details' },
      { id: 'user_management', label: 'User Management' }
    ]
  }
] as const;

export type AppPageId = typeof PAGE_ACCESS_OPTIONS[number]['pages'][number]['id'];

export interface SessionUser {
  username: string;
  role: string;
  name?: string;
  pageAccess?: string[] | null;
}

export const isAdminUser = (user?: Partial<SessionUser> | null): boolean => {
  const role = String(user?.role || '').toUpperCase();
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
};

export const getSessionUser = (): SessionUser | null => {
  try {
    const savedUser = sessionStorage.getItem('concrete360_user');
    return savedUser ? JSON.parse(savedUser) as SessionUser : null;
  } catch {
    return null;
  }
};

export const canViewPage = (user: SessionUser | null | undefined, pageId: string): boolean => {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  if (pageId === 'user_management' || pageId === 'owner_view') return false; // Admin only
  // Existing accounts without a saved page list retain their previous access.
  if (!Array.isArray(user.pageAccess)) return true;
  if (pageId === 'trial_mix_design') {
    return user.pageAccess.includes('trial_mix_design') || user.pageAccess.includes('mix_design');
  }
  if (pageId === 'rate_calculator') {
    return user.pageAccess.includes('rate_calculator') || user.pageAccess.includes('mix_design');
  }
  return user.pageAccess.includes(pageId);
};

export const canCreateRecords = (user: SessionUser | null | undefined): boolean => {
  if (!user) return false;
  const role = String(user.role || '').toUpperCase();
  return role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'EMPLOYEE';
};
