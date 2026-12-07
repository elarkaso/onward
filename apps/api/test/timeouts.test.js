import { randomBytes } from 'node:crypto';
import { connect } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { buildApp, HTTP_TIMEOUTS } from '../src/app.js';
import { useApp } from './helpers.js';

// TS45: časové limity Fastify. Skutečné hodnoty jsou minuty, test je zkracuje na zlomky sekundy.
const sessionKey = randomBytes(32);
const ctx = useApp({ sessionKey });
const apps = [];

/** Druhá instance nad stejnou databází, která opravdu poslouchá, s vlastními limity. */
async function listen(timeouts, events) {
  const app = await buildApp({
    mongo: ctx.mongo,
    config: {
      sessionKey,
      cookieSecure: false,
      timeouts: { http: { connectionsCheckingInterval: 25, headersTimeout: 200 }, ...timeouts },
      events,
    },
  });
  apps.push(app);
  await app.listen({ host: '127.0.0.1', port: 0 });
  return /** @type {import('node:net').AddressInfo} */ (app.server.address()).port;
}

afterAll(async () => {
  for (const app of apps) await app.close();
});

/** Pošle hlavičky se slíbeným tělem, odešle z něj jen kousek a čeká, kdy server spojení ukončí. */
function stalledUpload(port) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let received = '';
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(
        'POST /api/auth/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n' +
          'Content-Length: 200\r\n\r\n{"email":',
      );
    });
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => (received += chunk));
    socket.on('error', () => {});
    socket.on('close', () => resolve({ ms: Date.now() - started, received }));
    // Pojistka proti navěky visícímu testu, kdyby server spojení nikdy nezavřel.
    socket.setTimeout(10_000, () => {
      socket.destroy();
      reject(new Error('server neukončil pomalý požadavek'));
    });
  });
}

describe('časové limity HTTP serveru (TS45)', () => {
  it('výchozí hodnoty jsou zapnuté a spojení bez provozu je delší než požadavek', () => {
    expect(HTTP_TIMEOUTS.requestTimeout).toBeGreaterThan(0);
    expect(HTTP_TIMEOUTS.connectionTimeout).toBeGreaterThan(HTTP_TIMEOUTS.requestTimeout);
    expect(ctx.app.server.requestTimeout).toBe(HTTP_TIMEOUTS.requestTimeout);
    expect(ctx.app.server.timeout).toBe(HTTP_TIMEOUTS.connectionTimeout);
  });

  it('pomalé tělo požadavku server ukončí a nikdy ho nezpracuje', async () => {
    const port = await listen({ requestTimeout: 300 });
    const { ms, received } = await stalledUpload(port);
    expect(ms).toBeLessThan(5_000);
    expect(received).not.toMatch(/^HTTP\/1\.1 2\d\d /);
    // Server po ukončení pomalého klienta dál odpovídá.
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(health.status).toBe(200);
  });

  it('stream SSE přežije požadavek, který by jinak vypršel (limit se týká jen příjmu)', async () => {
    const client = await ctx.signUp();
    const port = await listen(
      { requestTimeout: 200, connectionTimeout: 5_000 },
      { heartbeatMs: 40 },
    );
    const controller = new AbortController();
    const response = await fetch(`http://127.0.0.1:${port}/api/events`, {
      headers: { cookie: client.cookie, accept: 'text/event-stream' },
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    const until = Date.now() + 1_000; // několikanásobek requestTimeout
    try {
      while (Date.now() < until) {
        const { value, done } = await reader.read();
        expect(done).toBe(false);
        text += value;
      }
    } finally {
      controller.abort();
    }
    expect(text.match(/: ping/g)?.length).toBeGreaterThanOrEqual(5);
  });
});
