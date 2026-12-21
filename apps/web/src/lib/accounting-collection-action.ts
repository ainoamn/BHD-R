export const COLLECTION_ACTIONS = ['postpone', 'not_received', 'follow_up'] as const;
export type CollectionAction = (typeof COLLECTION_ACTIONS)[number];
export type CollectionKind = 'invoice' | 'cheque';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isCollectionAction(value: string): value is CollectionAction {
  return (COLLECTION_ACTIONS as readonly string[]).includes(value);
}

export function isIsoDate(value: string): boolean {
  return ISO_DATE.test(value);
}

export function collectionActionLabel(
  action: CollectionAction,
  kind: CollectionKind,
  ar: boolean,
): string {
  if (action === 'postpone') {
    return ar
      ? kind === 'cheque'
        ? 'تأجيل الاستلام'
        : 'تأجيل السداد'
      : kind === 'cheque'
        ? 'Postpone receipt'
        : 'Postpone payment';
  }
  if (action === 'not_received') {
    return ar
      ? kind === 'cheque'
        ? 'عدم الاستلام'
        : 'عدم الدفع'
      : kind === 'cheque'
        ? 'Not received'
        : 'Not paid';
  }
  return ar ? 'تسجيل متابعة' : 'Log follow-up';
}

export function appendCollectionNote(
  previous: string | null | undefined,
  action: CollectionAction,
  kind: CollectionKind,
  note: string | null | undefined,
  dueOn?: string | null,
): string {
  const label = collectionActionLabel(action, kind, true);
  const bits = [label];
  if (dueOn) bits.push(dueOn);
  const detail = note?.trim();
  if (detail) bits.push(detail);
  const line = bits.join(' · ');
  const prior = previous?.trim();
  return (prior ? `${prior} · ${line}` : line).slice(0, 2000);
}
