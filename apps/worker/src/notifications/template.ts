import { createHmac } from 'node:crypto';
import { buildFieldKeyring } from '@bhd-r/security';
import type { QueryResult, QueryResultRow } from 'pg';
import type { NotificationJob } from '../types.js';

type Query = <Row extends QueryResultRow>(
  text: string,
  values: readonly unknown[],
) => Promise<QueryResult<Row>>;

type Settings = {
  subject?: string;
  greeting?: string;
  title?: string;
  body?: string;
  button?: string;
  closing?: string;
  footer?: string;
  downloadText?: string;
  theme?: string;
  showDetails?: boolean;
  phrases?: Record<string, string>;
};

type Content = {
  subject?: string;
  title?: string;
  recipientName?: string | null;
  intro?: string;
  lines?: string[];
  details?: Array<{ label: string; value: string }>;
  cta?: { label: string; url: string };
  footnote?: string;
  templateId?: string;
  locale?: 'ar' | 'en';
};

type DocRef = {
  orgId: string;
  source: 'invoice' | 'lease' | 'stay';
  id: string;
  kind: 'invoice' | 'receipt';
  key?: string;
  paymentId?: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escape(value: string): string {
  return value.replace(/[<>&"']/g, (char) => {
    const map: Record<string, string> = {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[char] ?? char;
  });
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : whole,
  );
}

/** Same signed format as the web application's financial document download route. */
export function workerDocumentUrl(ref: DocRef, origin: string, issuedAt: Date): string {
  const ring = buildFieldKeyring('financial-document-download');
  const key = ring.keys[ring.activeVersion];
  if (!key) throw new Error('financial_document_key_missing');
  const expiry = Buffer.alloc(4);
  expiry.writeUInt32BE((Math.floor(issuedAt.getTime() / 86_400_000) + 1) * 86_400 + 180 * 86400);
  const flags =
    (ref.source === 'invoice' ? 0 : ref.source === 'lease' ? 1 : 2) |
    (ref.kind === 'receipt' ? 4 : 0) |
    (ref.paymentId ? 8 : 0);
  const payload = Buffer.concat([
    Buffer.from([0x42, flags]),
    Buffer.from(ref.orgId.replaceAll('-', ''), 'hex'),
    Buffer.from(ref.id.replaceAll('-', ''), 'hex'),
    expiry,
    ...(ref.paymentId ? [Buffer.from(ref.paymentId.replaceAll('-', ''), 'hex')] : []),
    Buffer.from(ref.key ?? '', 'utf8'),
  ]).toString('base64url');
  const body = `${ring.activeVersion}.${payload}`;
  const signature = createHmac('sha256', key).update(body).digest('base64url');
  return `${origin}/api/public/documents/${body}.${signature}`;
}

export async function renderWorkerNotification(
  job: NotificationJob,
  query: Query,
  webOrigin: string,
  sourceId?: string,
): Promise<NotificationJob> {
  const origin = webOrigin.replace(/\/$/, '');
  const settingsResult = await query<{ value: Record<string, { email?: Settings }> }>(
    `SELECT value FROM platform_settings WHERE key = 'notification_message_templates' LIMIT 1`,
    [],
  );
  const store = settingsResult.rows[0]?.value ?? {};

  let payload: Record<string, unknown> = {};
  let context:
    | {
        organization_id: string | null;
        aggregate_type: string;
        aggregate_id: string;
        occurred_at: Date;
      }
    | undefined;
  if (sourceId && UUID.test(sourceId)) {
    const result = await query<{
      organization_id: string | null;
      aggregate_type: string;
      aggregate_id: string;
      occurred_at: Date;
      payload: Record<string, unknown>;
      topic: string;
    }>(
      `SELECT organization_id::text, aggregate_type, aggregate_id::text, occurred_at, payload, topic
       FROM outbox_events WHERE id = $1`,
      [sourceId],
    );
    const row = result.rows[0];
    if (row?.topic === 'notification.delivery.requested') {
      context = row;
      payload = row.payload ?? {};
    }
  }

  let content = payload.content as Content | undefined;
  let templateId =
    job.templateId ??
    content?.templateId ??
    (typeof payload.templateId === 'string' ? payload.templateId : undefined);
  if (!templateId) {
    if (/Contract awaiting your signature|Contract signed|Contract signature updated/.test(job.subject))
      templateId = 'worker-contract';
    else if (/Activate your BHD R account|Reset password/.test(job.subject))
      templateId = 'worker-credentials';
    else templateId = 'general';
  }

  if (!content) {
    const lines = job.text.split(/\r?\n/);
    const greeting = lines[0]?.match(/^مرحباً\s+(.+)$/);
    const name = greeting?.[1]?.trim() || null;
    const urls = job.text.match(/https?:\/\/\S+/g) ?? [];
    const link = urls.at(-1);
    const body = lines
      .filter((line, index) => {
        if (index === 0 && greeting) return false;
        if (name && line.trim() === `Hello ${name}`) return false;
        if (link && line.trim() === link) return false;
        return Boolean(line.trim());
      })
      .map((line) => line.trim());
    content = {
      subject: job.subject,
      title: job.subject.split(' / ')[0] ?? job.subject,
      recipientName: name,
      lines: body,
      ...(link
        ? {
            cta: {
              label:
                templateId === 'worker-contract'
                  ? 'عرض العقد'
                  : templateId === 'worker-credentials'
                    ? /Activate/.test(job.subject)
                      ? 'تفعيل الحساب'
                      : 'استعادة كلمة المرور'
                    : 'عرض التفاصيل',
              url: link,
            },
          }
        : {}),
    };
  }

  const global = templateId === 'global' ? {} : (store.global?.email ?? {});
  const own = store[templateId]?.email ?? {};
  const settings: Settings = { ...global, ...own };
  const change = (value: string) =>
    value
      .replace(/(?:\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}]|\uFE0F|\u200D|\u20E3)/gu, '')
      .trim();

  const originalSubject = change(content.subject ?? job.subject);
  const originalTitle = change(content.title ?? originalSubject);
  const originalMessage = [content.intro ?? '', ...(content.lines ?? [])]
    .map(change)
    .filter(Boolean)
    .join('\n\n');
  const ar = content.locale
    ? content.locale === 'ar'
    : /[\u0600-\u06FF]/.test(originalTitle + originalMessage);
  const name = content.recipientName?.trim() ?? '';
  const details = content.details ?? [];
  const values: Record<string, string> = {
    name,
    subject: originalSubject,
    title: originalTitle,
    message: originalMessage,
    greeting: ar ? (name ? `مرحباً ${name}،` : 'مرحباً،') : name ? `Hello ${name},` : 'Hello,',
    button: content.cta?.label ?? '',
    details: details.map((item) => `${item.label}: ${item.value}`).join('\n'),
    footer: ar ? 'هذه رسالة آلية من منصة BHD R.' : 'This is an automated message from the BHD R platform.',
    download: ar ? 'لتنزيل المستند اضغط هنا' : 'To download the document, click here',
  };
  const subject = fill(settings.subject ?? '{subject}', values).replace(/[\r\n]+/g, ' ').slice(0, 180);
  const title = fill(settings.title ?? '{title}', values);
  const greeting = fill(settings.greeting ?? '{greeting}', values);
  const message = fill(settings.body ?? '{message}', values);
  const footer = fill(settings.footer ?? '{footer}', values) || values.footer!;
  const closing = fill(settings.closing ?? '', values);
  const download = fill(settings.downloadText ?? '{download}', values) || values.download!;
  const tenant = settings.theme === 'tenant';
  const accent = tenant ? '#1d4e89' : '#0d7a6d';
  const header = tenant ? '#163e70' : '#10372a';
  const dir = ar ? 'rtl' : 'ltr';
  const align = ar ? 'right' : 'left';

  const docs: Array<{ kind: string; url: string }> = [];
  if (context?.organization_id) {
    const orgId = context.organization_id;
    const refs: DocRef[] = Array.isArray(payload.financialDocuments)
      ? (payload.financialDocuments as DocRef[]).filter((ref) => ref.orgId === orgId)
      : [];
    if (!refs.length) {
      const receipt = /تم سداد|تم استلام الدفعة|إيصال|payment received|receipt/i.test(
        `${originalSubject} ${originalTitle}`,
      );
      if (typeof payload.paymentInvoiceId === 'string' && UUID.test(payload.paymentInvoiceId)) {
        refs.push({ orgId, source: 'invoice', id: payload.paymentInvoiceId, kind: 'invoice' });
      }
      const identifiers = `${originalSubject} ${originalTitle} ${values.details}`;
      const candidates = [
        ...new Set(identifiers.match(/\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b/g) ?? []),
      ].slice(0, 30);
      if (
        candidates.length &&
        (receipt || /مطالبة|فاتورة|سداد|مستحقات|invoice|payment/i.test(identifiers))
      ) {
        const found = await query<{ id: string; status: string; paid_minor: string }>(
          `SELECT id::text, status::text, paid_minor::text FROM invoices
           WHERE organization_id = $1 AND invoice_number = ANY($2::text[]) AND status::text <> 'draft'
           LIMIT 10`,
          [orgId, candidates],
        );
        for (const row of found.rows) {
          if (receipt && BigInt(row.paid_minor) > 0n)
            refs.push({ orgId, source: 'invoice', id: row.id, kind: 'receipt' });
          else if (!receipt && ['issued', 'partially_paid', 'overdue'].includes(row.status))
            refs.push({ orgId, source: 'invoice', id: row.id, kind: 'invoice' });
        }
      }
    }
    const seen = new Set<string>();
    for (const ref of refs.slice(0, 10)) {
      if (!UUID.test(ref.orgId) || !UUID.test(ref.id)) continue;
      if (ref.paymentId && !UUID.test(ref.paymentId)) continue;
      const url = workerDocumentUrl(ref, origin, new Date(context.occurred_at));
      if (!seen.has(url)) {
        seen.add(url);
        docs.push({ kind: ref.kind, url });
      }
    }
  }

  const anchor = (url: string, label: string) =>
    /^https?:\/\//i.test(url)
      ? `<a href="${escape(url)}" style="color:${accent};font-weight:700;text-decoration:underline">${escape(label)}</a>`
      : escape(label);
  const downloadHtml = (url: string) => {
    const match = /(اضغط هنا|click here)/i.exec(download);
    if (!match) return anchor(url, download);
    return (
      escape(download.slice(0, match.index)) +
      anchor(url, match[0]) +
      escape(download.slice(match.index + match[0].length))
    );
  };
  const paragraphs = (value: string) =>
    value
      .replace(/\s*[—–-]{1,3}\s*(English|Arabic|العربية|الإنجليزية)\s*[—–-]{1,3}\s*/gi, '\n')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const first = line.replace(/https?:\/\/\S+/g, '').match(/[\u0600-\u06FFA-Za-z]/)?.[0];
        const lineDir = first ? (/[\u0600-\u06FF]/.test(first) ? 'rtl' : 'ltr') : dir;
        const html = line
          .split(/(https?:\/\/[^\s<>"']+)/g)
          .map((part) => {
            if (!/^https?:\/\//i.test(part)) return escape(part);
            return /\/api\/public\/documents\/|[?&]doc=(invoice|receipt)|\/maintenance-receipt\//i.test(
              part,
            )
              ? downloadHtml(part)
              : anchor(part, lineDir === 'rtl' ? 'اضغط هنا' : 'Click here');
          })
          .join('');
        return `<p dir="${lineDir}" style="margin:0 0 10px;direction:${lineDir};text-align:${lineDir === 'rtl' ? 'right' : 'left'};overflow-wrap:anywhere">${html}</p>`;
      })
      .join('');

  const cta = content.cta && /^https?:\/\//i.test(content.cta.url) ? content.cta : undefined;
  const button = fill(settings.button ?? '{button}', values);
  const visibleDetails = settings.showDetails === false ? [] : details;
  const company = ar ? 'شركة بن حمود للتطوير' : 'Bin Hamood Development';
  const signature = ar
    ? 'مع أطيب التحيات،\nفريق BHD R — شركة بن حمود للتطوير'
    : 'Kind regards,\nThe BHD R team — Bin Hamood Development';
  const docName = (kind: string) =>
    kind === 'receipt' ? (ar ? 'إيصال القبض' : 'Payment receipt') : ar ? 'الفاتورة' : 'Invoice';

  const html = `<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#eceff2"><div data-bhd-mail="1" data-bhd-version="2" dir="${dir}" style="padding:24px 10px;background:#eceff2;font-family:Tahoma,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" align="center" dir="${dir}" style="width:100%;max-width:620px;margin:0 auto;border:1px solid #d9dee3;border-collapse:separate;border-radius:6px;background:#fff">
<tr><td style="background:${header};padding:16px 24px;border-bottom:3px solid #c9a05a;border-radius:5px 5px 0 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" dir="${dir}"><tr>
<td style="text-align:${align};color:#fff;font-size:17px;font-weight:700">${company}<div style="font-size:12px;font-weight:400">BHD R</div></td>
<td width="112" style="text-align:${ar ? 'left' : 'right'}"><a href="${escape(origin)}" style="display:inline-block;background:#fff;padding:6px 10px;border-radius:4px"><img src="${escape(origin)}/brand/bhd-email-logo.png" width="92" alt="BHD" style="display:block;border:0;width:92px;height:auto"></a></td>
</tr></table></td></tr>
<tr><td dir="${dir}" style="padding:22px 24px;color:#1f2933;font-size:14px;line-height:1.8;text-align:${align};direction:${dir}">
<h1 style="margin:0 0 12px;font-size:20px;line-height:1.5">${escape(title)}</h1>
${greeting ? `<p style="margin:0 0 10px;font-weight:700">${escape(greeting)}</p>` : ''}
${paragraphs(message)}
${
  visibleDetails.length
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" dir="${dir}" style="width:100%;border:1px solid #d9dee3;border-collapse:collapse;table-layout:fixed;margin:12px 0">${visibleDetails
        .map(
          (item, index) =>
            `<tr><td width="34%" valign="top" style="padding:10px 12px;background:${index % 2 ? '#fff' : '#f7f8f8'};border-bottom:1px solid #d9dee3;color:#4b5563;font-size:13px">${escape(item.label)}</td><td valign="top" style="padding:10px 12px;background:${index % 2 ? '#fff' : '#f7f8f8'};border-bottom:1px solid #d9dee3;font-weight:600;overflow-wrap:anywhere">${paragraphs(item.value)}</td></tr>`,
        )
        .join('')}</table>`
    : ''
}
${
  cta
    ? `<p style="margin:18px 0 6px"><a href="${escape(cta.url)}" style="display:inline-block;background:${accent};color:#fff;text-decoration:none;font-weight:700;padding:11px 22px;border-radius:5px">${escape(button)}</a></p>`
    : ''
}
${docs
  .map(
    (doc) =>
      `<div style="margin-top:14px;padding:12px 14px;background:${tenant ? '#eef3f9' : '#edf5f2'};border:1px solid #d9dee3"><strong>${docName(doc.kind)} (PDF)</strong><div>${downloadHtml(doc.url)}</div></div>`,
  )
  .join('')}
${closing ? `<div style="margin-top:16px">${paragraphs(closing)}</div>` : ''}
<p style="margin:16px 0 0;font-size:13px">${escape(signature).replaceAll('\n', '<br>')}</p>
</td></tr>
<tr><td dir="${dir}" style="background:#f3f4f6;border-top:1px solid #d9dee3;padding:12px 24px;color:#6b7280;font-size:12px;line-height:1.7;text-align:${align}">
${content.footnote ? paragraphs(content.footnote) : ''}${escape(footer)}
</td></tr></table></div></body></html>`;

  const text = [
    title,
    '',
    greeting,
    message,
    ...visibleDetails.map((item) => `${item.label}: ${item.value}`),
    ...(cta ? [`${button}: ${cta.url}`] : []),
    ...docs.map((doc) => `${docName(doc.kind)}\n${download}: ${doc.url}`),
    ...(closing ? [closing] : []),
    '',
    signature,
    ...(content.footnote ? [content.footnote] : []),
    footer,
  ].join('\n');
  return { ...job, subject: subject || originalSubject, text, html };
}
