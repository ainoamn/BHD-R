import { z } from 'zod';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { contactErrorResponse, contactJson } from '@/lib/contacts-route';
import { requireLiveSession } from '@/lib/next-route-guard';
import { fillPartyProfileGaps } from '@/lib/party-profile-gaps-neon';
import { assertRouteRateLimit, hashRateKey } from '@/lib/route-rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

type Context = { params: Promise<{ partyId: string }> };

const optionalText = (max: number) => z.string().trim().max(max).optional();

const bodySchema = z
  .object({
    civilId: optionalText(40),
    passport: optionalText(40),
    nationality: optionalText(80),
    phone: optionalText(40),
    email: optionalText(320),
    nameEn: optionalText(200),
    crNumber: optionalText(40),
    crExpiry: optionalText(20),
    signatoryName: optionalText(200),
    signatoryCivilId: optionalText(40),
    signatoryNationality: optionalText(80),
  })
  .strict();

async function partyIdOf(params: Context['params']): Promise<string | null> {
  const { partyId } = await params;
  return z.string().uuid().safeParse(partyId).success ? partyId : null;
}

/**
 * POST /api/portal/contacts/:partyId/profile-gaps
 * Fill empty identity fields from a contract/renewal form into the address book
 * (and linked Identity account when present). Never overwrites non-empty values.
 */
export async function POST(request: Request, context: Context) {
  if (!hasDatabaseUrl())
    return contactJson({ error: { code: 'db_unconfigured' } }, { status: 503 });
  const partyId = await partyIdOf(context.params);
  if (!partyId) return contactJson({ error: { code: 'not_found' } }, { status: 404 });
  try {
    const claims = await requireLiveSession(request, {
      requireCsrf: true,
      anyPermission: ['party.write'],
    });
    const limited = assertRouteRateLimit({
      key: hashRateKey(['contact-profile-gaps', claims.sub]),
      limit: 40,
      windowMs: 60_000,
    });
    if (!limited.ok) return contactJson({ error: { code: 'rate_limited' } }, { status: 429 });
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return contactJson({ error: { code: 'invalid_body' } }, { status: 400 });
    return contactJson(await fillPartyProfileGaps(claims, partyId, parsed.data));
  } catch (error) {
    return contactErrorResponse(error, 'update_failed');
  }
}
