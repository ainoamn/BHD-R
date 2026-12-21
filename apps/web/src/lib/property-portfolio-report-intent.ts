/** Client-safe intent parsing and insights for the property portfolio report window. */

import { occupancyLabel, type PropertyOpsOccupancy } from '@/lib/property-ops-status';
import {
  propertyDisplayName,
  propertyOwnerName,
  propertyReportKpis,
  uniqueOwners,
  type PropertyReportScope,
  type PropertyReportSourceRow,
} from '@/lib/property-portfolio-report';

export type PropertyReportIntentAction = 'preview' | 'print' | 'pdf' | 'xlsx';

export type PropertyReportIntent = {
  engine: 'ai' | 'rules';
  scope: PropertyReportScope;
  propertyId: string;
  ownerName: string;
  lifecycle: string;
  occupancy: string;
  unitOccupancy: string;
  orientation: 'landscape' | 'portrait';
  action: PropertyReportIntentAction;
  insight: string;
};

export type PropertyReportCatalogItem = {
  id: string;
  name: string;
  owner: string;
  occupancy: string;
  units: Array<{ occupancy: string }>;
};

const OCCUPANCY_HINTS: Array<{ code: PropertyOpsOccupancy; words: string[] }> = [
  { code: 'vacant', words: ['شاغر', 'شاغره', 'شاغرة', 'vacant', 'empty'] },
  { code: 'rented', words: ['مؤجر', 'مؤجره', 'مؤجرة', 'rented', 'leased'] },
  { code: 'contract_ended', words: ['منتهي', 'منتهيه', 'منتهية', 'ended', 'expired'] },
  { code: 'reserved', words: ['محجوز', 'محجوزه', 'reserved'] },
  { code: 'sold', words: ['مباع', 'مباعه', 'sold'] },
];

function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/[ًٌٍَُِّْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function includesAny(hay: string, words: string[]): boolean {
  return words.some((word) => hay.includes(fold(word)));
}

export function catalogFromBuildings(
  buildings: PropertyReportSourceRow[],
  locale: string,
): PropertyReportCatalogItem[] {
  return buildings.slice(0, 120).map((row) => ({
    id: String(row.id ?? ''),
    name: propertyDisplayName(row, locale),
    owner: propertyOwnerName(row),
    occupancy: String(row.occupancy ?? ''),
    units: (Array.isArray(row.childUnits) ? (row.childUnits as PropertyReportSourceRow[]) : []).map(
      (unit) => ({ occupancy: String(unit.occupancy ?? 'vacant') }),
    ),
  }));
}

function matchNamed(
  prompt: string,
  items: Array<{ id: string; name: string }>,
): { id: string; name: string } | null {
  const hay = fold(prompt);
  let best: { id: string; name: string } | null = null;
  for (const item of items) {
    const name = fold(item.name);
    if (name.length < 2 || !hay.includes(name)) continue;
    if (!best || name.length > fold(best.name).length) best = item;
  }
  return best;
}

function detectOccupancy(prompt: string): string {
  const hay = fold(prompt);
  for (const hint of OCCUPANCY_HINTS) {
    if (includesAny(hay, hint.words)) return hint.code;
  }
  return '';
}

function detectAction(prompt: string): PropertyReportIntentAction {
  const hay = fold(prompt);
  if (includesAny(hay, ['excel', 'اكسل', 'إكسل'])) return 'xlsx';
  if (includesAny(hay, ['pdf'])) return 'pdf';
  if (includesAny(hay, ['اطبع', 'طباعه', 'طباعة', 'print'])) return 'print';
  return 'preview';
}

export function rulesPropertyReportIntent(input: {
  locale: string;
  prompt: string;
  buildings: PropertyReportSourceRow[];
  current?: Partial<PropertyReportIntent>;
}): PropertyReportIntent {
  const ar = input.locale === 'ar';
  const prompt = input.prompt.trim();
  const hay = fold(prompt);
  const owners = uniqueOwners(input.buildings).map((name) => ({ id: name, name }));
  const buildingHit = matchNamed(
    prompt,
    input.buildings.map((row) => ({
      id: String(row.id ?? ''),
      name: propertyDisplayName(row, input.locale),
    })),
  );
  const ownerHit = matchNamed(prompt, owners);
  const unitOccupancy = detectOccupancy(prompt);
  const wantsAllUnits = includesAny(hay, [
    'الجميع',
    'كل الوحدات',
    'كل وحدات',
    'all units',
    'everything',
  ]);
  const wantsPortfolio = includesAny(hay, ['المحفظه', 'المحفظة', 'الكامل', 'كامل', 'portfolio', 'all buildings']);
  let scope: PropertyReportScope = input.current?.scope ?? 'all';
  let propertyId = input.current?.propertyId ?? '';
  let ownerName = input.current?.ownerName ?? '';
  if (buildingHit) {
    scope = 'property';
    propertyId = buildingHit.id;
  } else if (ownerHit) {
    scope = 'owner';
    ownerName = ownerHit.name;
  } else if (wantsPortfolio) {
    scope = 'all';
  } else if (unitOccupancy && !propertyId) {
    scope = input.current?.scope === 'property' ? 'property' : scope;
  }
  const nextUnitOccupancy = wantsAllUnits ? '' : unitOccupancy || input.current?.unitOccupancy || '';
  const selected = input.buildings.filter((row) => {
    if (scope === 'property' && propertyId) return String(row.id ?? '') === propertyId;
    if (scope === 'owner' && ownerName) return propertyOwnerName(row) === ownerName;
    return true;
  });
  const kpis = propertyReportKpis(selected, nextUnitOccupancy);
  const occLabel = nextUnitOccupancy
    ? occupancyLabel(nextUnitOccupancy as PropertyOpsOccupancy, ar ? 'ar' : 'en')
    : ar
      ? 'كل الوحدات'
      : 'all units';
  const insight = ar
    ? `التقرير جاهز لـ ${occLabel}: ${kpis.buildings} مبنى، ${kpis.units} وحدة، منها ${kpis.vacant} شاغرة و${kpis.rented} مؤجرة.`
    : `Report ready for ${occLabel}: ${kpis.buildings} buildings, ${kpis.units} units, ${kpis.vacant} vacant and ${kpis.rented} rented.`;
  return {
    engine: 'rules',
    scope,
    propertyId,
    ownerName,
    lifecycle: input.current?.lifecycle ?? '',
    occupancy: input.current?.occupancy ?? '',
    unitOccupancy: nextUnitOccupancy,
    orientation: includesAny(hay, ['طولي', 'portrait']) ? 'portrait' : 'landscape',
    action: detectAction(prompt),
    insight,
  };
}

export function insightForSelection(input: {
  locale: string;
  buildings: PropertyReportSourceRow[];
  unitOccupancy: string;
}): string {
  return rulesPropertyReportIntent({
    locale: input.locale,
    prompt: '',
    buildings: input.buildings,
    current: { unitOccupancy: input.unitOccupancy, scope: 'all' },
  }).insight;
}
