import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';

const VALID_PROD_BASE = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://trustvault_app:secret@db.internal:5432/trustvault?sslmode=require',
  APP_ORIGIN: 'https://trustvault.example.com',
  CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com',
  COOKIE_SECURE: 'true',
  COOKIE_SAME_SITE: 'lax',
};

describe('F-06 — Production Cookie & Explicit Origin Configuration Hardening', () => {
  it('rejects SameSite=None without Secure in both non-production and production', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'test',
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SAME_SITE=none requires COOKIE_SECURE=true/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        COOKIE_SAME_SITE: 'none',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SAME_SITE=none requires COOKIE_SECURE=true/i);
  });

  it('rejects COOKIE_SECURE=false in production', () => {
    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE=false is not permitted in production/i);
  });

  it('requires explicit valid non-localhost HTTPS origins in production', () => {
    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        APP_ORIGIN: undefined,
      }),
    ).toThrow(/APP_ORIGIN must be explicitly configured/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: undefined,
      }),
    ).toThrow(/CORS_ALLOWED_ORIGINS must be explicitly configured/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        APP_ORIGIN: 'http://trustvault.example.com',
      }),
    ).toThrow(/https:\/\//i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        APP_ORIGIN: 'https://localhost:5173',
      }),
    ).toThrow(/localhost/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com,http://localhost:5173',
      }),
    ).toThrow(/https:\/\/|localhost/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com/trailing',
      }),
    ).toThrow(/clean origin/i);

    expect(() =>
      loadConfig({
        ...VALID_PROD_BASE,
        CORS_ALLOWED_ORIGINS: '*',
      }),
    ).toThrow(/wildcards/i);
  });

  it('accepts valid hardened production configuration and SameSite=None with Secure=true', () => {
    const cfg = loadConfig({
      ...VALID_PROD_BASE,
      COOKIE_SAME_SITE: 'none',
      COOKIE_SECURE: 'true',
      CORS_ALLOWED_ORIGINS: 'https://trustvault.example.com, https://app.trustvault.example.com',
    });
    expect(cfg.cookieSecure).toBe(true);
    expect(cfg.cookieSameSite).toBe('none');
    expect(cfg.appOrigin).toBe('https://trustvault.example.com');
    expect(cfg.corsAllowedOrigins).toEqual([
      'https://trustvault.example.com',
      'https://app.trustvault.example.com',
    ]);
  });
});
