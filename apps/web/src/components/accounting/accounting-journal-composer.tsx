'use client';

import { useMemo, useState } from 'react';
import { AccountingDocFacts } from '@/components/accounting/accounting-document';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { AccountingPropertyUnitFields } from '@/components/accounting/accounting-property-unit-fields';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import { muscatTodayClient } from '@/components/accounting/receipt-voucher-fields';
import type { LedgerAccountType } from '@/lib/accounting-gl';
import { browserNextMutation } from '@/lib/api';

type Account = {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  type: LedgerAccountType;
};

type DraftLine = {
  accountId: string;
  debit: string;
  credit: string;
  memo: string;
};

function toMinor(value: string): string {
  const cleaned = value.trim().replace(/,/g, '');
  if (!cleaned) return '0';
  if (/^\d+$/.test(cleaned)) return (BigInt(cleaned) * 1000n).toString();
  const match = cleaned.match(/^(\d+)(?:\.(\d{1,3}))?$/);
  if (!match) return '0';
  return `${match[1]}${(match[2] ?? '').padEnd(3, '0')}`.replace(/^0+(?=\d)/, '') || '0';
}

function money(minor: string, currency: string, ar: boolean) {
  const n = Number(minor) / 1000;
  return new Intl.NumberFormat(ar ? 'ar-OM' : 'en-OM', {
    style: 'currency',
    currency,
    minimumFractionDigits: 3,
  }).format(n);
}

function accountLabel(account: Account, ar: boolean) {
  return `${ar ? account.nameAr : account.nameEn} · ${account.code}`;
}

function emptyForm() {
  return {
    occurredOn: muscatTodayClient(),
    description: '',
    documentNumber: '',
    post: true,
    propertyId: '',
    unitId: '',
    lines: [
      { accountId: '', debit: '', credit: '', memo: '' },
      { accountId: '', debit: '', credit: '', memo: '' },
    ] as DraftLine[],
  };
}

/** Modal “add journal entry” form — opened by a toolbar button, not always on the page. */
export function AccountingJournalComposerModal({
  open,
  onClose,
  locale,
  accounts,
  canPost,
  busy,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  accounts: Account[];
  canPost: boolean;
  busy: boolean;
  onSaved: (journalId?: string) => void;
}) {
  const ar = locale === 'ar';
  const trust = useAccountingTrustConfirm(locale);
  const [form, setForm] = useState(emptyForm);
  const [localError, setLocalError] = useState<string | null>(null);
  const nextReference = useNextJournalReference(open, form.occurredOn);

  const lineBalance = useMemo(() => {
    let debit = 0n;
    let credit = 0n;
    for (const line of form.lines) {
      debit += BigInt(toMinor(line.debit) || '0');
      credit += BigInt(toMinor(line.credit) || '0');
    }
    return { debit, credit, ok: debit > 0n && debit === credit };
  }, [form.lines]);

  if (!open) return null;

  return (
    <div
      className="accounting-hub__modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="journal-composer-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="accounting-hub__modal-card accounting-hub__modal-card--form accounting-hub__modal-card--journal accounting-doc-modal">
        <header className="accounting-hub__modal-head">
          <div>
            <p className="accounting-doc-kicker">{ar ? 'قيد يومية' : 'Journal voucher'}</p>
            <h2 id="journal-composer-title">{ar ? 'إضافة قيد يومية' : 'Add journal entry'}</h2>
          </div>
          <button type="button" className="button button--quiet" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {trust.gate}
        <form
          className="accounting-hub__form accounting-hub__form--composer accounting-hub__form--modal"
          onSubmit={(event) => {
            event.preventDefault();
            if (!lineBalance.ok) {
              setLocalError(ar ? 'القيد غير متوازن أو بلا مبالغ' : 'Journal is unbalanced');
              return;
            }
            if (!accounts.length) {
              setLocalError(ar ? 'لا حسابات في الدليل' : 'No accounts in the chart');
              return;
            }
            setLocalError(null);
            void (async () => {
              const activeLines = form.lines.filter(
                (line) => line.accountId && (line.debit || line.credit),
              );
              const ok = await trust.ask({
                title: form.post
                  ? ar
                    ? 'تأكيد ترحيل قيد يومية'
                    : 'Confirm posting journal'
                  : ar
                    ? 'تأكيد حفظ مسودة قيد'
                    : 'Confirm saving draft journal',
                rows: [
                  { label: ar ? 'البيان' : 'Narration', value: form.description },
                  { label: ar ? 'الرقم المتسلسل' : 'Sequential number', value: nextReference || '—' },
                  { label: ar ? 'رقم القيد اليدوي' : 'Manual number', value: form.documentNumber || '—' },
                  { label: ar ? 'التاريخ' : 'Date', value: form.occurredOn },
                  {
                    label: ar ? 'المدين' : 'Debit',
                    value: money(lineBalance.debit.toString(), 'OMR', ar),
                  },
                  {
                    label: ar ? 'الدائن' : 'Credit',
                    value: money(lineBalance.credit.toString(), 'OMR', ar),
                  },
                  {
                    label: ar ? 'عدد البنود' : 'Lines',
                    value: String(activeLines.length),
                  },
                  {
                    label: ar ? 'الترحيل' : 'Post',
                    value: form.post ? (ar ? 'فوري' : 'Immediate') : ar ? 'مسودة' : 'Draft',
                  },
                ],
                impact: form.post
                  ? ar
                    ? 'سيُرحَّل القيد إلى الدفتر الرسمي ويظهر في التقارير فوراً.'
                    : 'The entry will post to the official books and appear in reports immediately.'
                  : ar
                    ? 'تُحفظ كمسودة ويمكن ترحيلها لاحقاً.'
                    : 'Saved as a draft and can be posted later.',
                tone: form.post ? 'success' : 'default',
                confirmLabel: form.post
                  ? ar
                    ? 'تأكيد الترحيل'
                    : 'Confirm post'
                  : ar
                    ? 'حفظ المسودة'
                    : 'Save draft',
              });
              if (!ok) return;
              try {
                const created = await browserNextMutation<{ journal?: { id?: string } }>(
                  '/api/owner/accounting/journals',
                  {
                    method: 'POST',
                    body: JSON.stringify({
                      occurredOn: form.occurredOn,
                      description: form.description,
                      post: form.post,
                      ...(form.documentNumber.trim()
                        ? { documentNumber: form.documentNumber.trim() }
                        : {}),
                      lines: activeLines.map((line) => ({
                        accountId: line.accountId,
                        debitMinor: toMinor(line.debit),
                        creditMinor: toMinor(line.credit),
                        currency: 'OMR',
                        memo: line.memo || undefined,
                        ...(form.propertyId ? { propertyId: form.propertyId } : {}),
                        ...(form.unitId ? { unitId: form.unitId } : {}),
                      })),
                    }),
                  },
                );
                setForm(emptyForm());
                onSaved(created.journal?.id);
                onClose();
              } catch {
                setLocalError(ar ? 'تعذر حفظ القيد' : 'Could not save the entry');
              }
            })();
          }}
        >
          <AccountingSerialFields
            locale={locale}
            serial={nextReference}
            documentNumber={form.documentNumber}
            onDocumentNumber={(value) =>
              setForm((current) => ({ ...current, documentNumber: value }))
            }
          />

          <AccountingDocFacts
            items={[
              { label: ar ? 'تاريخ القيد' : 'Entry date', value: form.occurredOn },
              {
                label: ar ? 'الترحيل' : 'Posting',
                value: form.post ? (ar ? 'ترحيل فوري' : 'Post now') : ar ? 'مسودة' : 'Draft',
              },
              {
                label: ar ? 'حالة القيد' : 'Balance',
                value: lineBalance.ok
                  ? ar
                    ? 'متوازن'
                    : 'Balanced'
                  : ar
                    ? 'غير متوازن'
                    : 'Unbalanced',
              },
              {
                label: ar ? 'مبلغ القيد' : 'Voucher amount',
                value: lineBalance.ok ? money(lineBalance.debit.toString(), 'OMR', ar) : '—',
                amount: true,
              },
            ]}
          />

          <section className="accounting-form-section">
            <h3>{ar ? 'رأس القيد' : 'Voucher header'}</h3>
            <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
              <label>
                {ar ? 'التاريخ' : 'Date'}
                <input
                  type="date"
                  value={form.occurredOn}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, occurredOn: event.target.value }))
                  }
                  required
                />
              </label>
              <label>
                {ar ? 'الترحيل فوراً' : 'Post immediately'}
                <select
                  value={form.post ? 'yes' : 'no'}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, post: event.target.value === 'yes' }))
                  }
                  disabled={!canPost}
                >
                  <option value="yes">{ar ? 'نعم' : 'Yes'}</option>
                  <option value="no">{ar ? 'مسودة' : 'Draft'}</option>
                </select>
              </label>
              <label className="accounting-field--wide">
                {ar ? 'البيان' : 'Narration'}
                <input
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, description: event.target.value }))
                  }
                  required
                />
              </label>
            </div>
          </section>

          <section className="accounting-form-section">
            <h3>{ar ? 'الربط بالعقار' : 'Property link'}</h3>
            <AccountingPropertyUnitFields
              locale={locale}
              propertyId={form.propertyId}
              unitId={form.unitId}
              onChange={(next) =>
                setForm((current) => ({
                  ...current,
                  propertyId: next.propertyId,
                  unitId: next.unitId,
                }))
              }
            />
          </section>

          <section className="accounting-receipt-voucher accounting-doc-voucher">
            <div className="accounting-receipt-voucher__toolbar">
              <div>
                <h3>{ar ? 'أسطر القيد' : 'Journal lines'}</h3>
                <p>
                  {ar
                    ? 'كل سطر حساب واحد: مدين أو دائن، والمجموع يجب أن يتوازن.'
                    : 'Each line is one account, debit or credit, and the totals must balance.'}
                </p>
              </div>
              <button
                type="button"
                className="button button--quiet"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    lines: [...current.lines, { accountId: '', debit: '', credit: '', memo: '' }],
                  }))
                }
              >
                {ar ? '＋ سطر' : '+ Line'}
              </button>
            </div>
            <div className="accounting-receipt-voucher__table-wrap">
              <table className="accounting-receipt-voucher__table accounting-journal-table">
                <thead>
                  <tr>
                    <th>{ar ? 'البيان' : 'Narration'}</th>
                    <th>{ar ? 'الحساب' : 'Account'}</th>
                    <th>{ar ? 'مدين' : 'Debit'}</th>
                    <th>{ar ? 'دائن' : 'Credit'}</th>
                    <th>{ar ? 'ملاحظة' : 'Memo'}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {form.lines.map((line, index) => {
                    const account = accounts.find((row) => row.id === line.accountId) ?? null;
                    const narration = line.debit
                      ? ar
                        ? 'من حـ'
                        : 'Dr'
                      : line.credit
                        ? ar
                          ? 'إلى حـ'
                          : 'Cr'
                        : ar
                          ? 'سطر'
                          : 'Line';
                    return (
                      <tr key={index}>
                        <td>{narration}</td>
                        <td>
                          <select
                            value={line.accountId}
                            onChange={(event) =>
                              setForm((current) => {
                                const lines = [...current.lines];
                                lines[index] = { ...lines[index]!, accountId: event.target.value };
                                return { ...current, lines };
                              })
                            }
                            required
                            aria-label={ar ? 'الحساب' : 'Account'}
                          >
                            <option value="">{ar ? 'اختر الحساب…' : 'Pick account…'}</option>
                            {accounts.map((item) => (
                              <option key={item.id} value={item.id}>
                                {accountLabel(item, ar)}
                              </option>
                            ))}
                          </select>
                          {account ? <small>{ar ? account.nameAr : account.nameEn}</small> : null}
                        </td>
                        <td>
                          <input
                            className="accounting-hub__line-debit"
                            inputMode="decimal"
                            placeholder="0.000"
                            value={line.debit}
                            aria-label={ar ? 'مدين' : 'Debit'}
                            onChange={(event) =>
                              setForm((current) => {
                                const lines = [...current.lines];
                                lines[index] = {
                                  ...lines[index]!,
                                  debit: event.target.value,
                                  credit: event.target.value ? '' : lines[index]!.credit,
                                };
                                return { ...current, lines };
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="accounting-hub__line-credit"
                            inputMode="decimal"
                            placeholder="0.000"
                            value={line.credit}
                            aria-label={ar ? 'دائن' : 'Credit'}
                            onChange={(event) =>
                              setForm((current) => {
                                const lines = [...current.lines];
                                lines[index] = {
                                  ...lines[index]!,
                                  credit: event.target.value,
                                  debit: event.target.value ? '' : lines[index]!.debit,
                                };
                                return { ...current, lines };
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            placeholder={ar ? 'ملاحظة' : 'Memo'}
                            value={line.memo}
                            aria-label={ar ? 'ملاحظة' : 'Memo'}
                            onChange={(event) =>
                              setForm((current) => {
                                const lines = [...current.lines];
                                lines[index] = { ...lines[index]!, memo: event.target.value };
                                return { ...current, lines };
                              })
                            }
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button--quiet button--sm"
                            onClick={() =>
                              setForm((current) => ({
                                ...current,
                                lines: current.lines.filter((_, i) => i !== index),
                              }))
                            }
                            disabled={form.lines.length <= 2}
                            aria-label={ar ? 'حذف السطر' : 'Remove line'}
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>{ar ? 'المجموع' : 'Total'}</td>
                    <td className="num">{money(lineBalance.debit.toString(), 'OMR', ar)}</td>
                    <td className="num">{money(lineBalance.credit.toString(), 'OMR', ar)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
            {lineBalance.ok ? (
              <p className="accounting-receipt-voucher__balanced">
                {ar ? 'القيد متوازن: المدين يساوي الدائن.' : 'Balanced: debit equals credit.'}
              </p>
            ) : (
              <p className="accounting-receipt-voucher__empty">
                {ar
                  ? `القيد غير متوازن — مدين ${money(lineBalance.debit.toString(), 'OMR', ar)} · دائن ${money(lineBalance.credit.toString(), 'OMR', ar)}`
                  : `Unbalanced — debit ${money(lineBalance.debit.toString(), 'OMR', ar)} · credit ${money(lineBalance.credit.toString(), 'OMR', ar)}`}
              </p>
            )}
          </section>

          <div className="accounting-hub__actions">
            <button type="button" className="button button--quiet" onClick={onClose}>
              {ar ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              className="button button--primary"
              type="submit"
              disabled={busy || !accounts.length || !lineBalance.ok}
            >
              {ar ? 'حفظ القيد' : 'Save entry'}
            </button>
          </div>
          {localError ? <p className="accounting-hub__error">{localError}</p> : null}
        </form>
      </div>
    </div>
  );
}
