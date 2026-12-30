import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { formatMoney } from '@/lib/format';
import { maskUtilityBoard } from '@/lib/property-utilities-report';
import { utilityRemainingMinor } from '@/lib/property-utilities-shared';
import {
  loadUtilityReport,
  utilityReportDownloadUrl,
  utilityReportPresentation,
} from '@/lib/property-utilities-report-neon';
import { privatePortalRobots } from '@/lib/seo';
import '@/app/property-utilities.css';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const metadata: Metadata = {
  title: 'التحقق من تقرير حسابات الخدمة · Utility report verification',
  robots: privatePortalRobots,
};

function stamp(iso: string, ar: boolean): string {
  return new Date(iso).toLocaleString(ar ? 'ar-OM' : 'en-GB', {
    timeZone: 'Asia/Muscat',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default async function VerifyUtilityReportPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale: rawLocale, token } = await params;
  const locale = rawLocale === 'en' ? 'en' : 'ar';
  const ar = locale === 'ar';
  setRequestLocale(locale);
  const snapshot = await loadUtilityReport(token).catch(() => null);
  if (!snapshot) {
    return (
      <main className="page-shell">
        <div className="notice notice--error" role="alert">
          {ar ? 'تعذّر التحقق من هذا التقرير أو أنه غير موجود.' : 'This report could not be verified or was not found.'}
        </div>
      </main>
    );
  }
  const board = maskUtilityBoard(snapshot.board);
  const { verifyUrl, qrSvg } = await utilityReportPresentation(snapshot);
  return (
    <main className="page-shell">
      <article className="pu pu-print">
        <header className="pu-print-letterhead">
          <img src="/brand/bhd-official-symbol.svg" alt="BHD" width={118} height={38} />
          <div>
            <p>BHD R · {ar ? 'بن حمود للتطوير' : 'Bin Hamood Development'}</p>
            <h1>{ar ? 'تقرير حسابات خدمات العقارات' : 'Property service account report'}</h1>
            <p>
              {ar ? 'تاريخ الإصدار' : 'Issued'}: {stamp(snapshot.issuedAt, ar)}
              {' · '}
              {ar ? 'طُبع بواسطة' : 'Printed by'}: {snapshot.byName || (ar ? 'مستخدم المنصة' : 'Platform user')}
            </p>
            <p>
              {ar ? 'الحسابات' : 'Accounts'}: {board.summary.accounts}
              {' · '}
              {ar ? 'المتبقي' : 'Remaining'}: {formatMoney(
                board.accounts
                  .reduce(
                    (sum, account) =>
                      sum +
                      BigInt(account.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(account.billedMinor, account.paidMinor)),
                    0n,
                  )
                  .toString(),
                board.summary.currency,
                locale,
              )}
            </p>
          </div>
          <div className="pu-print-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
        </header>
        <p>
          {ar
            ? 'هذا التقرير صادر من المنصة. أرقام الحسابات مخفية في النسخة العامة.'
            : 'This report was issued by the platform. Account numbers are masked on the public copy.'}
        </p>
        <p>
          <a href={utilityReportDownloadUrl(snapshot.token, 'pdf')}>{ar ? 'تنزيل PDF' : 'Download PDF'}</a>
          {' · '}
          <a href={utilityReportDownloadUrl(snapshot.token, 'xlsx')}>{ar ? 'تنزيل Excel' : 'Download Excel'}</a>
        </p>
        <table>
          <thead>
            <tr>
              <th>{ar ? 'العقار' : 'Property'}</th>
              <th>{ar ? 'الخدمة' : 'Service'}</th>
              <th>{ar ? 'رقم الحساب' : 'Account'}</th>
              <th>{ar ? 'المتبقي' : 'Remaining'}</th>
            </tr>
          </thead>
          <tbody>
            {board.accounts.map((account) => (
              <tr key={account.id}>
                <td>{ar ? account.propertyNameAr : account.propertyNameEn}</td>
                <td>{ar ? account.serviceAr : account.serviceEn}</td>
                <td>
                  <bdi dir="ltr">{account.accountNumber || '—'}</bdi>
                </td>
                <td>{formatMoney(account.billingMode === 'prepaid' ? '0' : utilityRemainingMinor(account.billedMinor, account.paidMinor), account.currency, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="pu-muted">
          {ar ? 'رابط التحقق' : 'Verification link'}: <bdi dir="ltr">{verifyUrl}</bdi>
        </p>
      </article>
    </main>
  );
}
