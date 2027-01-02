import { describe, expect, it } from 'vitest';
import { stayGuestContactMatches } from '../../src/lib/stay-guest-access-rules';

describe('stayGuestContactMatches', () => {
  it('accepts the stored email or phone', () => {
    expect(
      stayGuestContactMatches('Guest@Example.com', {
        email: 'guest@example.com',
        phone: '+968 9123 4567',
      }),
    ).toBe(true);
    expect(
      stayGuestContactMatches('91234567', { email: 'guest@example.com', phone: '+96891234567' }),
    ).toBe(true);
  });

  it('rejects a contact that does not belong to the booking', () => {
    expect(
      stayGuestContactMatches('other@example.com', {
        email: 'guest@example.com',
        phone: '+96891234567',
      }),
    ).toBe(false);
  });
});
