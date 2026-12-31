'use client';

import { useEffect, useState } from 'react';
import { BRAND_LOGO, DocLetterhead, contractSerif } from '@/components/contract-doc-parts';
import type { TermsLetterhead } from '@/lib/booking-terms';
import {
  leaseCancelIdentityLabels,
  leaseCancelUndertaking,
  type LeaseCancelSign,
} from '@/lib/lease-cancel-undertaking';
import type { TenantRequest } from '@/lib/tenant-requests-shared';

function stamp(iso: string, ar: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function LeaseCancelLetter({
  request,
  locale,
  side,
  tenantName,
  propertyLabel,
  previewSign,
}: {
  request?: TenantRequest;
  locale: 'ar' | 'en';
  side: 'tenant' | 'owner';
  tenantName?: string | null;
  propertyLabel?: string | null;
  previewSign?: { moveOutOn: string };
}) {
  const ar = locale === 'ar';
  const [letterhead, setLetterhead] = useState<TermsLetterhead | null>(null);
  const sign: LeaseCancelSign | null = request?.cancelSign ?? null;
  const moveOutOn = sign?.moveOutOn || request?.proposedDate || previewSign?.moveOutOn || '';
  const name = sign?.tenantName || tenantName || null;
  const unit =
    propertyLabel ||
    (ar ? request?.unitAr || request?.unitEn : request?.unitEn || request?.unitAr) ||
    request?.unitCode ||
    null;
  const copy = leaseCancelUndertaking({
    ar,
    tenantName: name,
    propertyLabel: unit,
    moveOutOn: moveOutOn || (ar ? 'التاريخ المحدد' : 'the stated date'),
  });
  const photos = request?.photoCount ?? 0;
  const labels = leaseCancelIdentityLabels(ar);

  useEffect(() => {
    const href =
      side === 'owner'
        ? '/api/owner/tenant-requests/letterhead'
        : '/api/tenant/requests/letterhead';
    let active = true;
    void fetch(href, { credentials: 'same-origin', cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { letterhead?: TermsLetterhead | null } | null) => {
        if (active && body?.letterhead) setLetterhead(body.letterhead);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [side]);

  return (
    <article className={`contract-doc lease-cancel-letter ${contractSerif.variable}`} dir={ar ? 'rtl' : 'ltr'}>
      <DocLetterhead letterhead={letterhead} fallbackName="BHD R" />
      <header className="lease-cancel-letter__head">
        <h1>{copy.title}</h1>
        <p>{copy.subtitle}</p>
        <dl>
          <div>
            <dt>{ar ? 'رقم الطلب' : 'Request no.'}</dt>
            <dd>
              <bdi dir="ltr">{request?.reference ?? (ar ? 'يُصدر عند الإرسال' : 'Issued on sending')}</bdi>
            </dd>
          </div>
          <div>
            <dt>{ar ? 'التاريخ' : 'Date'}</dt>
            <dd>{sign ? stamp(sign.signedAt, ar) : ar ? 'عند التوقيع' : 'On signing'}</dd>
          </div>
          <div>
            <dt>{ar ? 'الحالة' : 'Status'}</dt>
            <dd>
              {sign
                ? ar
                  ? 'موقّع إلكترونياً من المستأجر'
                  : 'Electronically signed by the tenant'
                : ar
                  ? 'بانتظار التوقيع الإلكتروني'
                  : 'Awaiting electronic signature'}
            </dd>
          </div>
        </dl>
      </header>
      {sign ? (
        <div className="contract-doc__seal contract-doc__seal--signed contract-doc__seal--serial">
          <small>{ar ? 'توقيع إلكتروني' : 'E-SIGNED'}</small>
          <bdi dir="ltr">{sign.serial}</bdi>
        </div>
      ) : null}
      <div className="lease-cancel-letter__body">
        {copy.paragraphs.map((paragraph) => (
          <p key={paragraph.slice(0, 24)}>{paragraph}</p>
        ))}
      </div>
      {photos ? (
        <section className="lease-cancel-letter__photos">
          <h2>{ar ? 'مرفقات إثبات الهوية' : 'Identity attachments'}</h2>
          <div>
            {Array.from({ length: Math.min(photos, 3) }, (_, index) => {
              const href = `/api/tenant/requests/${encodeURIComponent(request!.id)}/photos/${index}`;
              return (
                <a key={index} href={href} target="_blank" rel="noreferrer">
                  <img src={href} alt={labels[index] ?? ''} />
                  <span>{labels[index]}</span>
                </a>
              );
            })}
          </div>
        </section>
      ) : null}
      <footer className="lease-cancel-letter__sign">
        <div>
          <strong>{ar ? 'المستأجر' : 'Tenant'}</strong>
          <span>{name || '—'}</span>
          {sign ? (
            <>
              <span>
                {ar ? 'وُقّع إلكترونياً في' : 'Electronically signed on'} {stamp(sign.signedAt, ar)}
              </span>
              <span className="lease-cancel-letter__serial">
                {ar ? 'رقم التوقيع' : 'Signature no.'} <bdi dir="ltr">{sign.serial}</bdi>
              </span>
            </>
          ) : (
            <span>{ar ? 'لم يُوقَّع بعد' : 'Not signed yet'}</span>
          )}
        </div>
        <img src={letterhead?.logoDataUrl || BRAND_LOGO} alt="" />
      </footer>
    </article>
  );
}
