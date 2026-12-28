'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { OwnerTenantRequests } from '@/components/owner-tenant-requests';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import type { OwnerTenantRequest } from '@/lib/tenant-requests-shared';

type Loaded = { requests: OwnerTenantRequest[]; allowed: boolean; canRecordPayments: boolean };

/** The owner requests page uses the same review interface as tenant requests. */
export function OwnerRequestsBoard({
  locale,
  active,
  onUnavailable,
}: {
  locale: 'ar' | 'en';
  active: boolean;
  onUnavailable: () => void;
}) {
  const ar = locale === 'ar';
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const sequence = useRef(0);

  const load = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const response = await fetch('/api/owner/tenant-requests?includeManual=1', {
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as Loaded;
      if (current !== sequence.current) return;
      if (!next.allowed) {
        onUnavailable();
        return;
      }
      setData(next);
      setFailed(false);
    } catch {
      if (current === sequence.current) setFailed(true);
    }
  }, [onUnavailable]);

  useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(window.location.search);
    const asked =
      params.get('focus') ?? params.get('requestId') ?? params.get('request') ?? params.get('id');
    setFocus(asked && /^[0-9a-f-]{36}$/i.test(asked) ? asked : null);
    void load();
    const onRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ portal?: string; section?: string } | null>).detail;
      if (detail?.portal && detail.portal !== 'owner') return;
      if (detail?.section && detail.section !== 'requests') return;
      void load();
    };
    const onLive = () => void load();
    window.addEventListener('bhd-r-ops-refresh', onRefresh);
    window.addEventListener(LIVE_CHANGE_EVENT, onLive);
    return () => {
      window.removeEventListener('bhd-r-ops-refresh', onRefresh);
      window.removeEventListener(LIVE_CHANGE_EVENT, onLive);
    };
  }, [active, load]);

  return (
    <section className="owner-requests-board" aria-label={ar ? 'الطلبات' : 'Requests'}>
      {failed ? (
        <p className="tenant-notice" role="alert">
          {ar ? 'تعذّر تحميل الطلبات الآن.' : 'Could not load requests right now.'}{' '}
          <button type="button" className="button button--quiet button--tiny" onClick={() => void load()}>
            {ar ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </p>
      ) : null}
      {data ? (
        <OwnerTenantRequests
          requests={data.requests}
          locale={locale}
          focus={focus}
          canRecordPayments={data.canRecordPayments}
          onChanged={() => void load()}
        />
      ) : !failed ? (
        <p className="muted" role="status">
          {ar ? 'جارٍ تحميل الطلبات…' : 'Loading requests…'}
        </p>
      ) : null}
    </section>
  );
}
