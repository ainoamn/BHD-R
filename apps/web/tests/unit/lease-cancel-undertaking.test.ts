import { describe, expect, it } from 'vitest';
import {
  leaseCancelSignOf,
  leaseCancelUndertaking,
  tenantCanWithdrawRequest,
} from '@/lib/lease-cancel-undertaking';

describe('lease cancellation undertaking', () => {
  it('fills the tenant identity, move-out date and utility accounts', () => {
    const copy = leaseCancelUndertaking({
      ar: true,
      party: {
        partyType: 'person',
        tenantName: 'أحمد الرواحي',
        civilId: '12345678',
        crNumber: null,
        signatoryName: null,
        signatoryCivilId: null,
      },
      propertyLabel: 'R-01',
      moveOutOn: '2026-12-31',
      utilities: [
        {
          serviceCode: 'electricity',
          serviceAr: 'كهرباء',
          serviceEn: 'Electricity',
          accountNumber: 'E-100',
        },
      ],
    });
    expect(copy.title).toContain('إقرار وتعهد');
    expect(copy.paragraphs.join('\n')).toContain('31/12/2026');
    expect(copy.paragraphs.join('\n')).toContain('توقيعاً إلكترونياً');
    expect(copy.paragraphs.join('\n')).toContain('أحمد الرواحي');
    expect(copy.paragraphs.join('\n')).toContain('12345678');
    expect(copy.paragraphs.join('\n')).toContain('E-100');
    expect(copy.paragraphs.join('\n')).toContain('تصفية');
  });

  it('names the company register and authorised signatory', () => {
    const copy = leaseCancelUndertaking({
      ar: true,
      party: {
        partyType: 'company',
        tenantName: 'شركة النور',
        civilId: null,
        crNumber: 'CR-55',
        signatoryName: 'سالم الرواحي',
        signatoryCivilId: '87654321',
      },
      propertyLabel: 'R-01',
      moveOutOn: '2026-12-31',
    });
    expect(copy.paragraphs.join('\n')).toContain('CR-55');
    expect(copy.paragraphs.join('\n')).toContain('سالم الرواحي');
    expect(copy.paragraphs.join('\n')).toContain('87654321');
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
