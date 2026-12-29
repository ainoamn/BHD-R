import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilitiesPrint } from '@/components/property-utilities-print';
import { loadUtilityBoard, readUtilityQuery } from '@/lib/property-utilities-neon';
import { readClaims } from '@/lib/portal-ops-data';
import { requirePortal, requirePortalPath } from '@/lib/viewer';
import { notFound } from 'next/navigation';

async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'developer');
  await requirePortalPath('developer', '/property-utilities');
  const claims = await readClaims();
  if (!claims) notFound();
  const rawQuery = await searchParams;
  const url = new URL('https://local/property-utilities');
  for (const [key, value] of Object.entries(rawQuery)) {
    if (typeof value === 'string') url.searchParams.set(key, value);
  }
  const query = readUtilityQuery(url);
  const board = await loadUtilityBoard(claims, query);
  return <PropertyUtilitiesPrint board={board} locale={locale} query={query} search={url.searchParams.toString()} />;
}

export default persistentPortalPage('/developer/property-utilities/print', Page);
