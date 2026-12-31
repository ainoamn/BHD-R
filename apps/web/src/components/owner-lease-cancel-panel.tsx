'use client';

import { useState } from 'react';
import { LeaseCancelLetter } from '@/components/lease-cancel-letter';
import {
  leaseCancelIdentityLabels,
  leaseCancelPartyLine,
} from '@/lib/lease-cancel-undertaking';
import type { OwnerTenantRequest } from '@/lib/tenant-requests-shared';

export function OwnerLeaseCancelPanel({
  request,
  locale,
}: {
  request: OwnerTenantRequest;
  locale: 'ar' | 'en';
}) {
  const ar = locale === 'ar';
  const [showText, setShowText] = useState(false);
  const sign = request.cancelSign;
  if (!sign) return null;
  const labels = leaseCancelIdentityLabels(ar);
  const letterHref = `/${locale}/owner/tenant-requests/${encodeURIComponent(request.id)}/letter`;
  const propertyLabel =
    [
      ar ? request.propertyNameAr || request.propertyNameEn : request.propertyNameEn || request.propertyNameAr,
      ar ? request.unitAr || request.unitEn : request.unitEn || request.unitAr,
    ]
      .filter(Boolean)
      .join(' · ') || null;

  return (
    <section className="owner-cancel-panel">
      <header>
        <div>
          <strong>{ar ? 'إقرار إنهاء العقد' : 'Lease-ending undertaking'}</strong>
          <span>
            {ar ? 'موقّع إلكترونياً' : 'Electronically signed'}
            {' · '}
            <bdi dir="ltr">{sign.serial}</bdi>
          </span>
        </div>
        <div className="owner-cancel-panel__actions">
          <button
            type="button"
            className="button button--quiet button--tiny"
            aria-expanded={showText}
            onClick={() => setShowText((value) => !value)}
          >
            {showText ? (ar ? 'إخفاء النص' : 'Hide the text') : ar ? 'إظهار النص' : 'Show the text'}
          </button>
          <a
            className="button button--secondary button--tiny"
            href={letterHref}
            target="_blank"
            rel="noreferrer"
          >
            {ar ? 'فتح المستند' : 'Open the document'}
          </a>
        </div>
      </header>
      <dl>
        <div>
          <dt>{ar ? 'المستأجر' : 'Tenant'}</dt>
          <dd>{leaseCancelPartyLine(sign, ar)}</dd>
        </div>
        <div>
          <dt>{ar ? 'تاريخ الإخلاء' : 'Move-out date'}</dt>
          <dd>
            <bdi dir="ltr">{sign.moveOutOn}</bdi>
          </dd>
        </div>
        {sign.utilities.length ? (
          <div>
            <dt>{ar ? 'حسابات الخدمات' : 'Service accounts'}</dt>
            <dd>
              {sign.utilities
                .map((item) => `${ar ? item.serviceAr : item.serviceEn} ${item.accountNumber}`)
                .join(ar ? '، ' : ', ')}
            </dd>
          </div>
        ) : null}
      </dl>
      {request.photoCount ? (
        <div className="owner-cancel-panel__photos">
          {Array.from({ length: Math.min(request.photoCount, 3) }, (_, index) => {
            const href = `/api/tenant/requests/${encodeURIComponent(request.id)}/photos/${index}`;
            return (
              <a key={index} href={href} target="_blank" rel="noreferrer">
                <img src={href} alt={labels[index] ?? ''} />
                <span>{labels[index]}</span>
              </a>
            );
          })}
        </div>
      ) : null}
      {showText ? (
        <LeaseCancelLetter
          request={request}
          locale={locale}
          side="owner"
          tenantName={request.tenantName}
          propertyLabel={propertyLabel}
        />
      ) : (
        <p className="muted">
          {ar
            ? 'النص الكامل مخفي. أظهره هنا أو افتحه كمستند في نافذة جديدة.'
            : 'The full text is hidden. Show it here or open it as a document in a new window.'}
        </p>
      )}
    </section>
  );
}
