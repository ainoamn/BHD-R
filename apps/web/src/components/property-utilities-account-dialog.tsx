'use client';

import { useEffect, useState } from 'react';
import { ApiError, browserNextMutation } from '@/lib/api';
import { utilityError, type UtilityAccountRow } from '@/lib/property-utilities-shared';

function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      resolve(value.replace(/^data:[^;]+;base64,/, ''));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function PropertyUtilitiesAccountDialog({
  locale,
  account,
  busy,
  onClose,
  onSaved,
}: {
  locale: 'ar' | 'en';
  account: UtilityAccountRow;
  busy: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const ar = locale === 'ar';
  const [absent, setAbsent] = useState(account.absent);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!account.meterPhotoAssetId) return;
    let url = '';
    void (async () => {
      const { tabBoundAuthHeaders } = await import('@/lib/identity/window-session');
      const response = await fetch(`/api/owner/property-utilities?photo=${encodeURIComponent(account.id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: tabBoundAuthHeaders(),
      });
      if (!response.ok) return;
      url = URL.createObjectURL(await response.blob());
      setPhotoUrl(url);
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [account.id, account.meterPhotoAssetId]);

  return (
    <div className="pu-dialog" role="dialog" aria-modal="true" aria-labelledby="pu-edit-title">
      <form
        className="pu-dialog__card"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setSaving(true);
          setError(null);
          void (async () => {
            try {
              await browserNextMutation('/api/owner/property-utilities', {
                method: 'POST',
                body: JSON.stringify({
                  action: 'save_account',
                  id: account.id,
                  accountNumber: absent ? '' : String(data.get('accountNumber') || ''),
                  meterNumber: absent ? '' : String(data.get('meterNumber') || ''),
                  billingMode: String(data.get('billingMode') || 'postpaid'),
                  absent,
                }),
              });
              if (photoFile && !absent) {
                await browserNextMutation('/api/owner/property-utilities', {
                  method: 'POST',
                  body: JSON.stringify({
                    action: 'save_meter_photo',
                    accountId: account.id,
                    fileName: photoFile.name,
                    dataBase64: await fileBase64(photoFile),
                  }),
                });
              }
              await onSaved();
            } catch (caught) {
              const code = caught instanceof ApiError ? caught.code : '';
              setError(utilityError(code, ar));
            } finally {
              setSaving(false);
            }
          })();
        }}
      >
        <header>
          <h2 id="pu-edit-title">
            {ar ? 'تعبئة حساب الخدمة' : 'Fill service account'}
            {' · '}
            {account.unitCode || (ar ? 'المبنى' : 'Building')}
            {' · '}
            {ar ? account.serviceAr : account.serviceEn}
          </h2>
          <button type="button" className="pu-btn" onClick={onClose}>
            {ar ? 'إغلاق' : 'Close'}
          </button>
        </header>
        {error ? (
          <p className="pu-error" role="alert">
            {error}
          </p>
        ) : null}
        <label className="pu-check">
          <input type="checkbox" checked={!absent} onChange={(event) => setAbsent(!event.target.checked)} />
          {absent ? (ar ? 'حالة الحساب: غير مفعل' : 'Account status: inactive') : ar ? 'حالة الحساب: مفعل' : 'Account status: active'}
        </label>
        {absent ? (
          <p className="pu-muted">
            {ar
              ? 'الحساب غير المفعّل لا يظهر في صفحة الحسابات.'
              : 'An inactive account does not appear on the accounts page.'}
          </p>
        ) : (
          <div className="pu-dialog__grid">
            <label>
              {ar ? 'رقم الحساب' : 'Account number'}
              <input name="accountNumber" dir="ltr" defaultValue={account.accountNumber || ''} />
            </label>
            <label>
              {ar ? 'العداد' : 'Meter'}
              <input name="meterNumber" dir="ltr" defaultValue={account.meterNumber || ''} />
            </label>
            <label>
              {ar ? 'نوع الدفع' : 'Billing'}
              <select name="billingMode" defaultValue={account.billingMode}>
                <option value="postpaid">{ar ? 'آجل الدفع' : 'Postpaid'}</option>
                <option value="prepaid">{ar ? 'مسبق الدفع' : 'Prepaid'}</option>
              </select>
            </label>
            <label>
              {ar ? 'صورة العداد' : 'Meter photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => setPhotoFile(event.target.files?.[0] ?? null)}
              />
            </label>
          </div>
        )}
        {photoUrl && !absent ? (
          <img className="pu-meter-photo" src={photoUrl} alt={ar ? 'صورة العداد' : 'Meter photo'} />
        ) : null}
        <button type="submit" className="pu-btn pu-btn--primary" disabled={busy || saving}>
          {ar ? 'حفظ الحساب' : 'Save account'}
        </button>
      </form>
    </div>
  );
}
