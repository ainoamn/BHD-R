import { cookies, headers } from 'next/headers';
import type { TermsWorkspacePayload } from './booking-terms-workspace-view';
import { LiveSync } from './live-sync';
import { PortalNav } from './portal-nav';
import { NestKeepAlive } from './nest-keep-alive';
import { NavigationProgress } from './navigation-progress';
import { PortalRoutePrefetch } from './portal-route-prefetch';
import { PortalMainSlot } from './portal-main-slot';
import { canOpenSection, lawyerParty } from '@/lib/portal-access';
import {
  isPortalTermsPath,
  OPS_SSR_SEED_SECTIONS,
  opsSectionFromPortalPath,
} from '@/lib/portal-ops-path';
import { opsSectionsForPortal, type OperationsWorkspacePayload } from '@/lib/portal-ops-types';
import { loadOperationsWorkspacePayload } from '@/lib/portal-ops-workspace';
import { loadOwnerTermsWorkspace } from '@/lib/owner-terms-workspace';
import { PORTAL_NAV_COOKIE } from '@/lib/portal-nav-state';
import { isStaysPlatformEnabled } from '@/lib/stays-flags';
import { requirePortalShell } from '@/lib/viewer';
import type { PortalRole } from '@/lib/types';
import { TenantCorrectionLockScreen } from '@/components/tenant-correction-lock-screen';
import { loadTenantCorrectionLock } from '@/lib/tenant-correction-lock-neon';
import {
  EMPTY_TENANT_CORRECTION_LOCK,
  tenantCorrectionNoticePath,
  tenantCorrectionPathAllowed,
} from '@/lib/tenant-correction-lock';

export async function PortalShell({
  locale,
  portal,
  children,
}: {
  locale: string;
  portal: PortalRole;
  children: React.ReactNode;
}) {
  const viewer = await requirePortalShell(locale, portal);
  const loc = locale === 'en' ? 'en' : 'ar';
  const staysEnabled = (portal === 'owner' || portal === 'developer') && isStaysPlatformEnabled();
  const { readSitePagesPublic, viewerCanPreviewDisabledPages } = await import('@/lib/site-control-neon');
  const { readClaims } = await import('@/lib/portal-ops-data');
  const [pagesView, previewPages] = await Promise.all([
    readSitePagesPublic().catch(() => null),
    readClaims()
      .then((claims) => viewerCanPreviewDisabledPages(claims))
      .catch(() => false),
  ]);
  const pageOn = (id: 'stays' | 'auctions' | 'projects' | 'services') =>
    previewPages || pagesView?.pages[id] !== false;
  const staysVisible = staysEnabled && pageOn('stays');
  const navCollapsed = (await cookies()).get(PORTAL_NAV_COOKIE)?.value === 'collapsed';
  const sections = opsSectionsForPortal(portal).filter((section) =>
    canOpenSection(viewer, portal, section),
  );
  const pathname = (await headers()).get('x-pathname') ?? '';
  const correctionLock =
    portal === 'tenant'
      ? await loadTenantCorrectionLock(viewer.id).catch(() => EMPTY_TENANT_CORRECTION_LOCK)
      : EMPTY_TENANT_CORRECTION_LOCK;
  const correctionNotice = tenantCorrectionNoticePath(pathname, correctionLock);
  const correctionBlocked =
    correctionLock.locked && !tenantCorrectionPathAllowed(pathname, correctionLock);
  const activeSection = opsSectionFromPortalPath(pathname, portal);
  let initialOps: {
    section: NonNullable<typeof activeSection>;
    payload: OperationsWorkspacePayload;
  } | null = null;
  if (
    activeSection &&
    sections.includes(activeSection) &&
    OPS_SSR_SEED_SECTIONS.has(activeSection)
  ) {
    try {
      const payload = await loadOperationsWorkspacePayload(
        portal,
        activeSection,
        viewer,
        loc,
        undefined,
        { fastFirstPaint: true },
      );
      if (!payload.loadError) {
        initialOps = { section: activeSection, payload };
      }
    } catch (error) {
      console.error('[portal-shell] ops SSR seed failed', portal, activeSection, error);
    }
  }

  let initialTerms: TermsWorkspacePayload | null = null;
  if (
    (portal === 'owner' || portal === 'developer') &&
    isPortalTermsPath(pathname, portal)
  ) {
    try {
      initialTerms = await loadOwnerTermsWorkspace(viewer);
    } catch (error) {
      console.error('[portal-shell] terms SSR seed failed', portal, error);
    }
  }

  return (
    <div className="portal-layout" data-portal={portal}>
      <NavigationProgress />
      <PortalRoutePrefetch portal={portal} staysEnabled={staysVisible} sections={sections} />
      <NestKeepAlive />
      <LiveSync />
      <PortalNav
        portal={portal}
        viewer={viewer}
        staysEnabled={staysVisible}
        auctionsEnabled={pageOn('auctions')}
        projectsEnabled={pageOn('projects')}
        servicesEnabled={pageOn('services')}
        initialCollapsed={navCollapsed}
        correctionLock={correctionLock.locked ? correctionLock : null}
      />
      <div className="portal-main">
        {correctionNotice || correctionBlocked ? (
          <TenantCorrectionLockScreen locale={loc} lock={correctionLock} />
        ) : (
          <>
            {correctionLock.locked ? (
              <p className="tenant-correction-banner" role="alert">
                {loc === 'ar'
                  ? 'تم إيقاف الخدمات في الموقع حتى إكمال المستندات الناقصة. ارفع التصحيح المطلوب ثم تعود الخدمات.'
                  : 'Site services are stopped until the missing documents are completed. Upload the required correction to restore them.'}
              </p>
            ) : null}
            <PortalMainSlot
              key={`${viewer.id}:${viewer.organizationId}:${portal}:${loc}`}
              portal={portal}
              locale={loc}
              viewerId={viewer.id}
              sections={sections}
              legalManage={viewer.permissions.includes('legal.manage')}
              lawyer={Boolean(lawyerParty(viewer))}
              initialOps={initialOps}
              initialTerms={initialTerms}
            >
              {children}
            </PortalMainSlot>
          </>
        )}
      </div>
    </div>
  );
}
