'use client';

import { useMemo, useState } from 'react';
import { ModalPortal } from '@/components/modal-portal';
import { browserNextDownload } from '@/lib/api';
import { offeringFilterLabel, type PropertyOfferingFilter } from '@/lib/property-offering-channels';
import { occupancyLabel, type PropertyOpsOccupancy } from '@/lib/property-ops-status';
import {
  buildPropertyReportLines,
  defaultPropertyReportTitle,
  filterPortfolioRows,
  propertyDisplayName,
  propertyOwnerName,
  propertyReportPrintHtml,
  propertyReportSheet,
  uniqueOwners,
  type PropertyReportFilters,
  type PropertyReportScope,
  type PropertyReportSourceRow,
} from '@/lib/property-portfolio-report';

const LIFECYCLE_OPTIONS = [
  { value: 'draft', ar: 'مسودة', en: 'Draft' },
  { value: 'active', ar: 'نشط', en: 'Active' },
  { value: 'inactive', ar: 'متوقف', en: 'Inactive' },
  { value: 'archived', ar: 'مؤرشف', en: 'Archived' },
] as const;

const OCCUPANCY_OPTIONS: PropertyOpsOccupancy[] = [
  'rented',
  'reserved',
  'vacant',
  'contract_ended',
  'sold',
];

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

export function PropertyPortfolioReportPanel({
  locale,
  offering,
  records,
  onClose,
}: {
  locale: string;
  offering: PropertyOfferingFilter;
  records: PropertyReportSourceRow[];
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const loc = ar ? 'ar' : 'en';
  const buildings = useMemo(
    () => records.filter((row) => !row.parentPropertyId && String(row.kind ?? '') !== 'unit'),
    [records],
  );
  const owners = useMemo(() => uniqueOwners(buildings), [buildings]);
  const [scope, setScope] = useState<PropertyReportScope>('all');
  const [propertyId, setPropertyId] = useState(buildings[0] ? String(buildings[0].id ?? '') : '');
  const [ownerName, setOwnerName] = useState(owners[0] ?? '');
  const [lifecycle, setLifecycle] = useState('');
  const [occupancy, setOccupancy] = useState('');
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filters: PropertyReportFilters = {
    scope,
    propertyId,
    ownerName,
    lifecycle,
    occupancy,
  };
  const selected = useMemo(() => filterPortfolioRows(buildings, filters), [buildings, filters]);
  const lines = useMemo(() => buildPropertyReportLines(selected, loc), [selected, loc]);
  const offeringText = offeringFilterLabel(offering, loc);
  const title = defaultPropertyReportTitle(loc, offeringText);
  const subtitle = useMemo(() => {
    if (scope === 'property') {
      const hit = buildings.find((row) => String(row.id ?? '') === propertyId);
      return ar
        ? `مبنى محدد: ${hit ? propertyDisplayName(hit, loc) : '—'}`
        : `Building: ${hit ? propertyDisplayName(hit, loc) : '—'}`;
    }
    if (scope === 'owner') {
      return ar ? `مالك محدد: ${ownerName || '—'}` : `Owner: ${ownerName || '—'}`;
    }
    if (scope === 'status') {
      const life = LIFECYCLE_OPTIONS.find((item) => item.value === lifecycle);
      const occ = occupancy
        ? occupancyLabel(occupancy as PropertyOpsOccupancy, loc)
        : ar
          ? 'كل الأنشطة'
          : 'All activity';
      return ar
        ? `حالة: ${life ? life.ar : 'كل الحالات'} · ${occ}`
        : `Status: ${life ? life.en : 'All statuses'} · ${occ}`;
    }
    return ar ? 'المحفظة كاملة حسب عرض الصفحة الحالي' : 'Full portfolio for the current offering view';
  }, [ar, buildings, lifecycle, loc, occupancy, ownerName, propertyId, scope]);

  async function download(format: 'xlsx' | 'pdf') {
    if (!lines.length) return;
    setBusy(format);
    setError(null);
    try {
      const sheet = propertyReportSheet(lines, loc, title);
      const file = await browserNextDownload('/api/owner/properties/report', {
        locale: loc,
        format,
        orientation: 'landscape',
        title: sheet.title,
        columns: sheet.columns,
        rows: sheet.rows,
      });
      triggerDownload(file.blob, file.filename);
    } catch {
      setError(
        format === 'pdf'
          ? ar
            ? 'تعذّر تنزيل ملف PDF.'
            : 'Could not download the PDF file.'
          : ar
            ? 'تعذّر تنزيل ملف Excel.'
            : 'Could not download the Excel file.',
      );
    } finally {
      setBusy(null);
    }
  }

  function printReport() {
    const html = propertyReportPrintHtml({ locale: loc, title, subtitle, lines });
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=1100,height=800');
    if (!popup) {
      setError(ar ? 'اسمح بالنوافذ المنبثقة للطباعة.' : 'Allow pop-ups to print.');
      return;
    }
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.focus();
    popup.print();
  }

  return (
    <ModalPortal onClose={() => !busy && onClose()}>
      <div
        className="ops-modal"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !busy) onClose();
        }}
      >
        <section
          className="ops-modal__card ops-modal__card--wide property-report-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="property-report-title"
        >
          <header>
            <div>
              <span className="ops-kicker">BHD R · REPORT</span>
              <h2 id="property-report-title">
                {ar ? 'تقارير المحفظة العقارية' : 'Property portfolio reports'}
              </h2>
              <p>
                {ar
                  ? 'اطبع أو حمّل Excel / PDF لتفاصيل المباني وحالتها ونشاطها — كلياً أو لمبنى أو مالك أو حالة.'
                  : 'Print or download Excel / PDF for building details, status and activity — all, one building, one owner, or one status.'}
              </p>
            </div>
            <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={onClose}>
              {ar ? 'إغلاق' : 'Close'}
            </button>
          </header>

          <div className="property-report-panel__scopes" role="radiogroup" aria-label={ar ? 'نطاق التقرير' : 'Report scope'}>
            {(
              [
                ['all', ar ? 'التقرير الكلي' : 'Full report'],
                ['property', ar ? 'مبنى معين' : 'One building'],
                ['owner', ar ? 'مالك معين' : 'One owner'],
                ['status', ar ? 'حالة معينة' : 'One status'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={scope === value ? 'is-active' : undefined}>
                <input
                  type="radio"
                  name="property-report-scope"
                  checked={scope === value}
                  onChange={() => setScope(value)}
                />
                {label}
              </label>
            ))}
          </div>

          <div className="property-report-panel__filters">
            {scope === 'property' ? (
              <label>
                {ar ? 'المبنى' : 'Building'}
                <select value={propertyId} onChange={(event) => setPropertyId(event.target.value)}>
                  {buildings.map((row) => (
                    <option key={String(row.id)} value={String(row.id)}>
                      {propertyDisplayName(row, loc)}
                      {propertyOwnerName(row) !== '—' ? ` · ${propertyOwnerName(row)}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {scope === 'owner' ? (
              <label>
                {ar ? 'المالك' : 'Owner'}
                <select value={ownerName} onChange={(event) => setOwnerName(event.target.value)}>
                  {owners.length ? (
                    owners.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))
                  ) : (
                    <option value="">{ar ? 'لا يوجد ملاك في القائمة' : 'No owners in this list'}</option>
                  )}
                </select>
              </label>
            ) : null}
            {scope === 'status' ? (
              <>
                <label>
                  {ar ? 'حالة العقار' : 'Property status'}
                  <select value={lifecycle} onChange={(event) => setLifecycle(event.target.value)}>
                    <option value="">{ar ? 'كل الحالات' : 'All statuses'}</option>
                    {LIFECYCLE_OPTIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {ar ? item.ar : item.en}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {ar ? 'النشاط' : 'Activity'}
                  <select value={occupancy} onChange={(event) => setOccupancy(event.target.value)}>
                    <option value="">{ar ? 'كل الأنشطة' : 'All activity'}</option>
                    {OCCUPANCY_OPTIONS.map((code) => (
                      <option key={code} value={code}>
                        {occupancyLabel(code, loc)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}
          </div>

          <p className="property-report-panel__meta">
            {subtitle} · {selected.length} {ar ? 'مبنى' : 'buildings'} · {lines.length}{' '}
            {ar ? 'سطراً مع الوحدات' : 'rows including units'}
          </p>

          <div className="property-report-panel__preview">
            <table>
              <thead>
                <tr>
                  <th>{ar ? 'المبنى / الوحدة' : 'Building / unit'}</th>
                  <th>{ar ? 'المالك' : 'Owner'}</th>
                  <th>{ar ? 'الحالة' : 'Status'}</th>
                  <th>{ar ? 'النشاط' : 'Activity'}</th>
                </tr>
              </thead>
              <tbody>
                {lines.length ? (
                  lines.slice(0, 12).map((line, index) => (
                    <tr key={`${line.serial}-${index}`} className={line.level === 'unit' ? 'is-unit' : undefined}>
                      <td>
                        {line.level === 'unit' ? '↳ ' : ''}
                        {line.name}
                      </td>
                      <td>{line.owner}</td>
                      <td>{line.status}</td>
                      <td>{line.activity}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4}>{ar ? 'لا توجد نتائج لهذا النطاق.' : 'No rows for this scope.'}</td>
                  </tr>
                )}
              </tbody>
            </table>
            {lines.length > 12 ? (
              <p className="muted">
                {ar ? `تُعرض أول 12 سطراً من ${lines.length}.` : `Showing first 12 of ${lines.length} rows.`}
              </p>
            ) : null}
          </div>

          {error ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="form-actions">
            <button
              type="button"
              className="button button--primary"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => printReport()}
            >
              {ar ? 'طباعة التقرير' : 'Print report'}
            </button>
            <button
              type="button"
              className="button button--quiet"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => void download('xlsx')}
            >
              {busy === 'xlsx' ? (ar ? 'جارٍ التجهيز…' : 'Preparing…') : ar ? 'تنزيل Excel' : 'Download Excel'}
            </button>
            <button
              type="button"
              className="button button--quiet"
              disabled={!lines.length || Boolean(busy)}
              onClick={() => void download('pdf')}
            >
              {busy === 'pdf' ? (ar ? 'جارٍ التجهيز…' : 'Preparing…') : ar ? 'تنزيل PDF' : 'Download PDF'}
            </button>
          </div>
        </section>
      </div>
    </ModalPortal>
  );
}
