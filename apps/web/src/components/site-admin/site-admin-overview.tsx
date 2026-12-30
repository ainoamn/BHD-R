'use client';

import { useEffect, useState } from 'react';
import type { PlatformBillingStats, PlatformDiagnostics } from '@/lib/platform-admin-neon';

const CHECK_LABEL: Record<string, { ar: string; en: string }> = {
  ok: { ar: 'سليم', en: 'OK' },
  warn: { ar: 'تنبيه', en: 'Warn' },
  fail: { ar: 'عطل', en: 'Fail' },
  info: { ar: 'معلومة', en: 'Info' },
};

/** Admin home: live counts, subscription pulse, and system health. Settings stay on their own pages. */
export function SiteAdminOverview({ locale }: { locale: 'ar' | 'en'; root?: boolean }) {
  const ar = locale === 'ar';
  const [diagnostics, setDiagnostics] = useState<PlatformDiagnostics | null>(null);
  const [billing, setBilling] = useState<PlatformBillingStats | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { adminGet } = await import('@/components/site-admin/admin-fetch');
        const payload = await adminGet<PlatformDiagnostics>('/api/site-admin/diagnostics');
        if (!cancelled) setDiagnostics(payload);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    void (async () => {
      try {
        const { adminGet } = await import('@/components/site-admin/admin-fetch');
        const payload = await adminGet<PlatformBillingStats>('/api/site-admin/billing');
        if (!cancelled) setBilling(payload);
      } catch {
        /* billing is limited to the owner and plan managers */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const counts = diagnostics?.counts;
  const checks = diagnostics?.checks ?? [];
  const healthy = checks.filter((check) => check.status === 'ok' || check.status === 'info').length;

  return (
    <div className="sa-dash site-admin--wide">
      <header className="sa-dash__head">
        <div>
          <h1>{ar ? 'نظرة عامة' : 'Overview'}</h1>
          <p>
            {ar
              ? 'مؤشرات المنصة لحظياً: الحسابات والعقارات والاشتراكات وصحة التشغيل.'
              : 'Live platform indicators for accounts, properties, subscriptions, and operations.'}
          </p>
        </div>
        {diagnostics ? (
          <time dateTime={diagnostics.generatedAt} dir="ltr">
            {new Date(diagnostics.generatedAt).toLocaleString(ar ? 'ar-OM' : 'en-GB')}
          </time>
        ) : null}
      </header>

      {failed ? (
        <p className="sa-banner sa-banner--error" role="alert">
          {ar ? 'تعذّر تحميل المؤشرات.' : 'Could not load the indicators.'}
        </p>
      ) : null}

      <section className="sa-dash__kpis" aria-label={ar ? 'مؤشرات الأداء' : 'Performance indicators'}>
        {(
          [
            [ar ? 'المنشآت' : 'Organizations', counts?.organizations],
            [ar ? 'المستخدمون' : 'Users', counts?.users],
            [ar ? 'العقارات' : 'Properties', counts?.properties],
            [ar ? 'جلسات نشطة' : 'Active sessions', counts?.activeSessions],
            [ar ? 'طابور البريد' : 'Mail queue', counts?.openOutbox],
            [ar ? 'تدقيق 24 ساعة' : 'Audit 24h', counts?.auditLast24h],
          ] as Array<[string, number | undefined]>
        ).map(([label, value]) => (
          <article key={label} className="sa-dash__kpi">
            <span>{label}</span>
            <strong dir="ltr">{value ?? '—'}</strong>
          </article>
        ))}
      </section>

      {billing ? (
        <section className="sa-dash__panel" aria-label={ar ? 'الاشتراكات' : 'Subscriptions'}>
          <header>
            <h2>{ar ? 'الاشتراكات' : 'Subscriptions'}</h2>
          </header>
          <div className="sa-dash__kpis sa-dash__kpis--sub">
            <article className="sa-dash__kpi">
              <span>{ar ? 'الإيراد الشهري التقديري' : 'Estimated monthly'}</span>
              <strong dir="ltr">{billing.totals.estimatedMonthlyOmr} ر.ع</strong>
            </article>
            <article className="sa-dash__kpi">
              <span>{ar ? 'متأخر السداد' : 'Past due'}</span>
              <strong dir="ltr">{billing.totals.pastDue}</strong>
            </article>
            <article className="sa-dash__kpi">
              <span>{ar ? 'تجريبي' : 'Trial'}</span>
              <strong dir="ltr">{billing.totals.trial}</strong>
            </article>
            <article className="sa-dash__kpi">
              <span>{ar ? 'موقوف' : 'Suspended'}</span>
              <strong dir="ltr">{billing.totals.suspended}</strong>
            </article>
          </div>
        </section>
      ) : null}

      <section className="sa-dash__panel" aria-label={ar ? 'صحة النظام' : 'System health'}>
        <header>
          <h2>{ar ? 'صحة النظام' : 'System health'}</h2>
          {checks.length ? (
            <span>
              {healthy}/{checks.length} {ar ? 'سليم' : 'healthy'}
            </span>
          ) : null}
        </header>
        {checks.length ? (
          <ul className="sa-dash__checks">
            {checks.map((check) => (
              <li key={check.id} className={`is-${check.status}`}>
                <strong>{ar ? check.labelAr : check.labelEn}</strong>
                <span>{ar ? check.detailAr : check.detailEn}</span>
                <em>{ar ? CHECK_LABEL[check.status]?.ar : CHECK_LABEL[check.status]?.en}</em>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sa-dash__empty">{ar ? 'جارٍ فحص النظام…' : 'Checking the system…'}</p>
        )}
      </section>
    </div>
  );
}
