import {
  isOperationsSection,
  opsSectionsForPortal,
  type OperationsSection,
} from '@/lib/portal-ops-types';
import type { PortalRole } from '@/lib/types';

/** Strip locale prefix from a raw request pathname (`/ar/owner/leasing` → `/owner/leasing`). */
export function stripLocalePrefix(pathname: string): string {
  const stripped = pathname.replace(/^\/(ar|en)(?=\/|$)/, '');
  return stripped || '/';
}

/**
 * Ops section for a portal soft-pane path (`/owner/leasing` → `leasing`).
 * Detail routes with more than one segment return null.
 */
export function opsSectionFromPortalPath(
  pathname: string,
  portal: PortalRole,
): OperationsSection | null {
  const path = stripLocalePrefix(pathname);
  const root = `/${portal}`;
  if (path !== root && !path.startsWith(`${root}/`)) return null;
  const rest = path.slice(root.length).replace(/^\//, '');
  if (!rest) return null;
  const parts = rest.split('/').filter(Boolean);
  if (parts.length !== 1) return null;
  const candidate = parts[0]!;
  if (!isOperationsSection(candidate)) return null;
  return opsSectionsForPortal(portal).includes(candidate) ? candidate : null;
}

/** Sections that flash empty on hard refresh without SSR seeding. */
export const OPS_SSR_SEED_SECTIONS = new Set<OperationsSection>([
  'leasing',
  'sales',
  'contracts',
  'properties',
  'bookings',
  'invoices',
  'payments',
  'expenses',
  'maintenance',
]);

/** Pipeline soft panes that share dense chrome with leasing. */
export const OPS_PIPELINE_COMPACT_SECTIONS = new Set<OperationsSection>([
  'leasing',
  'sales',
  'contracts',
]);

/** True when the request path is the portal terms soft pane. */
export function isPortalTermsPath(pathname: string, portal: PortalRole): boolean {
  const path = stripLocalePrefix(pathname);
  return path === `/${portal}/terms`;
}
