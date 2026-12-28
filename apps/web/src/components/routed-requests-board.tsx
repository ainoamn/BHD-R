'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { OwnerTenantRequests } from '@/components/owner-tenant-requests';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { REQUEST_DEPARTMENTS, type RequestDepartment } from '@/lib/request-routing-shared';
import { OPEN_TENANT_REQUEST, type OwnerTenantRequest } from '@/lib/tenant-requests-shared';

type Loaded = { requests: OwnerTenantRequest[]; allowed: boolean; canRecordPayments: boolean };

export function RoutedRequestsBoard({
  locale,
  active,
  department,
}: {
  locale: 'ar' | 'en';
  active: boolean;
  department: RequestDepartment;
}) {
  const ar = locale === 'ar';
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/owner/tenant-requests?department=${department}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      setData((await response.json()) as Loaded);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [department]);

  useEffect(() => {
    if (!active) return;
    const syncFocus = () => {
      const params = new URLSearchParams(window.location.search);
      const asked = params.get('focus');
      const next = asked && /^[0-9a-f-]{36}$/i.test(asked) ? asked : null;
      setFocus(next);
      if (next) setExpanded(true);
    };
    syncFocus();
    void load();
    const refresh = () => void load();
    window.addEventListener(LIVE_CHANGE_EVENT, refresh);
    window.addEventListener('bhd-r-ops-refresh', refresh);
    window.addEventListener('popstate', syncFocus);
    return () => {
      window.removeEventListener(LIVE_CHANGE_EVENT, refresh);
      window.removeEventListener('bhd-r-ops-refresh', refresh);
      window.removeEventListener('popstate', syncFocus);
    };
  }, [active, load]);

  if (data && !data.allowed) return null;
  const requests = data?.requests ?? [];
  const open = requests.filter((item) => OPEN_TENANT_REQUEST.has(item.status)).length;
  const target = REQUEST_DEPARTMENTS[department];

  // Keep other department pages compact when there are no transferred requests.
  if (department !== 'maintenance' && !failed && (!data || !requests.length)) return null;

  return (
    <details
      className="routed-requests-board"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <span>
          {department === 'maintenance'
            ? ar
              ? 'طلبات الصيانة المعتمدة والمحالة إلى فريق الصيانة'
              : 'Approved maintenance requests transferred to the maintenance team'
            : ar
              ? `الطلبات المعتمدة والمحالة إلى ${target.ar}`
              : `Approved requests transferred to ${target.en}`}
        </span>
        {data ? <span className="routed-requests-board__count">{open}</span> : null}
      </summary>
      <div className="routed-requests-board__body">
        {failed ? (
          <p className="tenant-notice" role="alert">
            {ar ? 'تعذّر تحميل الطلبات المحالة الآن.' : 'Could not load transferred requests right now.'}{' '}
            <button type="button" className="file-link-button" onClick={() => void load()}>
              {ar ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </p>
        ) : null}
        {!data ? (
          !failed ? <p className="muted">{ar ? 'جارٍ التحميل…' : 'Loading…'}</p> : null
        ) : requests.length ? (
          <OwnerTenantRequests
            key={focus ?? 'all'}
            requests={requests}
            locale={locale}
            focus={focus}
            canRecordPayments={data.canRecordPayments}
            onChanged={() => void load()}
            showReports={false}
            department={department}
          />
        ) : (
          <p className="muted">
            {ar
              ? 'تظهر هنا الطلبات فور اعتمادها وتحويلها إلى هذا القسم.'
              : 'Requests appear here as soon as they are approved and transferred to this department.'}{' '}
            <Link href="/owner/tenant-requests" prefetch={false}>
              {ar ? 'طلبات المستأجرين' : 'Tenant requests'}
            </Link>
          </p>
        )}
      </div>
    </details>
  );
}
