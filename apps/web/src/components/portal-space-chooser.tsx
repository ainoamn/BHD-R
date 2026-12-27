'use client';

import { Logo } from '@bhd-r/ui';
import { Link } from '@/i18n/navigation';
import { canOpenPortalPath, lawyerParty } from '@/lib/portal-access';
import { managerPortalOf, persistPortalSpacePref } from '@/lib/portal-space-pref';
import type { PortalRole, Viewer } from '@/lib/types';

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
}: {
  locale: 'ar' | 'en';
  viewer: Viewer;
  preferred: PortalRole | null;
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
            ? 'العقارات والحجوزات والعقود والتحصيل والصيانة.'
            : 'Properties, bookings, contracts, collections, and maintenance.',
      pref: manager,
    });
  }

  if (portals.includes('tenant')) {
    cards.push({
      id: 'tenant',
      href: '/tenant',
      mark: '◎',
      title: ar ? 'المستأجر' : 'Tenant',
      text: ar
        ? 'عقودك وفواتيرك وحجوزاتك وطلبات الصيانة.'
        : 'Your contracts, invoices, bookings, and maintenance requests.',
      pref: 'tenant',
    });
  }

  if (manager && canOpenPortalPath(viewer, manager, '/projects')) {
    cards.push({
      id: 'projects',
      href: `/${manager}/projects`,
      mark: '◫',
      title: ar ? 'المشاريع' : 'Projects',
      text: ar
        ? 'اعرض المشاريع وتابع الوحدات كما يراها العميل.'
        : 'Publish projects and follow units as the client sees them.',
      pref: manager,
    });
  }

  if (manager && canOpenPortalPath(viewer, manager, '/auctions')) {
    cards.push({
      id: 'auctions',
      href: `/${manager}/auctions?status=active`,
      mark: '●',
      title: ar ? 'المزادات' : 'Auctions',
      text: ar
        ? 'أنشئ المزاد وتابع المزايدات من مساحة العمل.'
        : 'Create auctions and follow bids from the workspace.',
      pref: manager,
    });
  }

  if (manager && canOpenPortalPath(viewer, manager, '/services')) {
    cards.push({
      id: 'services',
      href: `/${manager}/services`,
      mark: '✉',
      title: ar ? 'الخدمات' : 'Services',
      text: ar
        ? 'انشر خدمتك أو اطلب خدمة وتابع الطلبات الواردة.'
        : 'Publish a service or send a request and follow the inbox.',
      pref: manager,
    });
  }

  if (portals.includes('platform')) {
    cards.push({
      id: 'platform',
      href: '/platform',
      mark: '▣',
      title: ar ? 'منصة الإدارة' : 'Platform admin',
      text: ar ? 'المؤسسات والمستخدمون والتقارير العامة.' : 'Organizations, users, and platform reports.',
    });
  }

  return (
    <section className="space-chooser" dir={ar ? 'rtl' : 'ltr'}>
      <div className="space-chooser__card" role="dialog" aria-labelledby="space-chooser-title">
        <header className="space-chooser__head">
          <Logo descriptor={ar ? 'مساحتي' : 'Workspace'} />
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
                card.pref && preferred === card.pref && (card.id === 'manage' || card.id === 'tenant')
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
