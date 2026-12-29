/**
 * Who opens which portal and section. Shared by the viewer, the ops routes, the sidebar and the
 * ops loaders so a role added to the team is recognised everywhere at once.
 */
import type { OperationsSection } from '@/lib/portal-ops-types';
import type { PortalRole } from '@/lib/types';

export type PortalAccess = {
  roles: readonly string[];
  permissions: readonly string[];
  partyId: string | null;
};

/** Organization staff who work in the owner portal. */
export const OWNER_PORTAL_ROLES: readonly string[] = [
  'organization_owner',
  'organization_admin',
  'property_manager',
  'finance_manager',
  'maintenance_agent',
  'auditor',
  'admin_staff',
  'building_guard',
  'legal_counsel',
  'custom_member',
  'property_owner',
  'lawyer',
];

/** Roles that see the whole organization; everyone else with a party sees only that party's. */
export const ORG_WIDE_ROLES: ReadonlySet<string> = new Set([
  'organization_owner',
  'organization_admin',
  'property_manager',
  'finance_manager',
  'maintenance_agent',
  'auditor',
  'platform_admin',
  'platform_support',
  'developer_admin',
  'admin_staff',
  'building_guard',
  'legal_counsel',
  'custom_member',
]);

const OWNER_SIDE_ROLE_SET = new Set<string>([...OWNER_PORTAL_ROLES, ...ORG_WIDE_ROLES]);

/** True when the role belongs on the property/owner side (not a public tenant guest). */
export function isOwnerSideRole(role: string): boolean {
  return OWNER_SIDE_ROLE_SET.has(role) || role.startsWith('custom:');
}

/**
 * Session already scoped to this organization with an owner-side role —
 * the signed-in account runs the listing and must not book it as a guest.
 */
export function viewerOperatesOrganization(
  viewer: {
    organizationId?: string | null;
    roles?: readonly string[];
  } | null,
  organizationId: string | null | undefined,
): boolean {
  if (!viewer?.organizationId || !organizationId) return false;
  if (viewer.organizationId !== organizationId) return false;
  return (viewer.roles ?? []).some(isOwnerSideRole);
}

export function portalsForRoles(
  roles: readonly string[],
  { tenantForEveryone = false }: { tenantForEveryone?: boolean } = {},
): PortalRole[] {
  const portalSet = new Set<PortalRole>();
  if (roles.some((role) => role === 'platform_admin' || role === 'platform_support'))
    portalSet.add('platform');
  if (roles.includes('developer_admin')) portalSet.add('developer');
  if (tenantForEveryone || roles.includes('tenant')) portalSet.add('tenant');
  if (roles.some((role) => OWNER_PORTAL_ROLES.includes(role))) portalSet.add('owner');
  return [...portalSet];
}

/** The owner party a building owner is limited to, or null for organization-wide staff. */
export function scopedOwnerParty(access: PortalAccess): string | null {
  if (!access.partyId) return null;
  if (access.roles.some((role) => ORG_WIDE_ROLES.has(role))) return null;
  return access.partyId;
}

/**
 * The lawyer party an external lawyer is limited to: their legal cases are the ones whose lawyer
 * party is this. Null for organization-wide staff and for building owners.
 */
export function lawyerParty(access: PortalAccess): string | null {
  if (!access.roles.includes('lawyer') || access.roles.includes('property_owner')) return null;
  return scopedOwnerParty(access);
}

/** Sections a building owner may open; every one of them filters by their owner party. */
const SCOPED_OWNER_SECTIONS: ReadonlySet<OperationsSection> = new Set(['properties', 'bookings']);

/** Holding any one of these permissions opens the section. */
const SECTION_PERMISSIONS: Readonly<Record<OperationsSection, readonly string[]>> = {
  properties: ['property.read'],
  contacts: ['party.read'],
  requests: ['request.read'],
  bookings: ['stay.booking.read', 'reservation.read', 'viewing.read'],
  leasing: ['lease.read'],
  sales: ['sale.read'],
  contracts: ['contract.read'],
  invoices: ['invoice.read'],
  payments: ['payment.read', 'receipt.read'],
  accounting: ['accounting.read'],
  expenses: ['accounting.read'],
  maintenance: ['maintenance.read'],
  'work-orders': ['work_order.read'],
  tasks: ['task.read'],
  legal: ['legal.read', 'legal.case.read'],
  approvals: ['approval.read'],
  reports: ['report.read'],
  team: ['organization.members.read'],
  'api-keys': ['api_key.read'],
};

/** Permission check alone, for lists that already filter by the owner party. */
export function holdsSectionPermission(access: PortalAccess, section: OperationsSection): boolean {
  return SECTION_PERMISSIONS[section].some((permission) => access.permissions.includes(permission));
}

/** Sections a tenant may open; must hold the matching SECTION_PERMISSIONS entry. */
const TENANT_ALLOWED_SECTIONS: ReadonlySet<OperationsSection> = new Set([
  'bookings',
  'contracts',
  'leasing',
  'invoices',
  'payments',
  'maintenance',
  'requests',
]);

export function canOpenSection(
  access: PortalAccess,
  portal: PortalRole,
  section: OperationsSection,
): boolean {
  if (portal === 'tenant') {
    return TENANT_ALLOWED_SECTIONS.has(section) && holdsSectionPermission(access, section);
  }
  if (!holdsSectionPermission(access, section)) return false;
  if (lawyerParty(access)) return section === 'legal';
  return !scopedOwnerParty(access) || SCOPED_OWNER_SECTIONS.has(section);
}

/** Field staff who should not see org-admin or portfolio-management surfaces. */
const FIELD_OPS_ROLES: ReadonlySet<string> = new Set(['building_guard', 'maintenance_agent']);

/** True when the viewer only holds field ops roles (guard / technician), not managers. */
export function isFieldOpsOnly(access: PortalAccess): boolean {
  const owned = access.roles.filter((role) => OWNER_PORTAL_ROLES.includes(role));
  return owned.length > 0 && owned.every((role) => FIELD_OPS_ROLES.has(role));
}

/** Owner-portal pages outside the ops sections (stays, terms) and what opens them. */
const PAGE_PERMISSIONS: Readonly<Record<string, readonly string[]>> = {
  /** Stays board is management; calendar stays open via stay.booking.read for arrivals. */
  '/stays': ['stay.inventory.manage', 'stay.rate.manage', 'stay.booking.manage'],
  '/stays/calendar': ['stay.booking.read', 'stay.inventory.manage'],
  '/stays/rates': ['stay.rate.manage'],
  '/stays/setup': ['stay.inventory.manage'],
  '/terms': ['property.update', 'contract.template.read'],
  /** Org-wide site control: approvals, stay reschedule defaults, links to team/permissions. */
  '/settings': [
    'reservation.manage',
    'property.update',
    'organization.write',
    'organization.members.read',
  ],
  /** Property owners reach badges via property.read; field ops are blocked separately. */
  '/badges': ['party.read', 'property.read', 'organization.members.read', 'organization.write'],
  '/lab-reset': ['organization.write'],
  /** Templates studio is for owners/admins who shape org messaging — not field staff. */
  '/notifications': ['organization.members.read', 'organization.write'],
  '/properties/new': ['property.create'],
  '/properties/edit': ['property.update'],
  '/properties/terms': ['property.update', 'contract.template.read'],
};

/** Whether a sidebar path (relative to the portal root, query ignored) is open to the viewer. */
export function canOpenPortalPath(access: PortalAccess, portal: PortalRole, path: string): boolean {
  const basePath = path.split('?')[0] ?? '';
  if (!basePath) return true;
  if (basePath === '/tenant-requests' && portal !== 'tenant') {
    return access.permissions.includes('request.update') || access.roles.includes('property_owner');
  }
  const section = basePath.slice(1) as OperationsSection;
  if (section in SECTION_PERMISSIONS) {
    if (isFieldOpsOnly(access) && (section === 'properties' || section === 'requests')) {
      return false;
    }
    return canOpenSection(access, portal, section);
  }
  const marketplace =
    basePath === '/auctions' ||
    basePath.startsWith('/auctions/') ||
    basePath === '/projects' ||
    basePath.startsWith('/projects/') ||
    basePath === '/services' ||
    basePath.startsWith('/services/');
  if (marketplace) {
    if (portal === 'tenant') return false;
    if (scopedOwnerParty(access) || isFieldOpsOnly(access) || lawyerParty(access)) return false;
    const write = basePath.endsWith('/new');
    const neededPerms = write
      ? ['property.create', 'property.update']
      : ['property.read', 'property.create', 'property.update'];
    return neededPerms.some((permission) => access.permissions.includes(permission));
  }
  if (basePath === '/property-utilities' || basePath.startsWith('/property-utilities/')) {
    if (portal === 'tenant' || isFieldOpsOnly(access) || lawyerParty(access)) return false;
    return access.permissions.includes('property.read');
  }
  const needed = PAGE_PERMISSIONS[basePath];
  // Tenant never inherits owner-only page permissions.
  if (portal === 'tenant') return !needed;
  if (!needed) return true;
  if (scopedOwnerParty(access)) return false;
  if (
    isFieldOpsOnly(access) &&
    (basePath === '/notifications' ||
      basePath === '/badges' ||
      basePath === '/stays' ||
      basePath === '/settings')
  ) {
    return false;
  }
  return needed.some((permission) => access.permissions.includes(permission));
}
