'use client';

import { useState } from 'react';
import { downloadUtilityExport } from '@/lib/property-utilities-download';

export function PropertyUtilitiesPrintActions({
  locale,
  query,
}: {
  locale: 'ar' | 'en';
  query: string;
}) {
  const ar = locale === 'ar';
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(format: 'xlsx' | 'pdf') {
    setBusy(format);
    setError(null);
    try {
      await downloadUtilityExport(query, format, locale);
    } catch {
      setError(ar ? 'تعذّر تنزيل الملف.' : 'The file could not be downloaded.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="pu-actions pu-print-actions">
      <button type="button" className="pu-btn pu-btn--primary" onClick={() => window.print()}>
        {ar ? 'طباعة' : 'Print'}
      </button>
      <button type="button" className="pu-btn" disabled={busy !== null} onClick={() => void download('xlsx')}>
        {busy === 'xlsx' ? (ar ? 'جارٍ التنزيل…' : 'Downloading…') : ar ? 'تنزيل Excel' : 'Download Excel'}
      </button>
      <button type="button" className="pu-btn" disabled={busy !== null} onClick={() => void download('pdf')}>
        {busy === 'pdf' ? (ar ? 'جارٍ التنزيل…' : 'Downloading…') : ar ? 'تنزيل PDF' : 'Download PDF'}
      </button>
      {error ? <span className="pu-muted">{error}</span> : null}
    </div>
  );
}
