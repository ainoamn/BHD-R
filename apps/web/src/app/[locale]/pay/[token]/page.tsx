import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { PublicMaintenancePayment } from '@/components/public-maintenance-payment';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'فاتورة ودفع إلكتروني | Invoice and online payment',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
  openGraph: { images: [] },
  twitter: { images: [] },
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw, token } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}_[A-Za-z0-9_-]{43}$/.test(token)) notFound();
  const query = await searchParams;
  return (
    <PublicMaintenancePayment
      token={token}
      locale={locale}
      initialInvoice={query.view === 'invoice'}
    />
  );
}
