'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  AccountingOptionalDetails,
  omrInputToMinor,
  omrLabel,
} from '@/components/accounting/accounting-document';
import { AccountingPropertyUnitFields } from '@/components/accounting/accounting-property-unit-fields';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import { NoteAttachmentField } from '@/components/accounting/note-attachment-field';
import {
  muscatTodayClient,
  receiptVoucherReady,
  type ReceiptVoucherAccount,
} from '@/components/accounting/receipt-voucher-fields';
import {
  AccountingVoucherAccounts,
  accountIdByCode,
  cashChannelAccountCode,
  expenseAccountCodeFromCategory,
  voucherAccountName,
} from '@/components/accounting/accounting-voucher-accounts';
import { browserNextMutation } from '@/lib/api';
import { filesToNoteAttachments } from '@/lib/collection-event';

function ModalShell({
  open,
  title,
  locale,
  onClose,
  children,
  tone,
}: {
  open: boolean;
  title: string;
  locale: 'ar' | 'en';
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
            <h2>{title}</h2>
          </div>
          <button type="button" className="button button--quiet" onClick={onClose}>
            {locale === 'en' ? 'Close' : 'إغلاق'}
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
  accounts,
  busy,
  onBusy,
  onDone,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  accounts: ReceiptVoucherAccount[] | null;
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
  const [files, setFiles] = useState<File[]>([]);
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const amountMinor = omrInputToMinor(form.amount);
  const nextReference = useNextJournalReference(open, form.issuedOn);

  useEffect(() => {
    if (!open) return;
    if (kind === 'expense') {
      setDebitAccountId(accountIdByCode(accounts, expenseAccountCodeFromCategory(form.category)));
      setCreditAccountId(accountIdByCode(accounts, cashChannelAccountCode(form.method)));
      return;
    }
    setDebitAccountId(accountIdByCode(accounts, cashChannelAccountCode(form.method)));
    setCreditAccountId(accountIdByCode(accounts, '4300'));
  }, [accounts, form.category, form.method, kind, open]);

  return (
    <ModalShell
      open={open}
      title={ar ? 'إضافة صرف أو دخل' : 'Add expense or income'}
      locale={locale}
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
            if (!receiptVoucherReady({ debitAccountId, creditAccountId, occurredOn: form.issuedOn })) {
              onError(ar ? 'اختر حساباً مديناً وحساباً دائناً مختلفين' : 'Pick different debit and credit accounts');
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
                { label: ar ? 'مدين' : 'Debit', value: voucherAccountName(accounts, debitAccountId, ar) },
                { label: ar ? 'دائن' : 'Credit', value: voucherAccountName(accounts, creditAccountId, ar) },
              ],
              impact: ar
                ? 'سيُرحَّل قيد متوازن: مدين الحساب المختار ودائن الحساب المقابل، ويظهر في دفتر اليومية.'
                : 'A balanced journal will post with the selected debit and credit accounts.',
              tone: kind === 'expense' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${form.description.trim()} — ${form.notes.trim()}`.slice(0, 500)
                : form.description;
              const attachments = files.length ? await filesToNoteAttachments(files) : [];
              if (kind === 'income') {
                await browserNextMutation('/api/owner/accounting/ops', {
                  method: 'POST',
                  body: JSON.stringify({
                    kind: 'income',
                    description: narration,
                    amountMinor,
                    occurredOn: form.issuedOn,
                    method: form.method,
                    debitAccountId,
                    creditAccountId,
                    ...(form.documentNumber.trim()
                      ? { documentNumber: form.documentNumber.trim() }
                      : {}),
                    ...(attachments.length ? { attachments } : {}),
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
                    debitAccountId,
                    creditAccountId,
                    ...(form.documentNumber.trim()
                      ? { documentNumber: form.documentNumber.trim() }
                      : {}),
                    ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
                    ...(attachments.length ? { attachments } : {}),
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
              setFiles([]);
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
          ) : null}
          <label>
            {kind === 'income'
              ? ar
                ? 'طريقة القبض'
                : 'Collection method'
              : ar
                ? 'طريقة الصرف'
                : 'Payment method'}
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
        </div>
        <AccountingVoucherAccounts
          locale={locale}
          accounts={accounts}
          debitAccountId={debitAccountId}
          creditAccountId={creditAccountId}
          amountLabel={omrLabel(amountMinor, ar)}
          debitHint={
            kind === 'income'
              ? ar
                ? 'من حـ / الصندوق أو البنك'
                : 'Dr cash / bank'
              : ar
                ? 'من حـ / المصروف'
                : 'Dr expense'
          }
          creditHint={
            kind === 'income'
              ? ar
                ? 'إلى حـ / الإيراد'
                : 'Cr revenue'
              : ar
                ? 'إلى حـ / الصندوق أو البنك'
                : 'Cr cash / bank'
          }
          disabled={busy}
          onDebitAccountId={setDebitAccountId}
          onCreditAccountId={setCreditAccountId}
        />
        <NoteAttachmentField locale={locale} files={files} onChange={setFiles} />
        <AccountingOptionalDetails locale={locale}>
          <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
            <label className="accounting-field--wide">
              {ar ? 'ملاحظات' : 'Notes'}
              <textarea
                rows={2}
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({ ...current, notes: event.target.value }))
                }
              />
            </label>
          </div>
          <AccountingPropertyUnitFields
            locale={locale}
            propertyId={form.propertyId}
            unitId={form.unitId}
            partyId={form.partyId}
            linkTo={form.linkTo}
            showLink
            onChange={(next) => setForm((current) => ({ ...current, ...next }))}
          />
        </AccountingOptionalDetails>
        <div className="accounting-hub__actions">
          <button type="button" className="button button--quiet" onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            className="button button--primary"
            type="submit"
            disabled={
              busy ||
              !receiptVoucherReady({ debitAccountId, creditAccountId, occurredOn: form.issuedOn })
            }
          >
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
  accounts,
  busy,
  onBusy,
  onDone,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  locale: 'ar' | 'en';
  accounts: ReceiptVoucherAccount[] | null;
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
  const [files, setFiles] = useState<File[]>([]);
  const [debitAccountId, setDebitAccountId] = useState('');
  const [creditAccountId, setCreditAccountId] = useState('');
  const amountMinor = omrInputToMinor(form.amount);
  const nextReference = useNextJournalReference(open, form.occurredOn);

  useEffect(() => {
    if (!open) return;
    const cashCode =
      form.method === 'payable'
        ? '2000'
        : form.method === 'receivable'
          ? '1200'
          : cashChannelAccountCode(form.method);
    if (kind === 'purchase') {
      setDebitAccountId(accountIdByCode(accounts, '5600'));
      setCreditAccountId(accountIdByCode(accounts, cashCode));
      return;
    }
    setDebitAccountId(accountIdByCode(accounts, cashCode));
    setCreditAccountId(accountIdByCode(accounts, '4400'));
  }, [accounts, form.method, kind, open]);

  return (
    <ModalShell
      open={open}
      title={ar ? 'إضافة مشتريات أو مبيعات' : 'Add purchase or sale'}
      locale={locale}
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
            if (!receiptVoucherReady({ debitAccountId, creditAccountId, occurredOn: form.occurredOn })) {
              onError(ar ? 'اختر حساباً مديناً وحساباً دائناً مختلفين' : 'Pick different debit and credit accounts');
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
                { label: ar ? 'مدين' : 'Debit', value: voucherAccountName(accounts, debitAccountId, ar) },
                { label: ar ? 'دائن' : 'Credit', value: voucherAccountName(accounts, creditAccountId, ar) },
              ],
              impact: ar
                ? 'سيُرحَّل قيد متوازن: مدين الحساب المختار ودائن الحساب المقابل، ويظهر في دفتر اليومية.'
                : 'A balanced journal will post with the selected debit and credit accounts.',
              tone: kind === 'purchase' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${form.description.trim()} — ${form.notes.trim()}`.slice(0, 500)
                : form.description;
              const attachments = files.length ? await filesToNoteAttachments(files) : [];
              await browserNextMutation('/api/owner/accounting/ops', {
                method: 'POST',
                body: JSON.stringify({
                  kind,
                  description: narration,
                  amountMinor,
                  occurredOn: form.occurredOn,
                  method: form.method,
                  debitAccountId,
                  creditAccountId,
                  ...(form.documentNumber.trim()
                    ? { documentNumber: form.documentNumber.trim() }
                    : {}),
                  ...(attachments.length ? { attachments } : {}),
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
              setFiles([]);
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
        </div>
        <AccountingVoucherAccounts
          locale={locale}
          accounts={accounts}
          debitAccountId={debitAccountId}
          creditAccountId={creditAccountId}
          amountLabel={omrLabel(amountMinor, ar)}
          debitHint={
            kind === 'purchase'
              ? ar
                ? 'من حـ / المشتريات'
                : 'Dr purchases'
              : ar
                ? 'من حـ / الصندوق أو الذمم'
                : 'Dr cash / receivables'
          }
          creditHint={
            kind === 'purchase'
              ? ar
                ? 'إلى حـ / الصندوق أو الموردين'
                : 'Cr cash / payables'
              : ar
                ? 'إلى حـ / المبيعات'
                : 'Cr sales'
          }
          disabled={busy}
          onDebitAccountId={setDebitAccountId}
          onCreditAccountId={setCreditAccountId}
        />
        <NoteAttachmentField locale={locale} files={files} onChange={setFiles} />
        <AccountingOptionalDetails locale={locale}>
          <div className="accounting-hub__form-grid accounting-hub__form-grid--modal">
            <label className="accounting-field--wide">
              {ar ? 'ملاحظات' : 'Notes'}
              <textarea
                rows={2}
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({ ...current, notes: event.target.value }))
                }
              />
            </label>
          </div>
          <AccountingPropertyUnitFields
            locale={locale}
            propertyId={form.propertyId}
            unitId={form.unitId}
            onChange={(next) => setForm((current) => ({ ...current, ...next }))}
          />
        </AccountingOptionalDetails>
        <div className="accounting-hub__actions">
          <button type="button" className="button button--quiet" onClick={onClose}>
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            className="button button--primary"
            type="submit"
            disabled={
              busy ||
              !receiptVoucherReady({ debitAccountId, creditAccountId, occurredOn: form.occurredOn })
            }
          >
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
