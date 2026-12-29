import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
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
import {
  utilityReportContentKey,
  utilityReportFingerprintV1,
  utilityReportFingerprintV2,
  utilityReportQueryKey,
} from '@/lib/property-utilities-report-seal';
import type { UtilityBoard, UtilityQuery } from '@/lib/property-utilities-shared';
import { publicWebOrigin } from '@/lib/seo';

const TOKEN_RE = /^bur_[a-f0-9]{16}_[a-f0-9]{8}$/i;
const RESOURCE = 'property_utility_report';
const EVENT = 'property_utility.report_issued';

export type UtilityReportSnapshot = {
  token: string;
  fingerprint: string;
  contentKey?: string;
  locale: 'ar' | 'en';
  issuedAt: string;
  byName: string | null;
  actorUserId?: string | null;
  organizationId: string;
  query: UtilityQuery;
  board: UtilityBoard;
};

function checkByte(fingerprint: string, organizationId: string, issuedAt: string): string {
  return createHash('sha256')
    .update(`bhd-r:utility-report:${fingerprint}:${organizationId}:${issuedAt}`)
    .digest('hex')
    .slice(0, 8);
}

function makeToken(fingerprint: string, organizationId: string, issuedAt: string): string {
  return `bur_${fingerprint.slice(0, 16)}_${checkByte(fingerprint, organizationId, issuedAt)}`;
}

function fingerprintMatches(snapshot: UtilityReportSnapshot): boolean {
  if (snapshot.contentKey && utilityReportFingerprintV2(snapshot.contentKey, snapshot.issuedAt) === snapshot.fingerprint) {
    return utilityReportContentKey(snapshot.board, snapshot.query, snapshot.locale) === snapshot.contentKey;
  }
  return utilityReportFingerprintV1(snapshot.board, snapshot.issuedAt) === snapshot.fingerprint;
}

export function utilityReportVerifyUrl(token: string, locale: 'ar' | 'en' = 'ar'): string {
  return `${publicWebOrigin()}/${locale}/verify/utilities/${encodeURIComponent(token)}`;
}

export function utilityReportDownloadUrl(token: string, format: 'pdf' | 'xlsx'): string {
  return `${publicWebOrigin()}/api/public/utility-report?token=${encodeURIComponent(token)}&format=${format}`;
}

async function findReusableUtilityReport(input: {
  organizationId: string;
  actorUserId: string | null;
  locale: 'ar' | 'en';
  query: UtilityQuery;
  contentKey: string;
}): Promise<UtilityReportSnapshot | null> {
  return elevatedTx(async (tx) => {
    const actorMatch = input.actorUserId
      ? eq(workflowEvents.actorUserId, input.actorUserId)
      : isNull(workflowEvents.actorUserId);
    const rows = await tx
      .select({
        metadata: workflowEvents.metadata,
        organizationId: workflowEvents.organizationId,
      })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.organizationId, input.organizationId),
          eq(workflowEvents.resourceType, RESOURCE),
          eq(workflowEvents.eventType, EVENT),
          actorMatch,
        ),
      )
      .orderBy(desc(workflowEvents.occurredAt))
      .limit(40);
    const queryKey = utilityReportQueryKey(input.query);
    for (const row of rows) {
      if (!row.metadata || typeof row.metadata !== 'object') continue;
      const snapshot = row.metadata as UtilityReportSnapshot;
      if (!snapshot.issuedAt || !snapshot.fingerprint || !snapshot.board || !snapshot.token) continue;
      if (snapshot.locale !== input.locale) continue;
      if (utilityReportQueryKey(snapshot.query ?? {}) !== queryKey) continue;
      const contentKey = snapshot.contentKey || utilityReportContentKey(snapshot.board, snapshot.query ?? {}, snapshot.locale);
      if (contentKey !== input.contentKey) continue;
      const expected = makeToken(snapshot.fingerprint, row.organizationId, snapshot.issuedAt);
      if (expected !== snapshot.token) continue;
      if (!fingerprintMatches({ ...snapshot, organizationId: row.organizationId })) continue;
      return { ...snapshot, organizationId: row.organizationId };
    }
    return null;
  });
}

export async function issueUtilityReport(input: {
  organizationId: string;
  actorUserId: string | null;
  byName: string | null;
  locale: 'ar' | 'en';
  query: UtilityQuery;
  board: UtilityBoard;
}): Promise<UtilityReportSnapshot> {
  const contentKey = utilityReportContentKey(input.board, input.query, input.locale);
  const existing = await findReusableUtilityReport({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    locale: input.locale,
    query: input.query,
    contentKey,
  });
  if (existing) return existing;

  const issuedAt = new Date().toISOString();
  const fingerprint = utilityReportFingerprintV2(contentKey, issuedAt);
  const token = makeToken(fingerprint, input.organizationId, issuedAt);
  const snapshot: UtilityReportSnapshot = {
    token,
    fingerprint,
    contentKey,
    locale: input.locale,
    issuedAt,
    byName: input.byName,
    actorUserId: input.actorUserId,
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
    if (!fingerprintMatches(snapshot)) return null;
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
  const subtitle = utilityReportSubtitle(board, locale, snapshot.query);
  const stamp = snapshot.issuedAt.slice(0, 10);
  if (format === 'xlsx') {
    const bytes = renderPropertyPortfolioWorkbook({
      sheets: utilityWorkbookSheets(board, locale),
      locale,
      issuedAt: snapshot.issuedAt,
      printedBy,
      subtitle: `${subtitle} · ${ar ? 'التحقق' : 'Verify'}: ${verifyUrl}`,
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
