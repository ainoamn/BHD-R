import { describe, expect, it } from 'vitest';
import {
  attachmentViews,
  chequeOperationEventType,
  collectionEventLabel,
} from '../../src/lib/collection-event';

describe('collection event log', () => {
  it('labels postponement, bounce, and unpaid outcomes in Arabic', () => {
    expect(collectionEventLabel('collection.postpone', true)).toBe('تأجيل');
    expect(collectionEventLabel('collection.not_received', true)).toBe('عدم الاستلام أو عدم الدفع');
    expect(collectionEventLabel(chequeOperationEventType('bounce'), true)).toBe('ارتجاع الشيك');
  });

  it('keeps stored attachments reviewable by file name', () => {
    expect(
      attachmentViews([
        {
          id: '11111111-1111-1111-1111-111111111111',
          fileName: 'تحويل.pdf',
          mimeType: 'application/pdf',
        },
      ]),
    ).toEqual([
      {
        id: '11111111-1111-1111-1111-111111111111',
        fileName: 'تحويل.pdf',
        mimeType: 'application/pdf',
        url: '/api/owner/media/11111111-1111-1111-1111-111111111111',
      },
    ]);
  });
});
