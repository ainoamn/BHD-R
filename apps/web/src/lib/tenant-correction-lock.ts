export type TenantCorrectionItem = {
  kind: 'renewal' | 'reservation';
  id: string;
  reference: string;
  href: string;
};

export type TenantCorrectionLock = {
  locked: boolean;
  items: TenantCorrectionItem[];
};

export const EMPTY_TENANT_CORRECTION_LOCK: TenantCorrectionLock = { locked: false, items: [] };

export function stripLocalePath(pathname: string): string {
  const path = pathname.split('?')[0] ?? '';
  return path.replace(/^\/(ar|en)(?=\/|$)/, '') || '/';
}

/** The tenant home stays open so the lock notice can be shown there. */
export function tenantCorrectionLanding(pathname: string): boolean {
  const path = stripLocalePath(pathname);
  return path === '/tenant' || path === '/tenant/';
}

/** Home and blocked pages show the stop notice instead of tenant services. */
export function tenantCorrectionNoticePath(pathname: string, lock: TenantCorrectionLock): boolean {
  if (!lock.locked) return false;
  return tenantCorrectionLanding(pathname) || !tenantCorrectionPathAllowed(pathname, lock);
}

export function tenantCorrectionPathAllowed(pathname: string, lock: TenantCorrectionLock): boolean {
  if (!lock.locked) return true;
  if (tenantCorrectionLanding(pathname)) return true;
  const path = stripLocalePath(pathname);
  return lock.items.some((item) => {
    if (item.kind === 'renewal') {
      return (
        path === `/tenant/contracts/${item.id}` || path.startsWith(`/tenant/contracts/${item.id}/`)
      );
    }
    return (
      path === `/tenant/reservations/${item.id}` ||
      path.startsWith(`/tenant/reservations/${item.id}/`)
    );
  });
}

export function bookingCorrectionAllowed(lock: TenantCorrectionLock, reference: string): boolean {
  if (!lock.locked) return true;
  return lock.items.some((item) => item.kind === 'reservation' && item.reference === reference);
}
