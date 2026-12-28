import { NextResponse } from 'next/server';
import { hasDatabaseUrl } from '@/lib/bhd/identity-session';
import { guardErrorResponse, requireLiveSession } from '@/lib/next-route-guard';
import { translateMaintenanceMessage, verifiedMaintenanceMessage } from '@/lib/maintenance-translation';
import { assertRouteRateLimit, hashRateKey } from '@/lib/route-rate-limit';
import {
  inviteWorkTaskFollower,
  linkWorkTaskSubject,
  openLegalCaseFromTask,
  readWorkTaskFile,
} from '@/lib/work-task-neon';
import {
  actOnTaskWorkflow,
  addTaskCollaborator,
  addTaskCollaboratorCheck,
  assertTaskAccess,
  assistTaskWorkflow,
  createTaskWorkflow,
  editTaskWorkflow,
  followUpTask,
  listTaskWorkflow,
  readTaskWorkflow,
  remindTaskAssignee,
  taskTranslationScope,
} from '@/lib/work-task-workflow-neon';
import { TASK_ERRORS } from '@/lib/work-task-workflow-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ path?: string[] }> };

async function handle(request: Request, context: Context): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    NextResponse.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
  if (!hasDatabaseUrl()) return json({ error: { code: 'db_unconfigured' } }, 503);
  const mutation = request.method !== 'GET';
  let claims;
  try {
    claims = await requireLiveSession(request, {
      requireCsrf: mutation,
      anyPermission: ['task.read'],
    });
  } catch (error) {
    const mapped = guardErrorResponse(error);
    return json(mapped.body, mapped.status);
  }
  try {
    const path = (await context.params).path ?? [];
    const [id, operation, extra] = path;
    if (!mutation) {
      if (!path.length) return json(await listTaskWorkflow(claims));
      if (id && path.length === 1) return json(await readTaskWorkflow(claims, id));
      if (id && operation === 'files' && extra && path.length === 3) {
        await assertTaskAccess(claims, id);
        if (!/^[0-9a-f-]{36}$/i.test(extra)) throw new Error('not_found');
        const file = await readWorkTaskFile(claims, id, extra);
        if (!file) throw new Error('not_found');
        const safe = /^(image\/(jpeg|png|webp|gif)|application\/pdf)$/i.test(file.mime);
        return new Response(new Uint8Array(file.bytes), {
          headers: {
            'content-type': safe ? file.mime : 'application/octet-stream',
            'content-disposition': `${safe ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.name)}"`,
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; sandbox",
          },
        });
      }
      throw new Error('not_found');
    }

    const auxiliary = operation === 'translate' || operation === 'assist';
    const limited = assertRouteRateLimit({
      key: hashRateKey([auxiliary ? 'task-workflow-ai' : 'task-workflow', claims.sub]),
      limit: auxiliary ? 120 : 90,
      windowMs: 60_000,
    });
    if (!limited.ok) throw new Error('rate_limited');
    if (Number(request.headers.get('content-length') ?? 0) > 4_400_000)
      throw new Error('tw_file');
    const text = await request.text();
    if (text.length > 4_400_000) throw new Error('tw_file');
    let body: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      body = parsed as Record<string, unknown>;
    } catch {
      throw new Error('invalid_body');
    }

    if (!path.length) return json(await createTaskWorkflow(claims, body), 201);
    if (!id || path.length !== 2) throw new Error('not_found');
    switch (operation) {
      case 'action':
        return json(await actOnTaskWorkflow(claims, id, body));
      case 'edit':
        return json(await editTaskWorkflow(claims, id, body));
      case 'translate':
        await assertTaskAccess(claims, id, true);
        return json(
          await translateMaintenanceMessage(
            taskTranslationScope(claims, id),
            body.text,
            request.headers.get('x-vercel-oidc-token'),
          ),
        );
      case 'assist':
        return json(
          await assistTaskWorkflow(
            claims,
            id,
            body,
            request.headers.get('x-vercel-oidc-token'),
          ),
        );
      case 'remind':
        return json(await remindTaskAssignee(claims, id));
      case 'followup':
        return json(await followUpTask(claims, id, body), 201);
      case 'members': {
        await addTaskCollaboratorCheck(claims, id);
        const duty = body.duty;
        if (duty !== 'executor' && duty !== 'supervisor' && duty !== 'viewer')
          throw new Error('invalid_body');
        if (typeof body.email === 'string' && body.email.trim()) {
          await inviteWorkTaskFollower(claims, id, {
            email: body.email.trim().slice(0, 320),
            duty,
            ...(typeof body.displayName === 'string' && body.displayName.trim()
              ? { displayName: body.displayName.trim().slice(0, 160) }
              : {}),
          });
          return json(await readTaskWorkflow(claims, id));
        }
        return json(await addTaskCollaborator(claims, id, body));
      }
      case 'link': {
        const current = await readTaskWorkflow(claims, id);
        if (!current.info.viewer.canUpdate) throw new Error('forbidden');
        const kind = body.kind;
        if (
          (kind !== 'party' && kind !== 'property' && kind !== 'unit') ||
          typeof body.id !== 'string' ||
          !/^[0-9a-f-]{36}$/i.test(body.id)
        )
          throw new Error('invalid_body');
        await linkWorkTaskSubject(claims, id, {
          kind,
          id: body.id,
          ...(typeof body.propertyId === 'string' && body.propertyId
            ? { propertyId: body.propertyId }
            : {}),
        });
        return json(await readTaskWorkflow(claims, id));
      }
      case 'legal': {
        await assertTaskAccess(claims, id);
        let note = '';
        try {
          note = verifiedMaintenanceMessage(
            taskTranslationScope(claims, id),
            body.note,
            body.translationToken,
          );
        } catch {
          throw new Error('tw_translation');
        }
        await openLegalCaseFromTask(claims, id, {
          lawyerPartyId: typeof body.lawyerPartyId === 'string' ? body.lawyerPartyId : null,
          note,
        });
        return json(await readTaskWorkflow(claims, id));
      }
      default:
        throw new Error('not_found');
    }
  } catch (error) {
    const raw = error instanceof Error ? error.message : '';
    const code =
      raw === 'mw_translation_failed'
        ? 'tw_translation'
        : raw === 'followup_open'
          ? 'tw_followup'
          : raw;
    const known =
      Object.prototype.hasOwnProperty.call(TASK_ERRORS, code) ||
      ['not_found', 'invalid_body', 'mw_invalid'].includes(code);
    if (!known) console.error('task workflow', error);
    const status =
      code === 'forbidden'
        ? 403
        : code === 'not_found'
          ? 404
          : code === 'rate_limited' || code === 'tw_reminder'
            ? 429
            : ['tw_conflict', 'tw_state', 'tw_followup', 'link_locked'].includes(code)
              ? 409
              : known
                ? 400
                : 500;
    return json({ error: { code: known ? code : 'update_failed' } }, status);
  }
}

export const GET = handle;
export const POST = handle;
