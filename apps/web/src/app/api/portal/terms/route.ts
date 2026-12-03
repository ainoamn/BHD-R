import { NextResponse } from 'next/server';
import { canOpenPortalPath } from '@/lib/portal-access';
import { loadOwnerTermsWorkspace } from '@/lib/owner-terms-workspace';
import { getViewer } from '@/lib/viewer';
import type { PortalRole } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 20;

/** GET /api/portal/terms — session-backed terms workspace for soft-nav. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const portalRaw = url.searchParams.get('portal');
  const portal = (portalRaw === 'developer' ? 'developer' : 'owner') as PortalRole;
  const viewer = await getViewer();
  if (!viewer || !viewer.portals.includes(portal) || !canOpenPortalPath(viewer, portal, '/terms')) {
    return NextResponse.json({ error: { code: 'unauthorized' } }, { status: 401 });
  }
  try {
    const payload = await loadOwnerTermsWorkspace(viewer);
    if (!payload) {
      return NextResponse.json({ error: { code: 'unavailable' } }, { status: 503 });
    }
    return NextResponse.json(payload, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[portal/terms] load failed', error);
    return NextResponse.json({ error: { code: 'unavailable' } }, { status: 503 });
  }
}
