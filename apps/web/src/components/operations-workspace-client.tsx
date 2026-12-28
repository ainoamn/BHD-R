'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { PortalRole } from '@/lib/types';
import type { OperationsSection, OperationsWorkspacePayload } from '@/lib/portal-ops-types';
import {
  emptyOpsPayload,
  fetchOpsPayload,
  fetchOpsPayloadFresh,
  getOpsCache,
  isOpsCacheFresh,
  setOpsCache,
} from '@/lib/portal-ops-client-cache';
import { LIVE_CHANGE_EVENT } from '@/lib/live-sync-shared';
import { OperationsConsole } from './operations-console';

const OwnerRequestsBoard = dynamic(
  () => import('./owner-requests-board').then((module) => module.OwnerRequestsBoard),
  { ssr: false },
);

function resolvePayload(
  portal: PortalRole,
  section: OperationsSection,
  locale: 'ar' | 'en',
): OperationsWorkspacePayload {
  return getOpsCache(portal, section) ?? emptyOpsPayload(locale);
}

/**
 * Soft-nav ops pane: always paints immediately from memory (or empty shell).
 * Never unmounts to a white boot screen when the section prop changes.
 */
export function OperationsWorkspaceClient({
  portal,
  section,
  locale,
  active = true,
  beforeList = null,
  listOverride = null,
  allowCreate = true,
  initialPayload = null,
}: {
  portal: PortalRole;
  section: OperationsSection;
  locale: 'ar' | 'en';
  active?: boolean;
  beforeList?: ReactNode;
  listOverride?: ReactNode;
  allowCreate?: boolean;
  /** Server-seeded payload for hard refresh — paints rows with the first HTML. */
  initialPayload?: OperationsWorkspacePayload | null;
}) {
  const [payload, setPayload] = useState<OperationsWorkspacePayload>(() => {
    const cached = getOpsCache(portal, section);
    if (cached) return cached;
    if (initialPayload) {
      setOpsCache(portal, section, initialPayload);
      return initialPayload;
    }
    return resolvePayload(portal, section, locale);
  });
  const [requestsUnavailable, setRequestsUnavailable] = useState(false);
  const useOriginalRequests = useCallback(() => setRequestsUnavailable(true), []);
  const [shownSection, setShownSection] = useState(section);
  // Suppress Nest/auth banners until the first real response for this section.
  const [statusReady, setStatusReady] = useState(
    () => Boolean(getOpsCache(portal, section) || initialPayload),
  );
  const [hydrating, setHydrating] = useState(
    () => !(getOpsCache(portal, section) || initialPayload),
  );

  if (section !== shownSection) {
    const next = resolvePayload(portal, section, locale);
    const hasCache = Boolean(getOpsCache(portal, section));
    setShownSection(section);
    setPayload(next);
    setStatusReady(hasCache);
    setHydrating(!hasCache);
  }

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    const hit = getOpsCache(portal, section);
    // Never trust a cached loadError — always refetch so a failed warm cannot
    // poison the visible pane after the section API recovers.
    if (hit && !hit.loadError) {
      setPayload(hit);
      setStatusReady(true);
      setHydrating(false);
      // SSR fast-first-paint omits badges/Nest enrichment — reconcile quietly.
      if (!isOpsCacheFresh(portal, section) || initialPayload) {
        void fetchOpsPayload(portal, section).then((fresh) => {
          if (cancelled || !fresh || fresh.loadError) return;
          // Never wipe SSR/warm rows with an empty "success" payload (scoped/timeout races).
          setPayload((current) => {
            if (fresh.records.length === 0 && current.records.length > 0) {
              return {
                ...fresh,
                records: current.records,
                recordsEmpty: false,
                summary: Object.keys(fresh.summary || {}).length ? fresh.summary : current.summary,
                context: { ...current.context, ...fresh.context },
              };
            }
            return fresh;
          });
        });
      }
    } else {
      setHydrating(true);
      void fetchOpsPayload(portal, section).then((fresh) => {
        if (cancelled) return;
        setPayload(fresh ?? { ...emptyOpsPayload(locale), loadError: true });
        setStatusReady(true);
        setHydrating(false);
      });
    }

    const onRefresh = (event: Event) => {
      const detail = (event as CustomEvent<{ portal: PortalRole; section: OperationsSection }>)
        .detail;
      if (!detail || detail.portal !== portal || detail.section !== section) return;
      setHydrating(true);
      void fetchOpsPayload(portal, section).then((fresh) => {
        if (cancelled) return;
        if (fresh) setPayload(fresh);
        setHydrating(false);
      });
    };
    window.addEventListener('bhd-r-ops-refresh', onRefresh);

    return () => {
      cancelled = true;
      window.removeEventListener('bhd-r-ops-refresh', onRefresh);
    };
  }, [portal, section, locale, active, initialPayload]);

  // Keep visited panes warm even while hidden so switching back shows fresh rows.
  useEffect(() => {
    let cancelled = false;
    const onLiveChange = () => {
      void fetchOpsPayloadFresh(portal, section).then((fresh) => {
        if (!cancelled && fresh && !fresh.loadError) {
          setPayload(fresh);
          setStatusReady(true);
          setHydrating(false);
        }
      });
    };
    window.addEventListener(LIVE_CHANGE_EVENT, onLiveChange);
    return () => {
      cancelled = true;
      window.removeEventListener(LIVE_CHANGE_EVENT, onLiveChange);
    };
  }, [portal, section]);

  return (
    <div className="portal-ops-pane" data-section={section}>
      <OperationsConsole
        active={active}
        portal={portal}
        section={section}
        locale={payload.locale || locale}
        records={payload.records}
        summary={payload.summary}
        secondary={payload.secondary}
        context={payload.context}
        apiOnline={statusReady ? payload.apiOnline : true}
        nestConfigured={payload.nestConfigured}
        recordsEmpty={hydrating ? false : payload.recordsEmpty}
        apiUnauthorized={statusReady ? payload.apiUnauthorized : false}
        dataFromDb={payload.dataFromDb}
        loading={hydrating}
        loadError={statusReady ? Boolean(payload.loadError) : false}
        beforeList={beforeList}
        listOverride={
          listOverride ??
          (portal === 'owner' && section === 'requests' && !requestsUnavailable ? (
            <OwnerRequestsBoard
              locale={locale}
              active={active}
              onUnavailable={useOriginalRequests}
            />
          ) : null)
        }
        allowCreate={allowCreate}
      />
    </div>
  );
}
