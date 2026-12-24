import { describe, expect, it } from 'vitest';
import {
  minorToOmrInput,
  omrInputToMinor,
  parseOmrInput,
} from '@/components/accounting/accounting-document';

describe('accounting document amounts', () => {
  it('reads OMR as minor units', () => {
    expect(omrInputToMinor('15')).toBe('15000');
    expect(omrInputToMinor('15.5')).toBe('15500');
    expect(omrInputToMinor('15.500')).toBe('15500');
  });

  it('shows minor units as OMR', () => {
    expect(minorToOmrInput('15500')).toBe('15.500');
  });

  it('accepts a signed statement balance', () => {
    expect(parseOmrInput('-1.250')).toBe('-1250');
    expect(parseOmrInput('12.000')).toBe('12000');
    expect(parseOmrInput('baisa')).toBeNull();
  });
});
