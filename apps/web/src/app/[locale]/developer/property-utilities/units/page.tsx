import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilityAccountsEditor } from '@/components/property-utility-accounts-editor';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'developer');
  await requirePortalPath('developer', '/property-utilities');
  return (
    <PropertyUtilityAccountsEditor
      locale={locale}
      portal="developer"
      allowExtra
      title={locale === 'ar' ? 'كل المباني والوحدات' : 'All buildings and units'}
    />
  );
}

export default persistentPortalPage('/developer/property-utilities/units', Page);
