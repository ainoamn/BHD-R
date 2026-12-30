import { persistentPortalPage } from '@/lib/persistent-portal-page';
import { PropertyUtilitiesPrint } from '@/components/property-utilities-print';
import { PropertyUtilitiesStatementPrint } from '@/components/property-utilities-statement-print';
import { loadUtilityBoard, loadUtilityStatement, readUtilityQuery } from '@/lib/property-utilities-neon';
import { issueUtilityReportForClaims, utilityReportPresentation } from '@/lib/property-utilities-report-neon';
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
  const statementMode = url.searchParams.get('statement') === '1' && Boolean(query.accountId);
  const printPart = url.searchParams.get('part');
  const statementPart = printPart === 'report' || printPart === 'both' ? printPart : 'statement';
  const statement = statementMode && query.accountId ? await loadUtilityStatement(claims, query.accountId) : null;
  const board = await loadUtilityBoard(claims, statement ? { accountId: statement.account.id } : query);
  const snapshot = await issueUtilityReportForClaims(claims, locale, query, board);
  const sealed = await utilityReportPresentation(snapshot);
  if (statement) {
    return (
      <PropertyUtilitiesStatementPrint
        statement={statement}
        locale={locale}
        search={url.searchParams.toString()}
        issuedAt={snapshot.issuedAt}
        printedBy={snapshot.byName || (locale === 'ar' ? 'مستخدم المنصة' : 'Platform user')}
        verifyUrl={sealed.verifyUrl}
        qrSvg={sealed.qrSvg}
        part={statementPart}
      />
    );
  }
  return (
    <PropertyUtilitiesPrint
      board={snapshot.board}
      locale={locale}
      query={query}
      search={url.searchParams.toString()}
      issuedAt={snapshot.issuedAt}
      printedBy={snapshot.byName || (locale === 'ar' ? 'مستخدم المنصة' : 'Platform user')}
      verifyUrl={sealed.verifyUrl}
      qrSvg={sealed.qrSvg}
    />
  );
}

export default persistentPortalPage('/developer/property-utilities/print', Page);
