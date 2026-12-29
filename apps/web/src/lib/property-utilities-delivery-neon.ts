import 'server-only';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { memberships, platformSettings, users, utilityAccounts } from '@bhd-r/db';
import { elevatedTx, rowsOf } from '@/lib/elevated-db';
import { emailableAddress, queueBrandedEmail } from '@/lib/email-notify';
import { sendQueuedEmailsSoon } from '@/lib/email-outbox';
import { formatMoney } from '@/lib/format';
import { loadUtilityBoardForOrganization } from '@/lib/property-utilities-neon';
import {
  issueUtilityReport,
  utilityReportDownloadUrl,
  utilityReportVerifyUrl,
} from '@/lib/property-utilities-report-neon';
import { siteAdminAccess } from '@/lib/site-admin-neon';

const SETTINGS_KEY = 'property_utility_report_delivery';
const OWNER_ROLES = ['organization_owner', 'property_owner', 'organization_admin', 'property_manager'];

export type UtilityReportCadence = 'off' | 'weekly' | 'biweekly' | 'monthly';

export type UtilityReportDelivery = {
  cadence: UtilityReportCadence;
  sendToOwner: boolean;
  sendToAdministration: boolean;
  recipientEmails: string[];
  lastSent: Record<string, string>;
};

const DEFAULT_DELIVERY: UtilityReportDelivery = {
  cadence: 'off',
  sendToOwner: true,
  sendToAdministration: true,
  recipientEmails: [],
  lastSent: {},
};

function fail(code: string): never {
  throw new Error(code);
}

function cleanEmails(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [
    ...new Set(
      values
        .filter((item): item is string => typeof item === 'string')
        .map((item) => emailableAddress(item))
        .filter((item): item is string => Boolean(item)),
    ),
  ].slice(0, 40);
}

function parseDelivery(value: unknown): UtilityReportDelivery {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const cadence = row.cadence;
  const lastSent =
    row.lastSent && typeof row.lastSent === 'object' && !Array.isArray(row.lastSent)
      ? Object.fromEntries(
          Object.entries(row.lastSent as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : {};
  return {
    cadence: cadence === 'weekly' || cadence === 'biweekly' || cadence === 'monthly' ? cadence : 'off',
    sendToOwner: row.sendToOwner !== false,
    sendToAdministration: row.sendToAdministration !== false,
    recipientEmails: cleanEmails(row.recipientEmails),
    lastSent,
  };
}

export async function loadUtilityReportDelivery(claims: SessionClaims): Promise<UtilityReportDelivery> {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  return elevatedTx(async (tx) => {
    const [row] = await tx
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, SETTINGS_KEY))
      .limit(1);
    return parseDelivery(row?.value ?? DEFAULT_DELIVERY);
  });
}

export async function saveUtilityReportDelivery(
  claims: SessionClaims,
  input: Omit<UtilityReportDelivery, 'lastSent'>,
): Promise<UtilityReportDelivery> {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
  return elevatedTx(async (tx) => {
    const [row] = await tx
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, SETTINGS_KEY))
      .limit(1);
    const current = parseDelivery(row?.value ?? DEFAULT_DELIVERY);
    const next: UtilityReportDelivery = {
      cadence: input.cadence,
      sendToOwner: input.sendToOwner,
      sendToAdministration: input.sendToAdministration,
      recipientEmails: cleanEmails(input.recipientEmails),
      lastSent: current.lastSent,
    };
    await tx
      .insert(platformSettings)
      .values({
        key: SETTINGS_KEY,
        value: next,
        updatedAt: new Date(),
        updatedByUserId: claims.sub,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: next, updatedAt: new Date(), updatedByUserId: claims.sub },
      });
    return next;
  });
}

function muscatDay(date = new Date()): string {
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Muscat' });
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

export function utilityReportDue(cadence: UtilityReportCadence, lastSent: string | undefined, today: string): boolean {
  if (cadence === 'off') return false;
  if (!lastSent) return true;
  const gap = daysBetween(lastSent, today);
  if (cadence === 'weekly') return gap >= 7;
  if (cadence === 'biweekly') return gap >= 14;
  return gap >= 28 || lastSent.slice(0, 7) !== today.slice(0, 7);
}

async function administrationEmails(): Promise<string[]> {
  return elevatedTx(async (tx) => {
    const rows = rowsOf<{ value: unknown }>(
      await tx.execute(sql`select value from platform_settings where key in ('site_admin_contacts', 'site_admin_delegates')`),
    );
    const emails: string[] = [];
    for (const row of rows) {
      const value = row.value as { emails?: unknown; delegates?: Array<{ email?: unknown }> } | null;
      if (Array.isArray(value?.emails)) emails.push(...value.emails.filter((item): item is string => typeof item === 'string'));
      if (Array.isArray(value?.delegates)) {
        for (const delegate of value.delegates) {
          if (typeof delegate?.email === 'string') emails.push(delegate.email);
        }
      }
    }
    const env = (process.env.SITE_ADMIN_EMAILS ?? '').split(',');
    return cleanEmails([...emails, ...env]);
  });
}

async function ownerEmails(organizationId: string): Promise<Array<{ email: string; name: string | null }>> {
  return elevatedTx(async (tx) => {
    const rows = await tx
      .select({ email: users.email, name: users.displayName })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          eq(memberships.status, 'active'),
          inArray(memberships.roleKey, OWNER_ROLES),
        ),
      );
    return rows.flatMap((row) => {
      const email = emailableAddress(row.email);
      return email ? [{ email, name: row.name }] : [];
    });
  });
}

export async function sendDueUtilityReports(budgetMs = 45_000): Promise<{ sent: number; skipped: number }> {
  const started = Date.now();
  const settings = await elevatedTx(async (tx) => {
    const [row] = await tx
      .select({ value: platformSettings.value })
      .from(platformSettings)
      .where(eq(platformSettings.key, SETTINGS_KEY))
      .limit(1);
    return parseDelivery(row?.value ?? DEFAULT_DELIVERY);
  });
  if (settings.cadence === 'off') return { sent: 0, skipped: 0 };
  const today = muscatDay();
  const orgs = await elevatedTx(async (tx) => {
    const rows = await tx
      .selectDistinct({ organizationId: utilityAccounts.organizationId })
      .from(utilityAccounts);
    return rows.map((row) => row.organizationId);
  });
  const adminEmails = settings.sendToAdministration ? await administrationEmails() : [];
  let sent = 0;
  let skipped = 0;
  const lastSent = { ...settings.lastSent };
  for (const organizationId of orgs) {
    if (Date.now() - started > budgetMs) break;
    if (!utilityReportDue(settings.cadence, lastSent[organizationId], today)) {
      skipped += 1;
      continue;
    }
    const board = await loadUtilityBoardForOrganization(organizationId);
    if (!board.accounts.length) {
      skipped += 1;
      continue;
    }
    const snapshot = await issueUtilityReport({
      organizationId,
      actorUserId: null,
      byName: 'إدارة الموقع',
      locale: 'ar',
      query: {},
      board,
    });
    const verifyUrl = utilityReportVerifyUrl(snapshot.token, 'ar');
    const recipients = new Map<string, string | null>();
    if (settings.sendToOwner) {
      for (const owner of await ownerEmails(organizationId)) recipients.set(owner.email, owner.name);
    }
    for (const email of adminEmails) recipients.set(email, recipients.get(email) ?? null);
    for (const email of settings.recipientEmails) recipients.set(email, recipients.get(email) ?? null);
    if (!recipients.size) {
      skipped += 1;
      continue;
    }
    await elevatedTx(async (tx) => {
      for (const [email, name] of recipients) {
        await queueBrandedEmail(tx, {
          orgId: organizationId,
          recipient: email,
          recipientName: name,
          tone: 'reminder',
          subject: 'تقرير حسابات خدمات العقارات',
          title: 'تقرير حسابات خدمات العقارات',
          intro: 'صدر تقرير حسابات الخدمة وفق جدول الإرسال المعتمد من إدارة الموقع.',
          details: [
            { label: 'الحسابات', value: String(board.summary.accounts) },
            { label: 'المتأخرات', value: formatMoney(board.summary.arrearsMinor, board.summary.currency, 'ar') },
            { label: 'صدر بواسطة', value: 'إدارة الموقع' },
          ],
          cta: { label: 'التحقق من التقرير', url: verifyUrl },
          documents: [
            { kind: 'document', url: utilityReportDownloadUrl(snapshot.token, 'pdf'), reference: 'PDF' },
            { kind: 'document', url: utilityReportDownloadUrl(snapshot.token, 'xlsx'), reference: 'Excel' },
          ],
          locale: 'ar',
          aggregateType: 'property_utility_report',
          aggregateId: snapshot.token,
          dedupeKey: `utility-report:${organizationId}:${today}`,
        });
      }
    });
    lastSent[organizationId] = today;
    sent += 1;
  }
  await elevatedTx(async (tx) => {
    const next = { ...settings, lastSent };
    await tx
      .insert(platformSettings)
      .values({ key: SETTINGS_KEY, value: next, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: next, updatedAt: new Date() },
      });
  });
  sendQueuedEmailsSoon();
  return { sent, skipped };
}
