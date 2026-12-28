'use client';

import { Link } from '@/i18n/navigation';
import { startTransition, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';

const MaintenanceTrackingMonitor = dynamic(
  () => import('@/components/maintenance-tracking').then((m) => m.MaintenanceTrackingMonitor),
  { ssr: false },
);
import { AccountingHub } from '@/components/accounting/accounting-hub';
import { ApprovalsHub } from '@/components/approvals-hub';
import { ContactsBoard } from '@/components/contacts-board';
import { LegalCasesBoard } from '@/components/legal-cases-board';
import { WorkTasksBoard } from '@/components/work-tasks-board';
import { OperationsWorkspaceClient } from '@/components/operations-workspace-client';
import { PortalPageContext } from '@/components/portal-page';
import { PropertySectionRecords } from '@/components/property-section-records';
import { TeamManager } from '@/components/team-manager';
import { OwnerMaintenanceWorkspace } from '@/components/tenant-maintenance-board';
import { RoutedRequestsBoard } from '@/components/routed-requests-board';
import { TenantSpaceHost } from '@/components/tenant-space-host';
import { TermsWorkspaceClient } from '@/components/terms-workspace-client';
import type { TermsWorkspacePayload } from '@/components/booking-terms-workspace-view';
import {
  type OperationsSection,
  type OperationsWorkspacePayload,
} from '@/lib/portal-ops-types';
import { isPortalTermsPath, opsSectionFromPortalPath } from '@/lib/portal-ops-path';
import { useSoftPortalPathname } from '@/lib/soft-portal-nav';
import { tenantSoftViewFromPath } from '@/lib/tenant-soft-nav';
import type { PortalRole } from '@/lib/types';

export function opsSectionFromPathname(
  pathname: string,
  portal: PortalRole,
): OperationsSection | null {
  return opsSectionFromPortalPath(pathname, portal);
}

/**
 * Panels live in this shared layout, so switching only changes visibility.
 * Allowed sections idle-premount after load; data is warmed into the client cache.
 */
function SectionUnavailable({
  portal,
  locale,
  lawyer,
}: {
  portal: PortalRole;
  locale: 'ar' | 'en';
  lawyer: boolean;
}) {
  const ar = locale === 'ar';
  return (
    <section className="portal-denied" role="status">
      <h1>{ar ? 'هذا القسم غير متاح لحسابك' : 'This section is not available to your account'}</h1>
      <p>
        {lawyer
          ? ar
            ? 'حساب المحامي يطّلع على القضايا المسندة إليه فقط.'
            : 'A lawyer account sees only the cases assigned to it.'
          : ar
            ? 'صلاحيات حسابك لا تشمل هذا القسم. اطلب الصلاحية من مالك الحساب إن احتجتها.'
            : 'Your permissions do not include this section. Ask the account owner if you need it.'}
      </p>
      <Link className="button button--primary" href={lawyer ? `/${portal}/legal` : `/${portal}`}>
        {lawyer ? (ar ? 'فتح القضايا' : 'Open cases') : ar ? 'لوحة التحكم' : 'Dashboard'}
      </Link>
    </section>
  );
}

export function PortalMainSlot({
  portal,
  locale,
  viewerId,
  sections,
  legalManage = false,
  lawyer = false,
  initialOps = null,
  initialTerms = null,
  children,
}: {
  portal: PortalRole;
  locale: 'ar' | 'en';
  viewerId?: string;
  /** Sections this viewer may open; any other shows a notice instead of an empty workspace. */
  sections: readonly OperationsSection[];
  /** May open legal cases (`legal.manage`). */
  legalManage?: boolean;
  /** An external lawyer limited to their own cases. */
  lawyer?: boolean;
  /** Hard-refresh SSR seed for the active ops section (avoids empty→fetch flash). */
  initialOps?: {
    section: OperationsSection;
    payload: OperationsWorkspacePayload;
  } | null;
  /** Hard-refresh SSR seed for /owner/terms and /developer/terms. */
  initialTerms?: TermsWorkspacePayload | null;
  children: ReactNode;
}) {
  const pathname = useSoftPortalPathname();
  const section = opsSectionFromPathname(pathname, portal);
  const tenantSoft = portal === 'tenant' ? tenantSoftViewFromPath(pathname) : null;
  const termsSoft =
    (portal === 'owner' || portal === 'developer') && isPortalTermsPath(pathname, portal);
  // Premount for owner/developer so soft-nav to /terms never paints a blank frame.
  const [termsHostMounted, setTermsHostMounted] = useState(
    () => Boolean(termsSoft) || portal === 'owner' || portal === 'developer',
  );
  // Keep soft pane for terms only once the host is mounted — otherwise the main area blanks.
  const softPane = Boolean(section || tenantSoft || (termsSoft && termsHostMounted));
  const allowedKey = useMemo(() => sections.join(','), [sections]);
  const allowed = useMemo(
    () => allowedKey.split(',').filter(Boolean) as OperationsSection[],
    [allowedKey],
  );
  const [visited, setVisited] = useState<OperationsSection[]>(() =>
    section && allowed.includes(section) ? [section] : [],
  );
  const [tenantHostMounted, setTenantHostMounted] = useState(() => Boolean(tenantSoft));
  const [termsPayload, setTermsPayload] = useState<TermsWorkspacePayload | null>(
    () => initialTerms,
  );
  const [pages, setPages] = useState<Record<string, ReactNode>>({});
  const register = useCallback((path: string, content: ReactNode) => {
    // Keep-alive copy for soft-nav back. Active route paints from live `children`
    // so LiveSync refresh does not remount the visible tree via setState.
    startTransition(() => {
      setPages((current) => ({ ...current, [path]: content }));
    });
  }, []);

  if (termsSoft && !termsHostMounted) {
    setTermsHostMounted(true);
  }

  useEffect(() => {
    if (!section || !allowed.includes(section)) return;
    setVisited((current) => (current.includes(section) ? current : [...current, section]));
  }, [section, allowedKey]); // eslint-disable-line react-hooks/exhaustive-deps -- allowedKey tracks allowed

  // Idle-premount every allowed ops pane so the first soft-nav only flips `hidden`.
  useEffect(() => {
    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      setVisited((current) => {
        const next = new Set(current);
        for (const id of allowed) next.add(id);
        return [...next];
      });
    };
    let idleHandle: number | null = null;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleHandle = window.requestIdleCallback(warm, { timeout: 1_200 });
    } else {
      timeoutHandle = setTimeout(warm, 400);
    }
    return () => {
      cancelled = true;
      if (idleHandle != null && typeof window !== 'undefined' && 'cancelIdleCallback' in window) {
        window.cancelIdleCallback(idleHandle);
      }
      if (timeoutHandle != null) clearTimeout(timeoutHandle);
    };
  }, [allowedKey]); // eslint-disable-line react-hooks/exhaustive-deps -- allowedKey tracks allowed

  useEffect(() => {
    if (!tenantSoft) return;
    setTenantHostMounted(true);
  }, [tenantSoft]);

  useEffect(() => {
    if (!termsSoft) return;
    setTermsHostMounted(true);
  }, [termsSoft]);

  useEffect(() => {
    if (initialTerms) setTermsPayload(initialTerms);
  }, [initialTerms]);

  const panels = visited.filter((id) => allowed.includes(id));
  return (
    <PortalPageContext.Provider value={register}>
      {portal === 'tenant' || (portal === 'owner' && sections.includes('maintenance')) ? (
        <MaintenanceTrackingMonitor
          portal={portal}
          locale={locale}
          {...(viewerId ? { viewerId } : {})}
        />
      ) : null}
      {/* Live RSC for the active route; hide only while soft panes own the main area. */}
      <div hidden={softPane} inert={softPane || undefined} aria-hidden={softPane || undefined}>
        {children}
      </div>
      {Object.entries(pages).map(([path, content]) => (
        <div
          key={path}
          className="portal-persisted-page"
          // Keep-alive mounts only — never paint. Live `children` owns the viewport.
          // (Previously inactive pages like the dashboard stayed visible under detail routes.)
          hidden
          inert
          aria-hidden
        >
          {content}
        </div>
      ))}
      {tenantHostMounted ? (
        <div
          className="portal-persisted-panel"
          hidden={!tenantSoft}
          inert={!tenantSoft}
          aria-hidden={!tenantSoft || undefined}
        >
          <TenantSpaceHost locale={locale} active={Boolean(tenantSoft)} />
        </div>
      ) : null}
      {termsHostMounted && (portal === 'owner' || portal === 'developer') ? (
        <div
          className="portal-persisted-panel"
          hidden={!termsSoft}
          inert={!termsSoft}
          aria-hidden={!termsSoft || undefined}
        >
          <TermsWorkspaceClient
            locale={locale}
            portal={portal}
            active={Boolean(termsSoft)}
            initialPayload={termsPayload}
          />
        </div>
      ) : null}
      {panels.map((panel) => (
        <div
          key={panel}
          className="portal-persisted-panel"
          hidden={panel !== section}
          inert={panel !== section}
          aria-hidden={panel !== section || undefined}
        >
          {portal === 'owner' &&
          sections.includes(panel) &&
          (panel === 'accounting' ||
            panel === 'contracts' ||
            panel === 'properties' ||
            panel === 'team' ||
            panel === 'tasks') ? (
            <RoutedRequestsBoard locale={locale} active={panel === section} department={panel} />
          ) : null}
          {!sections.includes(panel) ? (
            <SectionUnavailable portal={portal} locale={locale} lawyer={lawyer} />
          ) : panel === 'team' ? (
            <TeamManager locale={locale} active={panel === section} />
          ) : panel === 'accounting' ? (
            <AccountingHub portal={portal} locale={locale} active={panel === section} />
          ) : panel === 'maintenance' && portal === 'owner' ? (
            <OwnerMaintenanceWorkspace
              locale={locale}
              active={panel === section}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
            />
          ) : panel === 'tasks' && (portal === 'owner' || portal === 'developer') ? (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              allowCreate={false}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
              listOverride={
                <WorkTasksBoard portal={portal} locale={locale} active={panel === section} />
              }
            />
          ) : panel === 'legal' && (portal === 'owner' || portal === 'developer') ? (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              allowCreate={legalManage}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
              listOverride={
                <LegalCasesBoard
                  portal={portal}
                  locale={locale}
                  active={panel === section}
                  lawyer={lawyer}
                />
              }
            />
          ) : panel === 'contacts' && portal === 'owner' ? (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
              listOverride={
                <ContactsBoard portal={portal} locale={locale} active={panel === section} />
              }
            />
          ) : panel === 'approvals' ? (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              allowCreate={false}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
              listOverride={
                <ApprovalsHub portal={portal} locale={locale} active={panel === section} />
              }
            />
          ) : panel === 'bookings' && (portal === 'owner' || portal === 'developer') ? (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
              listOverride={
                <PropertySectionRecords
                  portal={portal}
                  propertyId={null}
                  section="bookings"
                  locale={locale}
                  active={panel === section}
                />
              }
            />
          ) : (
            <OperationsWorkspaceClient
              portal={portal}
              section={panel}
              locale={locale}
              active={panel === section}
              initialPayload={initialOps?.section === panel ? initialOps.payload : null}
            />
          )}
        </div>
      ))}
    </PortalPageContext.Provider>
  );
}
