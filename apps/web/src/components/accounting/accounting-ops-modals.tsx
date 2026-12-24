'use client';

import { useState, type ReactNode } from 'react';
import {
  AccountingDocFacts,
  AccountingPostingPreview,
  expensePreviewLines,
  incomePreviewLines,
  omrInputToMinor,
  omrLabel,
  purchasePreviewLines,
  salePreviewLines,
} from '@/components/accounting/accounting-document';
import { AccountingPropertyUnitFields } from '@/components/accounting/accounting-property-unit-fields';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import { muscatTodayClient } from '@/components/accounting/receipt-voucher-fields';
import { browserNextMutation } from '@/lib/api';

function ModalShell({
  open,
  kicker,
  title,
  onClose,
  children,
  tone,
}: {
  open: boolean;
  kicker: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  tone?: 'expense' | 'income' | 'purchase' | 'sale' | 'journal';
}) {
  if (!open) return null;
  return (
    <div
      className="accounting-hub__modal"
      role="dialog"
      aria-modal="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`accounting-hub__modal-card accounting-hub__modal-card--form accounting-doc-modal${tone ? ` accounting-hub__modal-card--${tone}` : ''}`}
      >
        <header className="accounting-hub__modal-head">
          <div>
            <p className="accounting-doc-kicker">{kicker}</p>
            <h2>{title}</h2>
          </div>
          <button type="button" className="button button--quiet" onClick={onClose}>
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

/** Expense / income entry opened from a toolbar button. */
export function AccountingExpenseIncomeModal({
  open,
  onClose,
  locale,
  busy,
  onBusy,
  onDone,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  busy: boolean;
  onBusy: (value: boolean) => void;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const ar = locale === 'ar';
  const trust = useAccountingTrustConfirm(locale);
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [form, setForm] = useState({
    category: ar ? 'تشغيل' : 'Operating',
    description: '',
    notes: '',
    documentNumber: '',
    amount: '',
    issuedOn: muscatTodayClient(),
    method: 'bank',
    propertyId: '',
    unitId: '',
    partyId: '',
    linkTo: 'property' as 'property' | 'tenant' | 'owner',
  });
  const amountMinor = omrInputToMinor(form.amount);
  const nextReference = useNextJournalReference(open, form.issuedOn);
  const preview =
    kind === 'income'
      ? incomePreviewLines({ method: form.method, amountMinor, ar })
      : expensePreviewLines({ category: form.category, amountMinor, ar });

  return (
    <ModalShell
      open={open}
      kicker={kind === 'income' ? (ar ? 'سند قبض' : 'Receipt voucher') : ar ? 'سند صرف' : 'Payment voucher'}
      title={ar ? 'إضافة صرف أو دخل' : 'Add expense or income'}
      onClose={onClose}
      tone={kind}
    >
      {trust.gate}
      <form
        className="accounting-hub__form accounting-hub__form--modal"
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
            if (!/^[1-9]\d*$/.test(amountMinor)) {
              onError(ar ? 'أدخل مبلغاً صحيحاً بالريال' : 'Enter a valid amount in OMR');
              return;
            }
            const ok = await trust.ask({
              title:
                kind === 'income'
                  ? ar
                    ? 'تأكيد تسجيل دخل'
                    : 'Confirm income entry'
                  : ar
                    ? 'تأكيد تسجيل مصروف'
                    : 'Confirm expense entry',
              rows: [
                {
                  label: ar ? 'النوع' : 'Type',
                  value: kind === 'income' ? (ar ? 'دخل' : 'Income') : ar ? 'مصروف' : 'Expense',
                },
                { label: ar ? 'البيان' : 'Narration', value: form.description },
                { label: ar ? 'الرقم المتسلسل' : 'Sequential number', value: nextReference || '—' },
                { label: ar ? 'رقم القيد اليدوي' : 'Manual number', value: form.documentNumber || '—' },
                { label: ar ? 'المبلغ' : 'Amount', value: omrLabel(amountMinor, ar) },
                { label: ar ? 'التاريخ' : 'Date', value: form.issuedOn },
                ...(kind === 'expense'
                  ? [{ label: ar ? 'التصنيف' : 'Category', value: form.category }]
                  : [{ label: ar ? 'طريقة القبض' : 'Method', value: form.method }]),
              ],
              impact:
                kind === 'income'
                  ? ar
                    ? 'سيُرحَّل قيد: مدين نقد/بنك · دائن إيراد.'
                    : 'Will post: Dr cash/bank · Cr revenue.'
                  : ar
                    ? 'سيُرحَّل قيد مصروف متوازن: مدين المصروف · دائن البنك.'
                    : 'Will post a balanced expense journal: Dr expense · Cr bank.',
              tone: kind === 'expense' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${form.description.trim()} — ${form.notes.trim()}`.slice(0, 500)
                : form.description;
              if (kind === 'income') {
                await browserNextMutation('/api/owner/accounting/ops', {
                  method: 'POST',
                  body: JSON.stringify({
                    kind: 'income',
                    description: narration,
                    amountMinor,
                    occurredOn: form.issuedOn,
                    method: form.method,
                    ...(form.documentNumber.trim()
                      ? { documentNumber: form.documentNumber.trim() }
                      : {}),
                    ...(form.propertyId ? { propertyId: form.propertyId } : {}),
                    ...(form.unitId ? { unitId: form.unitId } : {}),
                    ...(form.partyId ? { partyId: form.partyId } : {}),
                  }),
                });
              } else {
                await browserNextMutation('/api/owner/accounting/expenses', {
                  method: 'POST',
                  body: JSON.stringify({
                    category: form.category,
                    description: form.description,
                    amountMinor,
                    currency: 'OMR',
                    issuedOn: form.issuedOn,
                    ...(form.documentNumber.trim()
                      ? { documentNumber: form.documentNumber.trim() }
                      : {}),
                    ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
                    ...(form.propertyId ? { propertyId: form.propertyId } : {}),
                    ...(form.unitId ? { unitId: form.unitId } : {}),
                    ...(form.partyId ? { partyId: form.partyId } : {}),
                  }),
                });
              }
              setForm((current) => ({
                ...current,
                description: '',
                notes: '',
                documentNumber: '',
                amount: '',
              }));
              onDone();
              onClose();
            } catch {
              onError(ar ? 'تعذر تسجيل الحركة' : 'Could not record the entry');
            } finally {
              onBusy(false);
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
            {
              label: ar ? 'نوع السند' : 'Voucher type',
              value: kind === 'income' ? (ar ? 'دخل' : 'Income') : ar ? 'صرف' : 'Expense',
            },
            { label: ar ? 'التاريخ' : 'Date', value: form.issuedOn },
            {
              label: ar ? 'الطريقة' : 'Method',
              value:
                kind === 'expense'
                  ? ar
                    ? 'بنك'
                    : 'Bank'
                  : form.method === 'cash'
                    ? ar
                      ? 'نقداً'
                      : 'Cash'
                    : form.method === 'cheque'
                      ? ar
                        ? 'شيك'
                        : 'Cheque'
                      : ar
                        ? 'بنك'
                        : 'Bank',
            },
            {
              label: ar ? 'مبلغ السند' : 'Voucher amount',
              value: amountMinor !== '0' ? omrLabel(amountMinor, ar) : '—',
              amount: true,
            },
          ]}
        />
        <section className="accounting-form-section">
          <h3>{ar ? 'بيانات السند' : 'Voucher details'}</h3>
          <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
            <label>
              {ar ? 'النوع' : 'Type'}
              <select
                value={kind}
                onChange={(event) => setKind(event.target.value as 'expense' | 'income')}
              >
                <option value="expense">{ar ? 'صرف / مصروف' : 'Expense'}</option>
                <option value="income">{ar ? 'دخل' : 'Income'}</option>
              </select>
            </label>
            {kind === 'expense' ? (
              <label>
                {ar ? 'التصنيف' : 'Category'}
                <input
                  value={form.category}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, category: event.target.value }))
                  }
                  required
                />
              </label>
            ) : (
              <label>
                {ar ? 'طريقة القبض' : 'Collection method'}
                <select
                  value={form.method}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, method: event.target.value }))
                  }
                >
                  <option value="cash">{ar ? 'نقداً' : 'Cash'}</option>
                  <option value="bank">{ar ? 'بنك / تحويل' : 'Bank / transfer'}</option>
                  <option value="cheque">{ar ? 'شيك' : 'Cheque'}</option>
                </select>
              </label>
            )}
            <label>
              {ar ? 'المبلغ (ر.ع)' : 'Amount (OMR)'}
              <input
                inputMode="decimal"
                value={form.amount}
                onChange={(event) =>
                  setForm((current) => ({ ...current, amount: event.target.value }))
                }
                required
              />
            </label>
            <label>
              {ar ? 'التاريخ' : 'Date'}
              <input
                type="date"
                value={form.issuedOn}
                onChange={(event) =>
                  setForm((current) => ({ ...current, issuedOn: event.target.value }))
                }
                required
              />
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
            <label className="accounting-field--wide">
              {ar ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
              <textarea
                rows={2}
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({ ...current, notes: event.target.value }))
                }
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
            partyId={form.partyId}
            linkTo={form.linkTo}
            showLink
            onChange={(next) => setForm((current) => ({ ...current, ...next }))}
          />
        </section>
        <AccountingPostingPreview
          locale={locale}
          title={ar ? 'قيد الترحيل' : 'Posting journal'}
          hint={
            kind === 'income'
              ? ar
                ? 'مدين حساب التحصيل، ودائن حساب الإيراد.'
                : 'Debit the collection account and credit revenue.'
              : ar
                ? 'مدين حساب المصروف، ودائن البنك كما يُرحَّل في الدفتر.'
                : 'Debit the expense account and credit the bank, as posted to the books.'
          }
          lines={preview}
        />
        <div className="accounting-hub__actions">
          <button type="button" className="button button--quiet" onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button className="button button--primary" type="submit" disabled={busy}>
            {kind === 'income'
              ? ar
                ? 'حفظ الدخل'
                : 'Save income'
              : ar
                ? 'حفظ المصروف'
                : 'Save expense'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/** Purchase / sale entry opened from a toolbar button. */
export function AccountingTradingModal({
  open,
  onClose,
  locale,
  busy,
  onBusy,
  onDone,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  busy: boolean;
  onBusy: (value: boolean) => void;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const ar = locale === 'ar';
  const trust = useAccountingTrustConfirm(locale);
  const [kind, setKind] = useState<'purchase' | 'sale'>('purchase');
  const [form, setForm] = useState({
    description: '',
    notes: '',
    documentNumber: '',
    amount: '',
    occurredOn: muscatTodayClient(),
    method: 'bank',
    propertyId: '',
    unitId: '',
  });
  const amountMinor = omrInputToMinor(form.amount);
  const nextReference = useNextJournalReference(open, form.occurredOn);
  const preview =
    kind === 'purchase'
      ? purchasePreviewLines({ method: form.method, amountMinor, ar })
      : salePreviewLines({ method: form.method, amountMinor, ar });

  return (
    <ModalShell
      open={open}
      kicker={kind === 'purchase' ? (ar ? 'سند مشتريات' : 'Purchase voucher') : ar ? 'سند مبيعات' : 'Sale voucher'}
      title={ar ? 'إضافة مشتريات أو مبيعات' : 'Add purchase or sale'}
      onClose={onClose}
      tone={kind}
    >
      {trust.gate}
      <form
        className="accounting-hub__form accounting-hub__form--modal"
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
            if (!/^[1-9]\d*$/.test(amountMinor)) {
              onError(ar ? 'أدخل مبلغاً صحيحاً بالريال' : 'Enter a valid amount in OMR');
              return;
            }
            const ok = await trust.ask({
              title:
                kind === 'purchase'
                  ? ar
                    ? 'تأكيد مشتريات'
                    : 'Confirm purchase'
                  : ar
                    ? 'تأكيد مبيعات'
                    : 'Confirm sale',
              rows: [
                {
                  label: ar ? 'النوع' : 'Type',
                  value: kind === 'purchase' ? (ar ? 'مشتريات' : 'Purchase') : ar ? 'مبيعات' : 'Sale',
                },
                { label: ar ? 'البيان' : 'Narration', value: form.description },
                { label: ar ? 'الرقم المتسلسل' : 'Sequential number', value: nextReference || '—' },
                { label: ar ? 'رقم القيد اليدوي' : 'Manual number', value: form.documentNumber || '—' },
                { label: ar ? 'المبلغ' : 'Amount', value: omrLabel(amountMinor, ar) },
                { label: ar ? 'التاريخ' : 'Date', value: form.occurredOn },
                { label: ar ? 'الطريقة' : 'Method', value: form.method },
              ],
              impact: ar
                ? 'سيُرحَّل قيد تشغيلي متوازن ويظهر في التقارير فورًا.'
                : 'A balanced trading journal will post and appear in reports immediately.',
              tone: kind === 'purchase' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${form.description.trim()} — ${form.notes.trim()}`.slice(0, 500)
                : form.description;
              await browserNextMutation('/api/owner/accounting/ops', {
                method: 'POST',
                body: JSON.stringify({
                  kind,
                  description: narration,
                  amountMinor,
                  occurredOn: form.occurredOn,
                  method: form.method,
                  ...(form.documentNumber.trim()
                    ? { documentNumber: form.documentNumber.trim() }
                    : {}),
                  ...(form.propertyId ? { propertyId: form.propertyId } : {}),
                  ...(form.unitId ? { unitId: form.unitId } : {}),
                }),
              });
              setForm((current) => ({
                ...current,
                description: '',
                notes: '',
                documentNumber: '',
                amount: '',
              }));
              onDone();
              onClose();
            } catch {
              onError(ar ? 'تعذر تسجيل الحركة' : 'Could not record the entry');
            } finally {
              onBusy(false);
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
            {
              label: ar ? 'نوع السند' : 'Voucher type',
              value: kind === 'purchase' ? (ar ? 'مشتريات' : 'Purchase') : ar ? 'مبيعات' : 'Sale',
            },
            { label: ar ? 'التاريخ' : 'Date', value: form.occurredOn },
            { label: ar ? 'الطريقة' : 'Method', value: form.method },
            {
              label: ar ? 'مبلغ السند' : 'Voucher amount',
              value: amountMinor !== '0' ? omrLabel(amountMinor, ar) : '—',
              amount: true,
            },
          ]}
        />
        <section className="accounting-form-section">
          <h3>{ar ? 'بيانات السند' : 'Voucher details'}</h3>
          <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
            <label>
              {ar ? 'النوع' : 'Type'}
              <select
                value={kind}
                onChange={(event) => {
                  const next = event.target.value as 'purchase' | 'sale';
                  setKind(next);
                  setForm((current) => ({
                    ...current,
                    method:
                      current.method === 'payable' || current.method === 'receivable'
                        ? 'bank'
                        : current.method,
                  }));
                }}
              >
                <option value="purchase">{ar ? 'مشتريات' : 'Purchase'}</option>
                <option value="sale">{ar ? 'مبيعات' : 'Sale'}</option>
              </select>
            </label>
            <label>
              {ar ? 'طريقة الدفع / التحصيل' : 'Pay / collect via'}
              <select
                value={form.method}
                onChange={(event) =>
                  setForm((current) => ({ ...current, method: event.target.value }))
                }
              >
                <option value="cash">{ar ? 'نقداً' : 'Cash'}</option>
                <option value="bank">{ar ? 'بنك / تحويل' : 'Bank / transfer'}</option>
                <option value="cheque">{ar ? 'شيك' : 'Cheque'}</option>
                {kind === 'purchase' ? (
                  <option value="payable">{ar ? 'آجل (موردون)' : 'On credit (payables)'}</option>
                ) : (
                  <option value="receivable">{ar ? 'آجل (ذمم)' : 'On credit (receivables)'}</option>
                )}
              </select>
            </label>
            <label>
              {ar ? 'المبلغ (ر.ع)' : 'Amount (OMR)'}
              <input
                inputMode="decimal"
                value={form.amount}
                onChange={(event) =>
                  setForm((current) => ({ ...current, amount: event.target.value }))
                }
                required
              />
            </label>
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
            <label className="accounting-field--wide">
              {ar ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
              <textarea
                rows={2}
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({ ...current, notes: event.target.value }))
                }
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
            onChange={(next) => setForm((current) => ({ ...current, ...next }))}
          />
        </section>
        <AccountingPostingPreview
          locale={locale}
          title={ar ? 'قيد الترحيل' : 'Posting journal'}
          hint={
            kind === 'purchase'
              ? ar
                ? 'مدين المشتريات، ودائن البنك أو الموردين حسب طريقة السداد.'
                : 'Debit purchases and credit the bank or payables for the chosen method.'
              : ar
                ? 'مدين التحصيل أو الذمم، ودائن المبيعات.'
                : 'Debit collection or receivables and credit sales.'
          }
          lines={preview}
        />
        <div className="accounting-hub__actions">
          <button type="button" className="button button--quiet" onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button className="button button--primary" type="submit" disabled={busy}>
            {kind === 'purchase'
              ? ar
                ? 'حفظ المشتريات'
                : 'Save purchase'
              : ar
                ? 'حفظ المبيعات'
                : 'Save sale'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
