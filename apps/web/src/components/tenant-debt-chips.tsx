'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import { periodLabel } from '@/lib/property-utilities-shared';
import {
  debtChipLabel,
  utilityReportHref,
  type DebtWarningItem,
  type DebtWarningLine,
} from '@/lib/tenant-debt-warning';

function lineTitle(line: DebtWarningLine, ar: boolean): string {
  if (line.kind === 'utility' && line.periodYear && line.periodMonth) {
    return periodLabel(line.periodYear, line.periodMonth, ar);
  }
  return line.title;
}

function lineHref(
  item: DebtWarningItem,
  line: DebtWarningLine,
  audience: 'owner' | 'tenant',
): string | null {
  if (audience === 'tenant') {
    if (line.kind === 'utility' || item.category === 'electricity' || item.category === 'water') {
      return '/tenant/utilities';
    }
    return '/tenant/invoices';
  }
  if (line.kind === 'utility') return utilityReportHref(line, item.category);
  if (line.leaseId) return `/owner/tenant-requests?tab=rent&lease=${encodeURIComponent(line.leaseId)}`;
  return item.category === 'rent' ? '/owner/tenant-requests?tab=rent' : null;
}

export function TenantDebtChips({
  items,
  locale,
  audience = 'owner',
}: {
  items: DebtWarningItem[];
  locale: 'ar' | 'en';
  audience?: 'owner' | 'tenant';
}) {
  const ar = locale === 'ar';
  const [open, setOpen] = useState<DebtWarningItem | null>(null);
  if (!items.length) return null;
  const overdue = items.some((item) => item.overdue);

  return (
    <div className="tenant-debt-chips">
      <span className="tenant-debt-chips__lead">
        <span aria-hidden="true">⚠ </span>
        {audience === 'tenant'
          ? overdue
            ? ar
              ? 'يوجد متأخرات عليك'
              : 'You have arrears'
            : ar
              ? 'عليك فواتير غير مسددة'
              : 'You have unpaid invoices'
          : overdue
            ? ar
              ? 'يوجد متأخرات على المستأجر'
              : 'This tenant has arrears'
            : ar
              ? 'فواتير غير مسددة على المستأجر'
              : 'This tenant has unpaid invoices'}
      </span>
      <div className="tenant-debt-chips__list">
        {items.map((item) => (
          <button
            key={`${item.category}:${item.currency}`}
            type="button"
            className="tenant-debt-chip"
            onClick={(event) => {
              event.stopPropagation();
              setOpen(item);
            }}
          >
            {formatMoney(item.amountMinor, item.currency || 'OMR', locale)}
            {' · '}
            {debtChipLabel(item.category, ar)}
          </button>
        ))}
      </div>
      {open ? (
        <TenantDebtDetailDialog
          item={open}
          locale={locale}
          audience={audience}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function TenantDebtDetailDialog({
  item,
  locale,
  audience,
  onClose,
}: {
  item: DebtWarningItem;
  locale: 'ar' | 'en';
  audience: 'owner' | 'tenant';
  onClose: () => void;
}) {
  const ar = locale === 'ar';
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const lines = item.lines?.length
    ? item.lines
    : [
        {
          kind: 'statement' as const,
          title: debtChipLabel(item.category, ar),
          amountMinor: item.amountMinor,
          currency: item.currency,
          dueOn: null,
          overdue: item.overdue,
        },
      ];
  const utility = item.category === 'electricity' || item.category === 'water';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="tenant-debt-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="tenant-debt-dialog__card">
        <header className="tenant-debt-dialog__head">
          <h2 id={titleId}>
            {utility
              ? ar
                ? `تقرير ${debtChipLabel(item.category, true)} والأشهر غير المسددة`
                : `${debtChipLabel(item.category, false)} report and unpaid months`
              : ar
                ? `تفاصيل متأخرات ${debtChipLabel(item.category, true)}`
                : `${debtChipLabel(item.category, false)} arrears details`}
          </h2>
          <button type="button" className="button button--quiet button--tiny" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        <p className="tenant-debt-dialog__total">
          {ar ? 'الإجمالي' : 'Total'}:{' '}
          <strong>{formatMoney(item.amountMinor, item.currency || 'OMR', locale)}</strong>
        </p>
        <ul className="tenant-debt-dialog__lines">
          {lines.map((line, index) => {
            const href = lineHref(item, line, audience);
            return (
              <li key={`${line.title}:${index}`}>
                <div>
                  <strong>{lineTitle(line, ar)}</strong>
                  <small>
                    {line.dueOn
                      ? `${ar ? 'الاستحقاق' : 'Due'} ${line.dueOn}`
                      : line.overdue
                        ? ar
                          ? 'متأخر'
                          : 'Overdue'
                        : ar
                          ? 'غير مسدد'
                          : 'Unpaid'}
                    {line.invoiceNumber ? ` · ${line.invoiceNumber}` : ''}
                  </small>
                </div>
                <b>{formatMoney(line.amountMinor, line.currency || item.currency || 'OMR', locale)}</b>
                {href ? (
                  <Link className="button button--tiny" href={href} prefetch={false}>
                    {utility
                      ? ar
                        ? 'فتح تقرير الشهر'
                        : 'Open month report'
                      : ar
                        ? 'فتح البند'
                        : 'Open item'}
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
