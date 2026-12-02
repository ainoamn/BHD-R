/** Occupancy layer for owner portfolio status (lifecycle stays separate). */
export type PropertyOpsOccupancy =
  | 'rented'
  | 'reserved'
  | 'contract_ended'
  | 'vacant'
  | 'sold';

const OCCUPANCY_PRIORITY: PropertyOpsOccupancy[] = [
  'rented',
  'reserved',
  'sold',
  'contract_ended',
  'vacant',
];

const OCCUPANCY_LABELS: Record<PropertyOpsOccupancy, { ar: string; en: string }> = {
  rented: { ar: 'مؤجر', en: 'Rented' },
  reserved: { ar: 'محجوز', en: 'Reserved' },
  contract_ended: { ar: 'منتهي العقد', en: 'Contract ended' },
  vacant: { ar: 'شاغر', en: 'Vacant' },
  sold: { ar: 'مباع', en: 'Sold' },
};

/** Pick the strongest occupancy across a building's units. */
export function aggregatePropertyOccupancy(
  values: ReadonlyArray<PropertyOpsOccupancy | null | undefined>,
): PropertyOpsOccupancy {
  const present = values.filter(Boolean) as PropertyOpsOccupancy[];
  if (!present.length) return 'vacant';
  for (const code of OCCUPANCY_PRIORITY) {
    if (present.includes(code)) return code;
  }
  return 'vacant';
}

export function occupancyLabel(occupancy: PropertyOpsOccupancy, locale: 'ar' | 'en'): string {
  const label = OCCUPANCY_LABELS[occupancy];
  return locale === 'ar' ? label.ar : label.en;
}

/**
 * Portfolio status: lifecycle alone for draft/inactive/archived;
 * «نشط - مؤجر» style when the property is active.
 */
export function formatPropertyOpsStatus(
  lifecycle: string,
  occupancy: string | null | undefined,
  locale: 'ar' | 'en',
  lifecycleLabel: string,
): string {
  if (lifecycle !== 'active') return lifecycleLabel;
  if (
    occupancy !== 'rented' &&
    occupancy !== 'reserved' &&
    occupancy !== 'contract_ended' &&
    occupancy !== 'vacant' &&
    occupancy !== 'sold'
  ) {
    return lifecycleLabel;
  }
  const occ = occupancyLabel(occupancy, locale);
  return locale === 'ar' ? `${lifecycleLabel} - ${occ}` : `${lifecycleLabel} - ${occ}`;
}

export function propertyOccupancyTone(occupancy: string | null | undefined): string | null {
  if (occupancy === 'rented' || occupancy === 'sold') return 'positive';
  if (occupancy === 'reserved') return 'warning';
  if (occupancy === 'contract_ended') return 'orange';
  if (occupancy === 'vacant') return 'info';
  return null;
}
