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
    '/utilities',
    '/payments',
    '/maintenance',
    '/requests',
  ],
};

const STAYS_PATHS = ['/stays', '/stays/calendar', '/stays/rates', '/stays/setup'];
const CATALOG_PATHS = [
  '/properties?offering=rent',
  '/properties?offering=sale',
  '/properties?mode=manage',
  '/auctions?status=active',
  '/auctions?status=upcoming',
  '/auctions/my',
  '/auctions/new',
  '/projects',
  '/projects?view=mine',
  '/projects/new',
  '/services',
  '/services?kind=office',
  '/services?kind=appraiser',
  '/services?kind=insurer',
  '/services/mine',
  '/services/new',
  '/services/requests',
  '/services/inbox',
];

export function portalNavHrefs(portal: PortalRole, staysEnabled = false): string[] {
  const base = PORTAL_PATHS[portal].map((path) => `/${portal}${path}`);
  if (portal === 'owner' || portal === 'developer') {
    base.push(`/${portal}/properties/new`);
    base.push(...CATALOG_PATHS.map((path) => `/${portal}${path}`));
  }
  if (!staysEnabled || (portal !== 'owner' && portal !== 'developer')) return base;
  return [...base, ...STAYS_PATHS.map((path) => `/${portal}${path}`)];
}
