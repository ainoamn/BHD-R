import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { MaintenanceReceiptPage } from '@/components/maintenance-receipt';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'إيصال استلام | Payment receipt',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; requestId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw, requestId } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) notFound();
  const query = await searchParams;
  return (
    <MaintenanceReceiptPage
      requestId={requestId}
      locale={locale}
      side={query.side === 'staff' ? 'staff' : 'tenant'}
    />
  );
}
