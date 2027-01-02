import 'server-only';
import { sql } from 'drizzle-orm';
import type { SessionClaims } from '@bhd-r/authz';
import { elevatedTx, isoOf, rowsOf } from '@/lib/elevated-db';
import { siteAdminAccess } from '@/lib/site-admin-neon';
import { isPaymentSandboxPilotEnabled } from '@bhd-r/config';
import type {
  FindingSeverity,
  FindingStatus,
  SecurityFinding,
  SecurityFindingsView,
} from '@/lib/security-findings-shared';

export type { FindingSeverity, FindingStatus, SecurityFinding, SecurityFindingsView };

type ScanResult = {
  checkKey: string;
  titleAr: string;
  titleEn: string;
  severity: FindingSeverity;
  category: string;
  detailAr: string;
  detailEn: string;
  evidence: string;
  passing: boolean;
};

const STATUSES = new Set<FindingStatus>([
  'open',
  'in_progress',
  'fixed',
  'accepted',
  'false_positive',
]);

function fail(code: string): never {
  throw new Error(code);
}

async function requireConsole(claims: SessionClaims) {
  if (!(await siteAdminAccess(claims))) fail('forbidden');
}

async function ensureTables() {
  await elevatedTx(async (tx) => {
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS security_findings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        check_key varchar(80) NOT NULL UNIQUE,
        title_ar varchar(200) NOT NULL,
        title_en varchar(200) NOT NULL,
        severity varchar(16) NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'open',
        category varchar(40) NOT NULL,
        detail_ar text NOT NULL DEFAULT '',
        detail_en text NOT NULL DEFAULT '',
        evidence varchar(240) NOT NULL DEFAULT '',
        notes text NOT NULL DEFAULT '',
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by uuid REFERENCES users(id)
      )
    `);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS security_finding_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        finding_id uuid NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        actor_user_id uuid REFERENCES users(id),
        event varchar(32) NOT NULL,
        from_status varchar(24),
        to_status varchar(24),
        note text NOT NULL DEFAULT ''
      )
    `);
  });
}

function mapFinding(row: Record<string, unknown>): SecurityFinding {
  return {
    id: String(row.id),
    checkKey: String(row.check_key),
    titleAr: String(row.title_ar),
    titleEn: String(row.title_en),
    severity: String(row.severity) as FindingSeverity,
    status: String(row.status) as FindingStatus,
    category: String(row.category),
    detailAr: String(row.detail_ar ?? ''),
    detailEn: String(row.detail_en ?? ''),
    evidence: String(row.evidence ?? ''),
    notes: String(row.notes ?? ''),
    firstSeenAt: isoOf(row.first_seen_at as Date | string | null) ?? '',
    lastSeenAt: isoOf(row.last_seen_at as Date | string | null) ?? '',
    updatedAt: isoOf(row.updated_at as Date | string | null) ?? '',
  };
}

export async function loadSecurityFindings(claims: SessionClaims): Promise<SecurityFindingsView> {
  await requireConsole(claims);
  await ensureTables();
  return elevatedTx(async (tx) => {
    const findings = rowsOf<Record<string, unknown>>(
      await tx.execute(sql`
        select * from security_findings
        order by
          case status when 'open' then 0 when 'in_progress' then 1 else 2 end,
          case severity
            when 'critical' then 0 when 'high' then 1 when 'medium' then 2 when 'low' then 3 else 4
          end,
          last_seen_at desc
      `),
    ).map(mapFinding);
    const events = rowsOf<Record<string, unknown>>(
      await tx.execute(sql`
        select id, finding_id, created_at, event, from_status, to_status, note
        from security_finding_events
        order by created_at desc
        limit 80
      `),
    ).map((row) => ({
      id: String(row.id),
      findingId: String(row.finding_id),
      createdAt: isoOf(row.created_at as Date | string | null) ?? '',
      event: String(row.event),
      fromStatus: row.from_status ? String(row.from_status) : null,
      toStatus: row.to_status ? String(row.to_status) : null,
      note: String(row.note ?? ''),
    }));
    const scannedAt = findings.reduce<string | null>((latest, row) => {
      if (!latest || row.lastSeenAt > latest) return row.lastSeenAt;
      return latest;
    }, null);
    return {
      ready: true,
      scannedAt,
      openCount: findings.filter((row) => row.status === 'open' || row.status === 'in_progress')
        .length,
      findings,
      events,
    };
  });
}

function publicOrigin(request: Request): string {
  const configured =
    process.env.PUBLIC_WEB_ORIGIN?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.WEB_ORIGIN?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return new URL(request.url).origin;
}

async function probe(url: string): Promise<{ status: number; headers: Headers } | null> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
      headers: { accept: 'text/html,application/json' },
    });
    return { status: response.status, headers: response.headers };
  } catch {
    return null;
  }
}

function headerHas(headers: Headers | undefined, name: string, needle?: string): boolean {
  const value = headers?.get(name) ?? '';
  if (!value) return false;
  return needle ? value.toLowerCase().includes(needle.toLowerCase()) : true;
}

async function runChecks(request: Request): Promise<ScanResult[]> {
  const origin = publicOrigin(request);
  const page = await probe(`${origin}/ar`);
  const adminApi = await probe(`${origin}/api/site-admin/security`);
  const meApi = await probe(`${origin}/api/auth/me`);
  const secret = (name: string, min = 16) => (process.env[name]?.trim().length ?? 0) >= min;

  return [
    {
      checkKey: 'header.hsts',
      titleAr: 'ترويسة النقل الآمن',
      titleEn: 'Strict transport security',
      severity: 'high',
      category: 'headers',
      detailAr: 'يجب أن تعلن الصفحات العامة HSTS حتى يبقى الاتصال مشفّراً.',
      detailEn: 'Public pages should send HSTS so browsers keep using HTTPS.',
      evidence: page ? `hsts=${headerHas(page.headers, 'strict-transport-security')}` : 'probe_failed',
      passing: headerHas(page?.headers, 'strict-transport-security', 'max-age='),
    },
    {
      checkKey: 'header.csp',
      titleAr: 'سياسة محتوى الصفحة',
      titleEn: 'Page content security policy',
      severity: 'high',
      category: 'headers',
      detailAr: 'صفحات الموقع يجب أن ترسل سياسة محتوى تمنع المصادر غير الموثوقة.',
      detailEn: 'Site pages should send a content security policy.',
      evidence: page ? `csp=${headerHas(page.headers, 'content-security-policy')}` : 'probe_failed',
      passing: headerHas(page?.headers, 'content-security-policy', "default-src 'self'"),
    },
    {
      checkKey: 'header.frame',
      titleAr: 'منع تضمين الصفحات',
      titleEn: 'Clickjacking protection',
      severity: 'medium',
      category: 'headers',
      detailAr: 'يجب منع عرض صفحات الموقع داخل إطار من موقع آخر.',
      detailEn: 'Pages should refuse to render inside another site frame.',
      evidence: page
        ? `xfo=${page.headers.get('x-frame-options') ?? 'missing'}`
        : 'probe_failed',
      passing:
        headerHas(page?.headers, 'x-frame-options', 'deny') ||
        headerHas(page?.headers, 'content-security-policy', "frame-ancestors 'none'"),
    },
    {
      checkKey: 'header.nosniff',
      titleAr: 'منع تخمين نوع المحتوى',
      titleEn: 'MIME sniffing protection',
      severity: 'low',
      category: 'headers',
      detailAr: 'المتصفح يجب ألا يخمّن نوع الملف خارج الترويسة المعلنة.',
      detailEn: 'Browsers should not sniff a content type other than the declared one.',
      evidence: page
        ? `nosniff=${headerHas(page.headers, 'x-content-type-options', 'nosniff')}`
        : 'probe_failed',
      passing: headerHas(page?.headers, 'x-content-type-options', 'nosniff'),
    },
    {
      checkKey: 'api.admin.unauthenticated',
      titleAr: 'واجهة الأمن بلا جلسة',
      titleEn: 'Security API without a session',
      severity: 'critical',
      category: 'access',
      detailAr: 'طلب سجل الأمن بلا جلسة يجب أن يُرفض.',
      detailEn: 'The security API must reject requests that have no session.',
      evidence: adminApi ? `status=${adminApi.status}` : 'probe_failed',
      passing: Boolean(adminApi && (adminApi.status === 401 || adminApi.status === 403)),
    },
    {
      checkKey: 'api.me.unauthenticated',
      titleAr: 'واجهة الحساب بلا جلسة',
      titleEn: 'Account API without a session',
      severity: 'high',
      category: 'access',
      detailAr: 'طلب بيانات الحساب بلا جلسة يجب أن يُرفض.',
      detailEn: 'The account API must reject requests that have no session.',
      evidence: meApi ? `status=${meApi.status}` : 'probe_failed',
      passing: Boolean(meApi && (meApi.status === 401 || meApi.status === 403)),
    },
    {
      checkKey: 'secret.session',
      titleAr: 'سر الجلسة',
      titleEn: 'Session secret',
      severity: 'critical',
      category: 'secrets',
      detailAr: 'سر الجلسة يجب أن يكون مضبوطاً بطول كافٍ. القيمة نفسها لا تُعرض.',
      detailEn: 'The session secret must be configured at a sufficient length. The value is never shown.',
      evidence: secret('BHD_R_SESSION_SECRET', 32) ? 'configured' : 'missing_or_short',
      passing: secret('BHD_R_SESSION_SECRET', 32),
    },
    {
      checkKey: 'secret.csrf',
      titleAr: 'سر الحماية من الطلبات المزوّرة',
      titleEn: 'CSRF secret',
      severity: 'high',
      category: 'secrets',
      detailAr: 'سر CSRF يجب أن يكون مضبوطاً. القيمة لا تُعرض.',
      detailEn: 'The CSRF secret must be configured. The value is never shown.',
      evidence: secret('CSRF_SECRET', 32) ? 'configured' : 'missing_or_short',
      passing: secret('CSRF_SECRET', 32),
    },
    {
      checkKey: 'secret.cron',
      titleAr: 'سر المهام المجدولة',
      titleEn: 'Cron secret',
      severity: 'high',
      category: 'secrets',
      detailAr: 'المهام المجدولة ترفض العمل إذا غاب السر أو كان قصيراً.',
      detailEn: 'Scheduled jobs stay closed when the cron secret is missing or short.',
      evidence: secret('CRON_SECRET', 16) ? 'configured' : 'missing_or_short',
      passing: secret('CRON_SECRET', 16),
    },
    {
      checkKey: 'secret.revalidate',
      titleAr: 'سر تحديث الذاكرة',
      titleEn: 'Revalidate secret',
      severity: 'medium',
      category: 'secrets',
      detailAr: 'تحديث ذاكرة الصفحات العامة يحتاج سراً. القيمة لا تُعرض.',
      detailEn: 'Public cache refresh needs a secret. The value is never shown.',
      evidence: secret('REVALIDATE_SECRET', 16) ? 'configured' : 'missing_or_short',
      passing: secret('REVALIDATE_SECRET', 16),
    },
    {
      checkKey: 'payments.sandbox',
      titleAr: 'دفع تجريبي على المنصّة',
      titleEn: 'Sandbox payments on the platform',
      severity: 'medium',
      category: 'payments',
      detailAr:
        'الدفع التجريبي يبقى مفتوحاً إذا فُعّلت منصّة الإقامات بلا بوابة دفع حيّة. راقب هذا البند قبل الإطلاق التجاري الكامل.',
      detailEn:
        'Sandbox payment stays available while stays are enabled without a live payment adapter.',
      evidence: isPaymentSandboxPilotEnabled() ? 'sandbox_enabled' : 'sandbox_disabled',
      passing: !isPaymentSandboxPilotEnabled(),
    },
    {
      checkKey: 'csp.style.inline',
      titleAr: 'الأنماط المضمّنة في سياسة المحتوى',
      titleEn: 'Inline styles in the content policy',
      severity: 'low',
      category: 'headers',
      detailAr:
        'سياسة المحتوى تسمح بالأنماط المضمّنة لأن الواجهة تحتاجها. السكربتات تبقى مربوطة برقم عشوائي لكل طلب.',
      detailEn:
        'The content policy still allows inline styles because the interface needs them. Scripts stay bound to a per-request nonce.',
      evidence: "style-src 'unsafe-inline'",
      passing: false,
    },
  ];
}

export async function scanSecurityFindings(
  claims: SessionClaims,
  request: Request,
): Promise<SecurityFindingsView> {
  await requireConsole(claims);
  await ensureTables();
  const results = await runChecks(request);
  await elevatedTx(async (tx) => {
    for (const result of results) {
      const [existing] = rowsOf<{ id: string; status: string }>(
        await tx.execute(sql`
          select id, status from security_findings where check_key = ${result.checkKey} limit 1
        `),
      );
      const nextStatus: FindingStatus = result.passing
        ? existing?.status === 'accepted' || existing?.status === 'false_positive'
          ? (existing.status as FindingStatus)
          : 'fixed'
        : existing?.status === 'accepted' || existing?.status === 'false_positive'
          ? (existing.status as FindingStatus)
          : existing?.status === 'in_progress'
            ? 'in_progress'
            : 'open';

      if (!existing) {
        const [created] = rowsOf<{ id: string }>(
          await tx.execute(sql`
            insert into security_findings (
              check_key, title_ar, title_en, severity, status, category,
              detail_ar, detail_en, evidence, updated_by
            ) values (
              ${result.checkKey}, ${result.titleAr}, ${result.titleEn}, ${result.severity},
              ${nextStatus}, ${result.category}, ${result.detailAr}, ${result.detailEn},
              ${result.evidence}, ${claims.sub}::uuid
            )
            returning id
          `),
        );
        if (created) {
          await tx.execute(sql`
            insert into security_finding_events (finding_id, actor_user_id, event, to_status, note)
            values (${created.id}::uuid, ${claims.sub}::uuid, 'scan', ${nextStatus}, 'first_scan')
          `);
        }
        continue;
      }

      await tx.execute(sql`
        update security_findings set
          title_ar = ${result.titleAr},
          title_en = ${result.titleEn},
          severity = ${result.severity},
          status = ${nextStatus},
          category = ${result.category},
          detail_ar = ${result.detailAr},
          detail_en = ${result.detailEn},
          evidence = ${result.evidence},
          last_seen_at = now(),
          updated_at = now(),
          updated_by = ${claims.sub}::uuid
        where id = ${existing.id}::uuid
      `);
      if (existing.status !== nextStatus) {
        await tx.execute(sql`
          insert into security_finding_events (
            finding_id, actor_user_id, event, from_status, to_status, note
          ) values (
            ${existing.id}::uuid, ${claims.sub}::uuid, 'scan', ${existing.status}, ${nextStatus},
            ${result.passing ? 'check_passed' : 'check_failed'}
          )
        `);
      }
    }
  });
  return loadSecurityFindings(claims);
}

export async function updateSecurityFinding(
  claims: SessionClaims,
  input: { id: string; status: FindingStatus; notes?: string | undefined },
): Promise<SecurityFindingsView> {
  await requireConsole(claims);
  if (!STATUSES.has(input.status)) fail('invalid_body');
  await ensureTables();
  await elevatedTx(async (tx) => {
    const [existing] = rowsOf<{ id: string; status: string; notes: string }>(
      await tx.execute(sql`
        select id, status, notes from security_findings where id = ${input.id}::uuid limit 1
      `),
    );
    if (!existing) fail('invalid_body');
    const notes = (input.notes ?? existing.notes).slice(0, 1000);
    await tx.execute(sql`
      update security_findings set
        status = ${input.status},
        notes = ${notes},
        updated_at = now(),
        updated_by = ${claims.sub}::uuid
      where id = ${existing.id}::uuid
    `);
    await tx.execute(sql`
      insert into security_finding_events (
        finding_id, actor_user_id, event, from_status, to_status, note
      ) values (
        ${existing.id}::uuid, ${claims.sub}::uuid, 'status', ${existing.status}, ${input.status},
        ${notes}
      )
    `);
  });
  return loadSecurityFindings(claims);
}
