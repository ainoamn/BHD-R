import { describe, expect, it } from 'vitest';
import { decryptField, encryptField } from '../src/encryption.js';
import { buildFieldKeyring } from '../src/field-keyring.js';

describe('field encryption keyring', () => {
  const env = {
    NODE_ENV: 'production',
    FIELD_ENCRYPTION_KEY_V1: 'test-encryption-key-with-at-least-32-characters',
  };

  it.each(['v1', 'v1\r\n', ' v1 ', 'v1\n'])(
    'encrypts and decrypts when the active version is %j',
    (version) => {
      const keyring = buildFieldKeyring('maintenance-payment-link', {
        ...env,
        FIELD_ENCRYPTION_ACTIVE_VERSION: version,
      });
      const encrypted = encryptField('payment-secret', keyring, 'context');
      expect(JSON.parse(encrypted).v).toBe('v1');
      const clean = buildFieldKeyring('maintenance-payment-link', env);
      expect(decryptField(encrypted, clean, 'context')).toBe('payment-secret');
      expect(decryptField(encryptField('existing', clean, 'context'), keyring, 'context')).toBe(
        'existing',
      );
    },
  );

  it('rejects an active version that has no corresponding key', () => {
    const keyring = buildFieldKeyring('maintenance-payment-link', {
      ...env,
      FIELD_ENCRYPTION_ACTIVE_VERSION: 'v2\r\n',
    });
    expect(() => encryptField('payment-secret', keyring, 'context')).toThrow(
      'Missing or invalid encryption key v2',
    );
  });
});
