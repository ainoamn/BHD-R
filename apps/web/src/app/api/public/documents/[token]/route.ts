import { elevatedTx } from '@/lib/elevated-db';
import { parseFinancialDocumentToken } from '@/lib/financial-document-links';
import { loadFinancialDocument } from '@/lib/financial-documents-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = {
  'cache-control': 'private, no-store',
  'referrer-policy': 'no-referrer',
  'x-robots-tag': 'noindex, nofollow',
  'x-content-type-options': 'nosniff',
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const ref = parseFinancialDocumentToken(token);
  if (!ref) {
    return new Response('رابط المستند غير صالح أو انتهت صلاحيته. / Invalid or expired document link.', {
      status: 404,
      headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  try {
    const document = await elevatedTx((tx) => loadFinancialDocument(tx, ref));
    if (!document) {
      return new Response('المستند غير متاح. / Document unavailable.', {
        status: 404,
        headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' },
      });
    }
    const { renderFinancialDocumentPdf } = await import('@/lib/financial-document-pdf');
    const pdf = await renderFinancialDocumentPdf(document);
    return new Response(Buffer.from(pdf.bytes), {
      status: 200,
      headers: {
        ...headers,
        'content-type': 'application/pdf',
        'content-disposition': `attachment; filename="${pdf.filename}"`,
        'content-length': String(pdf.bytes.byteLength),
      },
    });
  } catch (error) {
    console.error(
      'financial document download failed',
      error instanceof Error ? error.message : 'unknown',
    );
    return new Response('تعذّر تنزيل المستند. يرجى المحاولة مرة أخرى. / Unable to download document.', {
      status: 500,
      headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' },
    });
  }
}
