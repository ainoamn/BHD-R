/** Shared meter-reading rules for contract, renewal, and handover screens. */

export type MeterUtility = 'electricity' | 'water';

export type MeterSideFacts = {
  accountNumber: string | null;
  meterNumber: string | null;
  previousReading: string | null;
};

export type UnitMeterFacts = {
  electricity: MeterSideFacts;
  water: MeterSideFacts;
};

export type MeterEntryIssue =
  | 'reading_below_previous'
  | 'replacement_meter_required'
  | 'meter_details_required'
  | 'reading_invalid';

export type MeterSideEntry = {
  previousReading: string | null;
  nextReading: string | null;
  replaced: boolean;
  accountNumber: string | null;
  meterNumber: string | null;
  previousMeterNumber: string | null;
  /** When true, account number and meter number must be present. */
  requireDetails: boolean;
};

export function cleanMeterText(value: unknown, max = 120): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Meter readings are non-negative decimals, up to 3 fraction digits. */
export function parseMeterReading(value: string | null | undefined): number | null {
  const trimmed = value?.trim() ?? '';
  if (!/^\d{1,12}(\.\d{1,3})?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function readingBelowPrevious(
  previous: string | null | undefined,
  next: string | null | undefined,
): boolean {
  const before = parseMeterReading(previous);
  const after = parseMeterReading(next);
  if (before == null || after == null) return false;
  return after < before;
}

export function meterSideIssue(entry: MeterSideEntry): MeterEntryIssue | null {
  const next = cleanMeterText(entry.nextReading, 40);
  if (next && parseMeterReading(next) == null) return 'reading_invalid';
  if (entry.replaced) {
    const replacement = cleanMeterText(entry.meterNumber);
    const previousMeter = cleanMeterText(entry.previousMeterNumber);
    if (!replacement || (previousMeter && replacement === previousMeter)) {
      return 'replacement_meter_required';
    }
  } else if (next && readingBelowPrevious(entry.previousReading, next)) {
    return 'reading_below_previous';
  }
  if (entry.requireDetails) {
    if (!cleanMeterText(entry.accountNumber) || !cleanMeterText(entry.meterNumber)) {
      return 'meter_details_required';
    }
  }
  return null;
}

export function meterIssueMessage(
  issue: MeterEntryIssue,
  ar: boolean,
  utility: MeterUtility,
): string {
  const name = utility === 'electricity' ? (ar ? 'الكهرباء' : 'electricity') : ar ? 'الماء' : 'water';
  switch (issue) {
    case 'reading_below_previous':
      return ar
        ? `قراءة ${name} لا يمكن أن تكون أقل من القراءة السابقة إلا إذا تم تغيير العداد بعداد جديد.`
        : `The ${name} reading cannot be lower than the previous reading unless the meter was replaced.`;
    case 'replacement_meter_required':
      return ar
        ? `أدخل رقم عداد ${name} الجديد، ويختلف عن رقم العداد السابق.`
        : `Enter the new ${name} meter number, different from the previous meter.`;
    case 'meter_details_required':
      return ar
        ? `بيانات ${name} يجب أن تتضمن رقم الحساب ورقم العداد والقراءة.`
        : `${name} details must include the account number, meter number, and reading.`;
    case 'reading_invalid':
      return ar
        ? `قراءة ${name} يجب أن تكون رقماً.`
        : `The ${name} reading must be a number.`;
  }
}

export function emptyMeterFacts(): UnitMeterFacts {
  const side = (): MeterSideFacts => ({
    accountNumber: null,
    meterNumber: null,
    previousReading: null,
  });
  return { electricity: side(), water: side() };
}
