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
}: {
  locale: 'ar' | 'en';
  serial: string | null | undefined;
  documentNumber: string;
  onDocumentNumber?: (value: string) => void;
  disabled?: boolean;
}) {
  const ar = locale === 'ar';
  return (
    <div className="accounting-serial-fields accounting-hub__form-grid accounting-hub__form-grid--modal">
      <label>
        {ar ? 'الرقم المتسلسل' : 'Sequential number'}
        <input value={serial || '…'} readOnly dir="ltr" />
      </label>
      <label>
        {ar ? 'الرقم اليدوي' : 'Manual number'}
        {onDocumentNumber ? (
          <input
            value={documentNumber}
            disabled={disabled}
            maxLength={120}
            placeholder={ar ? 'فاتورة أو إيصال' : 'Invoice or receipt'}
            onChange={(event) => onDocumentNumber(event.target.value)}
          />
        ) : (
          <input value={documentNumber || '—'} readOnly />
        )}
      </label>
    </div>
  );
}
