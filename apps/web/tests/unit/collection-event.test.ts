import { describe, expect, it } from 'vitest';
import {
  attachmentViews,
  chequeOperationEventType,
  collectionEventLabel,
  humanizeCollectionNote,
  requestMediaView,
  requestPhotoViews,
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

  it('links tenant request photos and media from the event log', () => {
    expect(requestPhotoViews('req-1', ['a', 'b'])[0]?.url).toBe(
      '/api/tenant/requests/req-1/photos/0',
    );
    expect(requestMediaView('req-1', 'media-9', 'فاتورة.pdf')[0]).toMatchObject({
      fileName: 'فاتورة.pdf',
      url: '/api/tenant/requests/req-1/media/media-9',
    });
  });

  it('turns internal cheque notes into readable Arabic', () => {
    expect(humanizeCollectionNote('undo:collect', true)).toBe('تراجع عن تحصيل الشيك');
    expect(humanizeCollectionNote('auto_receive_before_deposit', true)).toBe(
      'استلام تلقائي قبل الإيداع',
    );
  });
});
