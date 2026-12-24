import { Link } from '@/i18n/navigation';
import { formatOmr, type ResolvedAuction } from '@/lib/auctions-catalogue';
import { WorkspaceAuctionCloseButton, WorkspaceAuctionCreateForm } from '@/components/marketplace/workspace-auction-forms';

function statusLabel(status: ResolvedAuction['status'], ar: boolean) {
  if (status === 'active') return ar ? 'حالي' : 'Live';
  if (status === 'upcoming') return ar ? 'قادم' : 'Upcoming';
  return ar ? 'منتهٍ' : 'Ended';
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
  const root = `/${portal}/auctions`;
  const filtered =
    view === 'mine'
      ? auctions.filter((row) => row.organizationId && row.organizationId === organizationId)
      : view === 'active' || view === 'upcoming'
        ? auctions.filter((row) => row.status === view)
        : auctions;

  return (
    <section className="marketplace-workspace">
      <header className="marketplace-workspace__head">
        <h1>{ar ? 'إدارة المزادات' : 'Auction management'}</h1>
        <p>
          {ar
            ? 'تابع المزادات الحالية والقادمة، استعرض المزايدات، وأنشئ مزاداً جديداً من مساحة العمل.'
            : 'Track live and upcoming auctions, review bids, and create a new auction from the workspace.'}
        </p>
      </header>
      <nav className="marketplace-workspace__tabs" aria-label={ar ? 'أقسام المزادات' : 'Auction sections'}>
        <Link href={`${root}?status=active`} className={view === 'active' ? 'is-active' : undefined}>
          {ar ? 'المزادات الحالية' : 'Current auctions'}
        </Link>
        <Link href={`${root}?status=upcoming`} className={view === 'upcoming' ? 'is-active' : undefined}>
          {ar ? 'مزادات قادمة' : 'Upcoming auctions'}
        </Link>
        <Link href={`${root}/my`} className={view === 'mine' ? 'is-active' : undefined}>
          {ar ? 'مزاداتي' : 'My auctions'}
        </Link>
        <Link href={`${root}/new`} className={view === 'new' ? 'is-active' : undefined}>
          {ar ? 'إنشاء مزاد' : 'Create auction'}
        </Link>
      </nav>

      {view === 'new' ? (
        <WorkspaceAuctionCreateForm locale={locale} portal={portal} />
      ) : filtered.length === 0 ? (
        <p className="marketplace-workspace__meta">
          {ar ? 'لا توجد مزادات في هذا القسم حالياً.' : 'No auctions in this section yet.'}
        </p>
      ) : (
        <div className="marketplace-workspace__grid">
          {filtered.map((auction) => (
            <article key={auction.id} className="marketplace-workspace__card">
              <p className="marketplace-workspace__meta">{statusLabel(auction.status, ar)}</p>
              <h2>{ar ? auction.titleAr : auction.titleEn}</h2>
              <p className="marketplace-workspace__meta">{ar ? auction.locationAr : auction.locationEn}</p>
              <p className="marketplace-workspace__price">
                {formatOmr(auction.currentBid, locale)} · {auction.bids.length}{' '}
                {ar ? 'مزايدة' : 'bids'}
              </p>
              <div className="marketplace-workspace__actions" style={{ marginTop: '0.7rem' }}>
                <Link className="button button--secondary button--small" href={`${root}/${auction.id}`}>
                  {ar ? 'المزايدات والإدارة' : 'Bids and manage'}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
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
  return (
    <section className="marketplace-workspace">
      <header className="marketplace-workspace__head">
        <h1>{ar ? auction.titleAr : auction.titleEn}</h1>
        <p>
          {ar ? auction.locationAr : auction.locationEn} · {statusLabel(auction.status, ar)}
        </p>
      </header>
      <div className="marketplace-workspace__panel">
        <p className="marketplace-workspace__price">
          {ar ? 'المزايدة الحالية' : 'Current bid'}: {formatOmr(auction.currentBid, locale)}
        </p>
        <p className="marketplace-workspace__meta">
          {ar ? 'السعر الابتدائي' : 'Starting price'}: {formatOmr(auction.startingPrice, locale)}
        </p>
        <p className="marketplace-workspace__meta">{ar ? auction.descriptionAr : auction.descriptionEn}</p>
        {canManage && auction.status !== 'ended' ? (
          <WorkspaceAuctionCloseButton locale={locale} auctionId={auction.id} />
        ) : null}
      </div>
      <div className="marketplace-workspace__panel">
        <h2>{ar ? 'المزايدات' : 'Bids'}</h2>
        {auction.bids.length === 0 ? (
          <p className="marketplace-workspace__meta">{ar ? 'لا توجد مزايدات بعد.' : 'No bids yet.'}</p>
        ) : (
          <table>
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
        )}
      </div>
      <div className="marketplace-workspace__actions">
        <Link className="button button--quiet" href={`/${portal}/auctions?status=active`}>
          {ar ? 'العودة للمزادات' : 'Back to auctions'}
        </Link>
        <Link className="button button--secondary" href={`/auctions/${auction.id}`}>
          {ar ? 'الصفحة العامة' : 'Public page'}
        </Link>
      </div>
    </section>
  );
}
