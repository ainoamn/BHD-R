import { describe, expect, it } from 'vitest';
import {
  leaseCancelSignOf,
  leaseCancelUndertaking,
  tenantCanWithdrawRequest,
} from '@/lib/lease-cancel-undertaking';

describe('lease cancellation undertaking', () => {
  it('fills the move-out date and records electronic-signature consent', () => {
    const copy = leaseCancelUndertaking({
      ar: true,
      tenantName: 'أحمد الرواحي',
      propertyLabel: 'R-01',
      moveOutOn: '2026-12-31',
    });
    expect(copy.title).toContain('إقرار وتعهد');
    expect(copy.paragraphs.join('\n')).toContain('31/12/2026');
    expect(copy.paragraphs.join('\n')).toContain('توقيعاً إلكترونياً');
    expect(copy.paragraphs.join('\n')).toContain('أحمد الرواحي');
  });

  it('lets the tenant withdraw until the landlord approves', () => {
    expect(tenantCanWithdrawRequest({ type: 'lease_cancel', status: 'pending' })).toBe(true);
    expect(tenantCanWithdrawRequest({ type: 'lease_cancel', status: 'on_hold' })).toBe(true);
    expect(tenantCanWithdrawRequest({ type: 'lease_cancel', status: 'in_progress' })).toBe(true);
    expect(tenantCanWithdrawRequest({ type: 'lease_cancel', status: 'approved' })).toBe(false);
    expect(tenantCanWithdrawRequest({ type: 'maintenance', status: 'on_hold' })).toBe(false);
  });

  it('reads a stored electronic signature', () => {
    expect(
      leaseCancelSignOf({
        signedAt: '2026-12-31T10:00:00.000Z',
        serial: 'ES-2026-000001',
        moveOutOn: '2026-12-31',
        tenantName: 'أحمد',
        version: 1,
      })?.serial,
    ).toBe('ES-2026-000001');
  });
});
