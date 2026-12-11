import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorMiddleware } from '../../src/middleware/errorMiddleware.js';
import { createTestHarness, type TestHarness } from '../helpers/testDb.js';

describe('AUTH-DEF-01 — Malformed JSON & Centralized Error Middleware Handling', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it('returns 400 INVALID_JSON for malformed JSON on /api/auth/register and /api/auth/login without leaking details', async () => {
    const regBad = await request(harness.app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{bad-json-payload-secret-leak-check');

    expect(regBad.status).toBe(400);
    expect(regBad.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
    expect(JSON.stringify(regBad.body)).not.toContain('secret-leak-check');
    expect(JSON.stringify(regBad.body)).not.toContain('stack');

    const loginBad = await request(harness.app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "user@trustvault.test", "password": ');

    expect(loginBad.status).toBe(400);
    expect(loginBad.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
    expect(JSON.stringify(loginBad.body)).not.toContain('user@trustvault.test');
    expect(JSON.stringify(loginBad.body)).not.toContain('stack');
  });

  it('preserves existing validation for {} and valid registration/login JSON payloads', async () => {
    const emptyReg = await request(harness.app).post('/api/auth/register').send({});
    expect(emptyReg.status).toBe(400);
    expect(emptyReg.body.error.code).toBe('VALIDATION_ERROR');

    const emptyLogin = await request(harness.app).post('/api/auth/login').send({});
    expect(emptyLogin.status).toBe(400);
    expect(emptyLogin.body.error.code).toBe('VALIDATION_ERROR');

    const validReg = await request(harness.app).post('/api/auth/register').send({
      email: 'json-valid@trustvault.test',
      displayName: 'JSON Valid User',
      password: 'ValidJsonPassword!2026',
    });
    expect(validReg.status).toBe(201);
    expect(validReg.body.user.email).toBe('json-valid@trustvault.test');

    const validLogin = await request(harness.app).post('/api/auth/login').send({
      email: 'json-valid@trustvault.test',
      password: 'ValidJsonPassword!2026',
    });
    expect(validLogin.status).toBe(200);
    expect(validLogin.body.user.email).toBe('json-valid@trustvault.test');
    expect(validLogin.body.csrfToken).toBeTruthy();
  });

  it('preserves 500 fallback for unrelated SyntaxError and generic internal errors through Express pipeline', async () => {
    const testApp = express();

    testApp.get('/unrelated-syntax-error', () => {
      throw new SyntaxError('Unexpected internal syntax error');
    });
    testApp.get('/wrong-status-syntax-error', () => {
      throw Object.assign(new SyntaxError('Syntax error without entity.parse.failed'), {
        status: 400,
        type: 'other.error',
      });
    });
    testApp.get('/generic-error', () => {
      throw new Error('Sensitive database connection string leak test');
    });
    testApp.use(errorMiddleware);

    for (const route of ['/unrelated-syntax-error', '/wrong-status-syntax-error', '/generic-error']) {
      const res = await request(testApp).get(route);
      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: 'An unexpected error occurred',
        },
      });
      expect(JSON.stringify(res.body)).not.toContain('Sensitive');
      expect(JSON.stringify(res.body)).not.toContain('SyntaxError');
      expect(JSON.stringify(res.body)).not.toContain('stack');
    }
  });
});
