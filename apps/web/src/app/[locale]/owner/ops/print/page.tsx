import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { verifySessionToken } from '@bhd-r/authz';
import { AccountingPrintPage } from '@/components/accounting/accounting-print-page';
import {
  isOpsFinancePrintSection,
  opsFinancePrintBackHref,
} from '@/lib/ops-finance-print';
import { loadOpsFinancePrintDoc } from '@/lib/ops-finance-print-neon';
import { requireSessionSecret } from '@/lib/runtime-env';
import { privatePortalRobots } from '@/lib/seo';
import { requirePortal } from '@/lib/viewer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'وصل تشغيلي · Ops voucher',
  robots: privatePortalRobots,
};

/** Official letterheaded print for ops finance lists (same stack as rent invoices). */
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale } = await params;
  const locale = rawLocale === 'en' ? 'en' : 'ar';
  const query = await searchParams;
  const sectionRaw =
    typeof query.section === 'string'
      ? query.section
      : Array.isArray(query.section)
        ? query.section[0]
        : '';
  const id =
    typeof query.id === 'string' ? query.id : Array.isArray(query.id) ? query.id[0] : '';
  const section = sectionRaw && isOpsFinancePrintSection(sectionRaw) ? sectionRaw : null;
  const backHref = section ? opsFinancePrintBackHref(section) : '/owner';
  await requirePortal(locale, 'owner');
  const token = (await cookies()).get('bhd_r_session')?.value;
  let doc = null;
  if (section && id && token) {
    const claims = await verifySessionToken(token, requireSessionSecret()).catch(() => null);
    if (claims) {
      doc = await loadOpsFinancePrintDoc(claims, {
        section,
        id,
        locale,
      }).catch((error: unknown) => {
        console.error('ops finance print failed', error);
        return null;
      });
    }
  }
  return <AccountingPrintPage doc={doc} locale={locale} backHref={backHref} />;
}
