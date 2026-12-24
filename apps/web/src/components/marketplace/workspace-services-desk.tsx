import { Link } from '@/i18n/navigation';
import {
  MARKETPLACE_CITY_LABELS,
  MARKETPLACE_KIND_META,
  listMarketplace,
  type MarketplaceKind,
} from '@/lib/marketplace-directory';
import type { MarketplaceServiceRequest } from '@/lib/marketplace-store-neon';
import { WorkspaceServiceRequestForm } from '@/components/marketplace/workspace-service-forms';

const KINDS: MarketplaceKind[] = ['office', 'appraiser', 'insurer'];

function kindLabel(kind: MarketplaceServiceRequest['kind'], ar: boolean) {
  if (kind === 'valuation') return ar ? 'طلب تثمين' : 'Valuation';
  return ar ? MARKETPLACE_KIND_META[kind].ar : MARKETPLACE_KIND_META[kind].en;
}

export function WorkspaceServicesDesk({
  locale,
  portal,
  view,
  requests,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  view: 'browse' | 'requests';
  requests: MarketplaceServiceRequest[];
}) {
  const ar = locale === 'ar';
  const root = `/${portal}/services`;
  return (
    <section className="marketplace-workspace">
      <header className="marketplace-workspace__head">
        <h1>{ar ? 'الخدمات' : 'Services'}</h1>
        <p>
          {ar
            ? 'استعرض المكاتب والمثمّنين وشركاء التأمين، وأرسل طلب خدمة من مساحة العمل.'
            : 'Browse offices, appraisers and insurers, and send a service request from the workspace.'}
        </p>
      </header>
      <nav className="marketplace-workspace__tabs">
        <Link href={root} className={view === 'browse' ? 'is-active' : undefined}>
          {ar ? 'عرض الخدمات' : 'Browse services'}
        </Link>
        <Link href={`${root}/requests`} className={view === 'requests' ? 'is-active' : undefined}>
          {ar ? 'طلباتي' : 'My requests'}
        </Link>
      </nav>

      {view === 'requests' ? (
        requests.length === 0 ? (
          <p className="marketplace-workspace__meta">
            {ar ? 'لا توجد طلبات خدمة بعد.' : 'No service requests yet.'}
          </p>
        ) : (
          <div className="marketplace-workspace__panel">
            <table>
              <thead>
                <tr>
                  <th>{ar ? 'الخدمة' : 'Service'}</th>
                  <th>{ar ? 'مقدم الطلب' : 'Requester'}</th>
                  <th>{ar ? 'الهاتف' : 'Phone'}</th>
                  <th>{ar ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((row) => (
                  <tr key={row.id}>
                    <td>{kindLabel(row.kind, ar)}</td>
                    <td>{row.fullName}</td>
                    <td>{row.phone}</td>
                    <td>{row.status === 'open' ? (ar ? 'مفتوح' : 'Open') : ar ? 'مغلق' : 'Closed'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <>
          <WorkspaceServiceRequestForm locale={locale} />
          {KINDS.map((kind) => (
            <div key={kind} className="marketplace-workspace__panel">
              <h2>{ar ? MARKETPLACE_KIND_META[kind].ar : MARKETPLACE_KIND_META[kind].en}</h2>
              <div className="marketplace-workspace__grid">
                {listMarketplace(kind).slice(0, 6).map((entry) => (
                  <article key={entry.id} className="marketplace-workspace__card">
                    <h2>{ar ? entry.nameAr : entry.nameEn}</h2>
                    <p className="marketplace-workspace__meta">
                      {ar ? entry.taglineAr : entry.taglineEn}
                    </p>
                    <p className="marketplace-workspace__meta">
                      {ar
                        ? MARKETPLACE_CITY_LABELS[entry.city].ar
                        : MARKETPLACE_CITY_LABELS[entry.city].en}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
