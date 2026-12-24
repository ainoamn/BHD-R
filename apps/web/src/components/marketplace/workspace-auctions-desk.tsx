import { Link } from '@/i18n/navigation';
import { Icon } from '@/components/pmh-icon';
import { MarketplaceDeskShell } from '@/components/marketplace/marketplace-desk-nav';
import { WorkspaceAuctionList } from '@/components/marketplace/workspace-auction-list';
import { formatOmr, remainingParts, type ResolvedAuction } from '@/lib/auctions-catalogue';
import { WorkspaceAuctionCloseButton, WorkspaceAuctionCreateForm } from '@/components/marketplace/workspace-auction-forms';

function statusLabel(status: ResolvedAuction['status'], ar: boolean) {
  if (status === 'active') return ar ? 'حالي' : 'Live';
  if (status === 'upcoming') return ar ? 'قادم' : 'Upcoming';
  return ar ? 'منتهٍ' : 'Ended';
}

function sectionOf(view: 'all' | 'active' | 'upcoming' | 'mine' | 'new') {
  if (view === 'upcoming') return 'auctions-upcoming' as const;
  if (view === 'mine') return 'auctions-mine' as const;
  if (view === 'new') return 'auctions-new' as const;
  return 'auctions-active' as const;
}

export function WorkspaceAuctionsDesk({
  locale,
  portal,
  auctions,
  view,
  organizationId,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  auctions: ResolvedAuction[];
  view: 'all' | 'active' | 'upcoming' | 'mine' | 'new';
  organizationId: string | null;
}) {
  const ar = locale === 'ar';
  const filtered =
    view === 'mine'
      ? auctions.filter((row) => row.organizationId && row.organizationId === organizationId)
      : view === 'active' || view === 'upcoming'
        ? auctions.filter((row) => row.status === view)
        : auctions;
  const live = auctions.filter((row) => row.status === 'active').length;
  const upcoming = auctions.filter((row) => row.status === 'upcoming').length;
  const mine = auctions.filter((row) => row.organizationId && row.organizationId === organizationId).length;
  const bids = auctions.reduce((sum, row) => sum + row.bids.length, 0);

  const title =
    view === 'new'
      ? ar
        ? 'إنشاء مزاد'
        : 'Create auction'
      : view === 'mine'
        ? ar
          ? 'مزاداتي'
          : 'My auctions'
        : view === 'upcoming'
          ? ar
            ? 'مزادات قادمة'
            : 'Upcoming auctions'
          : ar
            ? 'المزادات الحالية'
            : 'Current auctions';
  const intro =
    view === 'new'
      ? ar
        ? 'انشر مزاداً من مساحة العمل ليظهر في الدليل العام وتُستقبل عليه المزايدات.'
        : 'Publish an auction from the workspace so it appears publicly and receives bids.'
      : view === 'mine'
        ? ar
          ? 'مزادات منظمتك فقط، مع حالتها وعدد المزايدات وإمكانية الإدارة.'
          : 'Only your organisation’s auctions, with status, bid counts and management.'
        : ar
          ? 'تابع السوق كما يظهر للزوار، وافتح أي مزاد لاستعراض المزايدات وإدارته إن كان لك.'
          : 'Follow the same market visitors see, then open an auction to review bids and manage yours.';

  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section={sectionOf(view)}
      title={title}
      intro={intro}
    >
      {view !== 'new' ? (
        <section className="marketplace-desk__kpis" aria-label={ar ? 'ملخص المزادات' : 'Auction summary'}>
          <article>
            <strong>{live}</strong>
            <span>{ar ? 'حالية' : 'Live'}</span>
            <small>{ar ? 'مفتوحة للمزايدة' : 'Open for bidding'}</small>
          </article>
          <article>
            <strong>{upcoming}</strong>
            <span>{ar ? 'قادمة' : 'Upcoming'}</span>
            <small>{ar ? 'تبدأ لاحقاً' : 'Starting later'}</small>
          </article>
          <article>
            <strong>{mine}</strong>
            <span>{ar ? 'مزاداتي' : 'Mine'}</span>
            <small>{ar ? 'منظمتك' : 'Your organisation'}</small>
          </article>
          <article>
            <strong>{bids}</strong>
            <span>{ar ? 'المزايدات' : 'Bids'}</span>
            <small>{ar ? 'على كل المزادات' : 'Across all auctions'}</small>
          </article>
        </section>
      ) : null}
      {view === 'new' ? (
        <WorkspaceAuctionCreateForm locale={locale} portal={portal} />
      ) : (
        <WorkspaceAuctionList locale={locale} portal={portal} auctions={filtered} />
      )}
    </MarketplaceDeskShell>
  );
}

export function WorkspaceAuctionDetailDesk({
  locale,
  portal,
  auction,
  canManage,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  auction: ResolvedAuction;
  canManage: boolean;
}) {
  const ar = locale === 'ar';
  const parts = remainingParts(auction.status === 'upcoming' ? auction.startTime : auction.endTime);
  return (
    <MarketplaceDeskShell
      locale={locale}
      portal={portal}
      section="auction-detail"
      title={ar ? auction.titleAr : auction.titleEn}
      intro={`${ar ? auction.locationAr : auction.locationEn} · ${statusLabel(auction.status, ar)}`}
    >
      <div className="marketplace-desk__detail">
        <div className="marketplace-desk__media">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={auction.image} alt="" />
        </div>
        <section className="pmh-card">
          <header className="pmh-card__head">
            <h2>
              <span className="pmh-card__icon">
                <Icon name="tag" />
              </span>
              {ar ? 'ملخص المزاد' : 'Auction summary'}
            </h2>
          </header>
          <div className="marketplace-desk__facts">
            <div>
              <span>{ar ? 'المزايدة الحالية' : 'Current bid'}</span>
              <strong>{formatOmr(auction.currentBid, locale)}</strong>
            </div>
            <div>
              <span>{ar ? 'السعر الابتدائي' : 'Starting price'}</span>
              <strong>{formatOmr(auction.startingPrice, locale)}</strong>
            </div>
            <div>
              <span>{ar ? 'المزايدات' : 'Bids'}</span>
              <strong>{auction.bids.length}</strong>
            </div>
            <div>
              <span>{auction.status === 'upcoming' ? (ar ? 'يبدأ خلال' : 'Starts in') : ar ? 'المتبقي' : 'Remaining'}</span>
              <strong>
                {auction.status === 'ended'
                  ? ar
                    ? 'انتهى'
                    : 'Ended'
                  : `${parts.days}${ar ? 'ي' : 'd'} ${parts.hours}${ar ? 'س' : 'h'}`}
              </strong>
            </div>
          </div>
          <p className="marketplace-desk__hint">{ar ? auction.descriptionAr : auction.descriptionEn}</p>
          {canManage && auction.status !== 'ended' ? (
            <WorkspaceAuctionCloseButton locale={locale} auctionId={auction.id} />
          ) : null}
        </section>
      </div>

      <section className="pmh-card">
        <header className="pmh-card__head">
          <h2>
            <span className="pmh-card__icon">
              <Icon name="list" />
            </span>
            {ar ? 'سجل المزايدات' : 'Bid register'}
          </h2>
        </header>
        {auction.bids.length === 0 ? (
          <p className="pmh-empty">{ar ? 'لا توجد مزايدات بعد.' : 'No bids yet.'}</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{ar ? 'المزايد' : 'Bidder'}</th>
                  <th>{ar ? 'المبلغ' : 'Amount'}</th>
                  <th>{ar ? 'الوقت' : 'Time'}</th>
                </tr>
              </thead>
              <tbody>
                {auction.bids.map((bid) => (
                  <tr key={bid.id}>
                    <td>{bid.bidderName}</td>
                    <td>{formatOmr(bid.amount, locale)}</td>
                    <td>{new Date(bid.createdAt).toLocaleString(ar ? 'ar-OM' : 'en-GB')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="marketplace-desk__actions">
        <Link className="button button--quiet" href={`/${portal}/auctions?status=active`}>
          {ar ? 'العودة للمزادات' : 'Back to auctions'}
        </Link>
        <Link className="button button--secondary" href={`/auctions/${auction.id}`}>
          {ar ? 'الصفحة العامة' : 'Public page'}
        </Link>
      </div>
    </MarketplaceDeskShell>
  );
}
