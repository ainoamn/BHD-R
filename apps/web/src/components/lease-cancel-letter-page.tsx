'use client';

import { LeaseCancelLetter } from '@/components/lease-cancel-letter';
import type { OwnerTenantRequest } from '@/lib/tenant-requests-shared';

export function LeaseCancelLetterPage({
  request,
  locale,
}: {
  request: OwnerTenantRequest;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const propertyLabel =
    [
      ar ? request.propertyNameAr || request.propertyNameEn : request.propertyNameEn || request.propertyNameAr,
      ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr,
    ]
      .filter(Boolean)
      .join(' · ') || null;
  return (
    <div className="lease-cancel-letter-page">
      <div className="lease-cancel-letter-page__bar">
        <button type="button" className="button button--primary button--tiny" onClick={() => window.print()}>
          {ar ? 'طباعة المستند' : 'Print the document'}
        </button>
      </div>
      <LeaseCancelLetter
        request={request}
        locale={locale}
        side="owner"
        tenantName={request.tenantName}
        propertyLabel={propertyLabel}
      />
    </div>
  );
}
