import { NextResponse } from 'next/server';
import { loadMessageTemplates } from '@/lib/message-templates-neon';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import type { MessageTemplateStore } from '@/lib/message-templates-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** WhatsApp wording used by manual sharing; contains no recipient or delivery data. */
export async function GET(request: Request) {
  try {
    await requireLiveSession(request);
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  try {
    const store = await loadMessageTemplates();
    const shared: MessageTemplateStore = {};
    for (const id of ['global', 'whatsapp-team-invite', 'whatsapp-accounting-share']) {
      if (store[id]?.whatsapp) shared[id] = { whatsapp: store[id]!.whatsapp };
    }
    return NextResponse.json({ store: shared }, { headers: { 'cache-control': 'no-store' } });
  } catch {
    return NextResponse.json({ store: {} }, { headers: { 'cache-control': 'no-store' } });
  }
}
