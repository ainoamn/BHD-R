/** Shared helpers for seeding the PDC cheque register from contracts / renewals. */

export type ChequeSeedPurpose =
  | 'rent'
  | 'vat'
  | 'deposit'
  | 'maintenance'
  | 'manual'
  | 'renewal'
  | 'replacement';

export type ChequeSeedDraft = {
  chequeNumber: string;
  bankName: string;
  amountMinor: string;
  dueOn: string;
  purpose: ChequeSeedPurpose;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Stable placeholder when a schedule row has no physical cheque number. */
export function placeholderChequeNumber(
  leaseId: string,
  kind: 'RENT' | 'VAT' | 'DEP' | 'MNT' | 'MAN',
  index: number,
): string {
  const short = leaseId.replace(/-/g, '').slice(0, 8).toUpperCase();
  return `SCH-${short}-${kind}-${index}`.slice(0, 80);
}

/**
 * Keep the physical number when free; otherwise append a short tag + due year so
 * renewals can reuse tenant cheque sequences without colliding with the prior term.
 */
export function uniquifyChequeNumber(
  desired: string,
  taken: Set<string>,
  opts?: { dueOn?: string; tag?: string },
): string {
  const base = (desired.trim() || 'CHQ').slice(0, 80);
  if (!taken.has(base.toLowerCase())) return base;
  const year = (opts?.dueOn ?? '').slice(0, 4);
  const tag = (opts?.tag ?? 'R').slice(0, 8);
  let candidate = `${base}-${tag}${year}`.slice(0, 80);
  let n = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${tag}${year}-${n}`.slice(0, 80);
    n += 1;
  }
  return candidate;
}

export function claimChequeNumber(
  desired: string,
  taken: Set<string>,
  opts?: { dueOn?: string; tag?: string },
): string {
  const number = uniquifyChequeNumber(desired, taken, opts);
  taken.add(number.toLowerCase());
  return number;
}

/** Normalize a free-form amount into a positive minor-unit string. */
export function normalizeAmountMinor(raw: string | number | bigint | null | undefined): string | null {
  if (typeof raw === 'bigint') return raw > 0n ? raw.toString() : null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return String(Math.round(raw));
  }
  const text = String(raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  return text;
}

export function isIsoDate(value: string | null | undefined): value is string {
  return Boolean(value && ISO_DATE.test(value));
}

/**
 * Build register drafts from a leaseTerms-like payload (schedule / vat / deposit).
 * Empty cheque numbers become SCH- placeholders tied to the lease.
 */
function takeOrSkipNumber(
  desired: string,
  taken: Set<string>,
  opts: { dueOn?: string; tag?: string; onCollision: 'skip' | 'uniquify' },
): string | null {
  const base = (desired.trim() || 'CHQ').slice(0, 80);
  if (!taken.has(base.toLowerCase())) {
    taken.add(base.toLowerCase());
    return base;
  }
  if (opts.onCollision === 'skip') return null;
  return claimChequeNumber(desired, taken, opts);
}

export function draftChequesFromLeaseTerms(input: {
  leaseId: string;
  leaseTerms: unknown;
  defaultBank?: string | null;
  uniquifyTag?: string;
  /** `skip` (default) = already imported; `uniquify` = renewal collision with prior term. */
  onCollision?: 'skip' | 'uniquify';
  taken?: Set<string>;
}): ChequeSeedDraft[] {
  const terms =
    input.leaseTerms && typeof input.leaseTerms === 'object'
      ? (input.leaseTerms as {
          schedule?: Array<Record<string, unknown>>;
          vatCheques?: Array<Record<string, unknown>>;
          depositItems?: Array<Record<string, unknown>>;
          chequeBankName?: unknown;
          startsOn?: unknown;
        })
      : null;
  if (!terms) return [];
  const taken = input.taken ?? new Set<string>();
  const tag = input.uniquifyTag ?? 'R';
  const onCollision = input.onCollision ?? 'skip';
  const defaultBank =
    (typeof terms.chequeBankName === 'string' && terms.chequeBankName.trim()) ||
    (input.defaultBank ?? '').trim() ||
    '—';
  const startsOn =
    typeof terms.startsOn === 'string' && isIsoDate(terms.startsOn) ? terms.startsOn : null;
  const out: ChequeSeedDraft[] = [];

  const schedule = Array.isArray(terms.schedule) ? terms.schedule : [];
  for (const [at, row] of schedule.entries()) {
    const dueOn = typeof row.dueOn === 'string' ? row.dueOn : '';
    const amount =
      normalizeAmountMinor(row.totalMinor as string | number | bigint | null | undefined) ??
      normalizeAmountMinor(typeof row.rent === 'string' ? row.rent.replace(/\D/g, '') : null);
    if (!isIsoDate(dueOn) || !amount) continue;
    const index =
      typeof row.index === 'number' && Number.isFinite(row.index) ? Number(row.index) : at + 1;
    const explicit =
      typeof row.chequeNumber === 'string' && row.chequeNumber.trim()
        ? row.chequeNumber.trim()
        : placeholderChequeNumber(input.leaseId, 'RENT', index);
    const number = takeOrSkipNumber(explicit, taken, { dueOn, tag, onCollision });
    if (!number) continue;
    const bank =
      (typeof row.bankName === 'string' && row.bankName.trim()) || defaultBank;
    out.push({
      chequeNumber: number,
      bankName: bank.slice(0, 160),
      amountMinor: amount,
      dueOn,
      purpose: 'rent',
    });
  }

  const vat = Array.isArray(terms.vatCheques) ? terms.vatCheques : [];
  for (const [at, row] of vat.entries()) {
    const dueOn = typeof row.dueOn === 'string' ? row.dueOn : '';
    const amount = normalizeAmountMinor(
      row.amountMinor as string | number | bigint | null | undefined,
    );
    if (!isIsoDate(dueOn) || !amount) continue;
    const index =
      typeof row.index === 'number' && Number.isFinite(row.index) ? Number(row.index) : at + 1;
    const explicit =
      typeof row.chequeNumber === 'string' && row.chequeNumber.trim()
        ? row.chequeNumber.trim()
        : placeholderChequeNumber(input.leaseId, 'VAT', index);
    const number = takeOrSkipNumber(explicit, taken, { dueOn, tag, onCollision });
    if (!number) continue;
    out.push({
      chequeNumber: number,
      bankName: defaultBank.slice(0, 160),
      amountMinor: amount,
      dueOn,
      purpose: 'vat',
    });
  }

  const deposits = Array.isArray(terms.depositItems) ? terms.depositItems : [];
  let depIndex = 0;
  for (const row of deposits) {
    if (row.method !== 'cheque') continue;
    depIndex += 1;
    const dueOn =
      typeof row.dueOn === 'string' && isIsoDate(row.dueOn)
        ? row.dueOn
        : startsOn;
    const amount = normalizeAmountMinor(
      row.amountMinor as string | number | bigint | null | undefined,
    );
    if (!dueOn || !amount) continue;
    const explicit =
      typeof row.reference === 'string' && row.reference.trim()
        ? row.reference.trim()
        : placeholderChequeNumber(input.leaseId, 'DEP', depIndex);
    const number = takeOrSkipNumber(explicit, taken, { dueOn, tag, onCollision });
    if (!number) continue;
    const bank =
      (typeof row.bankName === 'string' && row.bankName.trim()) || defaultBank;
    out.push({
      chequeNumber: number,
      bankName: bank.slice(0, 160),
      amountMinor: amount,
      dueOn,
      purpose: 'deposit',
    });
  }

  return out;
}

/** Build drafts from a renewal addendum `cheques[]` snapshot. */
export function draftChequesFromRenewalList(input: {
  leaseId: string;
  cheques: ReadonlyArray<{
    chequeNumber?: string | null;
    bankName?: string | null;
    dueOn?: string | null;
    amount?: { amountMinor?: string | null; currency?: string | null } | null;
    amountMinor?: string | number | null;
  }>;
  defaultBank?: string | null;
  taken?: Set<string>;
  /** Fingerprints `dueOn|amountMinor` already on this lease — skip duplicates on re-sync. */
  existingFingerprints?: Set<string>;
}): ChequeSeedDraft[] {
  const taken = input.taken ?? new Set<string>();
  const fingerprints = input.existingFingerprints ?? new Set<string>();
  const defaultBank = (input.defaultBank ?? '').trim() || '—';
  const out: ChequeSeedDraft[] = [];
  for (const [at, row] of input.cheques.entries()) {
    const dueOn = typeof row.dueOn === 'string' ? row.dueOn : '';
    const amount =
      normalizeAmountMinor(row.amount?.amountMinor) ?? normalizeAmountMinor(row.amountMinor);
    if (!isIsoDate(dueOn) || !amount) continue;
    const fingerprint = `${dueOn}|${amount}`;
    if (fingerprints.has(fingerprint)) continue;
    fingerprints.add(fingerprint);
    const explicit =
      (row.chequeNumber ?? '').trim() ||
      placeholderChequeNumber(input.leaseId, 'RENT', at + 1);
    const number = takeOrSkipNumber(explicit, taken, {
      dueOn,
      tag: 'RNW',
      onCollision: 'uniquify',
    });
    if (!number) continue;
    out.push({
      chequeNumber: number,
      bankName: ((row.bankName ?? '').trim() || defaultBank).slice(0, 160),
      amountMinor: amount,
      dueOn,
      purpose: 'renewal',
    });
  }
  return out;
}
