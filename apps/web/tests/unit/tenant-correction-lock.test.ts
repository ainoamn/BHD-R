import { describe, expect, it } from 'vitest';
import {
  bookingCorrectionAllowed,
  tenantCorrectionNoticePath,
  tenantCorrectionPathAllowed,
  type TenantCorrectionLock,
} from '@/lib/tenant-correction-lock';

const lock: TenantCorrectionLock = {
  locked: true,
  items: [
    {
      kind: 'renewal',
      id: 'a18df4ef-1111-4111-8111-111111111111',
      reference: 'CTR-2026-000001-07',
      href: '/tenant/contracts/a18df4ef-1111-4111-8111-111111111111',
    },
    {
      kind: 'reservation',
      id: 'b28df4ef-1111-4111-8111-111111111111',
      reference: 'BK-100',
      href: '/book/confirmed?ref=BK-100',
    },
  ],
};

describe('tenant correction lock paths', () => {
  it('keeps the tenant home and the returned document pages open', () => {
    expect(tenantCorrectionPathAllowed('/ar/tenant', lock)).toBe(true);
    expect(
      tenantCorrectionPathAllowed('/ar/tenant/contracts/a18df4ef-1111-4111-8111-111111111111', lock),
    ).toBe(true);
    expect(
      tenantCorrectionPathAllowed(
        '/tenant/reservations/b28df4ef-1111-4111-8111-111111111111',
        lock,
      ),
    ).toBe(true);
  });

  it('closes invoices, payments, requests, and other bookings', () => {
    expect(tenantCorrectionPathAllowed('/ar/tenant/invoices', lock)).toBe(false);
    expect(tenantCorrectionPathAllowed('/ar/tenant/payments', lock)).toBe(false);
    expect(tenantCorrectionPathAllowed('/ar/tenant/requests', lock)).toBe(false);
    expect(tenantCorrectionPathAllowed('/ar/tenant/reservations', lock)).toBe(false);
    expect(tenantCorrectionPathAllowed('/ar/tenant/contracts', lock)).toBe(false);
    expect(bookingCorrectionAllowed(lock, 'BK-100')).toBe(true);
    expect(bookingCorrectionAllowed(lock, 'BK-200')).toBe(false);
  });

  it('shows the service-stop notice on the tenant home', () => {
    expect(tenantCorrectionNoticePath('/ar/tenant', lock)).toBe(true);
    expect(
      tenantCorrectionNoticePath('/ar/tenant/contracts/a18df4ef-1111-4111-8111-111111111111', lock),
    ).toBe(false);
  });
});
