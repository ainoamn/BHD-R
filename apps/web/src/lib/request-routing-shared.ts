import type { OwnerTenantRequest, TenantRequest } from '@/lib/tenant-requests-shared';

export type RequestDepartment =
  | 'maintenance'
  | 'accounting'
  | 'contracts'
  | 'properties'
  | 'team'
  | 'tasks';

export const REQUEST_DEPARTMENTS: Record<
  RequestDepartment,
  { ar: string; en: string; path: string; roles: readonly string[] }
> = {
  maintenance: {
    ar: 'فريق الصيانة',
    en: 'Maintenance team',
    path: '/owner/maintenance',
    roles: ['maintenance_agent'],
  },
  accounting: {
    ar: 'المحاسبة',
    en: 'Accounting',
    path: '/owner/accounting',
    roles: ['finance_manager', 'accountant'],
  },
  contracts: {
    ar: 'العقود',
    en: 'Contracts',
    path: '/owner/contracts',
    roles: ['property_manager', 'legal_counsel'],
  },
  properties: {
    ar: 'إدارة العقارات',
    en: 'Property management',
    path: '/owner/properties',
    roles: ['property_manager'],
  },
  team: {
    ar: 'إدارة الشركة',
    en: 'Company management',
    path: '/owner/team',
    roles: ['organization_owner', 'organization_admin'],
  },
  tasks: {
    ar: 'المهام',
    en: 'Tasks',
    path: '/owner/tasks',
    roles: ['property_manager', 'admin_staff'],
  },
};

export function isRequestDepartment(value: unknown): value is RequestDepartment {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(REQUEST_DEPARTMENTS, value);
}

export function requestDepartment(type: string): RequestDepartment {
  if (type === 'maintenance' || type.startsWith('maintenance_')) return 'maintenance';
  if (
    type.startsWith('cheque') ||
    type === 'payment_arrangement' ||
    type === 'payment' ||
    type === 'invoice' ||
    type === 'refund' ||
    type === 'finance'
  )
    return 'accounting';
  if (
    type === 'lease_cancel' ||
    type === 'lease_renew' ||
    type === 'contract_amend' ||
    type.startsWith('lease_') ||
    type.startsWith('contract_')
  )
    return 'contracts';
  if (type === 'report_property') return 'properties';
  if (type === 'report_staff') return 'team';
  return 'tasks';
}

export function ownerRequestDepartment(
  request: Pick<OwnerTenantRequest, 'type' | 'manual'>,
): RequestDepartment {
  return requestDepartment(request.manual?.type ?? request.type);
}

type RoutingRequest = Pick<TenantRequest, 'status' | 'replies' | 'charge' | 'routed'> & {
  manual?: { status: string } | undefined;
};

/** Approved requests, including previously approved requests, belong to their department. */
export function requestWasRouted(request: RoutingRequest): boolean {
  const status = request.manual?.status ?? request.status;
  if (status === 'pending' || status === 'draft') return false;
  if (status === 'approved' || status === 'in_progress' || status === 'completed') return true;
  if (request.routed) return true;
  if (request.charge) return true;
  return request.replies.some(
    (reply) => reply.status === 'approved' || reply.status === 'in_progress',
  );
}

export function departmentHref(department: RequestDepartment, requestId: string): string {
  return `${REQUEST_DEPARTMENTS[department].path}?focus=${encodeURIComponent(requestId)}`;
}
