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
    history: Array.isArray(row.history) ? row.history : [],
  };
}
