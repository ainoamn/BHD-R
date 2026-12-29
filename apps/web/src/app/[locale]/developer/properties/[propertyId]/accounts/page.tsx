import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilityAccountsEditor } from '@/components/property-utility-accounts-editor';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({ params }: { params: Promise<{ locale: string; propertyId: string }> }) {
  const { locale: raw, propertyId } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'developer');
  await requirePortalPath('developer', '/property-utilities');
  return (
    <PropertyUtilityAccountsEditor
      locale={locale}
      portal="developer"
      propertyId={propertyId}
      allowExtra
      title={locale === 'ar' ? 'حسابات الكهرباء والماء والإنترنت' : 'Electricity, water, and internet accounts'}
    />
  );
}

export default persistentPortalPage('/developer/properties/[propertyId]/accounts', Page);
