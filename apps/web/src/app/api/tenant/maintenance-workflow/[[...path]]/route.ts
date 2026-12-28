import {
  maintenanceRoute,
  type MaintenanceRouteContext,
} from '@/lib/maintenance-workflow-routes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export function GET(request: Request, context: MaintenanceRouteContext) {
  return maintenanceRoute(request, context, 'tenant');
}
export function POST(request: Request, context: MaintenanceRouteContext) {
  return maintenanceRoute(request, context, 'tenant');
}
