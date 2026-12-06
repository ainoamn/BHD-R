import type { PortalRole } from '@/lib/types';

/** Sidebar paths (relative to /{portal}) — keep in sync with portal-nav.tsx */
const PORTAL_PATHS: Record<PortalRole, string[]> = {
  platform: ['', '/organizations', '/users', '/audit', '/reports', '/settings'],
  owner: [
    '',
    '/properties',
    '/contacts',
    '/requests',
    '/bookings',
    '/leasing',
    '/sales',
    '/contracts',
    '/terms',
    '/invoices',
    '/payments',
    '/accounting',
    '/accounting?tab=cheques',
    '/expenses',
    '/maintenance',
    '/work-orders',
    '/tasks',
    '/legal',
    '/approvals',
    '/reports',
    '/settings',
    '/team',
  ],
  developer: [
    '',
    '/properties',
    '/contacts',
    '/requests',
    '/bookings',
    '/leasing',
    '/sales',
    '/contracts',
    '/terms',
    '/invoices',
    '/payments',
    '/accounting',
    '/accounting?tab=cheques',
    '/expenses',
    '/maintenance',
    '/work-orders',
    '/tasks',
    '/legal',
    '/approvals',
    '/reports',
    '/settings',
    '/team',
  ],
  tenant: [
    '',
    '/leases',
    '/reservations',
    '/contracts',
    '/invoices',
    '/payments',
    '/maintenance',
    '/requests',
  ],
};

const STAYS_PATHS = ['/stays', '/stays/calendar', '/stays/rates', '/stays/setup'];

export function portalNavHrefs(portal: PortalRole, staysEnabled = false): string[] {
  const base = PORTAL_PATHS[portal].map((path) => `/${portal}${path}`);
  if (portal === 'owner' || portal === 'developer') base.push(`/${portal}/properties/new`);
  if (!staysEnabled || (portal !== 'owner' && portal !== 'developer')) return base;
  return [...base, ...STAYS_PATHS.map((path) => `/${portal}${path}`)];
}
