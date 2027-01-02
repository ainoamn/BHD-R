'use client';

import { useCallback, useEffect, useState } from 'react';
import type {
  FindingStatus,
  SecurityFinding,
  SecurityFindingsView,
} from '@/lib/security-findings-shared';

const STATUS_LABEL: Record<FindingStatus, { ar: string; en: string }> = {
  open: { ar: 'مفتوحة', en: 'Open' },
  in_progress: { ar: 'قيد المعالجة', en: 'In progress' },
  fixed: { ar: 'مُصلحة', en: 'Fixed' },
  accepted: { ar: 'مقبولة', en: 'Accepted' },
  false_positive: { ar: 'ليست ثغرة', en: 'False positive' },
};

function csrfToken(): string | undefined {
  return document.cookie
    .split('; ')
    .find((row) => row.startsWith('bhd_r_csrf='))
    ?.split('=')[1];
}

export function SecurityFindingsPanel({ locale }: { locale: 'ar' | 'en' }) {
  const ar = locale === 'ar';
  const [data, setData] = useState<SecurityFindingsView | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/site-admin/security/findings', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) throw new Error('fail');
      setData((await response.json()) as SecurityFindingsView);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function scan() {
    setBusy(true);
    setMessage(null);
    try {
      const csrf = csrfToken();
      const response = await fetch('/api/site-admin/security/findings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          ...(csrf ? { 'x-csrf-token': decodeURIComponent(csrf) } : {}),
        },
        body: '{}',
      });
      if (!response.ok) throw new Error('fail');
      setData((await response.json()) as SecurityFindingsView);
      setMessage(ar ? 'اكتمل الفحص وتحدّث السجل.' : 'Scan finished and the register was updated.');
    } catch {
      setMessage(ar ? 'تعذّر تشغيل الفحص.' : 'Could not run the scan.');
    } finally {
      setBusy(false);
    }
  }

  async function save(finding: SecurityFinding, status: FindingStatus, notes: string) {
    setBusy(true);
    setMessage(null);
    try {
      const csrf = csrfToken();
      const response = await fetch('/api/site-admin/security/findings', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'content-type': 'application/json',
          ...(csrf ? { 'x-csrf-token': decodeURIComponent(csrf) } : {}),
        },
        body: JSON.stringify({ id: finding.id, status, notes }),
      });
      if (!response.ok) throw new Error('fail');
      setData((await response.json()) as SecurityFindingsView);
      setMessage(ar ? 'حُفظت المتابعة.' : 'Tracking update saved.');
    } catch {
      setMessage(ar ? 'تعذّر حفظ المتابعة.' : 'Could not save the update.');
    } finally {
      setBusy(false);
    }
  }

  if (failed) {
    return (
      <p className="platform-admin__error">
        {ar ? 'تعذّر تحميل سجل الثغرات.' : 'Could not load the findings register.'}
      </p>
    );
  }
  if (!data) {
    return <p className="muted">{ar ? 'جارٍ تحميل سجل الثغرات…' : 'Loading findings…'}</p>;
  }

  const current = data.findings.find((row) => row.id === selected) ?? data.findings[0] ?? null;

  return (
    <section className="platform-admin__panel security-findings">
      <div className="security-findings__head">
        <div>
          <h2>{ar ? 'سجل الثغرات والمتابعة' : 'Vulnerability register'}</h2>
          <p className="muted">
            {ar
              ? 'فحص دفاعي للترويسات والصلاحيات والأسرار المضبوطة، مع حالة كل ملاحظة.'
              : 'Defensive checks for headers, access, and configured secrets, with a status for each note.'}
          </p>
        </div>
        <button type="button" className="platform-admin__ghost-btn" disabled={busy} onClick={() => void scan()}>
          {busy ? (ar ? 'جارٍ الفحص…' : 'Scanning…') : ar ? 'فحص الآن' : 'Scan now'}
        </button>
      </div>

      <div className="platform-admin__cards">
        <article className="platform-admin__card">
          <span>{ar ? 'ملاحظات مفتوحة' : 'Open notes'}</span>
          <strong dir="ltr">{data.openCount}</strong>
        </article>
        <article className="platform-admin__card">
          <span>{ar ? 'كل السجل' : 'All findings'}</span>
          <strong dir="ltr">{data.findings.length}</strong>
        </article>
        <article className="platform-admin__card">
          <span>{ar ? 'آخر فحص' : 'Last scan'}</span>
          <strong dir="ltr">{data.scannedAt ? data.scannedAt.slice(0, 16).replace('T', ' ') : '—'}</strong>
        </article>
      </div>

      {message ? <p className="platform-admin-security__msg">{message}</p> : null}

      {data.findings.length === 0 ? (
        <p className="muted">
          {ar ? 'لا يوجد سجل بعد. شغّل الفحص لإنشاء المتابعة.' : 'No register yet. Run a scan to start tracking.'}
        </p>
      ) : (
        <div className="security-findings__layout">
          <div className="platform-admin-table-wrap">
            <table className="platform-admin-table">
              <thead>
                <tr>
                  <th>{ar ? 'الملاحظة' : 'Finding'}</th>
                  <th>{ar ? 'الشدة' : 'Severity'}</th>
                  <th>{ar ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {data.findings.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <button type="button" className="security-findings__link" onClick={() => setSelected(row.id)}>
                        {ar ? row.titleAr : row.titleEn}
                      </button>
                    </td>
                    <td>{row.severity}</td>
                    <td>{ar ? STATUS_LABEL[row.status].ar : STATUS_LABEL[row.status].en}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {current ? <FindingEditor ar={ar} finding={current} busy={busy} onSave={save} /> : null}
        </div>
      )}

      {data.events.length > 0 ? (
        <div className="security-findings__history">
          <h3>{ar ? 'سجل المتابعة' : 'Tracking history'}</h3>
          <ul>
            {data.events.slice(0, 12).map((event) => (
              <li key={event.id}>
                <span dir="ltr">{event.createdAt.slice(0, 16).replace('T', ' ')}</span>
                <span>
                  {event.fromStatus ?? '—'} → {event.toStatus ?? '—'}
                </span>
                <span>{event.note}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function FindingEditor({
  ar,
  finding,
  busy,
  onSave,
}: {
  ar: boolean;
  finding: SecurityFinding;
  busy: boolean;
  onSave: (finding: SecurityFinding, status: FindingStatus, notes: string) => Promise<void>;
}) {
  const [status, setStatus] = useState<FindingStatus>(finding.status);
  const [notes, setNotes] = useState(finding.notes);

  useEffect(() => {
    setStatus(finding.status);
    setNotes(finding.notes);
  }, [finding]);

  return (
    <form
      className="security-findings__editor"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(finding, status, notes);
      }}
    >
      <strong>{ar ? finding.titleAr : finding.titleEn}</strong>
      <p>{ar ? finding.detailAr : finding.detailEn}</p>
      <p className="muted" dir="ltr">
        {finding.checkKey} · {finding.evidence}
      </p>
      <label>
        {ar ? 'الحالة' : 'Status'}
        <select value={status} onChange={(event) => setStatus(event.target.value as FindingStatus)}>
          {(Object.keys(STATUS_LABEL) as FindingStatus[]).map((key) => (
            <option key={key} value={key}>
              {ar ? STATUS_LABEL[key].ar : STATUS_LABEL[key].en}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ar ? 'ملاحظة المتابعة' : 'Tracking note'}
        <textarea value={notes} maxLength={1000} onChange={(event) => setNotes(event.target.value)} />
      </label>
      <button type="submit" disabled={busy}>
        {ar ? 'حفظ المتابعة' : 'Save tracking'}
      </button>
    </form>
  );
}
