import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import { Icon, type IconName } from '@/components/pmh-icon';

export type MarketplaceDeskSection =
  | 'auctions-active'
  | 'auctions-upcoming'
  | 'auctions-mine'
  | 'auctions-new'
  | 'auction-detail'
  | 'projects-all'
  | 'projects-mine'
  | 'projects-new'
  | 'project-detail'
  | 'services-browse'
  | 'services-requests';

type NavItem = {
  id: MarketplaceDeskSection | 'services-office' | 'services-appraiser' | 'services-insurer';
  href: (portal: 'owner' | 'developer') => string;
  icon: IconName;
  ar: string;
  en: string;
};

const AUCTION_ITEMS: NavItem[] = [
  {
    id: 'auctions-active',
    href: (portal) => `/${portal}/auctions?status=active`,
    icon: 'clock',
    ar: 'المزادات الحالية',
    en: 'Current auctions',
  },
  {
    id: 'auctions-upcoming',
    href: (portal) => `/${portal}/auctions?status=upcoming`,
    icon: 'calendar',
    ar: 'مزادات قادمة',
    en: 'Upcoming auctions',
  },
  {
    id: 'auctions-mine',
    href: (portal) => `/${portal}/auctions/my`,
    icon: 'list',
    ar: 'مزاداتي',
    en: 'My auctions',
  },
];

const PROJECT_ITEMS: NavItem[] = [
  {
    id: 'projects-all',
    href: (portal) => `/${portal}/projects`,
    icon: 'home',
    ar: 'المشاريع',
    en: 'Projects',
  },
  {
    id: 'projects-mine',
    href: (portal) => `/${portal}/projects?view=mine`,
    icon: 'list',
    ar: 'مشاريعي',
    en: 'My projects',
  },
];

const SERVICE_ITEMS: NavItem[] = [
  {
    id: 'services-browse',
    href: (portal) => `/${portal}/services`,
    icon: 'globe',
    ar: 'عرض الخدمات',
    en: 'Browse services',
  },
  {
    id: 'services-office',
    href: (portal) => `/${portal}/services?kind=office`,
    icon: 'home',
    ar: 'المكاتب العقارية',
    en: 'Offices',
  },
  {
    id: 'services-appraiser',
    href: (portal) => `/${portal}/services?kind=appraiser`,
    icon: 'scale',
    ar: 'المثمّنون',
    en: 'Appraisers',
  },
  {
    id: 'services-insurer',
    href: (portal) => `/${portal}/services?kind=insurer`,
    icon: 'check',
    ar: 'التأمين',
    en: 'Insurance',
  },
  {
    id: 'services-requests',
    href: (portal) => `/${portal}/services/requests`,
    icon: 'file',
    ar: 'طلباتي',
    en: 'My requests',
  },
];

function groupOf(section: MarketplaceDeskSection): 'auctions' | 'projects' | 'services' {
  if (section.startsWith('auction')) return 'auctions';
  if (section.startsWith('project')) return 'projects';
  return 'services';
}

export function MarketplaceDeskNav({
  locale,
  portal,
  section,
  serviceKind,
}: {
  locale: string;
  portal: 'owner' | 'developer';
  section: MarketplaceDeskSection;
  serviceKind?: 'all' | 'office' | 'appraiser' | 'insurer' | undefined;
}) {
  const ar = locale === 'ar';
  const group = groupOf(section);
  const items = group === 'auctions' ? AUCTION_ITEMS : group === 'projects' ? PROJECT_ITEMS : SERVICE_ITEMS;
  const title =
    group === 'auctions'
      ? ar
        ? 'المزادات'
        : 'Auctions'
      : group === 'projects'
        ? ar
          ? 'التطوير العقاري'
          : 'Development'
        : ar
          ? 'الخدمات'
          : 'Services';
  const primary =
    group === 'auctions'
      ? { href: `/${portal}/auctions/new`, ar: 'إنشاء مزاد', en: 'Create auction' }
      : group === 'projects'
        ? { href: `/${portal}/projects/new`, ar: 'إضافة مشروع', en: 'Add project' }
        : { href: `/${portal}/services/requests`, ar: 'طلب خدمة', en: 'Request a service' };

  return (
    <nav className="pmh-actionbar stays-nav marketplace-desk__nav" aria-label={title}>
      <div className="pmh-actionbar__title">
        <small>BHD R</small>
        <strong>{title}</strong>
      </div>
      <div className="pmh-actionbar__list">
        {items.map((item) => {
          const active =
            item.id === section ||
            (section === 'auction-detail' && item.id === 'auctions-active') ||
            (section === 'project-detail' && item.id === 'projects-all') ||
            (section === 'services-browse' &&
              ((item.id === 'services-browse' && (!serviceKind || serviceKind === 'all')) ||
                (item.id === 'services-office' && serviceKind === 'office') ||
                (item.id === 'services-appraiser' && serviceKind === 'appraiser') ||
                (item.id === 'services-insurer' && serviceKind === 'insurer')));
          return (
            <Link
              key={item.id}
              href={item.href(portal)}
              prefetch
              scroll={false}
              className={active ? 'pmh-action stays-nav__item is-active' : 'pmh-action stays-nav__item'}
              aria-current={active ? 'page' : undefined}
            >
              <Icon name={item.icon} />
              {ar ? item.ar : item.en}
            </Link>
          );
        })}
      </div>
      <Link className="pmh-action pmh-action--primary" href={primary.href} prefetch>
        <Icon name="plus" />
        {ar ? primary.ar : primary.en}
      </Link>
    </nav>
  );
}

export function MarketplaceDeskShell({
  locale,
  portal,
  section,
  serviceKind,
  title,
  intro,
  children,
}: {
  locale: string;
  portal: 'owner' | 'developer';
  section: MarketplaceDeskSection;
  serviceKind?: 'all' | 'office' | 'appraiser' | 'insurer' | undefined;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <div className="form-shell stays-portal marketplace-desk">
      <MarketplaceDeskNav
        locale={locale}
        portal={portal}
        section={section}
        {...(serviceKind ? { serviceKind } : {})}
      />
      <header className="stays-portal__header">
        <h1>{title}</h1>
        <p className="muted">{intro}</p>
      </header>
      <div className="stays-portal__body">{children}</div>
    </div>
  );
}
