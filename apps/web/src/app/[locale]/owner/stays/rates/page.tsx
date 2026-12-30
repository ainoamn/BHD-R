import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { notFound } from 'next/navigation';
import { StaysRatesPage } from '@/components/stays/stays-rates-page';
import { isStaysPlatformEnabled } from '@/lib/stays-flags';
import { requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  if (!isStaysPlatformEnabled()) notFound();
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('stays');
  await requirePortalPath('owner', '/stays/rates');
  const { locale } = await params;
  return <StaysRatesPage locale={locale} portal="owner" />;
}

export default persistentPortalPage('/owner/stays/rates', Page);
