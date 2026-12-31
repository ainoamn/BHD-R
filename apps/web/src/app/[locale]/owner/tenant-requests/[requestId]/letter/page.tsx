import { notFound } from 'next/navigation';
import { LeaseCancelLetterPage } from '@/components/lease-cancel-letter-page';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { readClaims } from '@/lib/portal-ops-data';
import { canHandleTenantRequests, loadOwnerTenantRequest } from '@/lib/tenant-requests-neon';
import { requirePortal } from '@/lib/viewer';
import '@/app/tenant-request-details.css';

export const dynamic = 'force-dynamic';

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string; requestId: string }>;
}) {
  const { locale: raw, requestId } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  await requirePortal(locale, 'owner');
  if (!hasDatabaseUrl() || !/^[0-9a-f-]{36}$/i.test(requestId)) notFound();
  const claims = await readClaims();
  if (!claims || !canHandleTenantRequests(claims)) notFound();
  const request = await loadOwnerTenantRequest(claims, requestId).catch(() => null);
  if (!request || request.type !== 'lease_cancel' || !request.cancelSign) notFound();
  return <LeaseCancelLetterPage request={request} locale={locale} />;
}
