'use client';

import { useEffect, useState } from 'react';

export function useNextJournalReference(active: boolean, occurredOn: string) {
  const [reference, setReference] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !/^\d{4}-\d{2}-\d{2}$/.test(occurredOn)) {
      setReference(null);
      return;
    }
    let cancelled = false;
    void fetch(`/api/owner/accounting/journal-sequence?occurredOn=${encodeURIComponent(occurredOn)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return null;
        const payload = (await response.json()) as { reference?: string };
        return payload.reference ?? null;
      })
      .then((value) => {
        if (!cancelled) setReference(value);
      })
      .catch(() => {
        if (!cancelled) setReference(null);
      });
    return () => {
      cancelled = true;
    };
  }, [active, occurredOn]);

  return reference;
}

export function AccountingSerialFields({
  locale,
  serial,
  documentNumber,
  onDocumentNumber,
  disabled,
  serialHint,
}: {
  locale: 'ar' | 'en';
  serial: string | null | undefined;
  documentNumber: string;
  onDocumentNumber?: (value: string) => void;
  disabled?: boolean;
  serialHint?: string;
}) {
  const ar = locale === 'ar';
  return (
    <section className="accounting-form-section accounting-serial-fields">
      <h3>{ar ? 'أرقام المعاملة' : 'Transaction numbers'}</h3>
      <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
        <label>
          {ar ? 'الرقم المتسلسل' : 'Sequential number'}
          <input value={serial || (ar ? 'يُصدر عند الحفظ' : 'Issued on save')} readOnly dir="ltr" />
        </label>
        <label>
          {ar ? 'رقم القيد اليدوي' : 'Manual document number'}
          {onDocumentNumber ? (
            <input
              value={documentNumber}
              disabled={disabled}
              maxLength={120}
              placeholder={ar ? 'فاتورة أو عرض أو إيصال' : 'Invoice, quote, or receipt'}
              onChange={(event) => onDocumentNumber(event.target.value)}
            />
          ) : (
            <input value={documentNumber || '—'} readOnly />
          )}
        </label>
      </div>
      <p className="accounting-doc-note">
        {serialHint ||
          (ar
            ? 'الرقم المتسلسل يصدره النظام لكل قيد. الرقم اليدوي لرقم الفاتورة أو العرض أو الإيصال أو أي مستند خارجي.'
            : 'The system issues the sequential number for every journal. The manual number is an invoice, quote, receipt, or other external document.')}
      </p>
    </section>
  );
}
