import { Link } from '@/i18n/navigation';
import { MarketplaceDeskShell } from '@/components/marketplace/marketplace-desk-nav';
import {
  MARKETPLACE_CITY_LABELS,
  MARKETPLACE_KIND_META,
  listMarketplace,
  type MarketplaceEntry,
  type MarketplaceKind,
} from '@/lib/marketplace-directory';
import type { MarketplaceServiceListing, MarketplaceServiceRequest } from '@/lib/marketplace-store-neon';
import { WorkspaceServiceRequestForm } from '@/components/marketplace/workspace-service-forms';
import { WorkspaceServiceListingForm } from '@/components/marketplace/workspace-service-listing-form';

const KINDS: MarketplaceKind[] = ['office', 'appraiser', 'insurer'];

function kindLabel(kind: MarketplaceServiceRequest['kind'] | MarketplaceKind, ar: boolean) {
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

function RequestTable({
  locale,
  rows,
  empty,
}: {
  locale: 'ar' | 'en';
  rows: MarketplaceServiceRequest[];
  empty: string;
}) {
  const ar = locale === 'ar';
  if (rows.length === 0) return <p className="pmh-empty">{empty}</p>;
  return (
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
          {rows.map((row) => (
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
  );
}

export function WorkspaceServicesDesk({
  locale,
  portal,
  view,
  requests,
  listings,
  inbox,
  catalogue,
  organizationId,
  kind = 'all',
  requestKind,
  entryId,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  view: 'browse' | 'requests' | 'mine' | 'new' | 'inbox';
  requests: MarketplaceServiceRequest[];
  listings: MarketplaceServiceListing[];
  inbox: MarketplaceServiceRequest[];
  catalogue: MarketplaceEntry[];
  organizationId: string | null;
  kind?: 'all' | MarketplaceKind;
  requestKind?: 'valuation' | MarketplaceKind;
  entryId?: string;
}) {
  const ar = locale === 'ar';
  const visibleKinds = kind === 'all' ? KINDS : [kind];
  const openCount = requests.filter((row) => row.status === 'open').length;
  const mine = listings.filter((row) => row.organizationId === organizationId);
  const incomingOpen = inbox.filter((row) => row.status === 'open').length;
  const section =
    view === 'requests'
      ? 'services-requests'
      : view === 'mine'
        ? 'services-mine'
        : view === 'new'
          ? 'services-new'
          : view === 'inbox'
            ? 'services-inbox'
            : 'services-browse';

  const title =
    view === 'new'
      ? ar
        ? 'نشر خدمة'
        : 'Publish a service'
      : view === 'mine'
        ? ar
          ? 'خدماتي'
          : 'My services'
        : view === 'inbox'
          ? ar
            ? 'الطلبات الواردة'
            : 'Incoming requests'
          : view === 'requests'
            ? ar
              ? 'طلباتي'
              : 'My requests'
            : kind === 'all'
              ? ar
                ? 'الخدمات'
                : 'Services'
              : ar
                ? MARKETPLACE_KIND_META[kind].ar
                : MARKETPLACE_KIND_META[kind].en;

  const intro =
    view === 'new'
      ? ar
        ? 'المقدّم ينشر الخدمة بالذكاء الاصطناعي والترجمة الفورية، ثم تظهر في الدليل العام ويستقبل عليها الطلبات.'
        : 'The provider publishes with AI drafting and instant translation, then the listing appears publicly and receives requests.'
      : view === 'mine'
        ? ar
          ? 'الخدمات التي نشرتها منظمتك، كما تظهر للمحتاجين في الدليل.'
          : 'Services your organisation published, as clients see them in the directory.'
        : view === 'inbox'
          ? ar
            ? 'طلبات المحتاجين الموجّهة إلى خدمات منظمتك.'
            : 'Client requests addressed to your organisation’s services.'
          : view === 'requests'
            ? ar
              ? 'المحتاج يرسل طلب تثمين أو تعاقد، ويتابع حالة طلباته من هنا.'
              : 'The client sends a valuation or partner request and tracks it here.'
            : ar
              ? 'دليل المقدّمين الحي: مكاتب ومثمّنون وتأمين. المحتاج يطلب، والمقدّم ينشر ويتابع.'
              : 'The live provider directory: offices, appraisers and insurance. Clients request, providers publish and follow up.';

  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section={section}
      serviceKind={kind}
      title={title}
      intro={intro}
    >
      {view === 'browse' || view === 'mine' ? (
        <section className="marketplace-desk__kpis" aria-label={ar ? 'ملخص الخدمات' : 'Service summary'}>
          <article>
            <strong>{catalogue.length}</strong>
            <span>{ar ? 'في الدليل' : 'In directory'}</span>
            <small>{ar ? 'بذور + منشور' : 'Seed + published'}</small>
          </article>
          <article>
            <strong>{mine.length}</strong>
            <span>{ar ? 'خدماتي' : 'Mine'}</span>
            <small>{ar ? 'منظمتك' : 'Your organisation'}</small>
          </article>
          <article>
            <strong>{incomingOpen}</strong>
            <span>{ar ? 'وارد مفتوح' : 'Open incoming'}</span>
            <small>{ar ? 'بانتظار المتابعة' : 'Awaiting follow-up'}</small>
          </article>
          <article>
            <strong>{openCount}</strong>
            <span>{ar ? 'طلباتي المفتوحة' : 'My open requests'}</span>
            <small>{ar ? 'كمحتاج' : 'As a client'}</small>
          </article>
        </section>
      ) : null}

      {view === 'new' ? <WorkspaceServiceListingForm locale={locale} portal={portal} /> : null}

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
              <h2>{ar ? 'سجل طلباتي' : 'My request register'}</h2>
            </header>
            <RequestTable
              locale={locale}
              rows={requests}
              empty={ar ? 'لا توجد طلبات خدمة بعد.' : 'No service requests yet.'}
            />
          </section>
        </>
      ) : null}

      {view === 'inbox' ? (
        <section className="pmh-card">
          <header className="pmh-card__head">
            <h2>{ar ? 'طلبات المحتاجين' : 'Client requests'}</h2>
            <Link className="pmh-card__link" href={`/${portal}/services/mine`}>
              {ar ? 'خدماتي' : 'My services'}
            </Link>
          </header>
          <RequestTable
            locale={locale}
            rows={inbox}
            empty={ar ? 'لا توجد طلبات واردة بعد. انشر خدمة لتظهر في الدليل.' : 'No incoming requests yet. Publish a service to appear in the directory.'}
          />
        </section>
      ) : null}

      {view === 'mine' ? (
        <section className="pmh-card">
          <header className="pmh-card__head">
            <h2>{ar ? 'خدمات منظمتك' : 'Your organisation’s services'}</h2>
            <Link className="pmh-card__link" href={`/${portal}/services/new`}>
              {ar ? 'نشر خدمة' : 'Publish a service'}
            </Link>
          </header>
          {mine.length === 0 ? (
            <p className="pmh-empty">
              {ar ? 'لم تنشر خدمة بعد. ابدأ من نشر خدمة ليراك المحتاجون.' : 'No services published yet. Publish one so clients can find you.'}
            </p>
          ) : (
            <div className="mkt-grid">
              {mine.map((entry) => (
                <ServiceCard key={entry.id} entry={entry} locale={locale} portal={portal} />
              ))}
            </div>
          )}
        </section>
      ) : null}

      {view === 'browse'
        ? visibleKinds.map((serviceKind) => (
            <section key={serviceKind} className="pmh-card">
              <header className="pmh-card__head">
                <h2>{ar ? MARKETPLACE_KIND_META[serviceKind].ar : MARKETPLACE_KIND_META[serviceKind].en}</h2>
                <Link className="pmh-card__link" href={MARKETPLACE_KIND_META[serviceKind].path}>
                  {ar ? 'الدليل العام' : 'Public directory'}
                </Link>
              </header>
              <div className="mkt-grid">
                {listMarketplace(serviceKind, undefined, catalogue).map((entry) => (
                  <ServiceCard key={entry.id} entry={entry} locale={locale} portal={portal} />
                ))}
              </div>
            </section>
          ))
        : null}
    </MarketplaceDeskShell>
  );
}
