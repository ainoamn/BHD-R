import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { users, workflowEvents } from '@bhd-r/db';
import { contractQrSvg } from '@/lib/contract-verify';
import { elevatedTx } from '@/lib/elevated-db';
import { formatMoney } from '@/lib/format';
import { renderPropertyPortfolioPdf } from '@/lib/property-portfolio-report-pdf';
import { renderPropertyPortfolioWorkbook } from '@/lib/property-portfolio-report-xlsx';
import {
  maskUtilityBoard,
  utilityPdfRows,
  utilityPdfSheet,
  utilityReportSubtitle,
  utilityWorkbookSheets,
} from '@/lib/property-utilities-report';
import type { UtilityBoard, UtilityQuery } from '@/lib/property-utilities-shared';
import { publicWebOrigin } from '@/lib/seo';

const TOKEN_RE = /^bur_[a-f0-9]{16}_[a-f0-9]{8}$/i;
const RESOURCE = 'property_utility_report';
const EVENT = 'property_utility.report_issued';

export type UtilityReportSnapshot = {
  token: string;
  fingerprint: string;
  locale: 'ar' | 'en';
  issuedAt: string;
  byName: string | null;
  organizationId: string;
  query: UtilityQuery;
  board: UtilityBoard;
};

function fingerprintOf(board: UtilityBoard, issuedAt: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        v: 1,
        issuedAt,
        accounts: board.accounts.map((row) => row.id),
        bills: board.bills.map((row) => row.id),
        payments: board.payments.map((row) => row.id),
      }),
    )
    .digest('hex');
}

function checkByte(fingerprint: string, organizationId: string, issuedAt: string): string {
  return createHash('sha256')
    .update(`bhd-r:utility-report:${fingerprint}:${organizationId}:${issuedAt}`)
    .digest('hex')
    .slice(0, 8);
}

function makeToken(fingerprint: string, organizationId: string, issuedAt: string): string {
  return `bur_${fingerprint.slice(0, 16)}_${checkByte(fingerprint, organizationId, issuedAt)}`;
}

export function utilityReportVerifyUrl(token: string, locale: 'ar' | 'en' = 'ar'): string {
  return `${publicWebOrigin()}/${locale}/verify/utilities/${encodeURIComponent(token)}`;
}

export function utilityReportDownloadUrl(token: string, format: 'pdf' | 'xlsx'): string {
  return `${publicWebOrigin()}/api/public/utility-report?token=${encodeURIComponent(token)}&format=${format}`;
}

export async function issueUtilityReport(input: {
  organizationId: string;
  actorUserId: string | null;
  byName: string | null;
  locale: 'ar' | 'en';
  query: UtilityQuery;
  board: UtilityBoard;
}): Promise<UtilityReportSnapshot> {
  const issuedAt = new Date().toISOString();
  const fingerprint = fingerprintOf(input.board, issuedAt);
  const token = makeToken(fingerprint, input.organizationId, issuedAt);
  const snapshot: UtilityReportSnapshot = {
    token,
    fingerprint,
    locale: input.locale,
    issuedAt,
    byName: input.byName,
    organizationId: input.organizationId,
    query: input.query,
    board: input.board,
  };
  await elevatedTx(async (tx) => {
    await tx.insert(workflowEvents).values({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      resourceType: RESOURCE,
      resourceId: randomUUID(),
      eventType: EVENT,
      metadata: snapshot,
    });
  });
  return snapshot;
}

export async function issueUtilityReportForClaims(
  claims: SessionClaims,
  locale: 'ar' | 'en',
  query: UtilityQuery,
  board: UtilityBoard,
): Promise<UtilityReportSnapshot> {
  if (!claims.organizationId) throw new Error('forbidden');
  const byName = await elevatedTx(async (tx) => {
    const [user] = await tx
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);
    return user?.name?.trim() || null;
  });
  return issueUtilityReport({
    organizationId: claims.organizationId,
    actorUserId: claims.sub,
    byName,
    locale,
    query,
    board,
  });
}

export async function loadUtilityReport(token: string): Promise<UtilityReportSnapshot | null> {
  if (!TOKEN_RE.test(token)) return null;
  return elevatedTx(async (tx) => {
    const [match] = await tx
      .select({
        metadata: workflowEvents.metadata,
        organizationId: workflowEvents.organizationId,
      })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.resourceType, RESOURCE),
          eq(workflowEvents.eventType, EVENT),
          sql`${workflowEvents.metadata}->>'token' = ${token}`,
        ),
      )
      .orderBy(desc(workflowEvents.occurredAt))
      .limit(1);
    if (!match?.metadata || typeof match.metadata !== 'object') return null;
    const snapshot = match.metadata as UtilityReportSnapshot;
    if (!snapshot.issuedAt || !snapshot.fingerprint || !snapshot.board) return null;
    const expected = makeToken(snapshot.fingerprint, match.organizationId, snapshot.issuedAt);
    if (expected !== token) return null;
    if (fingerprintOf(snapshot.board, snapshot.issuedAt) !== snapshot.fingerprint) return null;
    return { ...snapshot, organizationId: match.organizationId };
  });
}

export async function utilityReportPresentation(snapshot: UtilityReportSnapshot) {
  const verifyUrl = utilityReportVerifyUrl(snapshot.token, snapshot.locale);
  const qrSvg = await contractQrSvg(verifyUrl);
  return { verifyUrl, qrSvg };
}

export async function renderUtilityReportFile(
  snapshot: UtilityReportSnapshot,
  format: 'pdf' | 'xlsx',
  visibility: 'full' | 'masked',
): Promise<{ bytes: Uint8Array; filename: string; mime: string }> {
  const board = visibility === 'masked' ? maskUtilityBoard(snapshot.board) : snapshot.board;
  const locale = snapshot.locale;
  const ar = locale === 'ar';
  const printedBy = snapshot.byName?.trim() || (ar ? 'مستخدم المنصة' : 'Platform user');
  const verifyUrl = utilityReportVerifyUrl(snapshot.token, locale);
  const subtitle = `${utilityReportSubtitle(board, locale, snapshot.query)} · ${ar ? 'التحقق' : 'Verify'}: ${verifyUrl}`;
  const stamp = snapshot.issuedAt.slice(0, 10);
  if (format === 'xlsx') {
    const bytes = renderPropertyPortfolioWorkbook({
      sheets: utilityWorkbookSheets(board, locale),
      locale,
      issuedAt: snapshot.issuedAt,
      printedBy,
      subtitle,
      plainRows: true,
    });
    return {
      bytes,
      filename: `property-utilities-${stamp}.xlsx`,
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }
  const sheet = utilityPdfSheet(board, locale, snapshot.query.view);
  const rows = utilityPdfRows(sheet, locale);
  const file = await renderPropertyPortfolioPdf(
    {
      title: sheet.title,
      subtitle,
      columns: sheet.columns,
      rows,
      rowKinds: rows.map(() => 'building'),
      issuedAt: snapshot.issuedAt,
      printedBy,
      kpis: {
        buildings: board.summary.accounts,
        units: board.summary.accounts,
        rented: 0,
        vacant: 0,
        reserved: 0,
      },
      toneColumns: [],
      kpiItems: [
        [ar ? 'الحسابات' : 'Accounts', String(board.summary.accounts)],
        [ar ? 'المتأخرات' : 'Arrears', formatMoney(board.summary.arrearsMinor, board.summary.currency, locale), '#dc2626'],
        [ar ? 'المدفوع' : 'Paid', formatMoney(board.summary.paidMinor, board.summary.currency, locale), '#15803d'],
        [ar ? 'مسبق الدفع' : 'Prepaid', String(board.summary.prepaid)],
      ],
      filenamePrefix: 'property-utilities',
      verifyUrl,
    },
    locale,
    'landscape',
  );
  return { bytes: file.bytes, filename: file.filename, mime: file.mime };
}
