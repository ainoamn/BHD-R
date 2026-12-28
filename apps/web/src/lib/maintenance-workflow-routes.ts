import 'server-only';
import {
  actOnMaintenance,
  addMaintenancePhoto,
  assertMaintenanceTranslationAccess,
  createMaintenance,
  listActiveMaintenanceTrips,
  listMaintenance,
  readMaintenanceMovements,
  readMaintenanceTripReports,
  listTechnicianTripReports,
  readMaintenanceTracking,
  updateMaintenanceLocation,
  readMaintenance,
  readMaintenanceMedia,
} from '@/lib/maintenance-workflow-neon';
import { maintenanceBody, maintenanceHttp } from '@/lib/maintenance-workflow-http';
import { translateMaintenanceMessage } from '@/lib/maintenance-translation';

export type MaintenanceRouteContext = { params: Promise<{ path?: string[] }> };

export function maintenanceRoute(
  request: Request,
  context: MaintenanceRouteContext,
  side: 'staff' | 'tenant',
) {
  return maintenanceHttp(request, side, async (claims) => {
    const path = (await context.params).path ?? [];
    if (request.method === 'GET') {
      if (!path.length && side === 'staff') return listMaintenance(claims);
      if (path.length === 1 && path[0] === 'active-trips')
        return listActiveMaintenanceTrips(claims, side);
      if (path.length === 1 && path[0] === 'trip-reports') {
        if (side !== 'staff') throw new Error('forbidden');
        const query = new URL(request.url).searchParams;
        return listTechnicianTripReports(
          claims,
          query.get('technician') || null,
          Number(query.get('page') ?? '1'),
        );
      }
      if (path.length === 2 && path[1] === 'trip-reports') {
        if (side !== 'staff') throw new Error('forbidden');
        return readMaintenanceTripReports(claims, path[0]!);
      }
      if (path.length === 2 && path[1] === 'tracking')
        return readMaintenanceTracking(claims, path[0]!, side);
      if (path.length === 2 && path[1] === 'movements') {
        if (side !== 'staff') throw new Error('forbidden');
        return readMaintenanceMovements(
          claims,
          path[0]!,
          Number(new URL(request.url).searchParams.get('page') ?? '1'),
        );
      }
      if (path.length === 1) return readMaintenance(claims, path[0]!, side);
      if (path.length === 3 && path[1] === 'media') {
        const file = await readMaintenanceMedia(claims, path[0]!, path[2]!, side);
        return new Response(new Uint8Array(file.bytes), {
          headers: {
            'content-type': file.mimeType,
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; sandbox",
          },
        });
      }
      throw new Error('mw_not_found');
    }
    if (!path.length && side === 'staff')
      return createMaintenance(claims, await maintenanceBody(request));
    if (path.length === 1)
      return actOnMaintenance(claims, path[0]!, await maintenanceBody(request), side);
    if (path.length === 2 && path[1] === 'tracking') {
      if (side !== 'staff') throw new Error('forbidden');
      return updateMaintenanceLocation(claims, path[0]!, await maintenanceBody(request));
    }
    if (path.length === 2 && path[1] === 'translate') {
      const body = await maintenanceBody(request);
      await assertMaintenanceTranslationAccess(claims, path[0]!, side);
      return translateMaintenanceMessage(
        { userId: claims.sub, requestId: path[0]!, side },
        body.text,
        request.headers.get('x-vercel-oidc-token'),
      );
    }
    if (path.length === 2 && path[1] === 'media') {
      const stage = new URL(request.url).searchParams.get('stage');
      if (stage !== 'report' && stage !== 'work' && stage !== 'after')
        throw new Error('mw_invalid');
      const bytes = Buffer.from(await request.arrayBuffer());
      return addMaintenancePhoto(claims, path[0]!, bytes, stage, side);
    }
    throw new Error('mw_not_found');
  });
}
