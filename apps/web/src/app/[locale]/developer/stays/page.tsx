import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { notFound } from 'next/navigation';
import { StaysDashboardPage } from '@/components/stays/stays-dashboard-page';
import { isStaysPlatformEnabled } from '@/lib/stays-flags';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  if (!isStaysPlatformEnabled()) notFound();
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('stays');
  const { locale } = await params;
  return <StaysDashboardPage locale={locale} portal="developer" />;
}

export default persistentPortalPage('/developer/stays', Page);
