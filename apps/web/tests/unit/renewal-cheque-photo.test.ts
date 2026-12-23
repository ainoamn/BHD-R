import { describe, expect, it } from 'vitest';
import { findRenewalChequePhotoCode } from '@/lib/renewal-cheque-photo';

const snapshot = {
  cheques: [
    {
      dueOn: '2027-01-05',
      chequeNumber: 'RNW-F334099A-01',
      amount: { amountMinor: '126000', currency: 'OMR' },
    },
  ],
  renewalDocuments: [
    {
      code: 'rent_cheque_1',
      fileName: 'cheque.jpeg',
      contentType: 'image/jpeg',
      objectKey: null,
      note: 'data:image/jpeg;base64,/9j/4AAQ',
      adminApprovedAt: '2026-12-22T11:57:54.542Z',
    },
  ],
};

describe('renewal cheque photo match', () => {
  it('finds the uploaded rent cheque photo for the registered renewal cheque', () => {
    expect(
      findRenewalChequePhotoCode(snapshot, {
        dueOn: '2027-01-05',
        amountMinor: '126000',
        chequeNumber: 'SCH-F334099A-RENT-1-RNW2027',
        purpose: 'renewal',
      }),
    ).toBe('rent_cheque_1');
  });

  it('does not attach the rent cheque photo to a deposit cheque', () => {
    expect(
      findRenewalChequePhotoCode(snapshot, {
        dueOn: '2026-12-12',
        amountMinor: '120000',
        chequeNumber: 'SCH-F334099A-DEP-1-RNW2026',
        purpose: 'renewal',
      }),
    ).toBeNull();
  });
});
