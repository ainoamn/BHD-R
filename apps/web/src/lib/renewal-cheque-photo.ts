export type RenewalChequePhotoTarget = {
  dueOn: string;
  amountMinor: string;
  chequeNumber: string;
  purpose?: string | null;
};

type SnapshotCheque = {
  dueOn: string;
  amountMinor: string;
  chequeNumber: string;
};

type StoredUpload = {
  code?: string;
  fileName?: string | null;
  objectKey?: string | null;
  note?: string | null;
  contentType?: string | null;
  adminRejectedAt?: string | null;
  hasFile?: boolean;
};

function isoDate(value: unknown): string {
  const text = String(value ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}

function amountText(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  if (typeof value === 'string' && value.trim()) return value.trim();
  return '';
}

function snapshotCheques(snapshot: unknown): SnapshotCheque[] {
  if (!snapshot || typeof snapshot !== 'object') return [];
  const record = snapshot as { cheques?: unknown; chequeInstructions?: unknown };
  const source = Array.isArray(record.cheques) && record.cheques.length
    ? record.cheques
    : Array.isArray(record.chequeInstructions)
      ? record.chequeInstructions
      : [];
  return source.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const item = row as {
      dueOn?: unknown;
      chequeNumber?: unknown;
      suggestedChequeNumber?: unknown;
      amount?: { amountMinor?: unknown } | null;
      amountMinor?: unknown;
    };
    const dueOn = isoDate(item.dueOn);
    if (!dueOn) return [];
    return [{
      dueOn,
      amountMinor: amountText(item.amount?.amountMinor ?? item.amountMinor),
      chequeNumber: String(item.chequeNumber ?? item.suggestedChequeNumber ?? '').trim(),
    }];
  });
}

function uploads(snapshot: unknown): StoredUpload[] {
  if (!snapshot || typeof snapshot !== 'object') return [];
  const rows = (snapshot as { renewalDocuments?: unknown }).renewalDocuments;
  return Array.isArray(rows) ? rows.filter((row): row is StoredUpload => Boolean(row) && typeof row === 'object') : [];
}

export function renewalUploadHasFile(upload: StoredUpload | undefined): boolean {
  if (!upload || upload.adminRejectedAt) return false;
  if (upload.hasFile === true) return true;
  if (typeof upload.objectKey === 'string' && upload.objectKey.trim()) return true;
  const note = typeof upload.note === 'string' ? upload.note : '';
  return note.startsWith('data:');
}

/** Maps a registered renewal cheque to the tenant photo slot `rent_cheque_N`. */
export function findRenewalChequePhotoCode(
  snapshot: unknown,
  cheque: RenewalChequePhotoTarget,
): string | null {
  const dueOn = isoDate(cheque.dueOn);
  const amountMinor = amountText(cheque.amountMinor);
  const rows = snapshotCheques(snapshot);
  let index = rows.findIndex(
    (row) => row.dueOn === dueOn && (!amountMinor || !row.amountMinor || row.amountMinor === amountMinor),
  );
  if (index < 0 && dueOn) {
    const dueMatches = rows
      .map((row, at) => ({ row, at }))
      .filter((item) => item.row.dueOn === dueOn);
    if (dueMatches.length === 1) index = dueMatches[0]!.at;
  }
  const byCode = new Map(
    uploads(snapshot)
      .filter((row) => typeof row.code === 'string')
      .map((row) => [row.code!.trim().toLowerCase(), row] as const),
  );
  if (index >= 0) {
    const code = `rent_cheque_${index + 1}`;
    if (renewalUploadHasFile(byCode.get(code))) return code;
  }

  const rentPhotoCodes = [...byCode.keys()].filter((code) => /^rent_cheque_\d+$/.test(code));
  const deposit = /DEP/i.test(cheque.chequeNumber) || cheque.purpose === 'deposit';
  if (!deposit && rentPhotoCodes.length === 1 && renewalUploadHasFile(byCode.get(rentPhotoCodes[0]!))) {
    return rentPhotoCodes[0]!;
  }
  return null;
}

export function renewalChequePhotoUpload(snapshot: unknown, code: string): StoredUpload | null {
  const found = uploads(snapshot).find((row) => row.code?.trim().toLowerCase() === code.trim().toLowerCase());
  return found && renewalUploadHasFile(found) ? found : null;
}
