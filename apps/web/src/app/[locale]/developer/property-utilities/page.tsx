import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilitiesBoard } from '@/components/property-utilities-board';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'developer');
  await requirePortalPath('developer', '/property-utilities');
  return <PropertyUtilitiesBoard locale={locale} portal="developer" />;
}

export default persistentPortalPage('/developer/property-utilities', Page);
