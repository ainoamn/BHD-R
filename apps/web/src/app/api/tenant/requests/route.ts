import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { SessionClaims } from '@bhd-r/authz';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { clientSafeErrorCode, statusForSafeCode } from '@/lib/client-safe-error';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { assertRouteRateLimit, clientIp, hashRateKey } from '@/lib/route-rate-limit';
import { HANDOVER_PHOTO_MAX } from '@/lib/stay-handover';
import {
  NOTE_TRANSLATE_MAX,
  hasNoteTranslation,
  joinNoteTranslation,
  noteLanguage,
  otherLanguage,
} from '@/lib/note-translation';
import { createTenantRequest } from '@/lib/tenant-requests-neon';
import {
  EMERGENCY_SCOPES,
  REQUEST_VIDEO_MAX_BYTES,
  TENANT_REQUEST_PHOTOS_MAX,
  TENANT_REQUEST_TYPES,
} from '@/lib/tenant-requests-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bodySchema = z
  .object({
    leaseId: z.string().uuid(),
    type: z.enum(TENANT_REQUEST_TYPES),
    subject: z.string().max(200).optional(),
    description: z.string().max(4100).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    chequeId: z.string().uuid().optional(),
    proposedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    emergency: z.enum(EMERGENCY_SCOPES).optional(),
    staffName: z.string().max(120).optional(),
    guided: z.boolean().optional(),
    submissionId: z.string().uuid().optional(),
    arrearsAcknowledged: z.boolean().optional(),
    cancelSigned: z.boolean().optional(),
    cancelReference: z
      .string()
      .regex(/^TR-\d{6}-[A-F0-9]{6}$/)
      .optional(),
    maintenanceBatch: z
      .object({
        id: z.string().uuid(),
        count: z.number().int().min(1).max(50),
      })
      .strict()
      .optional(),
    category: z.string().max(60).optional(),
    specifics: z.record(z.string().max(60), z.string().max(300)).optional(),
    document: z
      .object({
        name: z.string().max(255),
        data: z.string().startsWith('data:application/pdf;base64,').max(2_100_000),
      })
      .strict()
      .optional(),
    photos: z
      .array(
        z
          .object({
            data: z.string().startsWith('data:image/').max(HANDOVER_PHOTO_MAX),
            takenAt: z.string().max(40),
            source: z.enum(['camera', 'device']),
          })
          .strict(),
      )
      .max(TENANT_REQUEST_PHOTOS_MAX)
      .optional(),
  })
  .strict();

/**
 * POST /api/tenant/requests
 * The signed-in tenant sends their landlord a request about one of their leases: maintenance
 * (with photos, or urgent for the building's or occupants' safety), postponing or stopping a
 * cheque, cancelling, renewing or amending the lease, a report about the property or the
 * company's staff, and the like.
 */
export async function POST(request: Request) {
  if (!hasDatabaseUrl()) {
    return NextResponse.json({ error: { code: 'db_unconfigured' } }, { status: 503 });
  }
  let claims: SessionClaims;
  try {
    claims = await requireLiveSession(request, { requireCsrf: true });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return NextResponse.json(mapped.body, { status: mapped.status });
  }
  const { tenantCorrectionBlock } = await import('@/lib/tenant-correction-lock-neon');
  const blocked = await tenantCorrectionBlock(claims.sub);
  if (blocked) return blocked;
  const overall = assertRouteRateLimit({
    key: hashRateKey(['tenant-request-overall', claims.sub, clientIp(request)]),
    limit: 80,
    windowMs: 60_000,
  });
  if (!overall.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(overall.retryAfterSec) } },
    );
  }
  let body: unknown = null;
  let video: Buffer | undefined;
  if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null);
    const payload = form?.get('payload');
    const file = form?.get('video');
    if (typeof payload === 'string') {
      try {
        body = JSON.parse(payload);
      } catch {
        body = null;
      }
    }
    if (file && typeof file !== 'string') {
      if (!file.size || file.size > REQUEST_VIDEO_MAX_BYTES) {
        return NextResponse.json({ error: { code: 'tenant_request_media' } }, { status: 400 });
      }
      video = Buffer.from(await file.arrayBuffer());
    }
  } else {
    body = await request.json().catch(() => null);
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'tenant_request_invalid' } }, { status: 400 });
  }
  const maintenanceBatch =
    parsed.data.type === 'maintenance' && Boolean(parsed.data.maintenanceBatch);
  const limited = assertRouteRateLimit({
    key: hashRateKey([
      maintenanceBatch ? 'tenant-maintenance-batch' : 'tenant-request-create',
      claims.sub,
      clientIp(request),
    ]),
    limit: maintenanceBatch ? 60 : 10,
    windowMs: 60_000,
  });
  if (!limited.ok) {
    return NextResponse.json(
      { error: { code: 'rate_limited' } },
      { status: 429, headers: { 'retry-after': String(limited.retryAfterSec) } },
    );
  }
  try {
    let description = parsed.data.description?.trim();
    if (description && !hasNoteTranslation(description)) {
      if (description.length > NOTE_TRANSLATE_MAX) {
        return NextResponse.json({ error: { code: 'tenant_request_invalid' } }, { status: 400 });
      }
      const target = otherLanguage(noteLanguage(description));
      try {
        const { translateRequestDescription } = await import(
          '@/lib/request-description-translate'
        );
        const translated = await translateRequestDescription(
          { oidcToken: request.headers.get('x-vercel-oidc-token') },
          { text: description, target },
          claims.sub,
        );
        description = joinNoteTranslation(description, translated.text, target);
      } catch {
        return NextResponse.json(
          { error: { code: 'tenant_request_translation' } },
          { status: 503 },
        );
      }
    }
    return NextResponse.json(
      await createTenantRequest(claims, {
        ...parsed.data,
        description,
        guided: true,
        ...(video ? { video } : {}),
      }),
      {
        status: 201,
        headers: { 'cache-control': 'no-store' },
      },
    );
  } catch (error) {
    const code = clientSafeErrorCode(error, 'create_failed');
    if (code === 'create_failed') console.error('POST /api/tenant/requests', error);
    return NextResponse.json({ error: { code } }, { status: statusForSafeCode(code) });
  }
}
