'use client';

import { useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import {
  formatOmr,
  remainingParts,
  type AuctionStatus,
  type ResolvedAuction,
} from '@/lib/auctions-catalogue';

function timerLabel(auction: ResolvedAuction, ar: boolean) {
  if (auction.status === 'upcoming') {
    const p = remainingParts(auction.startTime);
    return ar ? `يبدأ خلال ${p.days}ي ${p.hours}س` : `Starts in ${p.days}d ${p.hours}h`;
  }
  if (auction.status === 'ended') return ar ? 'انتهى' : 'Ended';
  const p = remainingParts(auction.endTime);
  return ar ? `متبقي ${p.days}ي ${p.hours}س` : `${p.days}d ${p.hours}h left`;
}

function statusClass(status: AuctionStatus) {
  if (status === 'ended') return 'ap-row__status is-ended';
  if (status === 'upcoming') return 'ap-row__status is-upcoming';
  return 'ap-row__status';
}

function statusLabel(status: AuctionStatus, ar: boolean, featured?: boolean) {
  if (featured && status === 'active') return ar ? 'مميز · نشط' : 'Featured · Live';
  if (status === 'active') return ar ? 'حالي' : 'Live';
  if (status === 'upcoming') return ar ? 'قادم' : 'Upcoming';
  return ar ? 'منتهٍ' : 'Ended';
}

export function WorkspaceAuctionList({
  locale,
  portal,
  auctions,
}: {
  locale: 'ar' | 'en';
  portal: 'owner' | 'developer';
  auctions: ResolvedAuction[];
}) {
  const ar = locale === 'ar';
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return auctions.filter((auction) => {
      if (!needle) return true;
      return `${auction.titleAr} ${auction.titleEn} ${auction.locationAr} ${auction.locationEn}`
        .toLowerCase()
        .includes(needle);
    });
  }, [auctions, q]);

  return (
    <div className="marketplace-desk__board">
      <div className="ap-tools">
        <input
          type="search"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder={ar ? 'ابحث عن عقار أو موقع…' : 'Search property or location…'}
          aria-label={ar ? 'بحث المزادات' : 'Search auctions'}
        />
      </div>
      <p className="ap-count">
        {ar ? `${filtered.length} مزاد في هذا القسم` : `${filtered.length} auctions in this section`}
      </p>
      {filtered.length === 0 ? (
        <p className="pmh-empty">{ar ? 'لا توجد مزادات مطابقة.' : 'No matching auctions.'}</p>
      ) : (
        <div className="ap-list">
          {filtered.map((auction) => (
            <Link
              key={auction.id}
              href={`/${portal}/auctions/${auction.id}`}
              className="ap-row"
              prefetch
            >
              <div className="ap-row__media">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={auction.image} alt="" loading="lazy" />
              </div>
              <div className="ap-row__main">
                <span className={statusClass(auction.status)}>
                  {statusLabel(auction.status, ar, auction.featured)}
                </span>
                <h3>{ar ? auction.titleAr : auction.titleEn}</h3>
                <p className="ap-row__meta">
                  {ar ? auction.locationAr : auction.locationEn}
                  {auction.area ? ` · ${auction.area} م²` : ''}
                  {` · ${auction.bids.length} ${ar ? 'مزايدة' : 'bids'}`}
                </p>
              </div>
              <div className="ap-row__side">
                <p className="ap-row__price">{formatOmr(auction.currentBid, locale)}</p>
                <p className="ap-row__timer">{timerLabel(auction, ar)}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
