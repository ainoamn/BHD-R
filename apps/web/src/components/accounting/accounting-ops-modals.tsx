'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  AccountingOptionalDetails,
  omrLabel,
} from '@/components/accounting/accounting-document';
import {
  AccountingEntryLines,
  emptyEntryLine,
  entryLinesReady,
  entryLinesTotalMinor,
  parsedEntryLines,
  type AccountingEntryLineDraft,
} from '@/components/accounting/accounting-entry-lines';
import { AccountingPropertyUnitFields } from '@/components/accounting/accounting-property-unit-fields';
import {
  AccountingSerialFields,
  useNextJournalReference,
} from '@/components/accounting/accounting-serial-fields';
import { useAccountingTrustConfirm } from '@/components/accounting/accounting-trust-confirm';
import { NoteAttachmentField } from '@/components/accounting/note-attachment-field';
import {
  muscatTodayClient,
  type ReceiptVoucherAccount,
} from '@/components/accounting/receipt-voucher-fields';
import {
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

function tradingCashCode(method: string): string {
  if (method === 'payable') return '2000';
  if (method === 'receivable') return '1200';
  return cashChannelAccountCode(method);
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
    issuedOn: muscatTodayClient(),
    method: 'bank',
    propertyId: '',
    unitId: '',
    partyId: '',
    linkTo: 'property' as 'property' | 'tenant' | 'owner',
  });
  const [files, setFiles] = useState<File[]>([]);
  const [lines, setLines] = useState<AccountingEntryLineDraft[]>([emptyEntryLine()]);
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const amountMinor = entryLinesTotalMinor(lines);
  const nextReference = useNextJournalReference(open, form.issuedOn);
  const itemsAreDebit = kind === 'expense';
  const ready =
    entryLinesReady(lines, counterpartAccountId) &&
    Boolean(form.issuedOn) &&
    (kind === 'income' || form.category.trim().length >= 2);

  useEffect(() => {
    if (!open) return;
    const itemAccountId =
      kind === 'expense'
        ? accountIdByCode(accounts, expenseAccountCodeFromCategory(form.category))
        : accountIdByCode(accounts, '4300');
    setLines([emptyEntryLine(itemAccountId)]);
    setCounterpartAccountId(accountIdByCode(accounts, cashChannelAccountCode(form.method)));
    // Seed defaults when the window opens or the voucher type changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, kind, open]);

  useEffect(() => {
    if (!open) return;
    setCounterpartAccountId(accountIdByCode(accounts, cashChannelAccountCode(form.method)));
  }, [accounts, form.method, open]);

  useEffect(() => {
    if (!open || kind !== 'expense') return;
    const itemAccountId = accountIdByCode(accounts, expenseAccountCodeFromCategory(form.category));
    setLines((current) =>
      current.length === 1 ? [{ ...current[0]!, accountId: itemAccountId || current[0]!.accountId }] : current,
    );
  }, [accounts, form.category, kind, open]);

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
            if (!ready) {
              onError(
                ar
                  ? 'أكمل بنود المعاملة واختر الحساب المقابل'
                  : 'Complete the lines and pick the counterpart account',
              );
              return;
            }
            const header =
              form.description.trim() ||
              lines.map((line) => line.description.trim()).filter(Boolean).join('، ');
            const debitLabel = itemsAreDebit
              ? lines.map((line) => voucherAccountName(accounts, line.accountId, ar)).join('، ')
              : voucherAccountName(accounts, counterpartAccountId, ar);
            const creditLabel = itemsAreDebit
              ? voucherAccountName(accounts, counterpartAccountId, ar)
              : lines.map((line) => voucherAccountName(accounts, line.accountId, ar)).join('، ');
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
                { label: ar ? 'البيان' : 'Narration', value: header },
                { label: ar ? 'البنود' : 'Lines', value: String(lines.length) },
                { label: ar ? 'الرقم المتسلسل' : 'Sequential number', value: nextReference || '—' },
                { label: ar ? 'رقم القيد اليدوي' : 'Manual number', value: form.documentNumber || '—' },
                { label: ar ? 'المبلغ' : 'Amount', value: omrLabel(amountMinor, ar) },
                { label: ar ? 'التاريخ' : 'Date', value: form.issuedOn },
                { label: ar ? 'مدين' : 'Debit', value: debitLabel },
                { label: ar ? 'دائن' : 'Credit', value: creditLabel },
              ],
              impact: ar
                ? 'سيُرحَّل قيد واحد ببنود متعددة، والحساب المقابل بإجمالي البنود.'
                : 'One journal will post with several item lines against the counterpart total.',
              tone: kind === 'expense' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${header} — ${form.notes.trim()}`.slice(0, 500)
                : header;
              const attachments = files.length ? await filesToNoteAttachments(files) : [];
              const payloadLines = parsedEntryLines(lines);
              if (kind === 'income') {
                await browserNextMutation('/api/owner/accounting/ops', {
                  method: 'POST',
                  body: JSON.stringify({
                    kind: 'income',
                    description: narration,
                    amountMinor,
                    occurredOn: form.issuedOn,
                    method: form.method,
                    debitAccountId: counterpartAccountId,
                    lines: payloadLines,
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
                    description: header,
                    amountMinor,
                    currency: 'OMR',
                    issuedOn: form.issuedOn,
                    creditAccountId: counterpartAccountId,
                    lines: payloadLines,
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
              }));
              setLines([emptyEntryLine()]);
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
            {ar ? 'بيان القيد' : 'Voucher narration'}
            <input
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
              placeholder={ar ? 'اختياري — يُجمع من البنود إن تُرك فارغاً' : 'Optional — lines are used if left empty'}
            />
          </label>
        </div>
        <AccountingEntryLines
          locale={locale}
          accounts={accounts}
          lines={lines}
          counterpartAccountId={counterpartAccountId}
          counterpartLabel={
            kind === 'income'
              ? ar
                ? 'الحساب المقابل (مدين: الصندوق أو البنك)'
                : 'Counterpart (debit cash / bank)'
              : ar
                ? 'الحساب المقابل (دائن: الصندوق أو البنك)'
                : 'Counterpart (credit cash / bank)'
          }
          itemsAreDebit={itemsAreDebit}
          disabled={busy}
          onLines={setLines}
          onCounterpartAccountId={setCounterpartAccountId}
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
          <button className="button button--primary" type="submit" disabled={busy || !ready}>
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
    occurredOn: muscatTodayClient(),
    method: 'bank',
    propertyId: '',
    unitId: '',
  });
  const [files, setFiles] = useState<File[]>([]);
  const [lines, setLines] = useState<AccountingEntryLineDraft[]>([emptyEntryLine()]);
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const amountMinor = entryLinesTotalMinor(lines);
  const nextReference = useNextJournalReference(open, form.occurredOn);
  const itemsAreDebit = kind === 'purchase';
  const ready = entryLinesReady(lines, counterpartAccountId) && Boolean(form.occurredOn);

  useEffect(() => {
    if (!open) return;
    const itemAccountId = accountIdByCode(accounts, kind === 'purchase' ? '5600' : '4400');
    setLines([emptyEntryLine(itemAccountId)]);
    setCounterpartAccountId(accountIdByCode(accounts, tradingCashCode(form.method)));
    // Seed defaults when the window opens or the voucher type changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, kind, open]);

  useEffect(() => {
    if (!open) return;
    setCounterpartAccountId(accountIdByCode(accounts, tradingCashCode(form.method)));
  }, [accounts, form.method, open]);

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
            if (!ready) {
              onError(
                ar
                  ? 'أكمل بنود المعاملة واختر الحساب المقابل'
                  : 'Complete the lines and pick the counterpart account',
              );
              return;
            }
            const header =
              form.description.trim() ||
              lines.map((line) => line.description.trim()).filter(Boolean).join('، ');
            const debitLabel = itemsAreDebit
              ? lines.map((line) => voucherAccountName(accounts, line.accountId, ar)).join('، ')
              : voucherAccountName(accounts, counterpartAccountId, ar);
            const creditLabel = itemsAreDebit
              ? voucherAccountName(accounts, counterpartAccountId, ar)
              : lines.map((line) => voucherAccountName(accounts, line.accountId, ar)).join('، ');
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
                { label: ar ? 'البيان' : 'Narration', value: header },
                { label: ar ? 'البنود' : 'Lines', value: String(lines.length) },
                { label: ar ? 'الرقم المتسلسل' : 'Sequential number', value: nextReference || '—' },
                { label: ar ? 'رقم القيد اليدوي' : 'Manual number', value: form.documentNumber || '—' },
                { label: ar ? 'المبلغ' : 'Amount', value: omrLabel(amountMinor, ar) },
                { label: ar ? 'التاريخ' : 'Date', value: form.occurredOn },
                { label: ar ? 'مدين' : 'Debit', value: debitLabel },
                { label: ar ? 'دائن' : 'Credit', value: creditLabel },
              ],
              impact: ar
                ? 'سيُرحَّل قيد واحد ببنود متعددة، والحساب المقابل بإجمالي البنود.'
                : 'One journal will post with several item lines against the counterpart total.',
              tone: kind === 'purchase' ? 'danger' : 'success',
            });
            if (!ok) return;
            onBusy(true);
            try {
              const narration = form.notes.trim()
                ? `${header} — ${form.notes.trim()}`.slice(0, 500)
                : header;
              const attachments = files.length ? await filesToNoteAttachments(files) : [];
              await browserNextMutation('/api/owner/accounting/ops', {
                method: 'POST',
                body: JSON.stringify({
                  kind,
                  description: narration,
                  amountMinor,
                  occurredOn: form.occurredOn,
                  method: form.method,
                  ...(kind === 'purchase'
                    ? { creditAccountId: counterpartAccountId }
                    : { debitAccountId: counterpartAccountId }),
                  lines: parsedEntryLines(lines),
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
              }));
              setLines([emptyEntryLine()]);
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
            {ar ? 'بيان القيد' : 'Voucher narration'}
            <input
              value={form.description}
              onChange={(event) =>
                setForm((current) => ({ ...current, description: event.target.value }))
              }
              placeholder={ar ? 'اختياري — يُجمع من البنود إن تُرك فارغاً' : 'Optional — lines are used if left empty'}
            />
          </label>
        </div>
        <AccountingEntryLines
          locale={locale}
          accounts={accounts}
          lines={lines}
          counterpartAccountId={counterpartAccountId}
          counterpartLabel={
            kind === 'purchase'
              ? ar
                ? 'الحساب المقابل (دائن: الصندوق أو الموردون)'
                : 'Counterpart (credit cash / payables)'
              : ar
                ? 'الحساب المقابل (مدين: الصندوق أو الذمم)'
                : 'Counterpart (debit cash / receivables)'
          }
          itemsAreDebit={itemsAreDebit}
          disabled={busy}
          onLines={setLines}
          onCounterpartAccountId={setCounterpartAccountId}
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
          <button className="button button--primary" type="submit" disabled={busy || !ready}>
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
