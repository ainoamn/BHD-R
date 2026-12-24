'use client';

import { useState } from 'react';
import { AccountingFollowTask } from '@/components/accounting/accounting-follow-task';
import { AccountingSerialFields } from '@/components/accounting/accounting-serial-fields';
import { NoteAttachmentField } from '@/components/accounting/note-attachment-field';
import { ModalPortal } from '@/components/modal-portal';
import { NoteTranslateBar } from '@/components/note-translate';
import { filesToNoteAttachments } from '@/lib/collection-event';
import {
  collectionActionLabel,
  type CollectionAction,
  type CollectionKind,
} from '@/lib/accounting-collection-action';
import { browserNextMutation } from '@/lib/api';
import { NOTE_TRANSLATE_MAX } from '@/lib/note-translation';

export function RenewalCollectionActions({
  locale,
  kind,
  id,
  title,
  detail,
  dueOn,
  status,
  disabled,
  layout = 'menu',
  onDone,
  onError,
}: {
  locale: 'ar' | 'en';
  kind: CollectionKind;
  id: string;
  title: string;
  detail?: string;
  dueOn: string;
  status: string;
  disabled?: boolean;
  layout?: 'menu' | 'stack';
  onDone: (result: {
    action: CollectionAction;
    dueOn?: string;
    status?: string;
    notes?: string;
  }) => void;
  onError: (message: string) => void;
}) {
  const ar = locale === 'ar';
  const [action, setAction] = useState<CollectionAction | null>(null);
  const [note, setNote] = useState('');
  const [nextDate, setNextDate] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const inMenu = layout === 'menu';

  const open = (next: CollectionAction) => {
    setAction(next);
    setNote('');
    setFiles([]);
    setNextDate(next === 'postpone' ? '' : dueOn);
  };

  const submit = () => {
    if (!action || busy) return;
    if (action === 'postpone' && !/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      onError(ar ? 'حدد تاريخ التأجيل.' : 'Choose the postponed date.');
      return;
    }
    setBusy(true);
    void filesToNoteAttachments(files)
      .then((attachments) =>
        browserNextMutation<{ dueOn?: string; status?: string; notes?: string }>(
          '/api/owner/accounting/collection-action',
          {
            method: 'POST',
            body: JSON.stringify({
              kind,
              id,
              action,
              ...(nextDate ? { dueOn: nextDate } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
              ...(attachments.length ? { attachments } : {}),
            }),
          },
        ),
      )
      .then((result) => {
        onDone({
          action,
          ...(result.dueOn ? { dueOn: result.dueOn } : {}),
          ...(result.status ? { status: result.status } : {}),
          ...(result.notes ? { notes: result.notes } : {}),
        });
        setAction(null);
      })
      .catch((error: unknown) => {
        onError(
          error instanceof Error
            ? error.message
            : ar
              ? 'تعذر حفظ الإجراء'
              : 'Could not save the action',
        );
      })
      .finally(() => setBusy(false));
  };

  const buttons = (['postpone', 'not_received', 'follow_up'] as const).map((item) => (
    <button
      key={item}
      type="button"
      role={inMenu ? 'menuitem' : undefined}
      className={inMenu ? 'accounting-act' : 'button button--quiet button--sm'}
      disabled={disabled || busy}
      onClick={() => open(item)}
    >
      {collectionActionLabel(item, kind, ar)}
    </button>
  ));

  return (
    <>
      {inMenu ? (
        buttons
      ) : (
        <div className="accounting-hub__row-actions accounting-renewal-actions">
          {buttons}
          <AccountingFollowTask
            locale={locale}
            kind={kind}
            sourceId={id}
            title={title}
            detail={detail}
            dueOn={dueOn}
            status={status}
          />
        </div>
      )}
      {inMenu ? (
        <AccountingFollowTask
          locale={locale}
          kind={kind}
          sourceId={id}
          title={title}
          detail={detail}
          dueOn={dueOn}
          status={status}
        />
      ) : null}
      {action ? (
        <ModalPortal onClose={() => setAction(null)}>
          <div
            className="accounting-hub__modal"
            role="dialog"
            aria-modal="true"
            aria-label={collectionActionLabel(action, kind, ar)}
            style={{ zIndex: 1200 }}
            onClick={() => setAction(null)}
          >
            <div
              className="accounting-hub__modal-card accounting-collection-dialog accounting-doc-modal"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="accounting-hub__modal-head">
                <h2>{collectionActionLabel(action, kind, ar)}</h2>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setAction(null)}
                >
                  {ar ? 'إغلاق' : 'Close'}
                </button>
              </div>
              <AccountingSerialFields
                locale={locale}
                serial="—"
                documentNumber={title}
                serialHint={
                  locale === 'ar'
                    ? 'هذه نافذة متابعة وليست قيداً. رقم المستند هو مرجع الفاتورة أو الشيك أو العقد.'
                    : 'This is a follow-up window, not a journal. The document number is the invoice, cheque, or contract reference.'
                }
              />
              <p className="accounting-collection-dialog__meta">{title}</p>
              {action === 'postpone' || action === 'follow_up' ? (
                <label>
                  <span>
                    {action === 'postpone'
                      ? ar
                        ? 'التاريخ الجديد'
                        : 'New date'
                      : ar
                        ? 'موعد المتابعة'
                        : 'Follow-up date'}
                  </span>
                  <input
                    type="date"
                    value={nextDate}
                    onChange={(event) => setNextDate(event.target.value)}
                    required={action === 'postpone'}
                  />
                </label>
              ) : null}
              <label>
                <span>{ar ? 'ملاحظة' : 'Note'}</span>
                <textarea
                  rows={5}
                  maxLength={NOTE_TRANSLATE_MAX}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={
                    action === 'not_received'
                      ? ar
                        ? kind === 'cheque'
                          ? 'مثال: لم يُسلَّم الشيك في الموعد'
                          : 'مثال: لم يصل التحويل'
                        : 'e.g. Payment was not received'
                      : ar
                        ? 'اكتب الملاحظة هنا'
                        : 'Write the note here'
                  }
                />
              </label>
              <NoteTranslateBar
                value={note}
                onChange={setNote}
                locale={locale}
                max={NOTE_TRANSLATE_MAX}
                disabled={busy}
              />
              <NoteAttachmentField locale={locale} files={files} onChange={setFiles} />
              <div className="accounting-hub__actions accounting-collection-dialog__actions">
                <button
                  type="button"
                  className="button button--primary"
                  disabled={busy}
                  onClick={submit}
                >
                  {busy ? (ar ? 'جارٍ الحفظ...' : 'Saving...') : ar ? 'حفظ الإجراء' : 'Save action'}
                </button>
                <button
                  type="button"
                  className="button button--quiet"
                  onClick={() => setAction(null)}
                >
                  {ar ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      ) : null}
    </>
  );
}
