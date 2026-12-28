import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { receiveWhatsAppWebhook, verifyWhatsAppWebhook } from '@/lib/whatsapp-settings-neon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!hasDatabaseUrl()) return new NextResponse(null, { status: 503 });
  const params = new URL(request.url).searchParams;
  const valid = await verifyWhatsAppWebhook(
    params.get('hub.mode') ?? '',
    params.get('hub.verify_token') ?? '',
  );
  if (!valid) return new NextResponse(null, { status: 403 });
  return new NextResponse(params.get('hub.challenge') ?? '', {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export async function POST(request: Request) {
  if (!hasDatabaseUrl()) return new NextResponse(null, { status: 503 });
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 1_000_000) return new NextResponse(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > 1_000_000) return new NextResponse(null, { status: 413 });
  const result = await receiveWhatsAppWebhook(
    raw,
    request.headers.get('x-hub-signature-256') ?? '',
  );
  return new NextResponse(null, { status: result === 'ok' ? 200 : 403 });
}
