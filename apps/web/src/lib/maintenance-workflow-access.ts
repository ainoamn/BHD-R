import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { lawyerParty, scopedOwnerParty } from '@/lib/portal-access';
import type { MaintenanceAccess } from '@/lib/maintenance-workflow-shared';

export const MAINTENANCE_ADMIN_ROLES = [
  'organization_owner',
  'organization_admin',
  'property_manager',
  'platform_admin',
  'developer_admin',
];

export function maintenanceAccess(claims: SessionClaims): MaintenanceAccess {
  const none = { view: false, admin: false, create: false, work: false };
  if (!claims.organizationId) return none;
  const access = {
    roles: claims.roles,
    permissions: claims.permissions,
    partyId: claims.partyId ?? null,
  };
  if (scopedOwnerParty(access) || lawyerParty(access)) return none;
  const manager = claims.roles.some((role) => MAINTENANCE_ADMIN_ROLES.includes(role));
  const admin =
    manager ||
    (claims.roles.includes('admin_staff') && hasPermission(claims, 'request.update')) ||
    ((claims.roles.includes('custom_member') || claims.roles.some((r) => r.startsWith('custom:'))) &&
      hasPermission(claims, 'request.update') &&
      hasPermission(claims, 'maintenance.assign'));
  const staff = claims.roles.some((r) => r !== 'tenant');
  const work =
    admin ||
    claims.roles.includes('maintenance_agent') ||
    (staff && hasPermission(claims, 'maintenance.update'));
  const view = work || (staff && hasPermission(claims, 'maintenance.read'));
  return { view, admin, create: admin, work };
}

/** Maintenance-only staff receive customer reports after management approves them. */
export function isMaintenanceOnly(claims: SessionClaims): boolean {
  return (
    claims.roles.includes('maintenance_agent') &&
    !maintenanceAccess(claims).admin
  );
}
