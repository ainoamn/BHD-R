import { describe, expect, it } from 'vitest';
import {
  appendCollectionNote,
  collectionActionLabel,
  isCollectionAction,
} from '@/lib/accounting-collection-action';

describe('collection actions', () => {
  it('labels invoice and cheque outcomes in Arabic', () => {
    expect(collectionActionLabel('postpone', 'cheque', true)).toBe('تأجيل الاستلام');
    expect(collectionActionLabel('not_received', 'invoice', true)).toBe('عدم الدفع');
    expect(collectionActionLabel('follow_up', 'invoice', true)).toBe('تسجيل متابعة');
    expect(isCollectionAction('postpone')).toBe(true);
    expect(isCollectionAction('receive')).toBe(false);
  });

  it('appends the outcome without dropping the previous note', () => {
    expect(
      appendCollectionNote('ملاحظة سابقة', 'postpone', 'invoice', 'بطلب المستأجر', '2027-01-15'),
    ).toBe('ملاحظة سابقة · تأجيل السداد · 2027-01-15 · بطلب المستأجر');
  });
});
