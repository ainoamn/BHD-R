/** Stable ledger codes for property and unit accounts named after the building/unit. */

export function propertyAccountCode(propertyId: string): string {
  return `PRP-${propertyId.replace(/-/g, '').slice(0, 16).toUpperCase()}`;
}

export function unitAccountCode(unitId: string): string {
  return `UNT-${unitId.replace(/-/g, '').slice(0, 16).toUpperCase()}`;
}

export function dimensionAccountName(nameAr: string, nameEn: string, fallback: string) {
  const ar = nameAr.trim() || nameEn.trim() || fallback;
  const en = nameEn.trim() || nameAr.trim() || fallback;
  return { nameAr: ar.slice(0, 160), nameEn: en.slice(0, 160) };
}
