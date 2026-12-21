import 'server-only';
import { aiChatJson, resolveAiEndpoint } from '@/lib/ai-chat';
import {
  rulesPropertyReportIntent,
  type PropertyReportCatalogItem,
  type PropertyReportIntent,
} from '@/lib/property-portfolio-report-intent';
import type { PropertyReportScope, PropertyReportSourceRow } from '@/lib/property-portfolio-report';

const SYSTEM = [
  'You help an owner prepare a property portfolio report in BHD R.',
  'Use only buildings, owners, and occupancy codes from the input.',
  'Never invent ids, names, or counts. Arabic is clear; English is plain.',
  'Respond with a single JSON object only.',
].join(' ');

const INSTRUCTION = [
  'Return {"scope":"all|property|owner|status","propertyId":string,"ownerName":string,',
  '"lifecycle":"","occupancy":"","unitOccupancy":"","orientation":"landscape|portrait",',
  '"action":"preview|print|pdf|xlsx","insight":string}.',
  'unitOccupancy is one of vacant, rented, reserved, contract_ended, sold, or empty for all units.',
  'If the user names a building, set scope property and propertyId from the catalog.',
  'If they ask for vacant, rented, ended, or all units, set unitOccupancy.',
  'insight: one or two sentences with the matching building/unit counts from the catalog.',
].join(' ');

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function asScope(value: unknown): PropertyReportScope | null {
  return value === 'all' || value === 'property' || value === 'owner' || value === 'status'
    ? value
    : null;
}

export async function assistPropertyReportIntent(input: {
  locale: 'ar' | 'en';
  prompt: string;
  buildings: PropertyReportSourceRow[];
  catalog: PropertyReportCatalogItem[];
  current: Partial<PropertyReportIntent>;
  oidcToken: string | null;
}): Promise<PropertyReportIntent> {
  const fallback = rulesPropertyReportIntent({
    locale: input.locale,
    prompt: input.prompt,
    buildings: input.buildings,
    current: input.current,
  });
  const endpoint = resolveAiEndpoint(input.oidcToken);
  if (!endpoint || !input.prompt.trim()) return fallback;
  try {
    const result = await aiChatJson(
      endpoint,
      SYSTEM,
      INSTRUCTION,
      {
        locale: input.locale,
        prompt: input.prompt.slice(0, 400),
        current: input.current,
        buildings: input.catalog,
      },
      'property report assist',
      30_000,
    );
    const ids = new Set(input.catalog.map((row) => row.id));
    const owners = new Set(input.catalog.map((row) => row.owner).filter((name) => name && name !== '—'));
    const scope = asScope(result.scope) ?? fallback.scope;
    const propertyId = ids.has(text(result.propertyId, 80))
      ? text(result.propertyId, 80)
      : fallback.propertyId;
    const ownerName = owners.has(text(result.ownerName, 120))
      ? text(result.ownerName, 120)
      : fallback.ownerName;
    const unitOccupancy = ['vacant', 'rented', 'reserved', 'contract_ended', 'sold', ''].includes(
      text(result.unitOccupancy, 40),
    )
      ? text(result.unitOccupancy, 40)
      : fallback.unitOccupancy;
    const action =
      result.action === 'print' || result.action === 'pdf' || result.action === 'xlsx'
        ? result.action
        : 'preview';
    return {
      engine: 'ai',
      scope: scope === 'property' && !propertyId ? fallback.scope : scope,
      propertyId,
      ownerName,
      lifecycle: fallback.lifecycle,
      occupancy: fallback.occupancy,
      unitOccupancy,
      orientation: result.orientation === 'portrait' ? 'portrait' : 'landscape',
      action,
      insight: text(result.insight, 280) || fallback.insight,
    };
  } catch {
    return fallback;
  }
}
