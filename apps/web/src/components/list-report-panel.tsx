'use client';

import { useEffect, useMemo, useState } from 'react';
import { ModalPortal } from '@/components/modal-portal';
import { browserNextDownload } from '@/lib/api';
import {
  isListReportStatusHeader,
  listReportCleanCell,
  listReportKeepHeader,
  listReportKeepTogether,
  listReportKpis,
  listReportPrintHtml,
  listReportSheet,
  listReportTone,
} from '@/lib/list-report';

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

async function loadLetterhead(): Promise<{ printedBy: string; issuedAt: string }> {
  const issuedAt = new Date().toISOString();
  try {
    const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
    const response = await fetch('/api/owner/lists/report', {
      method: 'GET',
      credentials: 'same-origin',
      headers: tabBoundAuthHeaders({ accept: 'application/json' }),
      cache: 'no-store',
    });
    if (!response.ok) return { printedBy: '', issuedAt };
    const payload = (await response.json()) as { printedBy?: string | null; issuedAt?: string };
    return {
      printedBy: payload.printedBy?.trim() || '',
      issuedAt: payload.issuedAt || issuedAt,
    };
  } catch {
    return { printedBy: '', issuedAt };
  }
}

export function ListReportPanel({
  locale,
  title,
  subtitle,
  columns,
  rows,
  onClose,
}: {
  locale: 'ar' | 'en';
  title: string;
  subtitle: string;
  columns: string[];
  rows: string[][];
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(
    columns.length > 5 ? 'landscape' : 'portrait',
  );
  const [busy, setBusy] = useState<'print' | 'pdf' | 'xlsx' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [printedBy, setPrintedBy] = useState('');
  const [issuedAt, setIssuedAt] = useState(() => new Date().toISOString());
  const kpis = useMemo(() => listReportKpis(locale, columns, rows), [columns, locale, rows]);
  const preview = rows.slice(0, 14);

  useEffect(() => {
    void loadLetterhead().then((meta) => {
      setPrintedBy(meta.printedBy);
      setIssuedAt(meta.issuedAt);
    });
  }, []);

  async function download(format: 'xlsx' | 'pdf') {
    if (!rows.length) return;
    setBusy(format);
    setError(null);
    setDone(null);
    try {
      const sheet = listReportSheet(locale, title, columns, rows);
      const file = await browserNextDownload('/api/owner/lists/report', {
        locale,
        format,
        orientation,
        title,
        subtitle,
        columns: sheet.columns,
        rows: sheet.rows,
      });
      triggerDownload(file.blob, file.filename);
      setDone(
        format === 'pdf'
          ? ar
            ? 'تم تجهيز ملف PDF بالشعار والتاريخ واسم المستخدم.'
            : 'PDF ready with logo, date, and printer name.'
          : ar
            ? 'تم تجهيز ملف Excel بترويسة التقرير.'
            : 'Excel ready with the report letterhead.',
      );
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
    if (!rows.length) return;
    setBusy('print');
    setError(null);
    setDone(null);
    const html = listReportPrintHtml({
      locale,
      title,
      subtitle,
      columns,
      rows,
      issuedAt,
      printedBy,
      kpis,
      orientation,
    });
    const popup = window.open('', '_blank', 'noopener,noreferrer,width=1180,height=860');
    if (!popup) {
      setBusy(null);
      setError(ar ? 'اسمح بالنوافذ المنبثقة للطباعة.' : 'Allow pop-ups to print.');
      return;
    }
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    let printed = false;
    const finish = () => {
      if (printed) return;
      printed = true;
      popup.focus();
      popup.print();
      setBusy(null);
    };
    popup.addEventListener('load', finish);
    window.setTimeout(finish, 400);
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
          aria-labelledby="list-report-title"
        >
          <header className="property-report-panel__head">
            <div className="property-report-panel__brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={108} height={34} />
              <div>
                <span className="ops-kicker">BHD R · {ar ? 'تقرير رسمي' : 'Official report'}</span>
                <h2 id="list-report-title">{title}</h2>
                <p>
                  {ar
                    ? 'اطبع القائمة الحالية أو نزّلها Excel / PDF، مع ترقيم الأسطر وتلوين الحالة.'
                    : 'Print the current list or download Excel / PDF, with numbered rows and colored status.'}
                </p>
              </div>
            </div>
            <button type="button" className="button button--quiet" disabled={Boolean(busy)} onClick={onClose}>
              {ar ? 'إغلاق' : 'Close'}
            </button>
          </header>

          <div className="property-report-panel__layout">
            <aside className="property-report-panel__setup">
              <p className="property-report-panel__step">{ar ? '1 · شكل الصفحة' : '1 · Page layout'}</p>
              <div className="property-report-panel__orient" role="radiogroup" aria-label={ar ? 'اتجاه الصفحة' : 'Page orientation'}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={orientation === 'landscape'}
                  className={orientation === 'landscape' ? 'is-active' : undefined}
                  onClick={() => setOrientation('landscape')}
                >
                  {ar ? 'عرضي' : 'Landscape'}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={orientation === 'portrait'}
                  className={orientation === 'portrait' ? 'is-active' : undefined}
                  onClick={() => setOrientation('portrait')}
                >
                  {ar ? 'طولي' : 'Portrait'}
                </button>
              </div>
              <p className="muted">
                {ar
                  ? `${rows.length} سجل من العرض الحالي بعد التصفية.`
                  : `${rows.length} rows from the current filtered view.`}
              </p>
            </aside>
            <div className="property-report-panel__stage">
              <p className="property-report-panel__step">{ar ? '2 · معاينة التقرير' : '2 · Report preview'}</p>
              <article className="property-report-letterhead">
                <div className="property-report-letterhead__top">
                  <div>
                    <p className="property-report-letterhead__scope">{subtitle}</p>
                    <p className="property-report-letterhead__note">
                      {ar ? 'الحالة تظهر بلون مميز: المتاح أخضر، الساري أزرق، والمنتهي أحمر.' : 'Status is colored: available green, in force blue, ended red.'}
                    </p>
                  </div>
                </div>
                <div className="property-report-kpis">
                  {kpis.map((item) => (
                    <div key={item.label}>
                      <span>{item.label}</span>
                      <strong className={item.tone === 'rented' ? 'kpi-rented' : item.tone === 'vacant' ? 'kpi-vacant' : undefined}>
                        {item.value}
                      </strong>
                    </div>
                  ))}
                </div>
              </article>
              <div className="property-report-panel__preview">
                <table style={{ minWidth: `${Math.max(42, (columns.length + 1) * 7.2)}rem` }}>
                  <thead>
                    <tr>
                      <th>{ar ? 'م' : '#'}</th>
                      {columns.map((column) => (
                        <th key={column}>{column}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.length ? (
                      preview.map((row, index) => (
                        <tr key={`${index}-${row[0] ?? ''}`} className={`${index % 2 === 0 ? 'is-light' : 'is-dark'}`}>
                          <td className="is-num">{index + 1}</td>
                          {row.map((cell, column) => {
                            const value = listReportCleanCell(cell) || cell;
                            const tone = isListReportStatusHeader(columns[column] ?? '') ? listReportTone(value) : null;
                            const keep = listReportKeepHeader(columns[column] ?? '') || listReportKeepTogether(value);
                            const cls = [tone ? `tone-${tone}` : '', keep ? 'is-keep' : ''].filter(Boolean).join(' ');
                            return (
                              <td key={`${index}-${column}`} className={cls || undefined}>
                                {value}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={columns.length + 1}>{ar ? 'لا توجد نتائج لهذا النطاق.' : 'No rows for this scope.'}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {rows.length > 14 ? (
                  <p className="muted">
                    {ar
                      ? `المعاينة تعرض 14 سطراً من ${rows.length}. الملف الكامل يتضمن كل السجلات.`
                      : `Preview shows 14 of ${rows.length} rows. The file includes every record.`}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {error ? (
            <p className="notice notice--error" role="alert">
              {error}
            </p>
          ) : null}
          {done ? (
            <p className="notice notice--success" role="status">
              {done}
            </p>
          ) : null}

          <div className="property-report-panel__actions">
            <button
              type="button"
              className="property-report-action property-report-action--primary"
              disabled={!rows.length || Boolean(busy)}
              onClick={() => printReport()}
            >
              <strong>{busy === 'print' ? (ar ? 'جارٍ فتح الطباعة…' : 'Opening print…') : ar ? 'طباعة التقرير' : 'Print report'}</strong>
              <span>{ar ? 'نسخة ورقية بالشعار والتاريخ' : 'Paper copy with logo and date'}</span>
            </button>
            <button
              type="button"
              className="property-report-action"
              disabled={!rows.length || Boolean(busy)}
              onClick={() => void download('pdf')}
            >
              <strong>{busy === 'pdf' ? (ar ? 'جارٍ تجهيز PDF…' : 'Preparing PDF…') : ar ? 'تنزيل PDF' : 'Download PDF'}</strong>
              <span>{ar ? 'ملف رسمي للأرشفة والمشاركة' : 'Official file to archive or share'}</span>
            </button>
            <button
              type="button"
              className="property-report-action"
              disabled={!rows.length || Boolean(busy)}
              onClick={() => void download('xlsx')}
            >
              <strong>{busy === 'xlsx' ? (ar ? 'جارٍ تجهيز Excel…' : 'Preparing Excel…') : ar ? 'تنزيل Excel' : 'Download Excel'}</strong>
              <span>{ar ? 'جدول كامل للتعديل والفرز' : 'Full sheet to edit and sort'}</span>
            </button>
          </div>
        </section>
      </div>
    </ModalPortal>
  );
}

export function ListReportButton({
  locale,
  title,
  subtitle,
  columns,
  rows,
  disabled,
  className = 'button button--quiet button--sm',
}: {
  locale: 'ar' | 'en';
  title: string;
  subtitle?: string;
  columns: string[];
  rows: string[][];
  disabled?: boolean;
  className?: string;
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled || !rows.length}
        onClick={() => setOpen(true)}
      >
        {ar ? 'تقرير / طباعة' : 'Report / print'}
      </button>
      {open ? (
        <ListReportPanel
          locale={locale}
          title={title}
          subtitle={subtitle || (ar ? 'القائمة الحالية بعد التصفية' : 'Current filtered list')}
          columns={columns}
          rows={rows}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}
