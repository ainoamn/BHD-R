'use client';

import { useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { pushSoftPortalUrl } from '@/lib/soft-portal-nav';
import type { PlatformBillingStats, PlatformDiagnostics } from '@/lib/platform-admin-neon';

type Tone = 'teal' | 'navy' | 'gold' | 'forest' | 'amber' | 'coral';

function RingMeter({
  valueLabel,
  label,
  percent,
  tone,
  size = 'sm',
}: {
  valueLabel: string;
  label: string;
  percent: number;
  tone: Tone;
  size?: 'lg' | 'md' | 'sm';
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  return (
    <div
      className={`obd-ring obd-ring--${size} obd-ring--${tone}`}
      style={{ background: `conic-gradient(var(--obd-ring-fill) ${pct}%, var(--obd-ring-track) 0)` }}
      aria-label={`${label}: ${valueLabel}`}
    >
      <div className="obd-ring__core">
        <strong>{valueLabel}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

function softNav(event: React.MouseEvent<HTMLAnchorElement>) {
  if (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  ) {
    event.preventDefault();
    pushSoftPortalUrl(event.currentTarget.href);
  }
}

/** Admin home in the same executive layout as the owner dashboard. */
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
  const healthPct = checks.length ? Math.round((healthy / checks.length) * 100) : 0;
  const todayLabel = new Intl.DateTimeFormat(ar ? 'ar-OM' : 'en-OM', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date());

  const kpis: Array<{
    key: string;
    label: string;
    value: string;
    hint: string;
    href: string;
    tone: Tone;
    percent: number;
  }> = [
    {
      key: 'orgs',
      label: ar ? 'المنشآت' : 'Organizations',
      value: counts ? String(counts.organizations) : '—',
      hint: ar ? 'حسابات العملاء على المنصة' : 'Client accounts on the platform',
      href: '/admin/accounting',
      tone: 'teal',
      percent: counts ? Math.min(100, counts.organizations * 12) : 0,
    },
    {
      key: 'users',
      label: ar ? 'المستخدمون' : 'Users',
      value: counts ? String(counts.users) : '—',
      hint: ar ? 'الحسابات المسجّلة' : 'Registered accounts',
      href: '/admin/users',
      tone: 'navy',
      percent: counts ? Math.min(100, counts.users * 12) : 0,
    },
    {
      key: 'properties',
      label: ar ? 'العقارات' : 'Properties',
      value: counts ? String(counts.properties) : '—',
      hint: ar ? 'العقارات المسجّلة' : 'Registered properties',
      href: '/admin/diagnostics',
      tone: 'forest',
      percent: counts ? Math.min(100, counts.properties * 8) : 0,
    },
    {
      key: 'sessions',
      label: ar ? 'جلسات نشطة' : 'Active sessions',
      value: counts ? String(counts.activeSessions) : '—',
      hint: ar ? 'دخول ساري الآن' : 'Signed in right now',
      href: '/admin/security',
      tone: 'gold',
      percent: counts && counts.users ? Math.min(100, (counts.activeSessions / counts.users) * 100) : 0,
    },
  ];

  return (
    <div className="obd">
      <header className="obd-head">
        <div className="obd-head__copy">
          <p className="obd-head__kicker">
            {ar ? 'تحكم الموقع' : 'Site control'}
            <span aria-hidden="true">·</span>
            {todayLabel}
          </p>
          <h1>{ar ? 'نظرة عامة' : 'Overview'}</h1>
          <p className="obd-head__meta">
            {diagnostics
              ? `${ar ? 'آخر تحديث' : 'Updated'}: ${new Date(diagnostics.generatedAt).toLocaleString(ar ? 'ar-OM' : 'en-GB')}`
              : ar
                ? 'مؤشرات المنصة والاشتراكات وصحة التشغيل.'
                : 'Platform, subscription, and operations indicators.'}
          </p>
        </div>
        <div className="obd-head__actions">
          <Link href="/admin/diagnostics" className="obd-btn obd-btn--solid" onClick={softNav}>
            {ar ? 'تشخيص النظام' : 'Diagnostics'}
          </Link>
          <Link href="/admin/billing" className="obd-btn obd-btn--line" onClick={softNav}>
            {ar ? 'الاشتراكات' : 'Subscriptions'}
          </Link>
        </div>
      </header>

      {failed ? (
        <p className="sa-banner sa-banner--error" role="alert">
          {ar ? 'تعذّر تحميل المؤشرات.' : 'Could not load the indicators.'}
        </p>
      ) : null}

      <section className="obd-kpis" aria-label={ar ? 'مؤشرات الأداء' : 'Performance indicators'}>
        {kpis.map((kpi) => (
          <Link key={kpi.key} href={kpi.href} className={`obd-kpi obd-kpi--${kpi.tone}`} onClick={softNav}>
            <div className="obd-kpi__text">
              <span className="obd-kpi__label">{kpi.label}</span>
              <strong className="obd-kpi__value">{kpi.value}</strong>
              <span className="obd-kpi__hint">{kpi.hint}</span>
            </div>
            <RingMeter valueLabel={kpi.value} label="" percent={kpi.percent} tone={kpi.tone} size="sm" />
          </Link>
        ))}
      </section>

      <div className="obd-main">
        <section className="obd-panel obd-panel--insights" aria-label={ar ? 'صحة النظام' : 'System health'}>
          <div className="obd-panel__head">
            <div>
              <h2>{ar ? 'صحة النظام' : 'System health'}</h2>
              <p>{ar ? 'فحص الخدمات والطوابير والجلسات.' : 'Services, queues, and sessions.'}</p>
            </div>
            <Link href="/admin/diagnostics" className="obd-panel__link" onClick={softNav}>
              {ar ? 'التفاصيل' : 'Details'}
            </Link>
          </div>
          <div className="obd-insights">
            <div className="obd-insights__hero">
              <RingMeter
                valueLabel={`${healthPct}%`}
                label={ar ? 'سليم' : 'Healthy'}
                percent={healthPct}
                tone="teal"
                size="lg"
              />
              <ul className="obd-insights__legend">
                <li>
                  <i className="obd-dot obd-dot--forest" aria-hidden="true" />
                  <span>{ar ? 'طابور البريد' : 'Mail queue'}</span>
                  <strong>{counts?.openOutbox ?? '—'}</strong>
                </li>
                <li>
                  <i className="obd-dot obd-dot--gold" aria-hidden="true" />
                  <span>{ar ? 'تدقيق 24 ساعة' : 'Audit 24h'}</span>
                  <strong>{counts?.auditLast24h ?? '—'}</strong>
                </li>
                <li>
                  <i className="obd-dot obd-dot--navy" aria-hidden="true" />
                  <span>{ar ? 'فحوصات سليمة' : 'Healthy checks'}</span>
                  <strong>{checks.length ? `${healthy}/${checks.length}` : '—'}</strong>
                </li>
              </ul>
            </div>
            <div className="obd-rings" aria-label={ar ? 'مؤشرات التشغيل' : 'Operations indicators'}>
              <RingMeter
                valueLabel={String(counts?.openOutbox ?? '—')}
                label={ar ? 'البريد' : 'Outbox'}
                percent={counts ? Math.max(8, 100 - Math.min(100, counts.openOutbox)) : 0}
                tone="amber"
                size="md"
              />
              <RingMeter
                valueLabel={String(counts?.auditLast24h ?? '—')}
                label={ar ? 'التدقيق' : 'Audit'}
                percent={counts ? Math.min(100, counts.auditLast24h) : 0}
                tone="navy"
                size="md"
              />
              <RingMeter
                valueLabel={String(counts?.activeSessions ?? '—')}
                label={ar ? 'الجلسات' : 'Sessions'}
                percent={counts && counts.users ? Math.min(100, (counts.activeSessions / Math.max(counts.users, 1)) * 100) : 0}
                tone="coral"
                size="md"
              />
            </div>
          </div>
        </section>

        <section className="obd-panel obd-panel--finance" aria-label={ar ? 'الاشتراكات' : 'Subscriptions'}>
          <div className="obd-panel__head">
            <div>
              <h2>{ar ? 'الاشتراكات' : 'Subscriptions'}</h2>
              <p>{ar ? 'نبض الباقات والإيراد التقديري.' : 'Plan pulse and estimated revenue.'}</p>
            </div>
            <Link href="/admin/billing" className="obd-panel__link" onClick={softNav}>
              {ar ? 'الإحصائيات' : 'Stats'}
            </Link>
          </div>
          <div className="obd-finance">
            <RingMeter
              valueLabel={billing ? `${billing.totals.organizations}` : '—'}
              label={ar ? 'منشآت' : 'Orgs'}
              percent={billing ? Math.min(100, billing.totals.organizations * 12) : 0}
              tone="teal"
              size="md"
            />
            <div className="obd-finance__body">
              <p className="obd-finance__label">{ar ? 'الإيراد الشهري التقديري' : 'Estimated monthly'}</p>
              <strong className="obd-finance__value">
                {billing ? `${billing.totals.estimatedMonthlyOmr} ر.ع` : '—'}
              </strong>
              <div className="obd-finance__stats">
                <div>
                  <span>{ar ? 'متأخر السداد' : 'Past due'}</span>
                  <strong>{billing?.totals.pastDue ?? '—'}</strong>
                </div>
                <div>
                  <span>{ar ? 'تجريبي' : 'Trial'}</span>
                  <strong>{billing?.totals.trial ?? '—'}</strong>
                </div>
                <div>
                  <span>{ar ? 'موقوف' : 'Suspended'}</span>
                  <strong>{billing?.totals.suspended ?? '—'}</strong>
                </div>
                <div>
                  <span>{ar ? 'المنشآت' : 'Organizations'}</span>
                  <strong>{billing?.totals.organizations ?? '—'}</strong>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
