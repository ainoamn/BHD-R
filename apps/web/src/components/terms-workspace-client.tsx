'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@bhd-r/ui';
import {
  BookingTermsWorkspaceView,
  type TermsWorkspacePayload,
} from '@/components/booking-terms-workspace-view';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';

/**
 * Soft-nav host for /owner/terms and /developer/terms.
 * Hard refresh seeds `initialPayload` from PortalShell so the page does not flash empty.
 */
export function TermsWorkspaceClient({
  locale,
  portal,
  active = true,
  initialPayload = null,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  active?: boolean;
  initialPayload?: TermsWorkspacePayload | null;
}) {
  const [payload, setPayload] = useState<TermsWorkspacePayload | null>(() => initialPayload);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (initialPayload) {
      setPayload(initialPayload);
      setLoadError(false);
    }
  }, [initialPayload]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const load = () => {
      void (async () => {
        try {
          const response = await fetch(
            `/api/portal/terms?portal=${encodeURIComponent(portal)}&locale=${encodeURIComponent(locale)}`,
            {
              method: 'GET',
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(20_000),
            },
          );
          if (!response.ok) throw new Error(`terms ${response.status}`);
          const body = (await response.json()) as TermsWorkspacePayload;
          if (!cancelled) {
            setPayload(body);
            setLoadError(false);
          }
        } catch {
          if (!cancelled && !payload) setLoadError(true);
        }
      })();
    };
    if (!payload) load();
    const onLive = () => load();
    window.addEventListener(LIVE_CHANGE_EVENT, onLive);
    return () => {
      cancelled = true;
      window.removeEventListener(LIVE_CHANGE_EVENT, onLive);
    };
  }, [active, payload, portal, locale]);

  if (!active) return null;

  const ar = locale === 'ar';
  if (payload) {
    return <BookingTermsWorkspaceView locale={locale} portal={portal} payload={payload} />;
  }
  if (loadError) {
    return (
      <div className="ops-workspace ops-workspace--terms ops-workspace--exec">
        <div className="form-shell booking-terms-overview">
          <p className="notice notice--error" role="alert">
            {ar
              ? 'تعذّر تحميل الشروط والأحكام مؤقتاً — أعد تحميل الصفحة.'
              : 'Could not load terms right now — reload the page.'}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="ops-workspace ops-workspace--terms ops-workspace--exec">
      <EmptyState
        title={ar ? 'جاري تحميل الشروط…' : 'Loading terms…'}
        description={
          ar ? 'نجهّز الصيغة الموحدة وشروط العقارات.' : 'Preparing the shared template and property terms.'
        }
      />
    </div>
  );
}
