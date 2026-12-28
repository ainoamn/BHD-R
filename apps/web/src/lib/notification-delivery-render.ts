import 'server-only';
import { rowsOf, type ElevatedTx } from '@/lib/elevated-db';
import { sql } from 'drizzle-orm';
import {
  cleanEmailText,
  EMAIL_TONES,
  type BrandedEmailInput,
  type EmailTone,
} from '@/lib/email-template';
import type { FinancialDocumentRef } from '@/lib/financial-document-links';
import { resolveDeliveryDocuments, type DeliveryContext } from '@/lib/financial-documents-neon';
import { MESSAGE_TEMPLATES, isMessageTemplate, messageTemplate } from '@/lib/message-template-registry';
import {
  extractPhraseVariables,
  renderConfiguredEmail,
  renderConfiguredWhatsApp,
  type MessageTemplateStore,
  type StoredEmailContent,
  type WhatsAppContent,
} from '@/lib/message-templates-shared';
import { publicWebOrigin } from '@/lib/seo';

function decodeHtml(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&');
}

/** Recovers structured content from messages queued before templates became editable. */
export function legacyEmailContent(
  message: { subject: string; text: string; html?: string | undefined },
  context: Pick<DeliveryContext, 'aggregateType'>,
  templateId?: string,
): StoredEmailContent {
  let lines = message.text.replace(/\r/g, '').split('\n');
  let recipientName: string | null = null;
  const first = lines.findIndex((line) => line.trim());
  if (first >= 0) {
    const greeting = cleanEmailText(lines[first]!);
    const match = greeting.match(/^(?:مرحباً|مرحبا|مرحبًا|أهلاً|أهلًا|أهلا|Hello)\s*([^،,.]*)/);
    if (match) {
      recipientName = match[1]!.trim() || null;
      lines = lines.slice(first + 1);
    }
  }
  const footer = lines.findIndex((line) =>
    /^(مع أطيب التحيات|Warm regards|هذه رسالة آلية|BHD R$|BHD R — A BHD Product)/.test(
      line.trim(),
    ),
  );
  if (footer >= 0) lines = lines.slice(0, footer);

  let title = cleanEmailText(message.subject);
  const details: Array<{ label: string; value: string }> = [];
  const body: string[] = [];
  let cta: BrandedEmailInput['cta'];

  // The previous branded plain-text format placed the title immediately after the greeting.
  const branded = Boolean(message.html?.includes('data-bhd-mail="1"'));
  if (branded) {
    const titleIndex = lines.findIndex((line) => line.trim());
    if (titleIndex >= 0) {
      title = cleanEmailText(lines[titleIndex]!);
      lines = lines.slice(titleIndex + 1);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const detail = line.match(/^•\s*([^:：]+)[:：]\s*(.*)$/);
    if (detail) {
      let value = detail[2]!;
      while (i + 1 < lines.length && lines[i + 1]!.trim() && !lines[i + 1]!.startsWith('•')) {
        // Only continuation lines of a bilingual detail belong to that detail.
        const next = lines[i + 1]!;
        if (
          /^[—–-]+\s*(English|العربية)\s*[—–-]+$/i.test(next.trim()) ||
          /^[—–-]+\s*(English|العربية)\s*[—–-]+$/i.test(lines[i]!.trim())
        ) {
          value += `\n${next}`;
          i++;
        } else break;
      }
      details.push({ label: detail[1]!.trim(), value });
      continue;
    }
    const link = line.match(/^([^:：]{1,100})[:：]\s*(https?:\/\/\S+)\s*$/);
    if (link && !cta) {
      cta = { label: link[1]!.trim(), url: link[2]! };
      continue;
    }
    if (line.trim()) body.push(line);
    else if (body.length && body.at(-1) !== '') body.push('');
  }

  if (!body.length && !details.length && message.html && !branded) {
    const decoded = decodeHtml(message.html).trim();
    if (decoded) body.push(decoded);
  }

  let id = templateId && isMessageTemplate(templateId) ? templateId : undefined;
  if (!id) {
    if (context.aggregateType === 'legal_case') id = 'legal-case-update';
    else if (context.aggregateType === 'stay_booking') {
      if (/تأكيد حجز/.test(message.subject)) id = 'stay-payment-receipt';
      else if (/شكوى تأمين/.test(message.subject)) id = 'stay-deposit-complaint';
      else id = 'stay-deposit-refund';
    }
  }
  if (!id) {
    const texts = [cleanEmailText(message.subject), title, ...body.map(cleanEmailText)];
    let best = 0;
    for (const definition of MESSAGE_TEMPLATES) {
      if (!definition.phrases.length) continue;
      const matches = extractPhraseVariables(definition, texts);
      let score = 0;
      for (const phrase of definition.phrases) {
        if (matches.has(phrase.key)) {
          score += phrase.field === 'title' || phrase.field === 'subject' ? 3 : 1;
        }
      }
      if (score > best) {
        best = score;
        id = definition.id;
      }
    }
    if (best < 3) id = 'general';
  }
  const definition = messageTemplate(id);
  const tone: EmailTone = EMAIL_TONES.includes(definition.tone) ? definition.tone : 'general';
  return {
    tone,
    recipientName,
    subject: cleanEmailText(message.subject),
    title,
    lines: body
      .join('\n')
      .split(/\n{2,}/)
      .map((line) => line.trim())
      .filter(Boolean),
    details,
    ...(cta ? { cta } : {}),
    templateId: id ?? 'general',
  };
}

function removeRedundantDocumentLines(content: StoredEmailContent): StoredEmailContent {
  if (!content.documents?.length) return content;
  const redundant = (line: string) => {
    const match = line.match(/^([^:：]*)[:：]\s*(https?:\/\/\S+)\s*$/);
    if (!match) return false;
    return /عرض الفاتورة|طباعة.*الفاتورة|تحميل.*فاتورة|تنزيل.*فاتورة|إيصال الدفع|view.*invoice|print.*invoice|download.*invoice|payment receipt/i.test(
      match[1]!,
    );
  };
  const cta = content.cta;
  const ctaDownloads =
    cta &&
    (/^(تحميل|تنزيل|Download)\s/i.test(cta.label) ||
      /\/maintenance-receipt\//.test(cta.url) ||
      /[?&]doc=(invoice|receipt)/.test(cta.url));
  return {
    ...content,
    lines: (content.lines ?? []).filter((line) => !redundant(line)),
    cta: ctaDownloads ? undefined : cta,
  };
}

export async function prepareEmailDelivery(
  tx: ElevatedTx,
  id: string,
  context: DeliveryContext,
  message: {
    subject: string;
    text: string;
    html?: string | undefined;
    content?: StoredEmailContent | undefined;
    templateId?: string | undefined;
    paymentInvoiceId?: string | undefined;
    financialDocuments?: FinancialDocumentRef[] | undefined;
  },
  store: MessageTemplateStore,
): Promise<{ subject: string; text: string; html: string }> {
  const content =
    message.content ?? legacyEmailContent(message, context, message.templateId);
  const templateId = content.templateId ?? message.templateId ?? 'general';
  const documents = await tx.transaction((savepoint) =>
    resolveDeliveryDocuments(savepoint, context, {
      subject: content.subject,
      title: content.title,
      text: [content.intro ?? '', ...(content.lines ?? []), ...(content.details ?? []).map((d) => d.value)].join('\n'),
      urls: content.cta ? [content.cta.url] : [],
      documentDetails: content.details,
      paymentInvoiceId: message.paymentInvoiceId,
      financialDocuments: message.financialDocuments,
      templateId,
    }),
  );
  const merged = [...(content.documents ?? [])];
  for (const doc of documents) {
    if (!merged.some((existing) => existing.url === doc.url)) merged.push(doc);
  }
  const prepared = removeRedundantDocumentLines({
    ...content,
    templateId,
    documents: merged,
  });
  return renderConfiguredEmail(prepared, messageTemplate(templateId), store, {
    origin: publicWebOrigin(),
    seed: id,
  });
}

export async function prepareWhatsAppDelivery(
  tx: ElevatedTx,
  context: DeliveryContext,
  message: {
    text: string;
    templateId?: string | undefined;
    whatsappContent?: WhatsAppContent | undefined;
    paymentInvoiceId?: string | undefined;
    financialDocuments?: FinancialDocumentRef[] | undefined;
    payment?:
      | { name: string; invoiceNumber: string; details: string; url: string }
      | undefined;
  },
  store: MessageTemplateStore,
) {
  const templateId =
    message.templateId ??
    message.whatsappContent?.templateId ??
    (message.payment ? 'maintenance-payment-links-1' : 'general');
  const title = message.whatsappContent?.title ?? message.text.split('\n')[0]?.replaceAll('*', '') ?? '';
  const documents = await tx.transaction((savepoint) =>
    resolveDeliveryDocuments(savepoint, context, {
      subject: title,
      title,
      text: message.text,
      urls: message.payment ? [message.payment.url] : [],
      documentDetails: [
        ...(message.whatsappContent?.details ?? '')
          .split('\n')
          .map((line) => {
            const match = line.match(/^•?\s*([^:：]+)[:：]\s*(.*)$/);
            return match ? { label: match[1]!, value: match[2]! } : { label: '', value: '' };
          }),
        ...(message.payment
          ? [{ label: 'Invoice number', value: message.payment.invoiceNumber }]
          : []),
      ],
      paymentInvoiceId: message.paymentInvoiceId,
      financialDocuments: message.financialDocuments,
      templateId,
    }),
  );
  const english = !/[\u0600-\u06FF]/.test(title);
  const documentText = documents
    .map(
      (doc) =>
        `${doc.kind === 'receipt' ? (english ? 'Payment receipt' : 'إيصال القبض') : english ? 'Invoice' : 'الفاتورة'}${doc.reference ? ` ${doc.reference}` : ''}\n${english ? 'Download the document:' : 'لتنزيل المستند:'}\n${doc.url}`,
    )
    .join('\n\n');
  let text = message.text;
  if (documents.length) {
    text = text.replace(
      /\n*(?:عرض الفاتورة وطباعتها|View and print the invoice|لتنزيل الفاتورة|Download the invoice):\s*\n?https?:\/\/\S+/g,
      '',
    );
    if (documents.some((doc) => !text.includes(doc.url))) {
      text = `${text.trim()}\n\n${documentText}`;
    }
  }
  const content: WhatsAppContent = {
    ...message.whatsappContent,
    templateId,
    text,
    title,
    documents: documentText || message.whatsappContent?.documents,
  };
  const rendered = renderConfiguredWhatsApp(content, messageTemplate(templateId), store);
  let payment = message.payment;
  if (payment) {
    const settings = store[templateId]?.whatsapp;
    const global = store.global?.whatsapp;
    const customized = Boolean(settings || global);
    if (customized) {
      // Use the general approved WhatsApp template so the administrator's wording is delivered.
      return { text: rendered, payment: undefined };
    }
    if (documents.length) {
      payment = {
        ...payment,
        details: `${payment.details} — ${english ? 'Download invoice' : 'لتنزيل الفاتورة'}: ${documents[0]!.url}`,
      };
    }
  }
  return { text: rendered, payment };
}

export async function loadDeliveryContext(
  tx: ElevatedTx,
  id: string,
): Promise<DeliveryContext | null> {
  const [row] = rowsOf<{
    organization_id: string | null;
    aggregate_type: string;
    aggregate_id: string;
    occurred_at: Date | string;
  }>(
    await tx.execute(sql`
      select organization_id::text, aggregate_type, aggregate_id::text, occurred_at
      from outbox_events where id = ${id}::uuid
    `),
  );
  return row
    ? {
        orgId: row.organization_id,
        aggregateType: row.aggregate_type,
        aggregateId: row.aggregate_id,
        occurredAt: row.occurred_at,
      }
    : null;
}
