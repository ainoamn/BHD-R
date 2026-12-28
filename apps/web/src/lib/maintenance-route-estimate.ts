import 'server-only';
import type { MaintenancePoint } from '@/lib/maintenance-tracking-shared';
import type { MaintenanceRouteEstimate } from '@/lib/maintenance-trip-report-shared';
import { mwObject } from '@/lib/maintenance-workflow-shared';

export async function estimateMaintenanceRoute(
  origin: MaintenancePoint,
  destination: MaintenancePoint,
  timing: MaintenanceRouteEstimate['timing'],
): Promise<MaintenanceRouteEstimate | null> {
  const googleKey = process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_KEY;
  if (googleKey) {
    try {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-Goog-Api-Key': googleKey,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
        },
        body: JSON.stringify({
          origin: {
            location: { latLng: { latitude: origin.latitude, longitude: origin.longitude } },
          },
          destination: {
            location: {
              latLng: { latitude: destination.latitude, longitude: destination.longitude },
            },
          },
          travelMode: 'DRIVE',
          routingPreference: timing === 'departure' ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE',
        }),
        signal: AbortSignal.timeout(4_000),
        cache: 'no-store',
      });
      if (response.ok) {
        const data = mwObject(await response.json());
        const route = mwObject(Array.isArray(data.routes) ? data.routes[0] : null);
        const duration =
          typeof route.duration === 'string' ? Number(route.duration.replace(/s$/, '')) : NaN;
        const distance = typeof route.distanceMeters === 'number' ? route.distanceMeters : 0;
        if (Number.isFinite(duration) && duration >= 0)
          return {
            durationSeconds: Math.round(duration),
            distanceMeters: Math.round(distance),
            provider: 'google',
            trafficAware: timing === 'departure',
            calculatedAt: new Date().toISOString(),
            timing,
          };
      }
    } catch {
      /* Try the road routing service below. */
    }
  }
  try {
    const base = (process.env.OSRM_ROUTING_URL || 'https://router.project-osrm.org').replace(
      /\/+$/,
      '',
    );
    const coordinates = `${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`;
    const response = await fetch(
      `${base}/route/v1/driving/${coordinates}?overview=false&steps=false`,
      {
        headers: { accept: 'application/json', 'user-agent': 'BHD-R maintenance tracking' },
        signal: AbortSignal.timeout(5_000),
        cache: 'no-store',
      },
    );
    if (!response.ok) return null;
    const data = mwObject(await response.json());
    const route = mwObject(Array.isArray(data.routes) ? data.routes[0] : null);
    if (
      data.code !== 'Ok' ||
      typeof route.duration !== 'number' ||
      typeof route.distance !== 'number' ||
      !Number.isFinite(route.duration) ||
      !Number.isFinite(route.distance)
    )
      return null;
    return {
      durationSeconds: Math.round(route.duration),
      distanceMeters: Math.round(route.distance),
      provider: 'osrm',
      trafficAware: false,
      calculatedAt: new Date().toISOString(),
      timing,
    };
  } catch {
    return null;
  }
}
