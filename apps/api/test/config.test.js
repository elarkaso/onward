import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { DEFAULT_QUOTAS } from '../src/db/usage.js';

/** @param {NodeJS.ProcessEnv} [values] */
const config = (values = {}) =>
  loadConfig({ MONGO_URL: 'mongodb://127.0.0.1/onward', SESSION_KEY: '00'.repeat(32), ...values });

const rateLimits = ['LOGIN_RATE_LIMIT', 'REGISTER_RATE_LIMIT', 'USER_RATE_LIMIT'];
const documentQuotas = [
  'QUOTA_PROJECTS',
  'QUOTA_SECTIONS',
  'QUOTA_TASKS',
  'QUOTA_TASKS_PER_PROJECT',
];

describe('validace konfigurace při startu (TS27)', () => {
  it('uses the same defaults when settings are unset or deliberately empty', () => {
    const empty = Object.fromEntries(
      [
        ...rateLimits,
        ...documentQuotas,
        'QUOTA_NOTES_MB',
        'BACKUP_KEEP_DAYS',
        'PORT',
        'COOKIE_SECURE',
      ].map((key) => [key, '']),
    );
    const production = { NODE_ENV: 'production' };
    const defaults = {
      port: 3000,
      cookieSecure: true,
      loginRateLimit: 10,
      registerRateLimit: 5,
      userRateLimit: 600,
      backupRetentionDays: null,
      quotas: DEFAULT_QUOTAS,
    };
    expect(config(production)).toMatchObject(defaults);
    expect(config({ ...production, ...empty })).toMatchObject(defaults);
    expect(config({ COOKIE_SECURE: '' }).cookieSecure).toBe(false);
  });

  it('chooses the live-sync event source (N18): memory by default, change stream on request', () => {
    expect(config({}).events).toEqual({ backend: 'memory' });
    expect(config({ EVENTS_BACKEND: 'changestream' }).events).toEqual({ backend: 'changestream' });
    expect(() => config({ EVENTS_BACKEND: 'redis' })).toThrow('EVENTS_BACKEND');
  });

  it('accepts explicit overrides, zero quotas and fractional MiB', () => {
    expect(
      config({
        NODE_ENV: 'production',
        COOKIE_SECURE: 'false',
        PORT: '65535',
        LOGIN_RATE_LIMIT: '1000',
        REGISTER_RATE_LIMIT: '1200',
        USER_RATE_LIMIT: '100000',
        QUOTA_PROJECTS: '0',
        QUOTA_SECTIONS: '30',
        QUOTA_TASKS: '100',
        QUOTA_TASKS_PER_PROJECT: '50',
        QUOTA_NOTES_MB: '0.1',
        BACKUP_KEEP_DAYS: '106751',
      }),
    ).toMatchObject({
      cookieSecure: false,
      port: 65535,
      loginRateLimit: 1000,
      registerRateLimit: 1200,
      userRateLimit: 100000,
      quotas: { projects: 0, sections: 30, tasks: 100, tasksPerProject: 50, noteBytes: 104857 },
      backupRetentionDays: 106751,
    });
    expect(config({ COOKIE_SECURE: 'true', PORT: '0', QUOTA_NOTES_MB: '0' })).toMatchObject({
      cookieSecure: true,
      port: 0,
      quotas: { noteBytes: 0 },
    });
  });

  it.each([...rateLimits, ...documentQuotas, 'BACKUP_KEEP_DAYS', 'PORT'])(
    'rejects malformed or out-of-range values for %s',
    (key) => {
      for (const raw of [
        'NaN',
        'Infinity',
        '-1',
        '1.5',
        '0x10',
        '1e3',
        '  ',
        '014',
        '9007199254740991',
      ]) {
        expect(() => config({ [key]: raw }), JSON.stringify(raw)).toThrow(
          `${key} must be a decimal integer`,
        );
      }
    },
  );

  it('rejects zero request limits and rejects values beyond the port, login burst or retention range', () => {
    for (const key of [...rateLimits, 'BACKUP_KEEP_DAYS']) {
      expect(() => config({ [key]: '0' })).toThrow(key);
    }
    expect(() => config({ PORT: '65536' })).toThrow('PORT');
    expect(() => config({ LOGIN_RATE_LIMIT: '2000000000000000' })).toThrow('LOGIN_RATE_LIMIT');
    expect(() => config({ BACKUP_KEEP_DAYS: '106752' })).toThrow('BACKUP_KEEP_DAYS');
  });

  it('rejects invalid MiB values including byte overflow and ambiguous booleans', () => {
    for (const raw of ['-0.1', 'Infinity', 'NaN', '  ', '0x10', '1e2', '1,5', '8589934592']) {
      expect(() => config({ QUOTA_NOTES_MB: raw })).toThrow('QUOTA_NOTES_MB');
    }
    for (const raw of ['TRUE', 'FALSE', 'yes', '1', 'false ']) {
      expect(() => config({ COOKIE_SECURE: raw })).toThrow('COOKIE_SECURE must be true or false');
    }
  });

  it('the server exits with the variable name before it uses credential files', () => {
    const clue = 'invalid-cookie-setting-fixture';
    const missing = fileURLToPath(new URL('../test-fixture-does-not-exist', import.meta.url));
    const server = fileURLToPath(new URL('../src/server.js', import.meta.url));
    const { status, stderr } = spawnSync(process.execPath, [server], {
      env: { COOKIE_SECURE: clue, MONGO_PASSWORD_FILE: missing, SESSION_KEY_FILE: missing },
      encoding: 'utf8',
      timeout: 5000,
    });
    expect(status).toBe(1);
    expect(stderr).toContain('COOKIE_SECURE must be true or false');
    expect(stderr).not.toContain(clue);
    expect(stderr).not.toContain('ENOENT');
  });
});
