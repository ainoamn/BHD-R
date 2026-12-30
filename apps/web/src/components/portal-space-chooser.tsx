'use client';

import { Link } from '@/i18n/navigation';
import { canOpenPortalPath, lawyerParty } from '@/lib/portal-access';
import { managerPortalOf, persistPortalSpacePref } from '@/lib/portal-space-pref';
import type { PortalRole, Viewer } from '@/lib/types';
import type { SitePageId } from '@/lib/site-control-shared';

type SpaceCard = {
  id: string;
  href: string;
  mark: string;
  title: string;
  text: string;
  pref?: PortalRole;
};

/**
 * Workspace hub at /portal: property management, tenant, projects, auctions, services.
 */
export function PortalSpaceChooser({
  locale,
  viewer,
  preferred,
  pages,
  previewPages = false,
}: {
  locale: 'ar' | 'en';
  viewer: Viewer;
  preferred: PortalRole | null;
  pages?: Partial<Record<SitePageId, boolean>>;
  previewPages?: boolean;
}) {
  const ar = locale === 'ar';
  const portals = viewer.portals;
  const manager = managerPortalOf(portals);
  const lawyer = Boolean(lawyerParty(viewer));
  const cards: SpaceCard[] = [];

  if (manager) {
    cards.push({
      id: 'manage',
      href: lawyer ? `/${manager}/legal` : `/${manager}`,
      mark: manager === 'developer' ? '◇' : '⌂',
      title: ar ? 'إدارة العقارات' : 'Property management',
      text: lawyer
        ? ar
          ? 'القضايا والمستندات القانونية المرتبطة بالعقارات.'
          : 'Legal cases and documents linked to properties.'
        : manager === 'developer'
          ? ar
            ? 'المشاريع والوحدات والمبيعات والتحصيل.'
            : 'Projects, units, sales, and collections.'
          : ar
            ? 'العقارات والعقود والتحصيل والصيانة.'
            : 'Properties, contracts, collections, and maintenance.',
      pref: manager,
    });
  }

  if (portals.includes('tenant')) {
    cards.push({
      id: 'tenant',
      href: '/tenant',
      mark: '◎',
      title: ar ? 'المستأجر' : 'Tenant',
      text: ar ? 'عقودك وفواتيرك وطلبات الصيانة.' : 'Your contracts, invoices, and maintenance.',
      pref: 'tenant',
    });
  }

  const pageOn = (id: SitePageId) => previewPages || pages?.[id] !== false;

  if (manager && pageOn('projects') && canOpenPortalPath(viewer, manager, '/projects')) {
    cards.push({
      id: 'projects',
      href: `/${manager}/projects`,
      mark: '◫',
      title: ar ? 'المشاريع' : 'Projects',
      text: ar ? 'اعرض المشاريع وتابع الوحدات.' : 'Publish projects and follow the units.',
      pref: manager,
    });
  }

  if (manager && pageOn('auctions') && canOpenPortalPath(viewer, manager, '/auctions')) {
    cards.push({
      id: 'auctions',
      href: `/${manager}/auctions?status=active`,
      mark: '●',
      title: ar ? 'المزادات' : 'Auctions',
      text: ar ? 'أنشئ المزاد وتابع المزايدات.' : 'Create the auction and follow the bids.',
      pref: manager,
    });
  }

  if (manager && pageOn('services') && canOpenPortalPath(viewer, manager, '/services')) {
    cards.push({
      id: 'services',
      href: `/${manager}/services`,
      mark: '✉',
      title: ar ? 'الخدمات' : 'Services',
      text: ar ? 'انشر خدمة أو أرسل طلباً وتابع الوارد.' : 'Publish a service or send a request.',
      pref: manager,
    });
  }

  if (portals.includes('platform')) {
    cards.push({
      id: 'platform',
      href: '/platform',
      mark: '▣',
      title: ar ? 'منصة الإدارة' : 'Platform admin',
      text: ar
        ? 'المؤسسات والمستخدمون والتقارير العامة.'
        : 'Organizations, users, and platform reports.',
    });
  }

  return (
    <section className="space-chooser" dir={ar ? 'rtl' : 'ltr'}>
      <div className="space-chooser__card" role="dialog" aria-labelledby="space-chooser-title">
        <header className="space-chooser__head">
          <p className="space-chooser__kicker">{ar ? 'مساحتي' : 'Workspace'}</p>
          <h1 id="space-chooser-title">
            {ar ? 'أي مساحة تريد فتحها؟' : 'Which workspace do you want?'}
          </h1>
          <p>
            {ar
              ? 'اختر إدارة العقارات أو المستأجر أو المشاريع أو المزادات أو الخدمات.'
              : 'Choose property management, tenant, projects, auctions, or services.'}
          </p>
        </header>

        <div className="space-chooser__options">
          {cards.map((card) => (
            <Link
              key={card.id}
              href={card.href}
              className={`space-chooser__option${
                card.pref &&
                preferred === card.pref &&
                (card.id === 'manage' || card.id === 'tenant')
                  ? ' space-chooser__option--preferred'
                  : ''
              }`}
              onClick={() => {
                if (card.pref) persistPortalSpacePref(card.pref);
              }}
            >
              <span className="space-chooser__mark" aria-hidden="true">
                {card.mark}
              </span>
              <strong>{card.title}</strong>
              <em>{card.text}</em>
            </Link>
          ))}
        </div>

        <div className="space-chooser__footer">
          <Link href="/" className="button button--quiet">
            {ar ? 'الموقع العام' : 'Public site'}
          </Link>
        </div>
      </div>
    </section>
  );
}
