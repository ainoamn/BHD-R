'use client';

import { Logo } from '@bhd-r/ui';
import { Link, usePathname } from '@/i18n/navigation';
import { ActiveAccountChip } from '@/components/active-account-chip';
import { SiteAdminMainSlot } from '@/components/site-admin/site-admin-main-slot';
import { SiteAdminNav } from '@/components/site-admin/site-admin-nav';
import type { SiteAdminAccess } from '@/lib/site-admin-shared';
import type { Viewer } from '@/lib/types';

/** Owner-portal chrome: green top bar, side rail, and the active admin section. */
export function SiteAdminChrome({
  access,
  locale,
  viewer,
  children,
}: {
  access: SiteAdminAccess;
  locale: 'ar' | 'en';
  viewer: Viewer;
  children: React.ReactNode;
}) {
  const ar = locale === 'ar';
  const pathname = usePathname();
  const nextLocale = locale === 'ar' ? 'en' : 'ar';

  return (
    <>
      <header className="portal-chrome">
        <div className="oman-flag-line" aria-hidden="true" />
        <div className="portal-chrome__row">
          <div className="portal-chrome__brand">
            <Link href="/admin" className="portal-chrome__logo" aria-label="BHD R">
              <Logo descriptor={ar ? 'تحكم الموقع' : 'Site control'} />
            </Link>
          </div>
          <div className="portal-chrome__actions">
            <Link href="/portal" className="portal-chrome__space">
              {ar ? 'مساحتي' : 'Workspace'}
            </Link>
            <Link href="/" className="portal-chrome__home">
              {ar ? 'الرئيسية' : 'Home'}
            </Link>
            <Link
              href={pathname}
              locale={nextLocale}
              className="portal-chrome__lang"
              hrefLang={nextLocale}
              lang={nextLocale}
            >
              <span className="portal-chrome__lang-code">{nextLocale.toUpperCase()}</span>
            </Link>
            <ActiveAccountChip viewer={viewer} locale={locale} compact />
          </div>
        </div>
      </header>
      <div className="site-admin-frame">
        <SiteAdminNav access={access} locale={locale} viewer={viewer} />
        <div className="site-admin-main portal-main">
          <SiteAdminMainSlot access={access} locale={locale}>
            {children}
          </SiteAdminMainSlot>
        </div>
      </div>
    </>
  );
}
