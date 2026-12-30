'use client';

import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { PortalHeader } from '@/components/portal-header';
import { canOpenPortalPath, scopedOwnerParty } from '@/lib/portal-access';
import { catalogWorkspaceOf } from '@/lib/portal-workspace';
import { persistPortalNavCollapsed } from '@/lib/portal-nav-state';
import { warmAccountingHub } from '@/lib/accounting-client-cache';
import { warmOpsSection } from '@/lib/portal-ops-client-cache';
import {
  isOperationsSection,
  opsSectionsForPortal,
  type OperationsSection,
} from '@/lib/portal-ops-types';
import { pushSoftPortalUrl, useSoftPortalPathname } from '@/lib/soft-portal-nav';
import { isTenantSoftBasePath } from '@/lib/tenant-soft-nav';
import { warmTenantSpace } from '@/lib/tenant-space-client-cache';
import { readActiveAu } from '@/lib/identity/window-session';
import type { PortalRole, Viewer } from '@/lib/types';
import type { TenantCorrectionLock } from '@/lib/tenant-correction-lock';

type NavItem = { path: string; label: string; mark: string; children?: NavItem[] };
type NavGroup = { id: string; label: string; items: NavItem[] };

const PROPERTIES_MANAGE_PATH = '/properties?mode=manage';

const propertiesNavGroup: NavGroup = {
  id: 'properties',
  label: 'Portal.groupProperties',
  items: [
    { path: '/properties?offering=rent', label: 'Portal.propertiesForRent', mark: '⌂' },
    { path: '/properties?offering=sale', label: 'Portal.propertiesForSale', mark: '◆' },
    { path: '/stays', label: 'Portal.propertiesDailyStay', mark: '▦' },
    { path: '/properties', label: 'Portal.allProperties', mark: '◫' },
    { path: '/property-utilities', label: 'Portal.propertyUtilities', mark: '▤' },
    { path: PROPERTIES_MANAGE_PATH, label: 'Portal.manageProperties', mark: '⚙' },
    { path: '/properties/new', label: 'Portal.addProperty', mark: '+' },
  ],
};

/** Purchase contracts only — daily/long-term live under leasing, sale under sales. */
const purchaseContractsNavItem: NavItem = {
  path: '/contracts?kind=purchase',
  label: 'Portal.contractsPurchase',
  mark: '◇',
};

const staysNavGroup: NavGroup = {
  id: 'stays',
  label: 'Portal.groupStays',
  items: [
    { path: '/stays', label: 'Stays.dashboard', mark: '◫' },
    { path: '/stays/calendar', label: 'Stays.calendar', mark: '▦' },
    { path: '/stays/rates', label: 'Stays.rates', mark: '◇' },
  ],
};

const auctionsNavGroup: NavGroup = {
  id: 'auctions',
  label: 'Portal.groupAuctions',
  items: [
    { path: '/auctions?status=active', label: 'Portal.auctionsCurrent', mark: '●' },
    { path: '/auctions?status=upcoming', label: 'Portal.auctionsUpcoming', mark: '◌' },
    { path: '/auctions/my', label: 'Portal.auctionsMine', mark: '◎' },
    { path: '/auctions/new', label: 'Portal.auctionsCreate', mark: '+' },
  ],
};

const projectsNavGroup: NavGroup = {
  id: 'projects',
  label: 'Portal.groupProjects',
  items: [
    { path: '/projects', label: 'Portal.projectsAll', mark: '◫' },
    { path: '/projects?view=mine', label: 'Portal.projectsMine', mark: '◎' },
    { path: '/projects/new', label: 'Portal.projectsCreate', mark: '+' },
  ],
};

const servicesNavGroup: NavGroup = {
  id: 'services',
  label: 'Portal.groupServices',
  items: [
    { path: '/services', label: 'Portal.servicesBrowse', mark: '◫' },
    { path: '/services/mine', label: 'Portal.servicesMine', mark: '◎' },
    { path: '/services/new', label: 'Portal.servicesCreate', mark: '+' },
    { path: '/services/requests', label: 'Portal.servicesRequests', mark: '✉' },
    { path: '/services/inbox', label: 'Portal.servicesInbox', mark: '↓' },
  ],
};

const navGroups: Record<PortalRole, NavGroup[]> = {
  platform: [
    {
      id: 'core',
      label: 'Portal.groupCore',
      items: [
        { path: '', label: 'Common.dashboard', mark: '⌂' },
        { path: '/organizations', label: 'Common.organizations', mark: '◫' },
        { path: '/users', label: 'Common.users', mark: '◎' },
      ],
    },
    {
      id: 'insight',
      label: 'Portal.groupInsight',
      items: [
        { path: '/audit', label: 'Common.audit', mark: '≡' },
        { path: '/reports', label: 'Common.reports', mark: '↗' },
        { path: '/settings', label: 'Common.settings', mark: '⚙' },
      ],
    },
  ],
  owner: [
    {
      id: 'core',
      label: 'Portal.groupCore',
      items: [
        { path: '', label: 'Common.dashboard', mark: '⌂' },
        { path: '/contacts', label: 'Common.contacts', mark: '◎' },
      ],
    },
    {
      id: 'pipeline',
      label: 'Portal.groupPipeline',
      items: [
        { path: '/requests', label: 'Common.requests', mark: '◌' },
        { path: '/tenant-requests', label: 'Common.tenantRequests', mark: '✉' },
        { path: '/bookings', label: 'Common.bookings', mark: '⌁' },
        { path: '/leasing', label: 'Common.leasing', mark: '⌂' },
        { path: '/sales', label: 'Common.sales', mark: '◆' },
        purchaseContractsNavItem,
        { path: '/terms', label: 'Common.contractTerms', mark: '¶' },
      ],
    },
    {
      id: 'finance',
      label: 'Portal.groupFinance',
      items: [
        { path: '/invoices', label: 'Common.invoices', mark: '▧' },
        { path: '/payments', label: 'Common.payments', mark: '◇' },
        { path: '/accounting', label: 'Common.accounting', mark: '∑' },
        { path: '/accounting?tab=cheques', label: 'Common.cheques', mark: '▥' },
        { path: '/expenses', label: 'Common.expenses', mark: '↘' },
      ],
    },
    {
      id: 'ops',
      label: 'Portal.groupOps',
      items: [
        { path: '/maintenance', label: 'Common.maintenance', mark: '◉' },
        { path: '/work-orders', label: 'Common.workOrders', mark: '⚒' },
        { path: '/tasks', label: 'Common.tasks', mark: '✓' },
        { path: '/legal', label: 'Common.legalCases', mark: '§' },
        { path: '/approvals', label: 'Common.approvals', mark: '◎' },
      ],
    },
    {
      id: 'org',
      label: 'Portal.groupOrg',
      items: [
        { path: '/reports', label: 'Common.reports', mark: '↗' },
        { path: '/settings', label: 'Common.control', mark: '⚙' },
        { path: '/team', label: 'Common.team', mark: '◎' },
      ],
    },
  ],
  developer: [
    {
      id: 'core',
      label: 'Portal.groupCore',
      items: [
        { path: '', label: 'Common.dashboard', mark: '⌂' },
        { path: '/contacts', label: 'Common.contacts', mark: '◎' },
      ],
    },
    {
      id: 'pipeline',
      label: 'Portal.groupPipeline',
      items: [
        { path: '/requests', label: 'Common.requests', mark: '◌' },
        { path: '/bookings', label: 'Common.bookings', mark: '⌁' },
        { path: '/leasing', label: 'Common.leasing', mark: '⌂' },
        { path: '/sales', label: 'Common.sales', mark: '◆' },
        purchaseContractsNavItem,
        { path: '/terms', label: 'Common.contractTerms', mark: '¶' },
      ],
    },
    {
      id: 'finance',
      label: 'Portal.groupFinance',
      items: [
        { path: '/invoices', label: 'Common.invoices', mark: '▧' },
        { path: '/payments', label: 'Common.payments', mark: '◇' },
        { path: '/accounting', label: 'Common.accounting', mark: '∑' },
        { path: '/accounting?tab=cheques', label: 'Common.cheques', mark: '▥' },
        { path: '/expenses', label: 'Common.expenses', mark: '↘' },
      ],
    },
    {
      id: 'ops',
      label: 'Portal.groupOps',
      items: [
        { path: '/maintenance', label: 'Common.maintenance', mark: '◉' },
        { path: '/work-orders', label: 'Common.workOrders', mark: '⚒' },
        { path: '/tasks', label: 'Common.tasks', mark: '✓' },
        { path: '/legal', label: 'Common.legalCases', mark: '§' },
        { path: '/approvals', label: 'Common.approvals', mark: '◎' },
      ],
    },
    {
      id: 'org',
      label: 'Portal.groupOrg',
      items: [
        { path: '/reports', label: 'Common.reports', mark: '↗' },
        { path: '/settings', label: 'Common.control', mark: '⚙' },
        { path: '/team', label: 'Common.team', mark: '◎' },
      ],
    },
  ],
  tenant: [
    {
      id: 'core',
      label: 'Portal.groupCore',
      items: [
        { path: '', label: 'Common.dashboard', mark: '⌂' },
        { path: '/reservations', label: 'Common.bookings', mark: '⌁' },
        { path: '/contracts', label: 'Common.contracts', mark: '✎' },
        { path: '/leases', label: 'Common.leasing', mark: '⌂' },
        { path: '/requests', label: 'Common.myRequests', mark: '✉' },
      ],
    },
    {
      id: 'finance',
      label: 'Portal.groupFinance',
      items: [
        { path: '/invoices', label: 'Common.rentInvoices', mark: '▧' },
        { path: '/utilities', label: 'Common.utilityBills', mark: '⚡' },
        { path: '/payments', label: 'Common.payments', mark: '◇' },
      ],
    },
    {
      id: 'ops',
      label: 'Portal.groupOps',
      items: [{ path: '/maintenance', label: 'Common.maintenance', mark: '◉' }],
    },
  ],
};

function insertCatalogGroups(groups: NavGroup[], staysEnabled: boolean): NavGroup[] {
  const coreIndex = groups.findIndex((group) => group.id === 'core');
  const insertAt = coreIndex >= 0 ? coreIndex + 1 : 0;
  const next = [...groups];
  next.splice(insertAt, 0, propertiesNavGroup, ...(staysEnabled ? [staysNavGroup] : []));
  return next;
}

function catalogWorkspaceGroups(workspace: 'auctions' | 'projects' | 'services'): NavGroup[] {
  if (workspace === 'auctions') return [auctionsNavGroup];
  if (workspace === 'projects') return [projectsNavGroup];
  return [servicesNavGroup];
}

/**
 * Soft-switch only for panes hosted inside PortalMainSlot (ops sections + tenant space + terms).
 * Other RSC pages (stays, settings, dashboard) must use a real navigation — soft pushState
 * leaves `children` as the previous route (often null under /ops) and paints a blank main.
 */
const SOFT_PORTAL_PATHS = new Set<string>(['/terms']);

function PortalIntentLink({
  portal,
  href,
  section,
  softPath,
  active,
  mark,
  title,
  onNavigate,
  children,
}: {
  portal: PortalRole;
  href: string;
  section: OperationsSection | null;
  softPath: boolean;
  active: boolean;
  mark: string;
  title?: string | undefined;
  onNavigate: () => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const warmed = useRef(false);
  const soft = Boolean(section) || softPath;

  const warmDestination = () => {
    if (warmed.current || active) return;
    warmed.current = true;
    setArmed(true);
    // Intent-based prefetch keeps the sidebar light while making the route the
    // user is actually approaching available before the click.
    try {
      router.prefetch(href);
    } catch {
      /* route prefetch is best-effort */
    }
    if (section) void warmOpsSection(portal, section);
    if (href.includes('/accounting')) void warmAccountingHub();
    if (portal === 'tenant' && soft) void warmTenantSpace();
  };

  return (
    <Link
      href={href}
      prefetch={armed ? null : false}
      scroll={false}
      // Soft-switch paints from memory — skip the top progress bar so it
      // does not feel like a full document reload.
      {...(soft ? { 'data-no-progress': '' } : {})}
      aria-current={active ? 'page' : undefined}
      title={title}
      onMouseEnter={warmDestination}
      onFocus={warmDestination}
      onTouchStart={warmDestination}
      onClick={(event) => {
        if (
          soft &&
          !event.defaultPrevented &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          (!event.currentTarget.target || event.currentTarget.target === '_self')
        ) {
          event.preventDefault();
          // Client panes stay mounted; pushState + soft-nav event updates the active view.
          pushSoftPortalUrl(event.currentTarget.href);
        }
        onNavigate();
      }}
    >
      <span className="portal-nav__mark" aria-hidden="true">
        {mark}
      </span>
      <span className="portal-nav__label">{children}</span>
    </Link>
  );
}

export function PortalNav({
  portal,
  viewer,
  staysEnabled = false,
  auctionsEnabled = true,
  projectsEnabled = true,
  servicesEnabled = true,
  initialCollapsed = false,
  correctionLock = null,
}: {
  portal: PortalRole;
  viewer: Viewer;
  /** Server-resolved STAYS_PLATFORM_ENABLED — owner/developer only. */
  staysEnabled?: boolean;
  auctionsEnabled?: boolean;
  projectsEnabled?: boolean;
  servicesEnabled?: boolean;
  /** Desktop rail preference from the nav cookie. */
  initialCollapsed?: boolean;
  /** When set, the tenant sidebar only opens the documents that must be corrected. */
  correctionLock?: TenantCorrectionLock | null;
}) {
  const t = useTranslations();
  const pathname = useSoftPortalPathname();
  const searchParams = useSearchParams();
  const manageMode = searchParams.get('mode') === 'manage';
  const locale = useLocale() as 'ar' | 'en';
  const [open, setOpen] = useState(false);
  const [isDrawerViewport, setIsDrawerViewport] = useState(false);
  const [menuOpen, setMenuOpen] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const panelId = useId();
  const ar = locale === 'ar';
  const railed = collapsed && !isDrawerViewport;

  const toggleCollapsed = (next: boolean) => {
    setCollapsed(next);
    persistPortalNavCollapsed(next);
  };
  const root = `/${portal}`;
  const canManageProperties =
    viewer.permissions.includes('property.update') && !scopedOwnerParty(viewer);
  const catalogWorkspace = catalogWorkspaceOf(pathname, portal);
  const workspaceAllowed =
    catalogWorkspace === 'auctions'
      ? auctionsEnabled
      : catalogWorkspace === 'projects'
        ? projectsEnabled
        : catalogWorkspace === 'services'
          ? servicesEnabled
          : true;
  const baseGroups = catalogWorkspace && workspaceAllowed
    ? catalogWorkspaceGroups(catalogWorkspace)
    : portal === 'owner' || portal === 'developer'
      ? insertCatalogGroups(navGroups[portal], staysEnabled)
      : portal === 'tenant' && !viewer.roles.includes('tenant')
        ? navGroups.tenant.filter((group) => group.id !== 'ops')
        : navGroups[portal];
  const opens = (item: NavItem) => canOpenPortalPath(viewer, portal, item.path);
  const groups = (
    correctionLock?.locked
      ? [
          {
            id: 'correction',
            label: ar ? 'التصحيح المطلوب' : 'Required correction',
            items: [
              { path: '', label: ar ? 'تنبيه التصحيح' : 'Correction notice', mark: '!' },
              ...correctionLock.items.map((item) => ({
                path: item.href.startsWith('/tenant/')
                  ? item.href.slice('/tenant'.length)
                  : item.href,
                label: item.reference,
                mark: '↥',
              })),
            ],
          },
        ]
      : baseGroups
  )
    .map((group) => ({
      ...group,
      items: group.items
        .filter(opens)
        .filter((item) => item.path !== PROPERTIES_MANAGE_PATH || canManageProperties)
        .map((item) =>
          item.children
            ? {
                ...item,
                children: item.children.filter(
                  (child) => child.path !== PROPERTIES_MANAGE_PATH || canManageProperties,
                ),
              }
            : item,
        ),
    }))
    .filter((group) => group.items.length);

  const isActive = (item: NavItem): boolean => {
    if (item.children) {
      return item.children.some(isActive);
    }
    const [basePath = '', query] = item.path.split('?');
    const href =
      correctionLock?.locked && basePath.startsWith('/book/') ? basePath : `${root}${basePath}`;
    if (basePath === '/contracts' && query) {
      return (
        pathname === href && searchParams.get('kind') === new URLSearchParams(query).get('kind')
      );
    }
    if (basePath === '/accounting' && query) {
      const wantTab = new URLSearchParams(query).get('tab');
      return pathname === href && searchParams.get('tab') === wantTab;
    }
    if (basePath === '/accounting' && !query) {
      const tab = searchParams.get('tab');
      return pathname === href && (!tab || tab === 'dashboard' || tab === 'overview');
    }
    if (basePath === '/properties') {
      const params = new URLSearchParams(query || '');
      const manageItem = params.get('mode') === 'manage';
      const offering = params.get('offering');
      if (item.path === '/properties/new') return pathname === `${href}/new`;
      if (pathname === `${href}/new`) return false;
      if (manageItem) {
        return manageMode && (pathname === href || pathname.startsWith(`${href}/`));
      }
      if (offering) {
        return pathname === href && !manageMode && searchParams.get('offering') === offering;
      }
      if (item.path === '/properties') {
        return pathname === href && !manageMode && !searchParams.get('offering');
      }
      return pathname === href && !manageMode;
    }
    if (basePath === '/stays' && item.path === '/stays') {
      return pathname === href || pathname.startsWith(`${href}/`);
    }
    if (basePath === '/auctions') {
      const auctionsRoot = `${root}/auctions`;
      if (item.path === '/auctions/new') return pathname === `${auctionsRoot}/new`;
      if (item.path === '/auctions/my') return pathname === `${auctionsRoot}/my`;
      if (pathname === `${auctionsRoot}/new` || pathname === `${auctionsRoot}/my`) return false;
      const status = searchParams.get('status');
      if (item.path === '/auctions?status=upcoming') {
        return pathname === auctionsRoot && status === 'upcoming';
      }
      if (item.path === '/auctions?status=active') {
        return (
          (pathname === auctionsRoot && status !== 'upcoming') ||
          (pathname.startsWith(`${auctionsRoot}/`) &&
            pathname !== `${auctionsRoot}/new` &&
            pathname !== `${auctionsRoot}/my`)
        );
      }
    }
    if (basePath === '/projects') {
      const projectsRoot = `${root}/projects`;
      if (item.path === '/projects/new') return pathname === `${projectsRoot}/new`;
      if (pathname === `${projectsRoot}/new`) return false;
      if (item.path === '/projects?view=mine') {
        return pathname === projectsRoot && searchParams.get('view') === 'mine';
      }
      if (item.path === '/projects') {
        return (
          (pathname === projectsRoot && searchParams.get('view') !== 'mine') ||
          (pathname.startsWith(`${projectsRoot}/`) && pathname !== `${projectsRoot}/new`)
        );
      }
    }
    if (basePath === '/services') {
      const servicesRoot = `${root}/services`;
      if (item.path === '/services/requests') return pathname === `${servicesRoot}/requests`;
      if (item.path === '/services/mine') return pathname === `${servicesRoot}/mine`;
      if (item.path === '/services/new') return pathname === `${servicesRoot}/new`;
      if (item.path === '/services/inbox') return pathname === `${servicesRoot}/inbox`;
      const kind = searchParams.get('kind');
      if (item.path === '/services?kind=office')
        return pathname === servicesRoot && kind === 'office';
      if (item.path === '/services?kind=appraiser') {
        return pathname === servicesRoot && kind === 'appraiser';
      }
      if (item.path === '/services?kind=insurer')
        return pathname === servicesRoot && kind === 'insurer';
      if (item.path === '/services') {
        return (
          pathname === servicesRoot ||
          (pathname.startsWith(`${servicesRoot}/`) &&
            pathname !== `${servicesRoot}/requests` &&
            pathname !== `${servicesRoot}/mine` &&
            pathname !== `${servicesRoot}/new` &&
            pathname !== `${servicesRoot}/inbox`)
        );
      }
    }
    return (
      pathname === href ||
      (basePath !== '' && basePath !== '/stays' && pathname.startsWith(`${href}/`))
    );
  };

  const correctionNav = Boolean(correctionLock?.locked);
  const itemLabel = (item: NavItem) => (correctionNav ? item.label : t(item.label));

  const renderLink = (item: NavItem) => {
    const basePath = item.path.split('?')[0] ?? '';
    const sectionName = basePath.replace(/^\//, '');
    const section =
      isOperationsSection(sectionName) && opsSectionsForPortal(portal).includes(sectionName)
        ? sectionName
        : null;
    const outsidePortal = correctionNav && item.path.startsWith('/book/');
    return (
      <PortalIntentLink
        key={item.path || 'root'}
        portal={portal}
        href={outsidePortal ? item.path : `${root}${item.path}`}
        section={section}
        softPath={
          !correctionLock?.locked &&
          !outsidePortal &&
          (SOFT_PORTAL_PATHS.has(basePath) ||
            (portal === 'tenant' && isTenantSoftBasePath(basePath)))
        }
        active={isActive(item)}
        mark={item.mark}
        title={railed ? itemLabel(item) : undefined}
        onNavigate={() => setOpen(false)}
      >
        {itemLabel(item)}
      </PortalIntentLink>
    );
  };

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 960px)');
    const sync = () => {
      const matches = media.matches;
      setIsDrawerViewport(matches);
      if (!matches) setOpen(false);
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!open || !isDrawerViewport) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, isDrawerViewport]);

  const drawerHidden = isDrawerViewport && !open;

  return (
    <>
      <PortalHeader
        portal={portal}
        viewer={viewer}
        onOpenNav={() => setOpen((value) => !value)}
        navOpen={open}
        navPanelId={panelId}
        correctionLock={correctionLock}
      />

      {open ? (
        <button
          type="button"
          className="portal-nav-backdrop"
          aria-label={locale === 'ar' ? 'إغلاق القائمة' : 'Close menu'}
          onClick={() => setOpen(false)}
        />
      ) : null}

      <aside
        id={panelId}
        className={[
          'portal-sidebar',
          open ? 'portal-sidebar--open' : '',
          collapsed ? 'portal-sidebar--collapsed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-hidden={drawerHidden || undefined}
        {...(drawerHidden ? { inert: true } : {})}
      >
        <div className="portal-sidebar__head">
          <p className="portal-sidebar__title">{t(`Portal.${portal}`)}</p>
          <button
            type="button"
            className="portal-sidebar__collapse"
            onClick={() => toggleCollapsed(!collapsed)}
            aria-expanded={!collapsed}
            aria-label={
              collapsed
                ? ar
                  ? 'توسيع القائمة الجانبية'
                  : 'Expand sidebar'
                : ar
                  ? 'طي القائمة الجانبية'
                  : 'Collapse sidebar'
            }
            title={
              collapsed
                ? ar
                  ? 'توسيع القائمة'
                  : 'Expand menu'
                : ar
                  ? 'طي القائمة'
                  : 'Collapse menu'
            }
          >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <rect
                x="3.5"
                y="4.5"
                width="17"
                height="15"
                rx="3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
              <path d="M9.5 4.5v15" stroke="currentColor" strokeWidth="1.6" />
              <path
                className="portal-sidebar__collapse-arrow"
                d="M16 9.5 13.5 12l2.5 2.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            type="button"
            className="portal-sidebar__close"
            onClick={() => setOpen(false)}
            aria-label={locale === 'ar' ? 'إغلاق' : 'Close'}
          >
            ×
          </button>
        </div>
        <nav className="portal-nav" aria-label={t(`Portal.${portal}`)}>
          {groups.map((group) => (
            <div key={group.id} className="portal-nav__group">
              <p className="portal-nav__group-label">
                {correctionNav ? group.label : t(group.label)}
              </p>
              {group.items.map((item) => {
                if (!item.children) return renderLink(item);
                const active = isActive(item);
                const expanded = menuOpen[item.path] ?? active;
                const submenuId = `${panelId}-menu${item.path.replace(/\W/g, '-')}`;
                return (
                  <div key={item.path} className="portal-nav__menu">
                    <button
                      type="button"
                      className="portal-nav__toggle"
                      aria-expanded={expanded}
                      aria-controls={submenuId}
                      data-active={active || undefined}
                      title={railed ? t(item.label) : undefined}
                      onClick={() => {
                        if (railed) {
                          toggleCollapsed(false);
                          setMenuOpen((current) => ({ ...current, [item.path]: true }));
                          return;
                        }
                        setMenuOpen((current) => ({ ...current, [item.path]: !expanded }));
                      }}
                    >
                      <span className="portal-nav__mark" aria-hidden="true">
                        {item.mark}
                      </span>
                      <span className="portal-nav__toggle-label">{t(item.label)}</span>
                      <span className="portal-nav__chevron" aria-hidden="true">
                        ▾
                      </span>
                    </button>
                    <div id={submenuId} className="portal-nav__submenu" hidden={!expanded}>
                      {item.children.map(renderLink)}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="portal-sidebar__foot">
          <Link href="/" className="portal-sidebar__account" onClick={() => setOpen(false)}>
            {locale === 'ar' ? 'الصفحة الرئيسية (BHD R)' : 'BHD R public home'}
          </Link>
          <a
            href={(() => {
              const au = typeof window !== 'undefined' ? readActiveAu() : '';
              return au
                ? `https://id.bhd-om.com/auth/switch?sub=${encodeURIComponent(au)}&next=${encodeURIComponent(`/account?au=${encodeURIComponent(au)}`)}`
                : 'https://id.bhd-om.com/account';
            })()}
            className="portal-sidebar__account"
          >
            {locale === 'ar' ? 'إدارة حساب BHD' : 'Manage BHD account'}
          </a>
          {portal === 'platform' ? (
            <a href={`/${locale}/stays`} className="portal-sidebar__account">
              {locale === 'ar' ? 'كتالوج الإقامات (الموقع العام)' : 'Public stays catalogue'}
            </a>
          ) : null}
          <a href="https://www.bhd-om.com" className="portal-sidebar__account">
            {locale === 'ar' ? 'موقع شركة بن حمود' : 'Ben Hamood company site'}
          </a>
        </div>
      </aside>
    </>
  );
}
