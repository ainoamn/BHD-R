'use client';

export function PropertyUtilitiesPrintActions({
  locale,
  query,
}: {
  locale: 'ar' | 'en';
  query: string;
}) {
  const ar = locale === 'ar';
  const prefix = query ? `${query}&` : '';
  return (
    <div className="pu-actions pu-print-actions">
      <button type="button" className="pu-btn pu-btn--primary" onClick={() => window.print()}>
        {ar ? 'طباعة' : 'Print'}
      </button>
      <a className="pu-btn" href={`/api/owner/property-utilities?${prefix}export=xlsx&lang=${locale}`}>
        {ar ? 'تنزيل Excel' : 'Download Excel'}
      </a>
      <a className="pu-btn" href={`/api/owner/property-utilities?${prefix}export=pdf&lang=${locale}`}>
        {ar ? 'تنزيل PDF' : 'Download PDF'}
      </a>
    </div>
  );
}
