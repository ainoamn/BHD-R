import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilitiesBoard } from '@/components/property-utilities-board';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'owner');
  await requirePortalPath('owner', '/property-utilities');
  return <PropertyUtilitiesBoard locale={locale} portal="owner" />;
}

export default persistentPortalPage('/owner/property-utilities', Page);
