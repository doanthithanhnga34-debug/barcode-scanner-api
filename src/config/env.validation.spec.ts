import { describe, expect, it } from 'vitest';

import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  describe('Default configuration', () => {
    it('should return default values when configuration is empty', () => {
      const env = validateEnv({});

      expect(env.NODE_ENV).toBe('development');
      expect(env.APP_NAME).toBe('barcode-scan-be');
      expect(env.PORT).toBe(3000);
      expect(env.API_PREFIX).toBe('api/v1');
      expect(env.OBSERVE_ENABLED).toBe(false);
    });

    it('should accept valid configuration', () => {
      const env = validateEnv({
        NODE_ENV: 'production',
        APP_NAME: 'barcode-scan-be',
        PORT: '8080',
        API_PREFIX: 'api/v2',
        GOOGLE_DB_SPREADSHEET_ID: 'test-db-id',
        GOOGLE_OUTPUT_SPREADSHEET_ID: 'test-output-id',
      });

      expect(env.NODE_ENV).toBe('production');
      expect(env.PORT).toBe(8080);
      expect(env.API_PREFIX).toBe('api/v2');
    });
  });

  describe('PORT validation', () => {
    it('should convert port from string to number', () => {
      const env = validateEnv({
        PORT: '5000',
      });

      expect(env.PORT).toBe(5000);
      expect(typeof env.PORT).toBe('number');
    });

    it.each(['abc', '0', '-1', '65536', '3.5'])(
      'should reject invalid port %s',
      (port) => {
        expect(() =>
          validateEnv({
            PORT: port,
          }),
        ).toThrow('PORT');
      },
    );
  });

  describe('NODE_ENV validation', () => {
    it('should reject invalid environment', () => {
      expect(() =>
        validateEnv({
          NODE_ENV: 'invalid',
        }),
      ).toThrow('NODE_ENV');
    });
  });

  describe('Observe configuration', () => {
    it('should allow missing credentials when disabled', () => {
      const env = validateEnv({
        OBSERVE_ENABLED: 'false',
      });

      expect(env.OBSERVE_ENABLED).toBe(false);
    });

    it('should reject missing app key when enabled', () => {
      expect(() =>
        validateEnv({
          OBSERVE_ENABLED: 'true',
          OBSERVE_APP_SECRET: 'test-secret',
        }),
      ).toThrow('OBSERVE_APP_KEY');
    });

    it('should reject missing app secret when enabled', () => {
      expect(() =>
        validateEnv({
          OBSERVE_ENABLED: 'true',
          OBSERVE_APP_KEY: 'test-key',
        }),
      ).toThrow('OBSERVE_APP_SECRET');
    });

    it('should accept valid Observe configuration', () => {
      const env = validateEnv({
        OBSERVE_ENABLED: 'true',
        OBSERVE_APP_KEY: 'test-key',
        OBSERVE_APP_SECRET: 'test-secret',
      });

      expect(env.OBSERVE_ENABLED).toBe(true);
    });

    it('should reject invalid boolean values', () => {
      expect(() =>
        validateEnv({
          OBSERVE_ENABLED: 'yes',
        }),
      ).toThrow('OBSERVE_ENABLED');
    });
  });

  describe('API prefix validation', () => {
    it.each(['/api/v1', 'api/v1/', 'api//v1', 'api v1', ''])(
      'should reject invalid API prefix "%s"',
      (prefix) => {
        expect(() =>
          validateEnv({
            API_PREFIX: prefix,
          }),
        ).toThrow('API_PREFIX');
      },
    );
  });
});
