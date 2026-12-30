import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import '../../../marketplace.css';
import { MarketplaceRoleFlow } from '@/components/marketplace/marketplace-role-flow';
import { MarketplaceShell } from '@/components/marketplace/marketplace-shell';
import { PublicServiceRequestForm } from '@/components/marketplace/public-service-request-form';
import { Link } from '@/i18n/navigation';
import { loadLiveMarketplaceEntry } from '@/lib/marketplace-live';
import type { MarketplaceKind } from '@/lib/marketplace-directory';
import { bilingualAlternates } from '@/lib/seo';

export const dynamic = 'force-dynamic';

const KINDS = new Set<MarketplaceKind>(['office', 'appraiser', 'insurer']);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const ar = locale !== 'en';
  return {
    title: ar ? 'طلب خدمة' : 'Request a service',
    description: ar
      ? 'أرسل طلباً لمكتب عقاري أو مثمّن أو شريك تأمين.'
      : 'Send a request to a real estate office, appraiser or insurer.',
    alternates: bilingualAlternates(locale, '/services/request'),
  };
}

export default async function ServiceRequestPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: raw } = await params;
  const locale = raw === 'en' ? 'en' : 'ar';
  const ar = locale === 'ar';
  setRequestLocale(locale);
  const query = await searchParams;
  const kindRaw = typeof query.kind === 'string' ? query.kind : 'office';
  const kind = KINDS.has(kindRaw as MarketplaceKind) ? (kindRaw as MarketplaceKind) : 'office';
  const { assertPublicSitePage } = await import('@/lib/site-page-gate');
  await assertPublicSitePage('services');
  await assertPublicSitePage(kind === 'appraiser' ? 'appraisers' : kind === 'insurer' ? 'insurance' : 'offices');
  const entryId = typeof query.entry === 'string' ? query.entry : undefined;
  const entry = entryId ? await loadLiveMarketplaceEntry(entryId) : null;

  return (
    <MarketplaceShell
      locale={locale}
      kicker={ar ? 'طلب خدمة' : 'Service request'}
      title={ar ? 'اطلب الخدمة من مقدّمها' : 'Request the service from its provider'}
      lead={
        ar
          ? 'المقدّم يعرض خدمته في الدليل، وأنت ترسل الطلب من هنا ليصل إليه أو إلى فريق المنصة.'
          : 'The provider lists the service in the directory, and you send the request from here.'
      }
      actions={
        <Link className="button button--secondary button--small" href="/offices">
          {ar ? 'العودة للدليل' : 'Back to directory'}
        </Link>
      }
    >
      <MarketplaceRoleFlow locale={locale} kind="service" />
      <div style={{ marginTop: '1.25rem' }}>
        <PublicServiceRequestForm
          locale={locale}
          kind={entry?.kind ?? kind}
          {...(entry ? { entryId: entry.id, entryName: ar ? entry.nameAr : entry.nameEn } : {})}
        />
      </div>
    </MarketplaceShell>
  );
}
