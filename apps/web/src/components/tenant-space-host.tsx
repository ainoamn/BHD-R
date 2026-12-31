'use client';

import { useEffect, useState } from 'react';
import { TenantSpaceContent } from '@/components/tenant-space';
import { hasHostileProductCookie } from '@/lib/identity/client';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { useSoftPortalPathname } from '@/lib/soft-portal-nav';
import { EMPTY_TENANCY } from '@/lib/tenancy-shared';
import { tenantSoftViewFromPath } from '@/lib/tenant-soft-nav';
import {
  getTenantSpaceCache,
  invalidateTenantSpaceCache,
  TENANT_SPACE_WARM_DONE_EVENT,
  warmTenantSpace,
  type TenantSpacePayload,
} from '@/lib/tenant-space-client-cache';

/**
 * One mounted host for all soft tenant section views. Data loads once into the
 * client cache; path changes only swap the visible view (no remount flash).
 */
export function TenantSpaceHost({ locale, active }: { locale: 'ar' | 'en'; active: boolean }) {
  const pathname = useSoftPortalPathname();
  const view = tenantSoftViewFromPath(pathname) ?? 'overview';
  const [payload, setPayload] = useState<TenantSpacePayload | null>(() =>
    hasHostileProductCookie() ? null : getTenantSpaceCache(),
  );

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const load = (force = false) => {
      if (force) invalidateTenantSpaceCache();
      void warmTenantSpace().then((next) => {
        if (!cancelled && next) setPayload(next);
      });
    };

    load(hasHostileProductCookie());

    const onRebound = () => {
      setPayload(null);
      load(true);
    };
    const onLive = () => load(true);
    const onWarm = () => {
      const next = getTenantSpaceCache();
      if (!cancelled && next) setPayload(next);
    };
    window.addEventListener('bhd:account-rebound', onRebound);
    window.addEventListener(LIVE_CHANGE_EVENT, onLive);
    window.addEventListener(TENANT_SPACE_WARM_DONE_EVENT, onWarm);
    return () => {
      cancelled = true;
      window.removeEventListener('bhd:account-rebound', onRebound);
      window.removeEventListener(LIVE_CHANGE_EVENT, onLive);
      window.removeEventListener(TENANT_SPACE_WARM_DONE_EVENT, onWarm);
    };
  }, [active]);

  if (!active) return null;

  if (!payload) {
    return (
      <div className="dash-shell tenant-space" aria-busy="true">
        <p className="muted" role="status">
          {locale === 'ar' ? 'جارٍ تحميل مساحة المستأجر…' : 'Loading tenant space…'}
        </p>
      </div>
    );
  }

  if (payload.correctionLocked) {
    return (
      <section className="tenant-correction-lock" dir={locale === 'ar' ? 'rtl' : 'ltr'} role="alert">
        <p className="tenant-correction-lock__kicker">
          {locale === 'ar' ? 'تنبيه إيقاف الخدمات' : 'Services paused'}
        </p>
        <h1>
          {locale === 'ar'
            ? 'تم إيقاف الخدمات في الموقع حتى إكمال المستندات الناقصة'
            : 'Site services are stopped until the missing documents are completed'}
        </h1>
        <p>
          {locale === 'ar'
            ? 'الطلبات والفواتير والمدفوعات والحجوزات متوقفة الآن. افتح العقد من القائمة وارفع المستند المطلوب.'
            : 'Requests, invoices, payments, and bookings are paused. Open the contract from the menu and upload the required document.'}
        </p>
      </section>
    );
  }

  return (
    <TenantSpaceContent
      locale={locale}
      view={view}
      data={payload.data ?? EMPTY_TENANCY}
      failed={payload.failed}
      badges={payload.badges}
      {...(payload.rating ? { rating: payload.rating } : {})}
      displayName={payload.displayName}
      ownerPortal={payload.ownerPortal}
    />
  );
}
