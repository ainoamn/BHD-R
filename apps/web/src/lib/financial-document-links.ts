import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { buildFieldKeyring } from '@bhd-r/security';
import { publicWebOrigin } from '@/lib/seo';

export type FinancialDocumentRef = {
  orgId: string;
  source: 'invoice' | 'lease' | 'stay';
  id: string;
  kind: 'invoice' | 'receipt';
  key?: string | undefined;
  paymentId?: string | undefined;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDocumentUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value);

const DAYS = 180;

function sign(body: string, key: Uint8Array): string {
  return createHmac('sha256', key).update(body).digest('base64url');
}

export function financialDocumentToken(
  ref: FinancialDocumentRef,
  issuedAt: Date | string | number = Date.now(),
): string {
  const ring = buildFieldKeyring('financial-document-download');
  const key = ring.keys[ring.activeVersion];
  if (!key) throw new Error('financial_document_key_missing');
  const start = new Date(issuedAt).getTime();
  const expires = (Math.floor(start / 86_400_000) + 1) * 86_400 + DAYS * 86400;
  const keyBytes = Buffer.from(ref.key ?? '', 'utf8');
  const expiry = Buffer.alloc(4);
  expiry.writeUInt32BE(expires);
  const flags =
    (ref.source === 'invoice' ? 0 : ref.source === 'lease' ? 1 : 2) |
    (ref.kind === 'receipt' ? 4 : 0) |
    (ref.paymentId ? 8 : 0);
  const payload = Buffer.concat([
    Buffer.from([0x42, flags]),
    Buffer.from(ref.orgId.replaceAll('-', ''), 'hex'),
    Buffer.from(ref.id.replaceAll('-', ''), 'hex'),
    expiry,
    ...(ref.paymentId ? [Buffer.from(ref.paymentId.replaceAll('-', ''), 'hex')] : []),
    keyBytes,
  ]).toString('base64url');
  const body = `${ring.activeVersion}.${payload}`;
  return `${body}.${sign(body, key)}`;
}

export function financialDocumentUrl(
  ref: FinancialDocumentRef,
  issuedAt?: Date | string | number,
): string {
  return `${publicWebOrigin()}/api/public/documents/${financialDocumentToken(ref, issuedAt)}`;
}

export function parseFinancialDocumentToken(token: string): FinancialDocumentRef | null {
  if (token.length > 1500) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [version, payload, signature] = parts as [string, string, string];
  if (!/^v\d+$/.test(version)) return null;
  try {
    const key = buildFieldKeyring('financial-document-download').keys[version];
    if (!key) return null;
    const expected = Buffer.from(sign(`${version}.${payload}`, key));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const bytes = Buffer.from(payload, 'base64url');
    let data: unknown;
    if (bytes[0] === 0x42) {
      if (bytes.length < 38) return null;
      const flags = bytes[1]!;
      const uuid = (start: number) => {
        const hex = bytes.subarray(start, start + 16).toString('hex');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      };
      const hasPayment = Boolean(flags & 8);
      if (hasPayment && bytes.length < 54) return null;
      data = [
        uuid(2),
        ['invoice', 'lease', 'stay'][flags & 3],
        uuid(18),
        flags & 4 ? 'r' : 'i',
        bytes.subarray(hasPayment ? 54 : 38).toString('utf8'),
        hasPayment ? uuid(38) : '',
        bytes.readUInt32BE(34),
      ];
    } else {
      data = JSON.parse(bytes.toString('utf8'));
    }
    if (!Array.isArray(data) || data.length !== 7) return null;
    const [orgId, source, id, kind, rentKey, paymentId, expires] = data as unknown[];
    if (
      !isDocumentUuid(orgId) ||
      !isDocumentUuid(id) ||
      (source !== 'invoice' && source !== 'lease' && source !== 'stay') ||
      (kind !== 'r' && kind !== 'i') ||
      typeof expires !== 'number' ||
      expires * 1000 <= Date.now()
    ) {
      return null;
    }
    return {
      orgId,
      source,
      id,
      kind: kind === 'r' ? 'receipt' : 'invoice',
      ...(typeof rentKey === 'string' && rentKey ? { key: rentKey } : {}),
      ...(isDocumentUuid(paymentId) ? { paymentId } : {}),
    };
  } catch {
    return null;
  }
}
