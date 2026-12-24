export const NOTE_ATTACHMENT_MAX_FILES = 4;
export const NOTE_ATTACHMENT_MAX_BYTES = 2_000_000;

export type NoteAttachmentInput = {
  fileName: string;
  mimeType?: string;
  dataBase64: string;
};

export type NoteAttachmentView = {
  id: string;
  fileName: string;
  mimeType: string;
  url: string;
};

export type CollectionLogRecord = {
  kind: 'contract' | 'invoice' | 'cheque';
  reference: string;
  status: string | null;
  amountMinor: string | null;
  currency: string | null;
  dueOn: string | null;
  bankName: string | null;
  partyName: string | null;
  propertyName: string | null;
  unitCode: string | null;
  contractRef: string | null;
  receivedOn: string | null;
  journalReference?: string | null;
  documentNumber?: string | null;
};

const CHEQUE_OP_LABEL: Record<string, [string, string]> = {
  receive: ['استلام الشيك', 'Cheque received'],
  deposit: ['إيداع الشيك', 'Cheque deposited'],
  collect: ['تحصيل الشيك', 'Cheque collected'],
  bounce: ['ارتجاع الشيك', 'Cheque bounced'],
  redeposit: ['إعادة إيداع الشيك', 'Cheque redeposited'],
  cancel: ['إلغاء الشيك', 'Cheque cancelled'],
  postpone: ['تأجيل الشيك', 'Cheque postponed'],
  undo: ['تراجع عن عملية الشيك', 'Cheque operation undone'],
  hold: ['إيقاف الشيك', 'Cheque held'],
  release_hold: ['رفع إيقاف الشيك', 'Cheque hold released'],
  replace: ['استبدال الشيك', 'Cheque replaced'],
  partial_collect: ['تحصيل جزئي للشيك', 'Cheque partly collected'],
  follow_up: ['متابعة الشيك', 'Cheque follow-up'],
};

export function chequeOperationEventType(operation: string): string {
  return `cheque.${operation}`;
}

export function humanizeCollectionNote(
  note: string | null | undefined,
  ar: boolean,
): string | null {
  const raw = note?.trim();
  if (!raw) return null;
  if (raw === 'auto_receive_before_deposit') {
    return ar ? 'استلام تلقائي قبل الإيداع' : 'Received automatically before deposit';
  }
  const undo = raw.match(/^undo:(.+)$/);
  if (undo?.[1]) {
    const label = collectionEventLabel(`cheque.${undo[1]}`, ar) ?? undo[1];
    return ar ? `تراجع عن ${label}` : `Undid ${label}`;
  }
  return raw;
}

export function collectionEventLabel(eventType: string, ar: boolean): string | null {
  const labels: Record<string, [string, string]> = {
    'collection.postpone': ['تأجيل', 'Postponed'],
    'collection.not_received': ['عدم الاستلام أو عدم الدفع', 'Not received or not paid'],
    'collection.follow_up': ['تسجيل متابعة', 'Follow-up logged'],
    'collection.received': ['اعتماد الاستلام', 'Receipt approved'],
    'collection.task': ['تحويل إلى المهام', 'Turned into a task'],
    'payment.received': ['تسجيل دفعة', 'Payment recorded'],
    'request.opened': ['طلب', 'Request'],
    'cheque.attachments': ['رفع مستندات الشيك', 'Cheque documents uploaded'],
    ...Object.fromEntries(
      Object.entries(CHEQUE_OP_LABEL).map(([key, label]) => [`cheque.${key}`, label]),
    ),
  };
  const hit = labels[eventType];
  return hit ? (ar ? hit[0] : hit[1]) : null;
}

export function attachmentViews(value: unknown): NoteAttachmentView[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !row.id) return [];
    const fileName =
      typeof row.fileName === 'string' && row.fileName.trim() ? row.fileName : 'مرفق';
    const mimeType = typeof row.mimeType === 'string' ? row.mimeType : 'application/octet-stream';
    return [
      {
        id: row.id,
        fileName,
        mimeType,
        url: typeof row.url === 'string' ? row.url : `/api/owner/media/${row.id}`,
      },
    ];
  });
}

/** Tenant-request photos stay on the request; the log links to the stored image. */
export function requestPhotoViews(requestId: string, photos: unknown): NoteAttachmentView[] {
  if (!requestId || !Array.isArray(photos)) return [];
  return photos.slice(0, 8).map((_, index) => ({
    id: `${requestId}-photo-${index}`,
    fileName: `صورة ${index + 1}`,
    mimeType: 'image/jpeg',
    url: `/api/tenant/requests/${requestId}/photos/${index}`,
  }));
}

export function requestMediaView(
  requestId: string,
  mediaId: unknown,
  fileName?: unknown,
): NoteAttachmentView[] {
  if (!requestId || typeof mediaId !== 'string' || !mediaId) return [];
  return [
    {
      id: mediaId,
      fileName: typeof fileName === 'string' && fileName.trim() ? fileName.trim() : 'مرفق الطلب',
      mimeType: 'application/octet-stream',
      url: `/api/tenant/requests/${requestId}/media/${mediaId}`,
    },
  ];
}

export async function filesToNoteAttachments(
  files: FileList | File[],
): Promise<NoteAttachmentInput[]> {
  const list = [...files].slice(0, NOTE_ATTACHMENT_MAX_FILES);
  const out: NoteAttachmentInput[] = [];
  for (const file of list) {
    if (file.size < 1 || file.size > NOTE_ATTACHMENT_MAX_BYTES) {
      throw new Error('حجم المرفق يجب ألا يتجاوز 2 ميغابايت');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
    out.push({
      fileName: file.name.slice(0, 180),
      mimeType: file.type,
      dataBase64: btoa(binary),
    });
  }
  return out;
}
