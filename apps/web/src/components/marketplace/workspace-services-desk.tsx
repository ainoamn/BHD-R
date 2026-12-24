import { Link } from '@/i18n/navigation';
import { MarketplaceDeskShell } from '@/components/marketplace/marketplace-desk-nav';
import {
  MARKETPLACE_CITY_LABELS,
  MARKETPLACE_KIND_META,
  listMarketplace,
  type MarketplaceEntry,
  type MarketplaceKind,
} from '@/lib/marketplace-directory';
import type { MarketplaceServiceRequest } from '@/lib/marketplace-store-neon';
import { WorkspaceServiceRequestForm } from '@/components/marketplace/workspace-service-forms';

const KINDS: MarketplaceKind[] = ['office', 'appraiser', 'insurer'];

function kindLabel(kind: MarketplaceServiceRequest['kind'], ar: boolean) {
  if (kind === 'valuation') return ar ? 'طلب تثمين' : 'Valuation';
  return ar ? MARKETPLACE_KIND_META[kind].ar : MARKETPLACE_KIND_META[kind].en;
}

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1) : '?';
}

function ServiceCard({
  entry,
  locale,
  portal,
}: {
  entry: MarketplaceEntry;
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
}) {
  const ar = locale === 'ar';
  const city = MARKETPLACE_CITY_LABELS[entry.city];
  const tags = ar ? entry.specialtiesAr : entry.specialtiesEn;
  const phoneHref = entry.phone ? `tel:${entry.phone.replace(/\s+/g, '')}` : null;
  return (
    <article className="mkt-card">
      <div className="mkt-card__top">
        <span className="mkt-card__mark" aria-hidden="true">
          {initial(ar ? entry.nameAr : entry.nameEn)}
        </span>
        <div className="mkt-card__badges">
          {entry.featured ? (
            <span className="mkt-pill mkt-pill--featured">{ar ? 'مميّز' : 'Featured'}</span>
          ) : null}
          {entry.verified ? (
            <span className="mkt-pill mkt-pill--verified">{ar ? 'موثّق' : 'Verified'}</span>
          ) : null}
        </div>
      </div>
      <div>
        <h2>{ar ? entry.nameAr : entry.nameEn}</h2>
        <p className="mkt-card__city">{ar ? city.ar : city.en}</p>
      </div>
      <p className="mkt-card__tagline">{ar ? entry.taglineAr : entry.taglineEn}</p>
      {tags.length ? (
        <ul className="mkt-card__tags">
          {tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      ) : null}
      <div className="mkt-card__actions">
        {phoneHref ? (
          <a className="mkt-card__primary" href={phoneHref}>
            {ar ? 'اتصل' : 'Call'}
          </a>
        ) : null}
        <Link href={`/${portal}/services/requests?kind=${entry.kind}&entry=${entry.id}`}>
          {ar ? 'اطلب الخدمة' : 'Request'}
        </Link>
      </div>
    </article>
  );
}

export function WorkspaceServicesDesk({
  locale,
  portal,
  view,
  requests,
  kind = 'all',
  requestKind,
  entryId,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  view: 'browse' | 'requests';
  requests: MarketplaceServiceRequest[];
  kind?: 'all' | MarketplaceKind;
  requestKind?: 'valuation' | MarketplaceKind;
  entryId?: string;
}) {
  const ar = locale === 'ar';
  const visibleKinds = kind === 'all' ? KINDS : [kind];
  const openCount = requests.filter((row) => row.status === 'open').length;

  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section={view === 'requests' ? 'services-requests' : 'services-browse'}
      serviceKind={kind}
      title={
        view === 'requests'
          ? ar
            ? 'طلبات الخدمات'
            : 'Service requests'
          : kind === 'all'
            ? ar
              ? 'الخدمات'
              : 'Services'
            : ar
              ? MARKETPLACE_KIND_META[kind].ar
              : MARKETPLACE_KIND_META[kind].en
      }
      intro={
        view === 'requests'
          ? ar
            ? 'أرسل طلب تثمين أو تعاقد مع مكتب أو مثمّن أو شركة تأمين، وتابع حالة طلباتك.'
            : 'Send a valuation or partner request, then track the status of your requests.'
          : ar
            ? 'دليل المكاتب والمثمّنين وشركاء التأمين داخل مساحة العمل، بنفس بطاقات الدليل العام.'
            : 'Offices, appraisers and insurers inside the workspace, using the same directory cards as the public site.'
      }
    >
      {view === 'requests' ? (
        <>
          <section className="marketplace-desk__kpis" aria-label={ar ? 'ملخص الطلبات' : 'Request summary'}>
            <article>
              <strong>{requests.length}</strong>
              <span>{ar ? 'كل الطلبات' : 'All requests'}</span>
              <small>{ar ? 'منظمتك' : 'Your organisation'}</small>
            </article>
            <article>
              <strong>{openCount}</strong>
              <span>{ar ? 'مفتوحة' : 'Open'}</span>
              <small>{ar ? 'بانتظار المتابعة' : 'Awaiting follow-up'}</small>
            </article>
            <article>
              <strong>{requests.length - openCount}</strong>
              <span>{ar ? 'مغلقة' : 'Closed'}</span>
              <small>{ar ? 'منتهية' : 'Completed'}</small>
            </article>
            <article>
              <strong>{requests[0] ? kindLabel(requests[0].kind, ar) : '—'}</strong>
              <span>{ar ? 'آخر طلب' : 'Latest request'}</span>
              <small>{requests[0]?.fullName ?? (ar ? 'لا يوجد بعد' : 'None yet')}</small>
            </article>
          </section>
          <WorkspaceServiceRequestForm
            locale={locale}
            defaultKind={requestKind ?? 'valuation'}
            {...(entryId ? { entryId } : {})}
          />
          <section className="pmh-card">
            <header className="pmh-card__head">
              <h2>{ar ? 'سجل الطلبات' : 'Request register'}</h2>
            </header>
            {requests.length === 0 ? (
              <p className="pmh-empty">{ar ? 'لا توجد طلبات خدمة بعد.' : 'No service requests yet.'}</p>
            ) : (
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{ar ? 'الخدمة' : 'Service'}</th>
                      <th>{ar ? 'مقدم الطلب' : 'Requester'}</th>
                      <th>{ar ? 'الهاتف' : 'Phone'}</th>
                      <th>{ar ? 'المدينة' : 'City'}</th>
                      <th>{ar ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((row) => (
                      <tr key={row.id}>
                        <td>{kindLabel(row.kind, ar)}</td>
                        <td>{row.fullName}</td>
                        <td>{row.phone}</td>
                        <td>{row.city || '—'}</td>
                        <td>{row.status === 'open' ? (ar ? 'مفتوح' : 'Open') : ar ? 'مغلق' : 'Closed'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        visibleKinds.map((serviceKind) => (
          <section key={serviceKind} className="pmh-card">
            <header className="pmh-card__head">
              <h2>{ar ? MARKETPLACE_KIND_META[serviceKind].ar : MARKETPLACE_KIND_META[serviceKind].en}</h2>
              <Link className="pmh-card__link" href={MARKETPLACE_KIND_META[serviceKind].path}>
                {ar ? 'الدليل العام' : 'Public directory'}
              </Link>
            </header>
            <div className="mkt-grid">
              {listMarketplace(serviceKind).map((entry) => (
                <ServiceCard key={entry.id} entry={entry} locale={locale} portal={portal} />
              ))}
            </div>
          </section>
        ))
      )}
    </MarketplaceDeskShell>
  );
}
