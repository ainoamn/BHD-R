import { hasPermission, type SessionClaims } from '@bhd-r/authz';
import { lawyerParty, scopedOwnerParty } from '@/lib/portal-access';
import type { RequestDepartment } from '@/lib/request-routing-shared';
import type { TenantRequest } from '@/lib/tenant-requests-shared';
import { requestDepartment } from '@/lib/request-routing-shared';
import { requestWasRouted } from '@/lib/request-routing-shared';

/** Department staff may follow up approved requests sent to their own department. */
export function canWorkDepartmentRequests(
  claims: SessionClaims,
  department: RequestDepartment,
): boolean {
  if (!claims.organizationId) return false;
  const access = {
    roles: claims.roles,
    permissions: claims.permissions,
    partyId: claims.partyId ?? null,
  };
  if (scopedOwnerParty(access) || lawyerParty(access)) return false;
  switch (department) {
    case 'accounting':
      return (
        claims.roles.includes('finance_manager') ||
        hasPermission(claims, 'accounting.manage') ||
        hasPermission(claims, 'cheque.manage')
      );
    case 'maintenance':
      return hasPermission(claims, 'maintenance.update');
    case 'contracts':
      return (
        hasPermission(claims, 'contract.create') ||
        hasPermission(claims, 'lease.update') ||
        claims.roles.includes('legal_counsel')
      );
    case 'properties':
      return hasPermission(claims, 'property.update');
    case 'team':
      return (
        claims.roles.includes('organization_owner') ||
        claims.roles.includes('organization_admin')
      );
    case 'tasks':
      return hasPermission(claims, 'task.update') && !claims.roles.includes('building_guard');
  }
}

export function canWorkRoutedRequest(
  claims: SessionClaims,
  type: string,
  request: TenantRequest,
): boolean {
  return requestWasRouted(request) && canWorkDepartmentRequests(claims, requestDepartment(type));
}
