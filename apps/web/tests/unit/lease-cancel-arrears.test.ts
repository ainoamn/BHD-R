import { describe, expect, it } from 'vitest';
import { leaseCancelArrearsNotice, leaseTermEnded } from '@/lib/lease-cancel-arrears';
import { readTenantPolicy } from '@/lib/tenant-policy-shared';

describe('lease cancellation arrears notice', () => {
  const items = [
    {
      category: 'rent' as const,
      amountMinor: '200000',
      currency: 'OMR',
      overdue: true,
      lines: [
        {
          kind: 'invoice' as const,
          title: 'INV-1',
          amountMinor: '200000',
          currency: 'OMR',
          dueOn: '2026-11-05',
          overdue: true,
        },
        {
          kind: 'invoice' as const,
          title: 'INV-2',
          amountMinor: '0',
          currency: 'OMR',
          dueOn: '2026-12-05',
          overdue: true,
        },
      ],
    },
    {
      category: 'electricity' as const,
      amountMinor: '30000',
      currency: 'OMR',
      overdue: true,
    },
    {
      category: 'water' as const,
      amountMinor: '10000',
      currency: 'OMR',
      overdue: true,
    },
    {
      category: 'service' as const,
      amountMinor: '80000',
      currency: 'OMR',
      overdue: true,
      lines: [
        {
          kind: 'utility' as const,
          title: '2026-12',
          amountMinor: '80000',
          currency: 'OMR',
          dueOn: '2026-12-31',
          overdue: true,
          serviceCode: 'internet',
          periodYear: 2026,
          periodMonth: 12,
        },
      ],
    },
  ];

  it('blocks cancellation until every named arrear is settled', () => {
    const notice = leaseCancelArrearsNotice(items, 'ar', 'block', '2026-12-31');
    expect(notice.paragraphs.join(' ')).toContain('متأخرات إيجار');
    expect(notice.paragraphs.join(' ')).toContain('كهرباء');
    expect(notice.paragraphs.join(' ')).toContain('ماء');
    expect(notice.paragraphs.join(' ')).toContain('الإنترنت');
    expect(notice.paragraphs.join(' ')).toContain('لا يجوز لكم تقديم طلب إلغاء');
  });

  it('lets the tenant continue only as a notice that the landlord need not accept', () => {
    const notice = leaseCancelArrearsNotice(items, 'ar', 'allow', '2026-12-31');
    expect(notice.paragraphs.join(' ')).toContain('لن يوافق على طلب الإلغاء');
    expect(notice.paragraphs.join(' ')).toContain('لا يترتب على استمراركم');
  });

  it('defaults the landlord rule to blocking cancellation while arrears remain', () => {
    expect(readTenantPolicy({}).leaseCancelWithArrears).toBe('block');
  });

  it('treats a lease as ended after its end date or ended status', () => {
    expect(leaseTermEnded('2026-12-30', 'active', '2026-12-31')).toBe(true);
    expect(leaseTermEnded('2027-01-15', 'ended', '2026-12-31')).toBe(true);
    expect(leaseTermEnded('2027-01-15', 'active', '2026-12-31')).toBe(false);
  });
});
