'use client';

import { useState } from 'react';
import { browserMutation } from '@/lib/api';
import { opsErrorLabel } from '@/lib/ops-localized-values';
import { PENDING_APPROVALS_CHANGED_EVENT } from '@/lib/pending-approvals-shared';
import type { OwnerTenantRequest } from '@/lib/tenant-requests-shared';

const TRANSITIONS: Record<string, string[]> = {
  draft: ['pending', 'cancelled'],
  pending: ['approved', 'in_progress', 'rejected', 'cancelled'],
  approved: ['in_progress', 'completed', 'cancelled'],
  in_progress: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['in_progress', 'cancelled'],
  rejected: ['pending', 'cancelled'],
};

const LABELS: Record<string, { ar: string; en: string }> = {
  pending: { ar: 'إرسال للمراجعة', en: 'Submit for review' },
  approved: { ar: 'موافقة', en: 'Approve' },
  in_progress: { ar: 'قيد التنفيذ', en: 'In progress' },
  on_hold: { ar: 'تعليق', en: 'On hold' },
  completed: { ar: 'تم الإنجاز', en: 'Completed' },
  rejected: { ar: 'رفض', en: 'Reject' },
  cancelled: { ar: 'إلغاء الطلب', en: 'Cancel request' },
};

export function OwnerManualRequestActions({
  request,
  locale,
  onChanged,
}: {
  request: OwnerTenantRequest;
  locale: 'ar' | 'en';
  onChanged: () => void;
}) {
  const ar = locale === 'ar';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const next = TRANSITIONS[request.manual?.status ?? ''] ?? [];
  if (!next.length) return null;

  async function update(status: string) {
    if (status === 'rejected' && !note.trim()) {
      setError(ar ? 'اكتب سبب الرفض أولاً.' : 'Write the reason for rejecting first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await browserMutation(`/v1/operations/requests/${encodeURIComponent(request.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(note.trim() ? { note: note.trim() } : {}) }),
      });
      setNote('');
      window.dispatchEvent(new Event(PENDING_APPROVALS_CHANGED_EVENT));
      onChanged();
    } catch (caught) {
      setError(
        opsErrorLabel(caught instanceof Error ? caught.message : 'request_failed', locale) ||
          (ar ? 'تعذّر تحديث الطلب.' : 'Could not update the request.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tenant-request__act">
      <h4 className="request-detail-heading">{ar ? 'متابعة الطلب واتخاذ القرار' : 'Follow-up and decision'}</h4>
      <textarea
        className="input"
        rows={2}
        maxLength={1000}
        aria-label={ar ? 'ملاحظة' : 'Note'}
        placeholder={ar ? 'ملاحظة (مطلوبة عند الرفض)…' : 'Note (required to reject)…'}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <div className="tenant-request__buttons">
        {next.map((status, index) => (
          <button
            key={status}
            type="button"
            className={`button button--tiny ${
              status === 'rejected' || status === 'cancelled'
                ? 'button--danger'
                : index === 0
                  ? 'button--primary'
                  : 'button--quiet'
            }`}
            disabled={busy}
            onClick={() => void update(status)}
          >
            {LABELS[status]?.[locale] ?? status}
          </button>
        ))}
      </div>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
