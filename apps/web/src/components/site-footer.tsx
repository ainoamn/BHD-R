'use client';

import { Logo } from '@bhd-r/ui';
import { useLocale } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { launchUrlForApp, type BhdApp } from '@/lib/bhd/apps';
import { useBhdCatalog } from '@/lib/identity/use-bhd-catalog';
import { BhdAppIcon } from '@/components/bhd/bhd-app-icon';
import { sitePageVisible, useSitePages } from '@/lib/use-site-pages';
import type { SitePageId } from '@/lib/site-control-shared';

/** Same product order and labels as www.bhd-om.com footer (ONE-BHD SiteFooter). */
const FOOTER_PROGRAMS = [
  { id: 'wazen', nameAr: 'وازن', nameEn: 'WAZEN' },
  { id: 'hisaby', nameAr: 'حسابي', nameEn: 'HISABY' },
  { id: 'nasab', nameAr: 'نَسَب', nameEn: 'NASAB' },
  { id: 'store', nameAr: 'متجر BHD', nameEn: 'BHD Store' },
  { id: 'office', nameAr: 'مكتب BHD', nameEn: 'BHD Office' },
  { id: 'hr', nameAr: 'الموارد البشرية', nameEn: 'BHD HR' },
] as const;

function hrefForApp(app: BhdApp): string {
  return launchUrlForApp(app);
}

export function SiteFooter() {
  const pathname = usePathname();
  const locale = useLocale() as 'ar' | 'en';
  const ar = locale === 'ar';
  const catalogApps = useBhdCatalog();
  const sitePages = useSitePages();
  const show = (page: SitePageId) =>
    sitePageVisible(sitePages.pages, page, sitePages.preview, sitePages.ready);

  if (
    /^\/(platform|owner|developer|tenant|admin|site-admin|login|forgot-password|reset-password|activate)(\/|$)/.test(
      pathname,
    )
  ) {
    return null;
  }

  const programmes = FOOTER_PROGRAMS.flatMap((item) => {
    const app = catalogApps.find((candidate) => candidate.id === item.id && candidate.enabled);
    return app ? [{ ...item, app }] : [];
  });

  return (
    <footer className="site-footer">
      <div className="container footer-programs">
        <div className="footer-programs-head">
          <p>{ar ? 'برامجنا' : 'Our programmes'}</p>
          <a href="https://www.bhd-om.com/apps">
            {ar ? 'كل التطبيقات وشرحها' : 'All apps & guides'}
          </a>
        </div>
        <div className="footer-programs-grid" role="list">
          {programmes.map(({ id, nameAr, nameEn, app }) => (
            <a
              key={id}
              href={hrefForApp(app)}
              className="footer-program"
              title={ar ? nameAr : nameEn}
              role="listitem"
            >
              <BhdAppIcon id={id} title={ar ? nameAr : nameEn} />
              <span>{ar ? nameAr : nameEn}</span>
            </a>
          ))}
        </div>
      </div>

      <div className="container footer-top">
        <div className="footer-brand">
          <Logo descriptor={ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'} />
        </div>
        <p>{ar ? 'ابنِ أحلامًا أكبر.' : 'Build Higher Dreams.'}</p>
        <nav className="footer-links" aria-label={ar ? 'روابط الشركة' : 'Company links'}>
          <a href="https://www.bhd-om.com/about">{ar ? 'عن الشركة' : 'About'}</a>
          {show('badges') ? (
            <a href={`/${ar ? 'ar' : 'en'}/badges`}>
              {ar ? 'الشارات والتوثيق' : 'Badges & verification'}
            </a>
          ) : null}
          {show('projects') ? (
            <a href={`/${ar ? 'ar' : 'en'}/projects`}>
              {ar ? 'مشاريع التطوير' : 'Development projects'}
            </a>
          ) : null}
          {show('auctions') ? (
            <a href={`/${ar ? 'ar' : 'en'}/auctions`}>
              {ar ? 'المزادات العقارية' : 'Property auctions'}
            </a>
          ) : null}
          {show('services') && show('offices') ? (
            <a href={`/${ar ? 'ar' : 'en'}/offices`}>
              {ar ? 'المكاتب العقارية' : 'Real estate offices'}
            </a>
          ) : null}
          {show('services') && show('appraisers') ? (
            <a href={`/${ar ? 'ar' : 'en'}/appraisers`}>
              {ar ? 'المثمّنون' : 'Appraisers'}
            </a>
          ) : null}
          {show('services') && show('insurance') ? (
            <a href={`/${ar ? 'ar' : 'en'}/insurance`}>
              {ar ? 'التأمين العقاري' : 'Property insurance'}
            </a>
          ) : null}
          {show('services') && show('valuation') ? (
            <a href={`/${ar ? 'ar' : 'en'}/valuation`}>
              {ar ? 'طلب تثمين' : 'Valuation request'}
            </a>
          ) : null}
          <a href="https://www.bhd-om.com/brand">{ar ? 'هوية الشركة' : 'Brand'}</a>
          <a href="https://www.bhd-om.com/apps">{ar ? 'برامجنا' : 'Programmes'}</a>
          <a href="https://www.bhd-om.com/privacy">{ar ? 'الخصوصية' : 'Privacy'}</a>
          <a href="https://www.bhd-om.com/terms">{ar ? 'الشروط' : 'Terms'}</a>
          <a href="https://www.bhd-om.com/security">{ar ? 'الأمان' : 'Security'}</a>
        </nav>
      </div>

      <div className="container footer-bottom">
        <span>
          © {new Date().getFullYear()}{' '}
          {ar
            ? 'شركة بن حمود للتطوير. جميع الحقوق محفوظة.'
            : 'Bin Hamood Development. All rights reserved.'}
        </span>
        <span>{ar ? 'مسقط · سلطنة عُمان' : 'Muscat · Sultanate of Oman'}</span>
      </div>
    </footer>
  );
}
