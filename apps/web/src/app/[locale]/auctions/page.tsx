import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import '../../auctions-projects.css';
import { AuctionsBrowse } from '@/components/auctions/auctions-browse';
import { MarketplaceRoleFlow } from '@/components/marketplace/marketplace-role-flow';
import {
  AUCTION_TABS,
  SectionShell,
} from '@/components/marketplace/section-shell';
import { Link } from '@/i18n/navigation';
import { loadLiveAuctions } from '@/lib/marketplace-live';
import { bilingualAlternates } from '@/lib/seo';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const ar = locale !== 'en';
  return {
    title: ar ? 'المزادات العقارية' : 'Real estate auctions',
    description: ar
      ? 'مزادات عقارية في سلطنة عُمان — شقق، فلل، أراضي وفرص استثمارية.'
      : 'Real estate auctions in Oman — apartments, villas, land and investment opportunities.',
    alternates: bilingualAlternates(locale, '/auctions'),
  };
}

export default async function AuctionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  const ar = locale === 'ar';
  setRequestLocale(locale);
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('auctions');

  const query = await searchParams;
  const statusRaw = typeof query.status === 'string' ? query.status : '';
  if (statusRaw === 'active') await assertPublicSitePage('auctionsActive');
  if (statusRaw === 'upcoming') await assertPublicSitePage('auctionsUpcoming');
  const initialStatus =
    statusRaw === 'active' || statusRaw === 'upcoming' || statusRaw === 'ended'
      ? statusRaw
      : 'all';

  const auctions = await loadLiveAuctions();

  return (
    <SectionShell
      locale={locale}
      brand="BHD R"
      title={ar ? 'المزادات العقارية' : 'Real estate auctions'}
      lead={
        ar
          ? 'المالك ينشر المزاد، والمستخدم يزايد مباشرة من الصفحة العامة.'
          : 'The owner publishes the auction, and users bid directly on the public page.'
      }
      tabs={AUCTION_TABS(initialStatus === 'all' ? 'all' : initialStatus)}
      actions={
        <Link className="button button--primary button--small" href="/auctions/new">
          {ar ? 'إنشاء مزاد' : 'Create auction'}
        </Link>
      }
    >
      <MarketplaceRoleFlow locale={locale} kind="auction" />
      <AuctionsBrowse locale={locale} auctions={auctions} initialStatus={initialStatus} />
    </SectionShell>
  );
}
