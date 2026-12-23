export type ChequeMatchStatus =
  | 'returned_to_admin'
  | 'returned_to_accountant'
  | 'returned_to_tenant'
  | 'matched';

export type ChequeMatchHistoryEntry = {
  at: string;
  by: 'accountant' | 'admin';
  action: 'return_to_admin' | 'return_to_accountant' | 'return_to_tenant';
  note: string;
  actorName: string | null;
};

export type ChequeMatchCase = {
  status: ChequeMatchStatus;
  chequeId: string;
  chequeNumber: string;
  photoCode: string | null;
  accountantNote: string | null;
  accountantName: string | null;
  accountantAt: string | null;
  adminNote: string | null;
  adminName: string | null;
  adminAt: string | null;
  tenantNote: string | null;
  history: ChequeMatchHistoryEntry[];
};

export function readChequeMatchCase(snapshot: unknown): ChequeMatchCase | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const raw = (snapshot as { chequeMatch?: unknown }).chequeMatch;
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<ChequeMatchCase>;
  if (
    row.status !== 'returned_to_admin' &&
    row.status !== 'returned_to_accountant' &&
    row.status !== 'returned_to_tenant' &&
    row.status !== 'matched'
  ) {
    return null;
  }
  if (typeof row.chequeId !== 'string' || typeof row.chequeNumber !== 'string') return null;
  return {
    status: row.status,
    chequeId: row.chequeId,
    chequeNumber: row.chequeNumber,
    photoCode: typeof row.photoCode === 'string' ? row.photoCode : null,
    accountantNote: typeof row.accountantNote === 'string' ? row.accountantNote : null,
    accountantName: typeof row.accountantName === 'string' ? row.accountantName : null,
    accountantAt: typeof row.accountantAt === 'string' ? row.accountantAt : null,
    adminNote: typeof row.adminNote === 'string' ? row.adminNote : null,
    adminName: typeof row.adminName === 'string' ? row.adminName : null,
    adminAt: typeof row.adminAt === 'string' ? row.adminAt : null,
    tenantNote: typeof row.tenantNote === 'string' ? row.tenantNote : null,
    history: readChequeMatchHistory(row.history),
  };
}

export function readChequeMatchHistory(raw: unknown): ChequeMatchHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Partial<ChequeMatchHistoryEntry>;
    if (
      (row.by !== 'accountant' && row.by !== 'admin') ||
      (row.action !== 'return_to_admin' &&
        row.action !== 'return_to_accountant' &&
        row.action !== 'return_to_tenant') ||
      typeof row.at !== 'string' ||
      typeof row.note !== 'string'
    ) {
      return [];
    }
    return [
      {
        at: row.at,
        by: row.by,
        action: row.action,
        note: row.note,
        actorName: typeof row.actorName === 'string' ? row.actorName : null,
      },
    ];
  });
}

export function chequeMatchActionLabel(
  action: ChequeMatchHistoryEntry['action'],
  ar: boolean,
): string {
  if (action === 'return_to_admin') {
    return ar ? 'رفض المحاسب الشيك وأعاده إلى الإدارة' : 'The accountant rejected the cheque and returned it to management';
  }
  if (action === 'return_to_accountant') {
    return ar ? 'أعادت الإدارة الشيك إلى المحاسب' : 'Management returned the cheque to the accountant';
  }
  return ar ? 'أعادت الإدارة الشيك إلى المستأجر للتصحيح' : 'Management returned the cheque to the tenant for correction';
}

export function formatChequeMatchWhen(iso: string | null, ar: boolean): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(ar ? 'ar-OM' : 'en-GB', { timeZone: 'Asia/Muscat' });
}
