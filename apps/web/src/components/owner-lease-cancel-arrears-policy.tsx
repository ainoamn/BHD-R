'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ApiError, browserNextMutation } from '@/lib/api';
import type { MaintenanceWithArrears } from '@/lib/tenant-policy-shared';
import { tenantRequestErrorText } from '@/lib/tenant-requests-shared';

/** Whether a tenant who still owes money may file a lease cancellation request. */
export function OwnerLeaseCancelArrearsPolicy({
  locale,
  access,
  rule,
}: {
  locale: 'ar' | 'en';
  access: 'organization' | 'own_properties';
  rule: MaintenanceWithArrears;
}) {
  const ar = locale === 'ar';
  const router = useRouter();
  const [, startRefresh] = useTransition();
  const [value, setValue] = useState<MaintenanceWithArrears>(rule);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await browserNextMutation('/api/owner/tenant-policy', {
        method: 'POST',
        body: JSON.stringify({ leaseCancelWithArrears: value }),
      });
      setSaved(true);
      startRefresh(() => router.refresh());
    } catch (caught) {
      setError(tenantRequestErrorText(caught instanceof ApiError ? caught.code : null, ar));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="portal-settings__card owner-policy">
      <h2>
        {ar
          ? 'طلب إلغاء العقد إذا كان على المستأجر متأخرات'
          : 'Lease cancellation when the tenant has arrears'}
      </h2>
      <p className="muted">
        {ar
          ? 'إذا لم يُسمح بالتقديم، يظهر للمستأجر إشعار قانوني يمنعه من طلب الإلغاء حتى تصفية المتأخرات. إذا سُمح، يظهر إشعار بأن المالك لن يوافق حتى السداد، ويجب على المستأجر الإقرار به قبل المتابعة.'
          : 'If filing is not allowed, the tenant sees a legal notice that blocks cancellation until arrears are settled. If it is allowed, the tenant must acknowledge that the landlord will not approve the request until payment is complete.'}
      </p>
      {access === 'organization' ? (
        <fieldset className="owner-policy__org">
          <legend>{ar ? 'قرار المالك' : 'Landlord rule'}</legend>
          <label className="tenant-request-form__check">
            <input
              type="radio"
              name="lease-cancel-arrears"
              checked={value === 'block'}
              onChange={() => setValue('block')}
            />
            <span>
              {ar
                ? 'لا يسمح — لا يمكن تقديم طلب الإلغاء إلا بعد تصفية المتأخرات'
                : 'Not allowed — cancellation waits until arrears are settled'}
            </span>
          </label>
          <label className="tenant-request-form__check">
            <input
              type="radio"
              name="lease-cancel-arrears"
              checked={value === 'allow'}
              onChange={() => setValue('allow')}
            />
            <span>
              {ar
                ? 'يسمح — يمكن التقديم بعد الإقرار بأن المالك غير ملزم بالقبول قبل السداد'
                : 'Allowed — the tenant may file after acknowledging the landlord need not accept yet'}
            </span>
          </label>
        </fieldset>
      ) : (
        <p className="muted">
          {ar
            ? 'هذه القاعدة يضبطها مدير المنشأة من الضبط العام.'
            : 'An organization manager sets this rule in general settings.'}
        </p>
      )}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p className="notice notice--success" role="status">
          {ar ? 'حُفظت القاعدة وتسري فوراً على طلبات الإلغاء.' : 'Saved; it applies to cancellation requests at once.'}
        </p>
      ) : null}
      {access === 'organization' ? (
        <div className="tenant-request-form__actions">
          <button
            type="button"
            className="button button--primary"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? (ar ? 'جارٍ الحفظ…' : 'Saving…') : ar ? 'حفظ القاعدة' : 'Save rule'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
