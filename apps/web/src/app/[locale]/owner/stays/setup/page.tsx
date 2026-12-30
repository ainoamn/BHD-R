import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { notFound } from 'next/navigation';
import { StaySetupWizard } from '@/components/stays/stay-setup-wizard';
import { isStaysPlatformEnabled } from '@/lib/stays-flags';
import { requirePortalPath } from '@/lib/viewer';
import { loadStaySetupPageData } from '@/lib/stay-setup-context';

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ propertyId?: string }>;
}) {
  if (!isStaysPlatformEnabled()) notFound();
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('stays');
  await requirePortalPath('owner', '/stays/setup');
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  const { propertyId } = await searchParams;
  const loaded = await loadStaySetupPageData(propertyId ?? null, locale);

  return (
    <StaySetupWizard
      locale={locale}
      portal="owner"
      propertyId={propertyId ?? null}
      writeAvailable={loaded.writeAvailable}
      apiAvailable={loaded.apiAvailable}
      apiHint={loaded.apiHint}
      initialContext={loaded.context}
      propertySummary={loaded.propertySummary}
    />
  );
}

export default persistentPortalPage('/owner/stays/setup', Page);
