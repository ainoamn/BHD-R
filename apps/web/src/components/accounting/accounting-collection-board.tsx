'use client';

import { useMemo, useState } from 'react';
import { browserNextMutation } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { ledgerStatusLabel, type LedgerLineStatus } from '@/lib/tenant-ledger';

type Row = {
  id: string;
  chequeNumber: string;
  amountMinor: string;
  paidMinor?: string;
  currency: string;
  dueOn: string;
  reviewStatus: string;
  lineStatus?: string;
  tenantName: string | null;
  propertyName: string | null;
  unitCode: string | null;
};

type WindowStat = { amountMinor: string; count: number };

export type CollectionOutlook = {
  cheques: Row[];
  summary: {
    currency: string;
    windows: {
      today: WindowStat;
      week: WindowStat;
      month: WindowStat;
      year: WindowStat;
    };
  };
};

type Horizon = 'today' | 'week' | 'month' | 'year';

function plusDays(iso: string, days: number): string {
  const date = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function openRow(row: Row): boolean {
  return (
    row.lineStatus !== 'paid' &&
    row.reviewStatus !== 'cleared' &&
    row.reviewStatus !== 'cancelled' &&
    row.reviewStatus !== 'rejected'
  );
}

function sharePercent(part: string | undefined, whole: string | undefined): number {
  try {
    const piece = BigInt(part || '0');
    const total = BigInt(whole || '0');
    if (total <= 0n) return piece > 0n ? 100 : 0;
    return Math.max(0, Math.min(100, Number((piece * 100n) / total)));
  } catch {
    return 0;
  }
}

function CollectionRing({
  valueLabel,
  label,
  percent,
  tone = 'teal',
  size = 'lg',
}: {
  valueLabel: string;
  label: string;
  percent: number;
  tone?: 'teal' | 'forest' | 'gold' | 'navy';
  size?: 'lg' | 'md';
}) {
  const pct = Math.max(0, Math.min(100, percent));
  return (
    <div
      className={`obd-ring obd-ring--${size} obd-ring--${tone}`}
      style={{
        background: `conic-gradient(var(--obd-ring-fill, #0d7a6d) ${pct}%, var(--obd-ring-track, rgb(12 31 27 / 0.08)) 0)`,
      }}
      aria-label={`${label}: ${valueLabel}`}
    >
      <div className="obd-ring__core">
        <strong>{valueLabel}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

/** Clickable collection totals for today, 7 days, this month, and this year. */
export function AccountingCollectionBoard({
  locale,
  outlook,
  canManage,
  onChanged,
}: {
  locale: 'ar' | 'en';
  outlook: CollectionOutlook | null;
  canManage: boolean;
  onChanged: () => void;
}) {
  const ar = locale === 'ar';
  const [horizon, setHorizon] = useState<Horizon | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const currency = outlook?.summary.currency || 'OMR';
  const windows = outlook?.summary.windows;
  const active = horizon ?? 'month';

  const rows = useMemo(() => {
    if (!horizon || !outlook) return [];
    const weekEnd = plusDays(today, 7);
    const monthStart = `${today.slice(0, 7)}-01`;
    const last = new Date(
      Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0),
    ).getUTCDate();
    const monthEnd = `${today.slice(0, 7)}-${String(last).padStart(2, '0')}`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const yearEnd = `${today.slice(0, 4)}-12-31`;
    return outlook.cheques.filter((row) => {
      if (!openRow(row)) return false;
      if (horizon === 'today') return row.dueOn === today;
      if (horizon === 'week') return row.dueOn >= today && row.dueOn <= weekEnd;
      if (horizon === 'month') return row.dueOn >= monthStart && row.dueOn <= monthEnd;
      return row.dueOn >= yearStart && row.dueOn <= yearEnd;
    });
  }, [horizon, outlook, today]);

  const cards: Array<{
    id: Horizon;
    label: string;
    tone: 'forest' | 'gold' | 'navy' | 'teal';
    stat?: WindowStat | undefined;
  }> = [
    { id: 'today', label: ar ? 'تحصيل اليوم' : 'Due today', tone: 'forest', stat: windows?.today },
    { id: 'week', label: ar ? 'خلال ٧ أيام' : 'Next 7 days', tone: 'gold', stat: windows?.week },
    { id: 'month', label: ar ? 'هذا الشهر' : 'This month', tone: 'navy', stat: windows?.month },
    { id: 'year', label: ar ? 'هذا العام' : 'This year', tone: 'teal', stat: windows?.year },
  ];
  const activeCard = cards.find((card) => card.id === active) ?? cards[2]!;
  const yearAmount = windows?.year.amountMinor ?? '0';
  const toggleHorizon = (id: Horizon) => {
    setHorizon((current) => (current === id ? null : id));
  };

  return (
    <section
      className="obd-panel obd-panel--insights accounting-collect"
      aria-label={ar ? 'التحصيل المتوقع' : 'Expected collections'}
    >
      <div className="obd-panel__head">
        <div>
          <h2>{ar ? 'مؤشرات التحصيل' : 'Collection insights'}</h2>
          <p>
            {ar
              ? 'اضغط أي فترة لعرض الأقساط والشيكات، ثم أكّد الاستلام بعد القبض.'
              : 'Tap a period to see installments, then confirm receipt after collection.'}
          </p>
        </div>
      </div>
      <div className="obd-insights">
        <div className="obd-insights__hero">
          <CollectionRing
            valueLabel={`${sharePercent(activeCard.stat?.amountMinor, yearAmount)}%`}
            label={activeCard.label}
            percent={sharePercent(activeCard.stat?.amountMinor, yearAmount)}
          />
          <ul className="obd-insights__legend">
            {cards.map((card) => (
              <li key={card.id}>
                <button
                  type="button"
                  className={`obd-insights__legend-link accounting-collect__legend${horizon === card.id ? ' is-on' : ''}`}
                  aria-pressed={horizon === card.id}
                  onClick={() => toggleHorizon(card.id)}
                >
                  <i className={`obd-dot obd-dot--${card.tone}`} aria-hidden="true" />
                  <span>
                    {card.label}
                    <small>
                      {ar ? `${card.stat?.count ?? 0} بند` : `${card.stat?.count ?? 0} items`}
                    </small>
                  </span>
                  <strong>{formatMoney(card.stat?.amountMinor ?? '0', currency, locale)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="obd-rings" aria-label={ar ? 'فترات التحصيل' : 'Collection windows'}>
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              className={`obd-ring-link accounting-collect__ring${horizon === card.id ? ' is-on' : ''}`}
              aria-pressed={horizon === card.id}
              onClick={() => toggleHorizon(card.id)}
            >
              <CollectionRing
                valueLabel={String(card.stat?.count ?? 0)}
                label={card.label}
                percent={sharePercent(card.stat?.amountMinor, yearAmount)}
                tone={card.tone}
                size="md"
              />
            </button>
          ))}
        </div>
      </div>
      {horizon ? (
        <div className="accounting-collect__detail">
          {notice ? <p className="accounting-hub__meta">{notice}</p> : null}
          {rows.length === 0 ? (
            <p className="accounting-hub__muted">
              {ar ? 'لا بنود مفتوحة في هذه الفترة.' : 'Nothing open in this window.'}
            </p>
          ) : (
            <ul>
              {rows.map((row) => {
                const uuid = /^[0-9a-f-]{36}$/i.test(row.id);
                return (
                  <li key={row.id}>
                    <div>
                      <strong>
                        <bdi>{row.tenantName || row.chequeNumber}</bdi>
                      </strong>
                      <small>
                        {[row.propertyName, row.unitCode].filter(Boolean).join(' · ') || '—'}
                        {' · '}
                        <bdi>{row.dueOn}</bdi>
                      </small>
                    </div>
                    <span
                      className={`accounting-hub__status accounting-hub__status--${row.lineStatus || row.reviewStatus}`}
                    >
                      {row.lineStatus
                        ? ledgerStatusLabel(row.lineStatus as LedgerLineStatus, ar)
                        : row.reviewStatus}
                    </span>
                    <bdi>{formatMoney(row.amountMinor, row.currency || currency, locale)}</bdi>
                    {canManage && uuid ? (
                      <button
                        type="button"
                        className="accounting-act accounting-act--send"
                        disabled={busyId === row.id}
                        onClick={() => {
                          setBusyId(row.id);
                          setNotice(null);
                          void (async () => {
                            try {
                              await browserNextMutation('/api/owner/accounting/cheques', {
                                method: 'POST',
                                body: JSON.stringify({ confirmId: row.id }),
                              });
                              setNotice(ar ? 'تم تأكيد استلام المبلغ.' : 'Receipt confirmed.');
                              onChanged();
                            } catch {
                              setNotice(ar ? 'تعذر تأكيد الاستلام.' : 'Could not confirm receipt.');
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }}
                      >
                        {ar ? 'تأكيد الاستلام' : 'Confirm receipt'}
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
