'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import type { UtilityAlert } from '@/lib/property-utilities-shared';
import '@/app/property-utilities.css';

export function PropertyUtilityAlert({
  locale,
  portal = 'owner',
  propertyId,
  unitId,
  leaseId,
}: {
  locale: 'ar' | 'en';
  portal?: 'owner' | 'developer';
  propertyId?: string | null;
  unitId?: string | null;
  leaseId?: string | null;
}) {
  const ar = locale === 'ar';
  const [alert, setAlert] = useState<UtilityAlert | null>(null);

  useEffect(() => {
    if (!propertyId && !unitId && !leaseId) return;
    const params = new URLSearchParams({ alert: '1' });
    if (propertyId) params.set('propertyId', propertyId);
    if (unitId) params.set('unitId', unitId);
    if (leaseId) params.set('leaseId', leaseId);
    const controller = new AbortController();
    void fetch(`/api/owner/property-utilities?${params}`, {
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
      .then(async (response) => (response.ok ? ((await response.json()) as UtilityAlert) : null))
      .then((data) => {
        if (data) setAlert(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [propertyId, unitId, leaseId]);

  if (!alert) return null;
  const late = BigInt(alert.arrearsMinor || '0') > 0n;
  if (!late && !alert.prepaidOnly) return null;
  const href = `/${portal}/property-utilities?${new URLSearchParams({
    ...(propertyId ? { propertyId } : {}),
    ...(unitId ? { unitId } : {}),
    ...(leaseId ? {} : {}),
    view: late ? 'arrears' : 'all',
  })}`;

  return (
    <div className={`pu-alert${late ? ' pu-alert--late' : ''}`} role="status">
      <strong>
        {late
          ? ar
            ? 'متأخرات خدمات على هذا العقار'
            : 'Utility arrears on this property'
          : ar
            ? 'عداد مسبق الدفع — بلا متأخرات'
            : 'Prepaid meter — no arrears'}
      </strong>
      {late ? <span>{formatMoney(alert.arrearsMinor, alert.currency, locale)}</span> : null}
      {alert.items.length ? (
        <small>
          {alert.items
            .map((item) => `${ar ? item.serviceAr : item.serviceEn}${item.accountNumber ? ` ${item.accountNumber}` : ''}`)
            .join(' · ')}
        </small>
      ) : null}
      <Link href={href}>{ar ? 'حسابات الخدمة' : 'Service accounts'}</Link>
    </div>
  );
}
