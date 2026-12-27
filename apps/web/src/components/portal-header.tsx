'use client';

import { Logo } from '@bhd-r/ui';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { ActiveAccountChip } from '@/components/active-account-chip';
import { HeaderStayAlerts } from '@/components/header-stay-alerts';
import { PortalApprovalsBell } from '@/components/portal-approvals-bell';
import { lawyerParty } from '@/lib/portal-access';
import {
  catalogWorkspaceHome,
  catalogWorkspaceLabel,
  catalogWorkspaceOf,
} from '@/lib/portal-workspace';
import type { PortalRole, Viewer } from '@/lib/types';
import type { TenantCorrectionLock } from '@/lib/tenant-correction-lock';

export function PortalHeader({
  portal,
  viewer,
  onOpenNav,
  navOpen = false,
  navPanelId,
  correctionLock = null,
}: {
  portal: PortalRole;
  viewer: Viewer;
  onOpenNav?: () => void;
  navOpen?: boolean;
  navPanelId?: string;
  correctionLock?: TenantCorrectionLock | null;
}) {
  const t = useTranslations();
  const locale = useLocale() as 'ar' | 'en';
  const pathname = usePathname();
  const ar = locale === 'ar';
  const nextLocale = locale === 'ar' ? 'en' : 'ar';
  const lawyer = Boolean(lawyerParty(viewer));
  const catalogWorkspace = catalogWorkspaceOf(pathname, portal);
  const logoHref =
    catalogWorkspace && (portal === 'owner' || portal === 'developer')
      ? catalogWorkspaceHome(portal, catalogWorkspace)
      : `/${portal}`;
  const logoDescriptor = catalogWorkspace
    ? catalogWorkspaceLabel(catalogWorkspace, ar)
    : t(`Portal.${portal}`);

  return (
    <header className="portal-chrome">
      <div className="oman-flag-line" aria-hidden="true" />
      <div className="portal-chrome__row">
        <div className="portal-chrome__brand">
          {onOpenNav ? (
            <button
              type="button"
              className="portal-chrome__menu"
              aria-label={ar ? 'فتح القائمة' : 'Open menu'}
              aria-expanded={navOpen}
              aria-controls={navPanelId}
              onClick={onOpenNav}
            >
              <span aria-hidden="true">{navOpen ? '×' : '☰'}</span>
            </button>
          ) : null}
          <Link href={logoHref} className="portal-chrome__logo" aria-label="BHD R">
            <Logo descriptor={logoDescriptor} />
          </Link>
        </div>

        <div className="portal-chrome__actions">
          <Link
            href="/portal"
            className="portal-chrome__space"
            title={ar ? 'اختيار المساحة' : 'Choose a workspace'}
          >
            {ar ? 'مساحتي' : 'Workspace'}
          </Link>
          <Link
            href="/"
            className="portal-chrome__home"
            title={ar ? 'الصفحة الرئيسية للموقع العام' : 'Public site home'}
            aria-label={t('Common.home')}
          >
            {t('Common.home')}
          </Link>
          <Link
            href={pathname}
            locale={nextLocale}
            className="portal-chrome__lang"
            hrefLang={nextLocale}
            lang={nextLocale}
            title={ar ? 'English' : 'العربية'}
            aria-label={ar ? 'Switch to English' : 'التبديل إلى العربية'}
          >
            <span className="portal-chrome__lang-code">{nextLocale.toUpperCase()}</span>
          </Link>

          {(portal === 'owner' || portal === 'developer') && !catalogWorkspace ? (
            <PortalApprovalsBell portal={portal} locale={locale} lawyer={lawyer} />
          ) : null}
          {portal === 'tenant' ? (
            <HeaderStayAlerts locale={locale} signedIn correctionLock={correctionLock} />
          ) : null}

          <ActiveAccountChip viewer={viewer} locale={locale} compact />
        </div>
      </div>
    </header>
  );
}
