import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { redirect } from 'next/navigation';
import { requirePortal, requirePortalPath } from '@/lib/viewer';

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; propertyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'developer');
  await requirePortalPath('developer', '/property-utilities');
  const query = await searchParams;
  const au = typeof query.au === 'string' ? query.au.trim() : '';
  redirect(`/${locale}/developer/property-utilities/units${au ? `?au=${encodeURIComponent(au)}` : ''}`);
  return null;
}

export default persistentPortalPage('/developer/properties/[propertyId]/accounts', Page);
